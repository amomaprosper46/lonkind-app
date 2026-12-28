import crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import {
  renderOtpVerificationEmail,
  renderSecurityNotificationEmail,
  renderWelcomeEmail,
  type EmailOtpPurpose,
  type SecurityAlertType,
} from '@/lib/email-templates';

export type { EmailOtpPurpose, SecurityAlertType };

const OTP_COLLECTION = 'security_email_otps';
const GRANT_COLLECTION = 'security_otp_grants';

const RESEND_COOLDOWN_MS = 55 * 1000; // 60s client cooldown with 5s grace
const HOURLY_SEND_LIMIT = 6;
const HOURLY_WINDOW_MS = 60 * 60 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;
const GRANT_TTL_MS = 10 * 60 * 1000; // 10-minute single-use grant after OTP verification

export const OTP_TTL_BY_PURPOSE_MS: Record<EmailOtpPurpose, number> = {
  registration_verification: 10 * 60 * 1000,
  forgot_password: 10 * 60 * 1000,
  password_change: 10 * 60 * 1000,
  email_change: 10 * 60 * 1000,
  account_recovery: 10 * 60 * 1000,
  two_factor_auth: 5 * 60 * 1000,
  suspicious_login: 5 * 60 * 1000,
  sensitive_operation: 5 * 60 * 1000,
};

export const VALID_OTP_PURPOSES = new Set<EmailOtpPurpose>([
  'registration_verification',
  'forgot_password',
  'password_change',
  'email_change',
  'account_recovery',
  'two_factor_auth',
  'suspicious_login',
  'sensitive_operation',
]);

/**
 * Derives a dedicated server-side HMAC key for OTP & grant hashing.
 * Codes and grant tokens are NEVER stored in plaintext or unkeyed digests.
 */
function getServerHmacKey(): Buffer {
  const secretMaterial = (
    process.env.OTP_HMAC_SECRET ||
    process.env.INTERNAL_SYSTEM_RESET_SECRET ||
    process.env.RESEND_API_KEY ||
    ''
  ).trim();
  if (!secretMaterial) {
    throw new Error('Server cryptographic key material is not configured.');
  }
  return crypto
    .createHmac('sha256', 'lonkind-security-otp-key-derivation-v1')
    .update(secretMaterial, 'utf8')
    .digest();
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function computeBoundOtpHmac(params: {
  uid: string;
  email: string;
  purpose: EmailOtpPurpose;
  requestId: string;
  salt: string;
  code: string;
}): string {
  const key = getServerHmacKey();
  const payload = [
    'lonkind-otp-v1',
    params.uid.trim(),
    params.email.trim().toLowerCase(),
    params.purpose,
    params.requestId.trim(),
    params.salt.trim(),
    params.code.trim(),
  ].join('|');
  return crypto.createHmac('sha256', key).update(payload, 'utf8').digest('hex');
}

export function computeGrantTokenHash(rawToken: string): string {
  const key = getServerHmacKey();
  return crypto
    .createHmac('sha256', key)
    .update(`lonkind-grant-v1|${rawToken.trim()}`, 'utf8')
    .digest('hex');
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Deterministic challenge doc ID so issuing a new OTP for the same account + purpose
 * atomically invalidates any previously issued code.
 */
export function buildChallengeDocId(params: {
  uid: string;
  email: string;
  purpose: EmailOtpPurpose;
}): string {
  const subject = params.uid ? `uid:${params.uid}` : `email:${params.email.trim().toLowerCase()}`;
  return crypto
    .createHash('sha256')
    .update(`${params.purpose}|${subject}`, 'utf8')
    .digest('hex');
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ ok: boolean; status: number; id?: string }> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    console.error('[EmailOTP] Email delivery key missing in server environment.');
    return { ok: false, status: 503 };
  }
  const from = (process.env.RESEND_FROM_EMAIL || 'Lonkind <noreply@lonkind.com>').trim();

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[EmailOTP] Email dispatch rejected by provider:', { status: res.status });
    return { ok: false, status: res.status };
  }
  return { ok: true, status: res.status, id: data?.id };
}

