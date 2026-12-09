import crypto from 'crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { writeSecurityAuditLog } from '@/lib/security-shield';
import {
  dispatchDirectWhatsAppOtp,
  dispatchInfobipSmsOtp,
  isDirectWhatsAppConfigured,
  isInfobipConfigured,
} from '@/lib/whatsapp-otp-gateway';

export type OtpProviderId = 'whatsapp' | 'firebase' | 'sendchamp' | 'backup_sms';
export type OtpProviderHealth = 'active' | 'low_credit_or_failed' | 'disabled';

export interface OtpProviderConfig {
  id: OtpProviderId;
  label: string;
  description: string;
  enabled: boolean;
  priority: number; // 1 = highest
  health: OtpProviderHealth;
  lastError?: string | null;
  lastFailedAt?: string | null;
}

export const DEFAULT_OTP_PROVIDERS: OtpProviderConfig[] = [
  {
    id: 'whatsapp',
    label: 'WhatsApp Business API (Primary OTP)',
    description: 'Primary — WHATSAPP_API_URL / WHATSAPP_API_KEY (Meta Cloud API or custom WhatsApp gateway)',
    enabled: true,
    priority: 1,
    health: 'active',
    lastError: null,
    lastFailedAt: null,
  },
  {
    id: 'firebase',
    label: 'Firebase Phone Auth',
    description: 'Secondary — Active immediately out of the box via Firebase Phone Auth',
    enabled: true,
    priority: 2,
    health: 'active',
    lastError: null,
    lastFailedAt: null,
  },
  {
    id: 'sendchamp',
    label: 'SendChamp SMS API',
    description: 'Tertiary — SENDCHAMP_API_KEY / SENDCHAMP_SENDER_ID',
    enabled: true,
    priority: 3,
    health: 'active',
    lastError: null,
    lastFailedAt: null,
  },
  {
    id: 'backup_sms',
    label: 'Backup SMS Gateway (Termii / Twilio)',
    description: 'Quaternary Failover — BACKUP_SMS_API_KEY / TERMII_API_KEY / TWILIO',
    enabled: true,
    priority: 4,
    health: 'active',
    lastError: null,
    lastFailedAt: null,
  },
];

