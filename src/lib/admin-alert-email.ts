/**
 * Lonkind Admin Email Alert Dispatcher (Resend)
 * =============================================
 * Sends instant, XSS-safe transactional email alerts to the Lonkind admin email
 * whenever a user submits a Support/Contact message, Content/User/Live Report,
 * or Moderation Appeal. Never throws or blocks user actions if email delivery fails.
 */

const DEFAULT_ADMIN_ALERT_EMAIL = 'amomaprosper2525@gmail.com';

export type AdminAlertKind =
  | 'support_ticket'
  | 'user_report'
  | 'moderation_appeal'
  | 'ad_review_escalated';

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

export function getAdminAlertRecipient(): string {
  return (process.env.ADMIN_ALERT_EMAIL || DEFAULT_ADMIN_ALERT_EMAIL).trim();
}

export async function sendAdminAlertEmail(
  params: AdminAlertEmailParams
): Promise<{ ok: boolean; status: number; id?: string }> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const to = getAdminAlertRecipient();
  if (!apiKey || !to || !to.includes('@')) {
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
      : 'USER REPORT';
  const badgeColor =
    params.kind === 'support_ticket'
      ? '#4F46E5'
      : params.kind === 'moderation_appeal'
      ? '#D97706'
      : params.kind === 'ad_review_escalated'
      ? '#7C3AED'
      : '#DC2626';

  const safeHeadline = escapeHtml(params.headline);
  const safeBody = escapeHtml(params.bodyText).replace(/\n/g, '<br />');
  const actionUrl = params.actionUrl || 'https://lonkind.com/?view=admin';
  const actionLabel = escapeHtml(params.actionLabel || 'Open Lonkind Admin Dashboard');

  const rowsHtml = params.fields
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
    '',
    ...params.fields.filter((f) => f.value).map((f) => `${f.label}: ${f.value}`),
    '',
    'Message / Details:',
    params.bodyText,
    '',
    `Admin Dashboard: ${actionUrl}`,
  ];

  try {
    const payload: Record<string, unknown> = {
      from,
      to: [to],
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