export async function sendSecurityAlertEmail(params: {
  to: string;
  type: SecurityAlertType;
  recipientName?: string;
  detail?: string;
}): Promise<boolean> {
  try {
    const rendered = renderSecurityNotificationEmail({
      type: params.type,
      recipientName: params.recipientName,
      timestampIso: new Date().toISOString(),
      detail: params.detail,
    });
    const sent = await sendViaResend({
      to: params.to.trim().toLowerCase(),
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
    return sent.ok;
  } catch (err) {
    console.error('[EmailOTP] Security alert email error:', (err as any)?.message || 'unknown');
    return false;
  }
}

export async function sendWelcomeEmail(params: {
  to: string;
  recipientName?: string;
  handle?: string;
}): Promise<boolean> {
  try {
    const cleanEmail = String(params.to || '').trim().toLowerCase();
    if (
      !cleanEmail ||
      !cleanEmail.includes('@') ||
      cleanEmail.endsWith('.local') ||
      cleanEmail.endsWith('@phone.lonkind.com') ||
      cleanEmail.endsWith('@example.com')
    ) {
      return false;
    }

    const rendered = renderWelcomeEmail({
      recipientName: params.recipientName,
      handle: params.handle,
    });

    const sent = await sendViaResend({
      to: cleanEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
    return sent.ok;
  } catch (err) {
    console.error('[WelcomeEmail] Delivery error:', (err as any)?.message || 'unknown');
    return false;
  }
}

export type IssueOtpResult =
  | {
      ok: true;
      requestId: string;
      expiresInSeconds: number;
      cooldownSeconds: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
      retryAfterSeconds?: number;
    };

/**
 * Issues a cryptographically random 6-digit OTP bound to `(uid, email, purpose, requestId)`,
 * atomically invalidates any previous code for that account + purpose, enforces 60s cooldown
 * & 6/hr send limits, and delivers via Resend.
 */
export async function issueEmailOtpChallenge(params: {
  uid: string;
  email: string;
  purpose: EmailOtpPurpose;
  recipientName?: string;
  pendingEmail?: string;
  ipAddress?: string;
}): Promise<IssueOtpResult> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const docId = buildChallengeDocId({
    uid: params.uid,
    email: normalizedEmail,
    purpose: params.purpose,
  });
  const docRef = adminDb.collection(OTP_COLLECTION).doc(docId);

  const nowMs = Date.now();
  const cutoffMs = nowMs - HOURLY_WINDOW_MS;
  const ttlMs = OTP_TTL_BY_PURPOSE_MS[params.purpose] || 10 * 60 * 1000;
  const expiresInMinutes = Math.max(1, Math.round(ttlMs / 60000));

  const code = generateSixDigitOtp();
  const salt = crypto.randomBytes(16).toString('hex');
  const requestId = crypto.randomUUID();
  const codeHmac = computeBoundOtpHmac({
    uid: params.uid,
    email: normalizedEmail,
    purpose: params.purpose,
    requestId,
    salt,
    code,
  });

  // 1. Atomically check cooldown & hourly send quota and reserve slot (invalidating prior code)
  const reserve = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const prev = snap.exists ? snap.data() || {} : {};
    const lastSentAtMs = Number(prev.lastSentAtMs || 0);

    if (lastSentAtMs > 0 && nowMs - lastSentAtMs < RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (nowMs - lastSentAtMs)) / 1000));
      return { allowed: false as const, reason: 'cooldown' as const, waitSec };
    }

    const recentSends = Array.isArray(prev.sendTimestamps)
      ? (prev.sendTimestamps as number[]).filter((t) => typeof t === 'number' && t > cutoffMs)
      : [];

    if (recentSends.length >= HOURLY_SEND_LIMIT) {
      const oldest = Math.min(...recentSends);
      const waitSec = Math.max(60, Math.ceil((oldest + HOURLY_WINDOW_MS - nowMs) / 1000));
      return { allowed: false as const, reason: 'hourly' as const, waitSec };
    }

    // Overwriting the deterministic challenge doc atomically invalidates any earlier code
    tx.set(docRef, {
      uid: params.uid,
      email: normalizedEmail,
      purpose: params.purpose,
      requestId,
      codeHmac,
      salt,
      status: 'active',
      attempts: 0,
      maxAttempts: MAX_VERIFY_ATTEMPTS,
      expiresAtMs: nowMs + ttlMs,
      lastSentAtMs: nowMs,
      sendTimestamps: [...recentSends, nowMs],
      pendingEmail: params.pendingEmail ? params.pendingEmail.trim().toLowerCase() : null,
      createdAt: FieldValue.serverTimestamp(),
    });

    return { allowed: true as const };
  });

  if (!reserve.allowed) {
    if (reserve.reason === 'cooldown') {
      return {
        ok: false,
        status: 429,
        error: `Please wait ${reserve.waitSec} seconds before requesting a new verification code.`,
        retryAfterSeconds: reserve.waitSec,
      };
    }
    const mins = Math.max(1, Math.ceil(reserve.waitSec / 60));
    return {
      ok: false,
      status: 429,
      error: `Too many verification code requests. Please try again in about ${mins} min.`,
      retryAfterSeconds: reserve.waitSec,
    };
  }

  // 2. Deliver branded email via Resend
  const rendered = renderOtpVerificationEmail({
    purpose: params.purpose,
    code,
    recipientName: params.recipientName,
    expiresInMinutes,
  });

  const delivery = await sendViaResend({
    to: normalizedEmail,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });

  if (!delivery.ok) {
    // Roll back active challenge & cooldown so the user can retry immediately
    await docRef
      .set(
        {
          status: 'delivery_failed',
          lastSentAtMs: 0,
        },
        { merge: true }
      )
      .catch(() => {});

    return {
      ok: false,
      status: 502,
      error: 'We could not deliver your verification code right now. Please try again in a moment.',
    };
  }

  return {
    ok: true,
    requestId,
    expiresInSeconds: Math.floor(ttlMs / 1000),
    cooldownSeconds: 60,
  };
}

