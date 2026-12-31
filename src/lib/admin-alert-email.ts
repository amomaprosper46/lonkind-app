/**
 * Lonkind Admin Email Alert Dispatcher (Resend)
 * =============================================
 * Sends instant, XSS-safe transactional email alerts to the Lonkind admin email
 * whenever a user submits a Support/Contact message, Content/User/Live Report,
 * or Moderation Appeal. Never throws or blocks user actions if email delivery fails.
 */

import { defangLinksForAdminEmail } from '@/lib/link-safety';

const DEFAULT_MAIN_SUPPORT_EMAIL = 'amomaprosper2525@gmail.com';
const OFFICIAL_SUPPORT_MAILBOX = 'support@lonkind.com';
const DEFAULT_ADMIN_ALERT_RECIPIENTS = [OFFICIAL_SUPPORT_MAILBOX, DEFAULT_MAIN_SUPPORT_EMAIL];
const DEFAULT_ADMIN_ALERT_EMAIL = DEFAULT_ADMIN_ALERT_RECIPIENTS.join(',');

// Track temporarily suspended/expired mailboxes only when unreachable
const EXPIRED_MAILBOXES = new Set<string>();

let cachedSupportRouting: {
  forwardToEmail: string;
  alsoDeliverToSupport: boolean;
  expiresAt: number;
} | null = null;

export async function getSupportRoutingConfig(): Promise<{
  forwardToEmail: string;
  alsoDeliverToSupport: boolean;
}> {
  const envRenewed = process.env.SUPPORT_MAILBOX_RENEWED !== 'false';
  if (cachedSupportRouting && Date.now() < cachedSupportRouting.expiresAt) {
    return {
      forwardToEmail: cachedSupportRouting.forwardToEmail,
      alsoDeliverToSupport: cachedSupportRouting.alsoDeliverToSupport,
    };
  }
  const envFallback = (process.env.SUPPORT_FORWARD_TO_EMAIL || DEFAULT_MAIN_SUPPORT_EMAIL)
    .trim()
    .toLowerCase();
  try {
    const { adminDb } = await import('@/lib/firebase-admin');
    const snap = await adminDb.collection('platform_settings').doc('support_routing').get();
    const data = snap.exists ? snap.data() || {} : {};
    const raw = String(data?.forwardToEmail || '').trim().toLowerCase();
    const alsoDeliverToSupport =
      typeof data?.alsoDeliverToSupport === 'boolean'
        ? Boolean(data.alsoDeliverToSupport || data?.supportEmailRenewed)
        : envRenewed;
    const resolvedForward =
      raw && raw.includes('@') && (alsoDeliverToSupport || !EXPIRED_MAILBOXES.has(raw))
        ? raw
        : envFallback;
    cachedSupportRouting = {
      forwardToEmail: resolvedForward,
      alsoDeliverToSupport,
      expiresAt: Date.now() + 30_000,
    };
    return { forwardToEmail: resolvedForward, alsoDeliverToSupport };
  } catch {
    // Fallback to env or default active email
  }
  cachedSupportRouting = {
    forwardToEmail: envFallback,
    alsoDeliverToSupport: envRenewed,
    expiresAt: Date.now() + 30_000,
  };
  return { forwardToEmail: envFallback, alsoDeliverToSupport: envRenewed };
}

export async function getConfiguredSupportForwardEmail(): Promise<string> {
  const routing = await getSupportRoutingConfig();
  return routing.forwardToEmail;
}

export function isExpiredSupportMailbox(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  return EXPIRED_MAILBOXES.has(clean);
}

export function clearSupportForwardEmailCache(): void {
  cachedSupportRouting = null;
}

export type AdminAlertKind =
  | 'support_ticket'
  | 'user_report'
  | 'moderation_appeal'
  | 'ad_review_escalated'
  | 'payout_security_alert';

