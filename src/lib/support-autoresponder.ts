import { adminDb } from '@/lib/firebase-admin';
import { checkRateLimit, sanitizePlainText } from '@/lib/security-shield';
import { getConfiguredSupportForwardEmail } from '@/lib/admin-alert-email';
import {
  DEFAULT_SUPPORT_AUTORESPONDER_CONFIG,
  isAutoReplyEligibleEmail,
  resolveSupportAutoresponderReply,
  SupportAutoresponderConfig,
} from '@/lib/support-autoresponder-policy';

export {
  DEFAULT_SUPPORT_AUTORESPONDER_CONFIG,
  isAutoReplyEligibleEmail,
  resolveSupportAutoresponderReply,
};
export type { SupportAutoresponderConfig };

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function getSupportAutoresponderConfig(): Promise<SupportAutoresponderConfig> {
  try {
    const snap = await adminDb
      .collection('platform_settings')
      .doc('support_autoresponder')
      .get();
    if (!snap.exists) {
      return { ...DEFAULT_SUPPORT_AUTORESPONDER_CONFIG };
    }
    const d = snap.data() || {};
    return {
      enabled: d.enabled !== undefined ? Boolean(d.enabled) : true,
      awayMode: Boolean(d.awayMode),
      standardSubject:
        sanitizePlainText(String(d.standardSubject || ''), 140) ||
        DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.standardSubject,
      standardMessage:
        sanitizePlainText(String(d.standardMessage || ''), 1200) ||
        DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.standardMessage,
      awaySubject:
        sanitizePlainText(String(d.awaySubject || ''), 140) ||
        DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.awaySubject,
      awayMessage:
        sanitizePlainText(String(d.awayMessage || ''), 1200) ||
        DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.awayMessage,
    };
  } catch {
    return { ...DEFAULT_SUPPORT_AUTORESPONDER_CONFIG };
  }
}

export async function sendSupportAutoReplyEmail(params: {
  toEmail: string;
  ticketId: string;
  category?: string;
}): Promise<{ sent: boolean; awayMode: boolean; reason?: string }> {
  const cleanTo = String(params.toEmail || '').trim().toLowerCase();
  if (!isAutoReplyEligibleEmail(cleanTo)) {
    return { sent: false, awayMode: false, reason: 'ineligible_recipient' };
  }

  const rl = checkRateLimit({
    namespace: 'support_autoreply_recipient',
    key: cleanTo,
    maxRequests: 3,
    windowMs: 60 * 60 * 1000,
  });
  if (!rl.allowed) {
    return { sent: false, awayMode: false, reason: 'recipient_rate_limited' };
  }

  const config = await getSupportAutoresponderConfig();
  const reply = resolveSupportAutoresponderReply(config, {
    ticketId: params.ticketId,
    category: params.category,
  });
  if (!reply.shouldSend) {
    return { sent: false, awayMode: reply.isAway, reason: 'disabled' };
  }

  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    return { sent: false, awayMode: reply.isAway, reason: 'missing_resend_key' };
  }

  const from = (
    process.env.RESEND_FROM_EMAIL ||
    'Lonkind Support <noreply@lonkind.com>'
  ).trim();
  const forwardReplyTo =
    (process.env.RESEND_REPLY_TO_EMAIL || '').trim() ||
    (await getConfiguredSupportForwardEmail());

  const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#020617;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#F8FAFC;">
  <div style="max-width:580px;margin:0 auto;background:#0F172A;border:1px solid #1E293B;border-radius:16px;overflow:hidden;">
    <div style="padding:20px 24px;border-bottom:1px solid #1E293B;background:#0B1120;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${reply.isAway ? '#D97706' : '#4F46E5'};color:#FFFFFF;font-size:11px;font-weight:800;letter-spacing:0.06em;">${
        reply.isAway ? 'AWAY AUTO-RESPONDER' : 'SUPPORT CONFIRMATION'
      }</span>
      <h2 style="margin:12px 0 0 0;font-size:18px;font-weight:800;color:#FFFFFF;">Lonkind Official Support</h2>
    </div>
    <div style="padding:20px 24px;font-size:14px;line-height:1.6;color:#E2E8F0;">
      <p style="margin:0 0 16px 0;">${escapeHtml(reply.bodyText).replace(/\n/g, '<br />')}</p>
      <div style="margin-top:18px;padding:12px 14px;border-radius:10px;background:#020617;border:1px solid #1E293B;font-size:12px;color:#94A3B8;">
        Security Reminder: Official Lonkind messages come only from <strong>@lonkind.com</strong>. We will never ask for your password, bank PIN, or 6-digit OTP code.
      </div>
    </div>
  </div>
</body>
</html>`.trim();

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [cleanTo],
        reply_to: forwardReplyTo,
        subject: reply.subject,
        html,
        text: reply.bodyText,
      }),
    });
    return { sent: res.ok, awayMode: reply.isAway, reason: res.ok ? undefined : `http_${res.status}` };
  } catch {
    return { sent: false, awayMode: reply.isAway, reason: 'network_error' };
  }
}