export type VerifyOtpResult =
  | {
      ok: true;
      uid: string;
      email: string;
      purpose: EmailOtpPurpose;
      pendingEmail?: string | null;
      grantToken: string;
      grantExpiresInSeconds: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
      code: 'INVALID_FORMAT' | 'NO_ACTIVE_CODE' | 'EXPIRED' | 'MAX_ATTEMPTS' | 'INCORRECT';
      attemptsRemaining?: number;
    };

/**
 * Atomically verifies a 6-digit OTP inside a Firestore transaction to prevent replay
 * and concurrent race-condition abuse, then issues a short-lived single-use grant token.
 */
export async function verifyEmailOtpChallenge(params: {
  uid: string;
  email: string;
  purpose: EmailOtpPurpose;
  code: string;
  requestId?: string;
}): Promise<VerifyOtpResult> {
  const cleanCode = String(params.code || '').replace(/\D/g, '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FORMAT',
      error: 'Please enter the complete 6-digit verification code.',
    };
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const docId = buildChallengeDocId({
    uid: params.uid,
    email: normalizedEmail,
    purpose: params.purpose,
  });
  const docRef = adminDb.collection(OTP_COLLECTION).doc(docId);

  const rawGrantToken = crypto.randomBytes(32).toString('hex');
  const grantHash = computeGrantTokenHash(rawGrantToken);
  const grantRef = adminDb.collection(GRANT_COLLECTION).doc(grantHash);
  const nowMs = Date.now();

  const outcome = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) {
      return {
        ok: false as const,
        status: 400,
        code: 'NO_ACTIVE_CODE' as const,
        error: 'No active verification code was found. Please request a new 6-digit code.',
      };
    }

    const data = snap.data() || {};
    if (data.status === 'locked') {
      return {
        ok: false as const,
        status: 429,
        code: 'MAX_ATTEMPTS' as const,
        error: 'Too many incorrect attempts. Please request a new 6-digit verification code.',
      };
    }
    if (data.status !== 'active') {
      return {
        ok: false as const,
        status: 400,
        code: 'NO_ACTIVE_CODE' as const,
        error: 'This verification code has already been used or invalidated. Please request a new code.',
      };
    }

    const storedUid = String(data.uid || '');
    const storedEmail = String(data.email || '').toLowerCase();
    const storedPurpose = String(data.purpose || '') as EmailOtpPurpose;
    const storedRequestId = String(data.requestId || '');
    const storedHmac = String(data.codeHmac || '');
    const salt = String(data.salt || '');
    const expiresAtMs = Number(data.expiresAtMs || 0);
    const attempts = Number(data.attempts || 0);
    const maxAttempts = Number(data.maxAttempts || MAX_VERIFY_ATTEMPTS);

    // Enforce strict binding to uid, email, purpose, and optional requestId
    if (
      storedPurpose !== params.purpose ||
      storedEmail !== normalizedEmail ||
      (params.uid && storedUid !== params.uid) ||
      (params.requestId && storedRequestId && params.requestId.trim() !== storedRequestId)
    ) {
      return {
        ok: false as const,
        status: 400,
        code: 'NO_ACTIVE_CODE' as const,
        error: 'This verification code does not match the current request. Please request a fresh code.',
      };
    }

    if (nowMs > expiresAtMs) {
      tx.update(docRef, { status: 'expired', updatedAt: FieldValue.serverTimestamp() });
      return {
        ok: false as const,
        status: 400,
        code: 'EXPIRED' as const,
        error: 'This 6-digit code has expired. Please request a new verification code.',
      };
    }

    if (attempts >= maxAttempts) {
      tx.update(docRef, { status: 'locked', updatedAt: FieldValue.serverTimestamp() });
      return {
        ok: false as const,
        status: 429,
        code: 'MAX_ATTEMPTS' as const,
        error: 'Too many incorrect attempts. Please request a new 6-digit verification code.',
      };
    }

    const candidateHmac = computeBoundOtpHmac({
      uid: storedUid,
      email: storedEmail,
      purpose: storedPurpose,
      requestId: storedRequestId,
      salt,
      code: cleanCode,
    });

    if (!timingSafeHexEqual(candidateHmac, storedHmac)) {
      const nextAttempts = attempts + 1;
      const remaining = Math.max(0, maxAttempts - nextAttempts);
      if (nextAttempts >= maxAttempts) {
        tx.update(docRef, {
          attempts: nextAttempts,
          status: 'locked',
          updatedAt: FieldValue.serverTimestamp(),
        });
        return {
          ok: false as const,
          status: 429,
          code: 'MAX_ATTEMPTS' as const,
          error: 'Too many incorrect attempts. Please request a new 6-digit verification code.',
        };
      }

      tx.update(docRef, {
        attempts: nextAttempts,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        ok: false as const,
        status: 400,
        code: 'INCORRECT' as const,
        attemptsRemaining: remaining,
        error: `Incorrect 6-digit code. Please try again (${remaining} ${
          remaining === 1 ? 'attempt' : 'attempts'
        } left).`,
      };
    }

    // Valid code! Atomically mark challenge consumed AND mint single-use authorisation grant
    tx.update(docRef, {
      status: 'consumed',
      consumedAt: FieldValue.serverTimestamp(),
    });

    tx.set(grantRef, {
      uid: storedUid,
      email: storedEmail,
      purpose: storedPurpose,
      pendingEmail: data.pendingEmail || null,
      consumed: false,
      expiresAtMs: nowMs + GRANT_TTL_MS,
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      ok: true as const,
      uid: storedUid,
      email: storedEmail,
      purpose: storedPurpose,
      pendingEmail: (data.pendingEmail as string | null) || null,
      grantToken: rawGrantToken,
      grantExpiresInSeconds: Math.floor(GRANT_TTL_MS / 1000),
    };
  });

  return outcome;
}