export interface AdminAlertEmailParams {
  kind: AdminAlertKind;
  subject: string;
  headline: string;
  replyTo?: string;
  fields: Array<{ label: string; value: string }>;
  bodyText: string;
  actionUrl?: string;
  actionLabel?: string;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getAdminAlertRecipients(): string[] {
  const raw = (process.env.ADMIN_ALERT_EMAIL || DEFAULT_ADMIN_ALERT_EMAIL).trim();
  const parsed = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.includes('@') && !EXPIRED_MAILBOXES.has(entry));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...DEFAULT_ADMIN_ALERT_RECIPIENTS];
}

export function getAdminAlertRecipient(): string {
  return getAdminAlertRecipients()[0] || DEFAULT_MAIN_SUPPORT_EMAIL;
}

export async function resolveAdminAlertRecipients(): Promise<string[]> {
  const base = getAdminAlertRecipients();
  const routing = await getSupportRoutingConfig();
  const merged = new Set<string>();
  if (routing.alsoDeliverToSupport) {
    merged.add(OFFICIAL_SUPPORT_MAILBOX);
  }
  for (const addr of base) {
    merged.add(addr);
  }
  if (
    routing.forwardToEmail &&
    routing.forwardToEmail.includes('@') &&
    (routing.alsoDeliverToSupport || !EXPIRED_MAILBOXES.has(routing.forwardToEmail))
  ) {
    merged.add(routing.forwardToEmail);
  }
  if (!routing.alsoDeliverToSupport) {
    merged.delete(OFFICIAL_SUPPORT_MAILBOX);
  }
  return Array.from(merged);
}

