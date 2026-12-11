import { defangLinksForAdminEmail } from '@/lib/link-safety';

function sanitizeHeaderOrText(raw: string, maxLen: number): string {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Pure Support Auto-Responder Policy & Anti-Loop / Anti-Backscatter Rules
 * ----------------------------------------------------------------------------
 * Separated from Firebase Admin runtime imports so CI unit tests execute cleanly.
 */

export interface SupportAutoresponderConfig {
  enabled: boolean;
  awayMode: boolean;
  standardSubject: string;
  standardMessage: string;
  awaySubject: string;
  awayMessage: string;
}

export const DEFAULT_SUPPORT_AUTORESPONDER_CONFIG: SupportAutoresponderConfig = {
  enabled: true,
  awayMode: false,
  standardSubject: 'We received your Lonkind Support message',
  standardMessage:
    'Thank you for contacting Lonkind Support. Our team has received your ticket and will respond as soon as possible. Note: Lonkind staff will never ask for your password, OTP codes, or banking PIN.',
  awaySubject: 'Lonkind Support (Away Notice) - We received your message',
  awayMessage:
    'Thank you for contacting Lonkind Support. Our founder/support desk is currently away, so replies may take a little longer than usual (typically within 24-48 hours). Account security, payouts, and automated protections remain active 24/7. Please never share your OTP codes, password, or bank PIN with anyone.',
};

const LOOP_BLOCKED_PREFIXES = [
  'noreply',
  'no-reply',
  'mailer-daemon',
  'postmaster',
  'bounce',
  'donotreply',
  'do-not-reply',
];

export function isAutoReplyEligibleEmail(email: string): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !clean.includes('@') || clean.length > 254) return false;
  const localPart = clean.split('@')[0] || '';
  if (clean.endsWith('@lonkind.com')) {
    if (localPart === 'support' || localPart === 'admin' || localPart === 'security') {
      return false;
    }
  }
  return !LOOP_BLOCKED_PREFIXES.some((prefix) => localPart.startsWith(prefix));
}

export function resolveSupportAutoresponderReply(
  config: SupportAutoresponderConfig,
  params: { ticketId: string; category?: string }
): { shouldSend: boolean; isAway: boolean; subject: string; bodyText: string } {
  if (!config.enabled) {
    return { shouldSend: false, isAway: Boolean(config.awayMode), subject: '', bodyText: '' };
  }

  const isAway = Boolean(config.awayMode);
  const rawSubject = isAway ? config.awaySubject : config.standardSubject;
  const rawMessage = isAway ? config.awayMessage : config.standardMessage;

  const safeBody = defangLinksForAdminEmail(rawMessage).sanitizedText;
  const safeSubject =
    sanitizeHeaderOrText(rawSubject, 140) ||
    DEFAULT_SUPPORT_AUTORESPONDER_CONFIG.standardSubject;
  const safeTicket = sanitizeHeaderOrText(params.ticketId, 80);
  const safeCategory = sanitizeHeaderOrText(params.category || 'General Support', 60);

  return {
    shouldSend: true,
    isAway,
    subject: `${safeSubject} [Ref: ${safeTicket}]`,
    bodyText: `${safeBody}\n\nTicket Reference: ${safeTicket}\nCategory: ${safeCategory}\nOfficial Support Hub: https://lonkind.com/settings/support`,
  };
}