const CONFIG_DOC_REF = () => adminDb.collection('platform_settings').doc('otp_failover_config');
const PHONE_AUTH_OTP_COLLECTION = 'security_phone_auth_otps';
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const AUTH_OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes for phone sign-in/sign-up
const AUTH_RESEND_COOLDOWN_MS = 55 * 1000; // 60s client cooldown with 5s grace
const AUTH_HOURLY_SEND_LIMIT = 6;
const AUTH_HOURLY_WINDOW_MS = 60 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function getPhoneOtpHmacKey(): Buffer {
  const secretMaterial = (
    process.env.OTP_HMAC_SECRET ||
    process.env.INTERNAL_SYSTEM_RESET_SECRET ||
    process.env.RESEND_API_KEY ||
    process.env.SENDCHAMP_API_KEY ||
    process.env.SENDCHAMP_PUBLIC_KEY ||
    ''
  ).trim();
  if (!secretMaterial) {
    throw new Error('Server phone OTP cryptographic key material is not configured.');
  }
  return crypto
    .createHmac('sha256', 'lonkind-security-phone-otp-key-v1')
    .update(secretMaterial, 'utf8')
    .digest();
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function normalizeToE164(rawPhone: string): string | null {
  const cleaned = String(rawPhone || '').trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;
  const withPlus = cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  if (!/^\+[1-9]\d{6,14}$/.test(withPlus)) return null;
  return withPlus;
}

export function computeBoundPhoneOtpHmac(params: {
  subject: string;
  phoneE164: string;
  salt: string;
  code: string;
}): string {
  const key = getPhoneOtpHmacKey();
  const payload = [
    'lonkind-phone-otp-v2',
    params.subject.trim(),
    params.phoneE164.trim(),
    params.salt.trim(),
    params.code.trim(),
  ].join('|');
  return crypto.createHmac('sha256', key).update(payload, 'utf8').digest('hex');
}

export function buildPhoneAuthDocId(phoneE164: string): string {
  return crypto
    .createHash('sha256')
    .update(`phone_auth|${phoneE164.trim()}`, 'utf8')
    .digest('hex');
}

export function hashOtpCode(uid: string, phoneE164: string, code: string, salt = ''): string {
  if (salt) {
    return computeBoundPhoneOtpHmac({ subject: uid, phoneE164, salt, code });
  }
  // Legacy fallback compatibility only if an old challenge doc lacked a salt
  return crypto
    .createHash('sha256')
    .update(`lonkind_phone_otp:${uid}:${phoneE164}:${code.trim()}`, 'utf8')
    .digest('hex');
}

export async function getOtpFailoverConfig(): Promise<OtpProviderConfig[]> {
  try {
    const snap = await CONFIG_DOC_REF().get();
    if (!snap.exists) return [...DEFAULT_OTP_PROVIDERS];
    const stored = snap.data()?.providers;
    if (!Array.isArray(stored) || stored.length === 0) {
      return [...DEFAULT_OTP_PROVIDERS];
    }
    const merged = DEFAULT_OTP_PROVIDERS.map((def) => {
      const found = stored.find((s: any) => s?.id === def.id);
      if (!found) return def;
      return {
        ...def,
        enabled: found.enabled !== false,
        priority: typeof found.priority === 'number' ? found.priority : def.priority,
        health:
          found.enabled === false
            ? ('disabled' as const)
            : found.health === 'low_credit_or_failed'
            ? ('low_credit_or_failed' as const)
            : ('active' as const),
        lastError: found.lastError || null,
        lastFailedAt: found.lastFailedAt || null,
      };
    });
    return merged.sort((a, b) => a.priority - b.priority);
  } catch {
    return [...DEFAULT_OTP_PROVIDERS];
  }
}

export async function saveOtpFailoverConfig(
  providers: OtpProviderConfig[],
  updatedByUid: string
): Promise<OtpProviderConfig[]> {
  const normalized = providers
    .map((p, idx) => ({
      ...p,
      priority: typeof p.priority === 'number' ? p.priority : idx + 1,
      health: !p.enabled
        ? ('disabled' as const)
        : p.health === 'low_credit_or_failed'
        ? ('low_credit_or_failed' as const)
        : ('active' as const),
    }))
    .sort((a, b) => a.priority - b.priority);

  await CONFIG_DOC_REF().set(
    {
      providers: normalized,
      updatedByUid,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return normalized;
}

async function markProviderFailedAndAlert(params: {
  providerId: OtpProviderId;
  errorMessage: string;
  uid: string;
  ipAddress: string;
  userAgent: string;
  nextProviderId?: OtpProviderId | null;
}) {
  try {
    const current = await getOtpFailoverConfig();
    const updated = current.map((p) =>
      p.id === params.providerId
        ? {
            ...p,
            health: p.enabled ? ('low_credit_or_failed' as const) : ('disabled' as const),
            lastError: params.errorMessage.slice(0, 240),
            lastFailedAt: new Date().toISOString(),
          }
        : p
    );
    await CONFIG_DOC_REF().set(
      { providers: updated, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  } catch {
    // Non-blocking health update
  }

  await writeSecurityAuditLog({
    action: 'sms_provider_failover',
    actorUid: params.uid,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    status: 'failed',
    details: {
      failedProvider: params.providerId,
      redirectedTo: params.nextProviderId || 'none',
      error: params.errorMessage.slice(0, 200),
    },
  });
}

async function dispatchViaSendChamp(
  phoneE164: string,
  otpCode: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = (process.env.SENDCHAMP_API_KEY || process.env.SENDCHAMP_PUBLIC_KEY || '').trim();
  const configuredSender = (process.env.SENDCHAMP_SENDER_ID || 'Lonkind').trim();
  if (!apiKey || apiKey.includes('xxxxxxx')) {
    return { ok: false, error: 'SendChamp API key is not configured.' };
  }

  const sendersToTry = Array.from(
    new Set(['Sendchamp', configuredSender, 'N-Alert', 'AFRICA'].filter(Boolean))
  );
  let lastError = 'SendChamp delivery failed.';

  for (const senderName of sendersToTry) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      const res = await fetch('https://api.sendchamp.com/api/v1/sms/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: [phoneE164.replace(/^\+/, '')],
          message: `Your Lonkind verification code is ${otpCode}. Valid for 10 minutes. Never share this code.`,
          sender_name: senderName,
          route: 'dnd',
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const data = await res.json().catch(() => null);
      if (
        res.ok &&
        (data?.status === 'success' || data?.code === 200 || String(data?.code) === '200')
      ) {
        return { ok: true };
      }
      lastError = String(data?.message || data?.error || `SendChamp HTTP ${res.status}`);
    } catch (err: any) {
      lastError = err?.message || 'SendChamp network timeout';
    }
  }

  return { ok: false, error: lastError };
}

async function dispatchViaSendChampWhatsApp(
  phoneE164: string,
  otpCode: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = (process.env.SENDCHAMP_API_KEY || process.env.SENDCHAMP_PUBLIC_KEY || '').trim();
  const configuredSender = (process.env.SENDCHAMP_SENDER_ID || 'Lonkind').trim();
  if (!apiKey || apiKey.includes('xxxxxxx')) {
    return { ok: false, error: 'SendChamp API key is not configured.' };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const res = await fetch('https://api.sendchamp.com/api/v1/whatsapp/message/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: phoneE164.replace(/^\+/, ''),
        message: `Your Lonkind verification code is ${otpCode}. Valid for 5 minutes. Never share this code.`,
        sender: configuredSender,
        type: 'text',
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    const data = await res.json().catch(() => null);
    if (res.ok && (data?.status === 'success' || data?.code === 200 || String(data?.code) === '200')) {
      return { ok: true };
    }
    return { ok: false, error: String(data?.message || data?.error || `WhatsApp HTTP ${res.status}`) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'WhatsApp network timeout' };
  }
}

async function dispatchViaBackupSms(
  phoneE164: string,
  otpCode: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const backupApiKey = (process.env.BACKUP_SMS_API_KEY || process.env.TERMII_API_KEY || '').trim();
  const configuredSender = (
    process.env.BACKUP_SMS_SENDER_ID ||
    process.env.TERMII_SENDER_ID ||
    'Lonkind'
  ).trim();
  const baseUrl = (process.env.TERMII_BASE_URL || 'https://v3.api.termii.com').replace(/\/$/, '');

  // Adapter A: Termii / generic backup SMS key with automatic sender fallback
  if (backupApiKey && !backupApiKey.includes('xxxxxxx')) {
    const attempts: Array<{ from: string; channel: 'dnd' | 'generic' }> = [
      { from: configuredSender, channel: 'generic' },
      { from: 'N-Alert', channel: 'dnd' },
      { from: 'talert', channel: 'generic' },
      { from: 'Termii', channel: 'generic' },
    ];
    let lastError = 'Backup SMS delivery failed.';

    for (const attempt of attempts) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        const res = await fetch(`${baseUrl}/api/sms/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: phoneE164.replace(/^\+/, ''),
            from: attempt.from,
            sms: `Your Lonkind verification code is ${otpCode}. Valid for 10 minutes.`,
            type: 'plain',
            channel: attempt.channel,
            api_key: backupApiKey,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        const data = await res.json().catch(() => null);
        if (res.ok && (data?.message_id || data?.code === 'ok')) {
          return { ok: true };
        }
        lastError = String(data?.message || `Backup SMS HTTP ${res.status}`);
        // Only retry alternate sender IDs when the error is sender-ID approval related
        if (!/sender|not registered|not approved|not found/i.test(lastError)) {
          break;
        }
      } catch (err: any) {
        lastError = err?.message || 'Backup SMS network timeout';
      }
    }
    return { ok: false, error: lastError };
  }

  // Adapter B: Twilio REST fallback if configured
  const twilioSid = process.env.TWILIO_ACCOUNT_SID || '';
  const twilioToken = process.env.TWILIO_AUTH_TOKEN || '';
  const twilioFrom = process.env.TWILIO_PHONE_NUMBER || '';
  if (twilioSid && twilioToken && twilioFrom) {
    try {
      const creds = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
      const form = new URLSearchParams({
        To: phoneE164,
        From: twilioFrom,
        Body: `Your Lonkind verification code is ${otpCode}. Valid for 10 minutes.`,
      });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${creds}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        }
      );
      if (res.ok) return { ok: true };
      const errData = await res.json().catch(() => null);
      return { ok: false, error: String(errData?.message || `Twilio HTTP ${res.status}`) };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Twilio network error' };
    }
  }

  return { ok: false, error: 'Backup SMS gateway credentials are not configured.' };
}

export type SendMandatoryOtpResult =
  | {
      success: true;
      mode: 'firebase_client' | 'server_sms';
      providerUsed: OtpProviderId;
      providerLabel: string;
      phoneE164: string;
      failoverTrace: string[];
      expiresAtIso: string;
    }
  | {
      success: false;
      status: number;
      error: string;
      failoverTrace: string[];
    };

/**
 * Unified 3-Provider Automatic SMS Failover Dispatcher (`sendMandatoryOtp`):
 *  - Enforces 1-phone-per-account uniqueness in `phone_registry/{e164Phone}`
 *  - Attempts Priority 1 -> Priority 2 -> Priority 3 automatically on failure/out-of-credit
 *  - Stores SHA-256 hashed 6-digit OTP (`expiresAt: 10 min`, `attempts: max 5`) in `otp_verifications/{uid}`
 */
export async function sendMandatoryOtp(params: {
  uid: string;
  rawPhone: string;
  skipProviders?: OtpProviderId[];
  failedClientProvider?: { id: OtpProviderId; error: string };
  ipAddress: string;
  userAgent: string;
}): Promise<SendMandatoryOtpResult> {
  const phoneE164 = normalizeToE164(params.rawPhone);
  if (!phoneE164) {
    return {
      success: false,
      status: 400,
      error: 'Please enter a valid international phone number (e.g., +14155552671 or +2348012345678).',
      failoverTrace: [],
    };
  }

  // Strict 1-phone-per-account uniqueness check
  const registrySnap = await adminDb.collection('phone_registry').doc(phoneE164).get();
  if (registrySnap.exists && registrySnap.data()?.uid && registrySnap.data()?.uid !== params.uid) {
    return {
      success: false,
      status: 409,
      error: 'This phone number is already registered to another Lonkind account.',
      failoverTrace: [],
    };
  }

  const failoverTrace: string[] = [];

  // Record client-side Firebase Phone Auth failure if the client is failing over
  if (params.failedClientProvider) {
    failoverTrace.push(`${params.failedClientProvider.id}: ${params.failedClientProvider.error}`);
    await markProviderFailedAndAlert({
      providerId: params.failedClientProvider.id,
      errorMessage: params.failedClientProvider.error,
      uid: params.uid,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      nextProviderId: 'sendchamp',
    });
  }

  const providers = await getOtpFailoverConfig();
  const skipSet = new Set<OtpProviderId>(params.skipProviders || []);
  const eligible = providers.filter((p) => p.enabled && !skipSet.has(p.id));

  if (eligible.length === 0) {
    return {
      success: false,
      status: 503,
      error: 'No SMS OTP providers are currently available. Please try again shortly.',
      failoverTrace,
    };
  }

  // Generate cryptographically secure 6-digit OTP & store salted keyed-HMAC copy in `otp_verifications/{uid}`
  const otpCode = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtpCode(params.uid, phoneE164, otpCode, salt);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  for (let i = 0; i < eligible.length; i++) {
    const provider = eligible[i];
    const nextProvider = eligible[i + 1] || null;

    if (provider.id === 'whatsapp' && !isDirectWhatsAppConfigured()) {
      // Skip cleanly until WHATSAPP_API_URL & WHATSAPP_API_KEY are configured
      continue;
    }

    if (provider.id === 'firebase') {
      // Hand off to client Firebase Phone Auth (client automatically retries with skipProviders=['firebase'] if Firebase fails)
      await adminDb.collection('otp_verifications').doc(params.uid).set({
        uid: params.uid,
        phoneE164,
        otpHash,
        salt,
        providerUsed: 'firebase',
        attempts: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAt: Timestamp.fromDate(expiresAt),
        createdAt: FieldValue.serverTimestamp(),
      });
      return {
        success: true,
        mode: 'firebase_client',
        providerUsed: 'firebase',
        providerLabel: provider.label,
        phoneE164,
        failoverTrace,
        expiresAtIso: expiresAt.toISOString(),
      };
    }

    const dispatchRes =
      provider.id === 'whatsapp'
        ? await dispatchDirectWhatsAppOtp({ phoneE164, otpCode, ttlMinutes: 10 }).then(async (wa) => {
            if (wa.ok || !isInfobipConfigured()) return wa;
            return dispatchInfobipSmsOtp({ phoneE164, otpCode, ttlMinutes: 10 });
          })
        : provider.id === 'sendchamp'
        ? await dispatchViaSendChamp(phoneE164, otpCode)
        : await dispatchViaBackupSms(phoneE164, otpCode);

    if (dispatchRes.ok) {
      await adminDb.collection('otp_verifications').doc(params.uid).set({
        uid: params.uid,
        phoneE164,
        otpHash,
        salt,
        providerUsed: provider.id,
        attempts: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAt: Timestamp.fromDate(expiresAt),
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        mode: 'server_sms',
        providerUsed: provider.id,
        providerLabel: provider.label,
        phoneE164,
        failoverTrace,
        expiresAtIso: expiresAt.toISOString(),
      };
    }

    // Automatic silent failover to the next provider + audit alert for `mow`
    failoverTrace.push(`${provider.id}: ${dispatchRes.error}`);
    await markProviderFailedAndAlert({
      providerId: provider.id,
      errorMessage: dispatchRes.error,
      uid: params.uid,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      nextProviderId: nextProvider?.id || null,
    });
  }

  return {
    success: false,
    status: 502,
    error:
      'We could not deliver the SMS code via our primary or backup gateways right now. Please check your phone number and try again.',
    failoverTrace,
  };
}

/**
 * Verifies a 6-digit OTP (or Firebase Phone Auth confirmation) and atomically registers
 * `phone_registry/{e164Phone}` so every verified phone number is strictly unique per account.
 */
export async function verifyMandatoryOtp(params: {
  uid: string;
  rawPhone: string;
  code?: string;
  verifiedByFirebaseAuth?: boolean;
}): Promise<{ ok: true; phoneE164: string; providerUsed: string } | { ok: false; status: number; error: string }> {
  const phoneE164 = normalizeToE164(params.rawPhone);
  if (!phoneE164) {
    return { ok: false, status: 400, error: 'Invalid phone number format.' };
  }

  const otpRef = adminDb.collection('otp_verifications').doc(params.uid);
  const regRef = adminDb.collection('phone_registry').doc(phoneE164);
  const userRef = adminDb.collection('users').doc(params.uid);

  let providerUsed = params.verifiedByFirebaseAuth ? 'firebase' : 'server_sms';

  try {
    // Return structured outcome instead of throwing so attempt increments & expiry deletions ALWAYS commit!
    const outcome = await adminDb.runTransaction(async (tx) => {
      const [regSnap, otpSnap] = await Promise.all([tx.get(regRef), tx.get(otpRef)]);

      if (regSnap.exists && regSnap.data()?.uid && regSnap.data()?.uid !== params.uid) {
        return {
          ok: false as const,
          status: 409,
          error: 'This phone number is already linked to another Lonkind account.',
        };
      }

      if (!params.verifiedByFirebaseAuth) {
        const cleanCode = String(params.code || '').replace(/\D/g, '').slice(0, 6);
        if (cleanCode.length !== 6) {
          return { ok: false as const, status: 400, error: 'Please enter the 6-digit verification code.' };
        }
        if (!otpSnap.exists) {
          return { ok: false as const, status: 400, error: 'No active code found. Please request a new SMS code.' };
        }
        const otpData = otpSnap.data()!;
        const expiresAtMs = otpData.expiresAt?.toMillis?.() || 0;
        if (Date.now() > expiresAtMs) {
          tx.delete(otpRef);
          return { ok: false as const, status: 400, error: 'Your code has expired. Tap Resend to get a fresh code.' };
        }
        const attempts = Number(otpData.attempts || 0);
        const maxAttempts = Number(otpData.maxAttempts || OTP_MAX_ATTEMPTS);
        if (attempts >= maxAttempts) {
          tx.delete(otpRef);
          return { ok: false as const, status: 429, error: 'Too many wrong attempts. Please request a new SMS code.' };
        }
        if (otpData.phoneE164 !== phoneE164) {
          return { ok: false as const, status: 400, error: 'Incorrect 6-digit code. Please check and try again.' };
        }

        const expectedHex = String(otpData.otpHash || '');
        const salt = String(otpData.salt || '');
        const providedHex = hashOtpCode(params.uid, phoneE164, cleanCode, salt);
        const matches = timingSafeHexEqual(expectedHex, providedHex);

        if (!matches) {
          const nextAttempts = attempts + 1;
          if (nextAttempts >= maxAttempts) {
            tx.delete(otpRef);
            return {
              ok: false as const,
              status: 429,
              error: 'Too many wrong attempts. Please request a new SMS code.',
            };
          }
          tx.update(otpRef, { attempts: nextAttempts });
          return {
            ok: false as const,
            status: 400,
            error: `Incorrect 6-digit code. ${maxAttempts - nextAttempts} attempt(s) remaining.`,
          };
        }
        providerUsed = String(otpData.providerUsed || 'sendchamp');
      }

      // Claim unique phone number in `phone_registry/{e164Phone}`
      tx.set(regRef, {
        uid: params.uid,
        phoneE164,
        providerUsed,
        verifiedAt: FieldValue.serverTimestamp(),
      });

      // Mark user's phone as verified
      tx.set(
        userRef,
        {
          phoneNumber: phoneE164,
          phoneVerified: true,
          phoneVerificationProvider: providerUsed,
          phoneVerifiedAt: FieldValue.serverTimestamp(),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      if (otpSnap.exists) {
        tx.delete(otpRef);
      }

      return { ok: true as const, phoneE164, providerUsed };
    });

    return outcome;
  } catch (err: any) {
    console.error('[verifyMandatoryOtp] Error:', err);
    return { ok: false, status: 500, error: 'Unable to verify phone code right now.' };
  }
}

export type SendPhoneAuthOtpResult =
  | {
      ok: true;
      phoneE164: string;
      channelUsed: 'sms' | 'whatsapp';
      providerUsed: 'whatsapp' | 'sendchamp' | 'backup_sms';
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
 * Unified, HMAC-hashed, atomic multi-provider failover OTP sender for Phone Sign In & Sign Up.
 * Never stores plaintext SMS codes in Firestore.
 * Failover chain:
 *  - WhatsApp requested: SendChamp WhatsApp -> SendChamp SMS -> Backup SMS (Termii / Twilio)
 *  - SMS requested:      SendChamp SMS -> Backup SMS (Termii / Twilio)
 */
export async function sendPhoneAuthOtp(params: {
  rawPhone: string;
  channel?: 'sms' | 'whatsapp';
  ipAddress: string;
  userAgent: string;
}): Promise<SendPhoneAuthOtpResult> {
  const phoneE164 = normalizeToE164(params.rawPhone);
  if (!phoneE164) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter a valid mobile phone number with your country code.',
    };
  }

  const docId = buildPhoneAuthDocId(phoneE164);
  const docRef = adminDb.collection(PHONE_AUTH_OTP_COLLECTION).doc(docId);
  const nowMs = Date.now();
  const cutoffMs = nowMs - AUTH_HOURLY_WINDOW_MS;

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const codeHmac = computeBoundPhoneOtpHmac({
    subject: 'phone_auth',
    phoneE164,
    salt,
    code: otpCode,
  });

  // 1. Atomically reserve challenge slot (enforces 60s cooldown & 6/hr cap; invalidates prior code)
  const reserve = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const prev = snap.exists ? snap.data() || {} : {};
    const lastSentAtMs = Number(prev.lastSentAtMs || 0);

    if (lastSentAtMs > 0 && nowMs - lastSentAtMs < AUTH_RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((AUTH_RESEND_COOLDOWN_MS - (nowMs - lastSentAtMs)) / 1000));
      return { allowed: false as const, reason: 'cooldown' as const, waitSec };
    }

    const recentSends = Array.isArray(prev.sendTimestamps)
      ? (prev.sendTimestamps as number[]).filter((t) => typeof t === 'number' && t > cutoffMs)
      : [];

    if (recentSends.length >= AUTH_HOURLY_SEND_LIMIT) {
      const oldest = Math.min(...recentSends);
      const waitSec = Math.max(60, Math.ceil((oldest + AUTH_HOURLY_WINDOW_MS - nowMs) / 1000));
      return { allowed: false as const, reason: 'hourly' as const, waitSec };
    }

    tx.set(docRef, {
      phoneE164,
      codeHmac,
      salt,
      status: 'active',
      attempts: 0,
      maxAttempts: OTP_MAX_ATTEMPTS,
      expiresAtMs: nowMs + AUTH_OTP_TTL_MS,
      lastSentAtMs: nowMs,
      sendTimestamps: [...recentSends, nowMs],
      createdAt: FieldValue.serverTimestamp(),
    });

    return { allowed: true as const };
  });

  if (!reserve.allowed) {
    if (reserve.reason === 'cooldown') {
      return {
        ok: false,
        status: 429,
        error: `Please wait ${reserve.waitSec} seconds before requesting another verification code.`,
        retryAfterSeconds: reserve.waitSec,
      };
    }
    const mins = Math.max(1, Math.ceil(reserve.waitSec / 60));
    return {
      ok: false,
      status: 429,
      error: `Too many verification code requests for this number. Please try again in about ${mins} min.`,
      retryAfterSeconds: reserve.waitSec,
    };
  }

  // 2. Dispatch with automatic multi-provider failover
  const providers = await getOtpFailoverConfig();
  const whatsappProvider = providers.find((p) => p.id === 'whatsapp');
  const serverProviders = providers.filter(
    (p) => p.enabled && (p.id === 'sendchamp' || p.id === 'backup_sms')
  );
  const orderedIds: Array<'sendchamp' | 'backup_sms'> =
    serverProviders.length > 0
      ? (serverProviders.map((p) => p.id) as Array<'sendchamp' | 'backup_sms'>)
      : ['sendchamp', 'backup_sms'];

  // Primary Direct WhatsApp Gateway (used as primary SMS/OTP delivery whenever configured & enabled)
  if ((whatsappProvider ? whatsappProvider.enabled : true) && isDirectWhatsAppConfigured()) {
    const directWaRes = await dispatchDirectWhatsAppOtp({
      phoneE164,
      otpCode,
      ttlMinutes: 5,
    });
    if (directWaRes.ok) {
      await docRef
        .set({ providerUsed: 'whatsapp', channelUsed: 'whatsapp' }, { merge: true })
        .catch(() => {});
      return {
        ok: true,
        phoneE164,
        channelUsed: 'whatsapp',
        providerUsed: 'whatsapp',
        expiresInSeconds: Math.floor(AUTH_OTP_TTL_MS / 1000),
        cooldownSeconds: 60,
      };
    }

    // Immediate Infobip SMS failover using the same Infobip balance if WhatsApp cannot reach recipient
    if (isInfobipConfigured()) {
      const infobipSmsRes = await dispatchInfobipSmsOtp({
        phoneE164,
        otpCode,
        ttlMinutes: 5,
      });
      if (infobipSmsRes.ok) {
        await docRef
          .set({ providerUsed: 'whatsapp', channelUsed: 'sms' }, { merge: true })
          .catch(() => {});
        return {
          ok: true,
          phoneE164,
          channelUsed: 'sms',
          providerUsed: 'whatsapp',
          expiresInSeconds: Math.floor(AUTH_OTP_TTL_MS / 1000),
          cooldownSeconds: 60,
        };
      }
    }

    await markProviderFailedAndAlert({
      providerId: 'whatsapp',
      errorMessage: directWaRes.error,
      uid: 'phone_auth_anonymous',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      nextProviderId: orderedIds[0] || null,
    });
  }

  // If WhatsApp was explicitly requested and SendChamp is enabled, try SendChamp WhatsApp then SMS failover
  if (params.channel === 'whatsapp' && orderedIds.includes('sendchamp')) {
    const waRes = await dispatchViaSendChampWhatsApp(phoneE164, otpCode);
    if (waRes.ok) {
      await docRef.set({ providerUsed: 'sendchamp', channelUsed: 'whatsapp' }, { merge: true }).catch(() => {});
      return {
        ok: true,
        phoneE164,
        channelUsed: 'whatsapp',
        providerUsed: 'sendchamp',
        expiresInSeconds: Math.floor(AUTH_OTP_TTL_MS / 1000),
        cooldownSeconds: 60,
      };
    }
    // Silent failover from WhatsApp -> SMS chain below
  }

  for (let i = 0; i < orderedIds.length; i++) {
    const providerId = orderedIds[i];
    const nextProvider = orderedIds[i + 1] || null;
    const res =
      providerId === 'sendchamp'
        ? await dispatchViaSendChamp(phoneE164, otpCode)
        : await dispatchViaBackupSms(phoneE164, otpCode);

    if (res.ok) {
      await docRef.set({ providerUsed: providerId, channelUsed: 'sms' }, { merge: true }).catch(() => {});
      return {
        ok: true,
        phoneE164,
        channelUsed: 'sms',
        providerUsed: providerId,
        expiresInSeconds: Math.floor(AUTH_OTP_TTL_MS / 1000),
        cooldownSeconds: 60,
      };
    }

    await markProviderFailedAndAlert({
      providerId,
      errorMessage: res.error,
      uid: 'phone_auth_anonymous',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      nextProviderId: nextProvider,
    });
  }

  // 3. Total delivery failure -> roll back cooldown & invalidate undelivered challenge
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
    error: 'We could not deliver your SMS verification code right now. Please check your phone number and try again.',
  };
}

export type VerifyPhoneAuthOtpResult =
  | {
      ok: true;
      phoneE164: string;
      providerUsed: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      code: 'INVALID_FORMAT' | 'NO_ACTIVE_CODE' | 'EXPIRED' | 'MAX_ATTEMPTS' | 'INCORRECT';
      attemptsRemaining?: number;
    };

/**
 * Atomically verifies a Phone Sign In / Sign Up 6-digit OTP inside a Firestore transaction.
 * Guarantees single-use consumption (no replay / no concurrent race abuse), 5-attempt lockout,
 * expiry enforcement, and timing-safe keyed HMAC verification.
 */
export async function verifyPhoneAuthOtp(params: {
  rawPhone: string;
  code: string;
}): Promise<VerifyPhoneAuthOtpResult> {
  const phoneE164 = normalizeToE164(params.rawPhone);
  if (!phoneE164) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FORMAT',
      error: 'Please enter a valid mobile phone number.',
    };
  }

  const cleanCode = String(params.code || '').replace(/\D/g, '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FORMAT',
      error: 'Please enter the complete 6-digit verification code.',
    };
  }

  const docId = buildPhoneAuthDocId(phoneE164);
  const docRef = adminDb.collection(PHONE_AUTH_OTP_COLLECTION).doc(docId);
  const nowMs = Date.now();

  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) {
      return {
        ok: false as const,
        status: 400,
        code: 'NO_ACTIVE_CODE' as const,
        error: 'No active verification code was found for this phone number. Please request a new code.',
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

    const expiresAtMs = Number(data.expiresAtMs || 0);
    if (nowMs > expiresAtMs) {
      tx.update(docRef, { status: 'expired', updatedAt: FieldValue.serverTimestamp() });
      return {
        ok: false as const,
        status: 400,
        code: 'EXPIRED' as const,
        error: 'This 6-digit code has expired. Please request a new verification code.',
      };
    }

    const attempts = Number(data.attempts || 0);
    const maxAttempts = Number(data.maxAttempts || OTP_MAX_ATTEMPTS);
    if (attempts >= maxAttempts) {
      tx.update(docRef, { status: 'locked', updatedAt: FieldValue.serverTimestamp() });
      return {
        ok: false as const,
        status: 429,
        code: 'MAX_ATTEMPTS' as const,
        error: 'Too many incorrect attempts. Please request a new 6-digit verification code.',
      };
    }

    const storedHmac = String(data.codeHmac || '');
    const salt = String(data.salt || '');
    const candidateHmac = computeBoundPhoneOtpHmac({
      subject: 'phone_auth',
      phoneE164,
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
        error: `Incorrect 6-digit code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      };
    }

    // Valid! Atomically consume so it can NEVER be replayed
    tx.update(docRef, {
      status: 'used',
      usedAt: FieldValue.serverTimestamp(),
    });

    return {
      ok: true as const,
      phoneE164,
      providerUsed: String(data.providerUsed || 'sendchamp'),
    };
  });
}