export async function sendAdminAlertEmail(
  params: AdminAlertEmailParams
): Promise<{ ok: boolean; status: number; id?: string }> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const recipients = await resolveAdminAlertRecipients();
  if (!apiKey || recipients.length === 0) {
    return { ok: false, status: 503 };
  }

  const from = (process.env.RESEND_FROM_EMAIL || 'Lonkind <noreply@lonkind.com>').trim();
  const badgeLabel =
    params.kind === 'support_ticket'
      ? 'SUPPORT MESSAGE'
      : params.kind === 'moderation_appeal'
      ? 'MODERATION APPEAL'
      : params.kind === 'ad_review_escalated'
      ? 'AD APPROVAL NEEDED'
      : params.kind === 'payout_security_alert'
      ? 'PAYOUT SECURITY ALERT'
      : 'USER REPORT';
  const badgeColor =
    params.kind === 'support_ticket'
      ? '#4F46E5'
      : params.kind === 'moderation_appeal'
      ? '#D97706'
      : params.kind === 'ad_review_escalated'
      ? '#7C3AED'
      : params.kind === 'payout_security_alert'
      ? '#B91C1C'
      : '#DC2626';

  // Defang untrusted external links & strip click-tracking parameters on user-submitted content
  // so clicking/opening admin alerts can never leak founder IP or telemetry to external senders.
  const isUserSubmittedAlert = params.kind !== 'payout_security_alert';
  let totalExternalLinksDefanged = 0;
  let totalTrackingParamsStripped = 0;
  const securityIndicators = new Set<string>();

  const sanitizedFields = params.fields.map((f) => {
    if (!isUserSubmittedAlert) return f;
    const inspected = defangLinksForAdminEmail(String(f.value || ''));
    totalExternalLinksDefanged += inspected.externalUrlsDefanged;
    totalTrackingParamsStripped += inspected.trackingParamsStripped;
    for (const ind of inspected.suspiciousIndicators) securityIndicators.add(ind);
    return { ...f, value: inspected.sanitizedText };
  });

  const bodyInspection = isUserSubmittedAlert
    ? defangLinksForAdminEmail(params.bodyText)
    : {
        externalUrlsDefanged: 0,
        trackingParamsStripped: 0,
        suspiciousIndicators: [] as string[],
        sanitizedText: params.bodyText,
      };
  totalExternalLinksDefanged += bodyInspection.externalUrlsDefanged;
  totalTrackingParamsStripped += bodyInspection.trackingParamsStripped;
  for (const ind of bodyInspection.suspiciousIndicators) securityIndicators.add(ind);

  const linkWarningText =
    totalExternalLinksDefanged > 0 || totalTrackingParamsStripped > 0
      ? `LINK SHIELD ACTIVE: Neutralized ${totalExternalLinksDefanged} untrusted external link(s) and stripped ${totalTrackingParamsStripped} tracking parameter(s).${
          securityIndicators.size > 0
            ? ` Flags: ${Array.from(securityIndicators).join(', ')}.`
            : ''
        } Never copy/open untrusted links.`
      : '';

  const linkWarningHtml = linkWarningText
    ? `<div style="margin-bottom:14px;padding:10px 14px;border-radius:10px;background:#451A03;border:1px solid #D97706;color:#FDE68A;font-size:12px;font-weight:700;">&#128737; ${escapeHtml(
        linkWarningText
      )}</div>`
    : '';

  const safeHeadline = escapeHtml(params.headline);
  const safeBody = escapeHtml(bodyInspection.sanitizedText).replace(/\n/g, '<br />');
  const actionUrl = params.actionUrl || 'https://lonkind.com/?view=admin';
  const actionLabel = escapeHtml(params.actionLabel || 'Open Lonkind Admin Dashboard');

  const rowsHtml = sanitizedFields
    .filter((f) => f.value && String(f.value).trim().length > 0)
    .map(
      (f) => `
        <tr>
          <td style="padding:8px 12px;font-size:12px;font-weight:700;color:#94A3B8;white-space:nowrap;border-bottom:1px solid #1E293B;">${escapeHtml(f.label)}</td>
          <td style="padding:8px 12px;font-size:13px;color:#F8FAFC;border-bottom:1px solid #1E293B;word-break:break-word;">${escapeHtml(f.value)}</td>
        </tr>`
    )
    .join('');

  const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#020617;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#F8FAFC;">
  <div style="max-width:600px;margin:0 auto;background:#0F172A;border:1px solid #1E293B;border-radius:16px;overflow:hidden;">
    <div style="padding:20px 24px;border-bottom:1px solid #1E293B;background:#0B1120;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${badgeColor};color:#FFFFFF;font-size:11px;font-weight:800;letter-spacing:0.06em;">${badgeLabel}</span>
      <h2 style="margin:12px 0 0 0;font-size:19px;font-weight:800;color:#FFFFFF;">${safeHeadline}</h2>
    </div>
    <div style="padding:20px 24px;">
      ${linkWarningHtml}
      <table style="width:100%;border-collapse:collapse;background:#020617;border-radius:10px;overflow:hidden;margin-bottom:18px;">
        ${rowsHtml}
      </table>
      <div style="padding:14px 16px;background:#020617;border:1px solid #1E293B;border-radius:12px;font-size:14px;line-height:1.6;color:#E2E8F0;">
        ${safeBody}
      </div>
      <div style="margin-top:22px;text-align:center;">
        <a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:11px 22px;border-radius:10px;background:#4F46E5;color:#FFFFFF;font-size:13px;font-weight:700;text-decoration:none;">${actionLabel}</a>
      </div>
    </div>
    <div style="padding:14px 24px;border-top:1px solid #1E293B;font-size:11px;color:#64748B;text-align:center;">
      Lonkind Automated Admin Alerts &bull; lonkind.com
    </div>
  </div>
</body>
</html>`.trim();

  const textLines = [
    `[${badgeLabel}] ${params.headline}`,
    ...(linkWarningText ? ['', linkWarningText] : []),
    '',
    ...sanitizedFields.filter((f) => f.value).map((f) => `${f.label}: ${f.value}`),
    '',
    'Message / Details:',
    bodyInspection.sanitizedText,
    '',
    `Admin Dashboard: ${actionUrl}`,
  ];

  try {
    const payload: Record<string, unknown> = {
      from,
      to: recipients,
      subject: params.subject,
      html,
      text: textLines.join('\n'),
    };
    if (params.replyTo && params.replyTo.includes('@')) {
      payload.reply_to = params.replyTo.trim();
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.warn('[AdminAlertEmail] Resend rejected alert:', { status: res.status, kind: params.kind });
      return { ok: false, status: res.status };
    }
    return { ok: true, status: res.status, id: data?.id };
  } catch (err) {
    console.warn('[AdminAlertEmail] Network error sending alert:', err);
    return { ok: false, status: 500 };
  }
}