export type ConsumeGrantResult =
  | {
      ok: true;
      uid: string;
      email: string;
      purpose: EmailOtpPurpose;
      pendingEmail?: string | null;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

/**
 * Atomically consumes a short-lived, single-use OTP authorisation grant so sensitive
 * operations (password reset, password change, email change, etc.) can NEVER be replayed
 * or bypassed from client-side state.
 */
export async function consumeOtpGrant(params: {
  grantToken: string;
  expectedPurpose: EmailOtpPurpose;
  expectedUid?: string;
}): Promise<ConsumeGrantResult> {
  const rawToken = String(params.grantToken || '').trim();
  if (!rawToken || rawToken.length < 32) {
    return {
      ok: false,
      status: 401,
      error: 'Verification authorisation is missing or invalid. Please verify a fresh 6-digit code.',
    };
  }

  const grantHash = computeGrantTokenHash(rawToken);
  const grantRef = adminDb.collection(GRANT_COLLECTION).doc(grantHash);
  const nowMs = Date.now();

  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(grantRef);
    if (!snap.exists) {
      return {
        ok: false as const,
        status: 401,
        error: 'Verification authorisation is invalid or has already been used. Please request a new code.',
      };
    }

    const data = snap.data() || {};
    if (data.consumed === true) {
      return {
        ok: false as const,
        status: 401,
        error: 'This verification authorisation has already been used. Please request a new code.',
      };
    }

    if (nowMs > Number(data.expiresAtMs || 0)) {
      tx.delete(grantRef);
      return {
        ok: false as const,
        status: 401,
        error: 'Your verification session has expired. Please verify a new 6-digit code.',
      };
    }

    if (data.purpose !== params.expectedPurpose) {
      return {
        ok: false as const,
        status: 403,
        error: 'Verification authorisation does not match this action.',
      };
    }

    if (params.expectedUid && data.uid !== params.expectedUid) {
      return {
        ok: false as const,
        status: 403,
        error: 'Verification authorisation does not belong to this account.',
      };
    }

    tx.delete(grantRef);
    return {
      ok: true as const,
      uid: String(data.uid || ''),
      email: String(data.email || ''),
      purpose: data.purpose as EmailOtpPurpose,
      pendingEmail: (data.pendingEmail as string | null) || null,
    };
  });
}
