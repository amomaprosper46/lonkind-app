import crypto from 'crypto';
import { parseDeviceBrandFromUa } from '@/lib/device-identity';

export const DEVICE_APPROVAL_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const DEVICE_APPROVAL_MAX_CODE_ATTEMPTS = 5;

function getDeviceApprovalSecret(): string {
  return (
    process.env.DEVICE_APPROVAL_HMAC_SECRET ||
    process.env.CRON_SECRET ||
    process.env.PAYSTACK_SECRET_KEY ||
    process.env.FLW_SECRET_KEY ||
    'lonkind-device-approval-hmac-key'
  );
}

export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateTwoDigitMatchNumber(): string {
  return String(crypto.randomInt(10, 100));
}

export function generatePollSecret(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function hashPollSecret(pollSecret: string): string {
  return crypto.createHash('sha256').update(String(pollSecret || '')).digest('hex');
}

export function hashApprovalCode(params: {
  requestId: string;
  uid: string;
  salt: string;
  code: string;
}): string {
  const payload = `${params.requestId}|${params.uid}|${params.salt}|${params.code}`;
  return crypto
    .createHmac('sha256', getDeviceApprovalSecret())
    .update(payload)
    .digest('hex');
}

export function safeHashEqual(expectedHex: string, candidateHex: string): boolean {
  if (!expectedHex || !candidateHex) return false;
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(candidateHex, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createDeviceApprovalChallenge(requestId: string, uid: string) {
  const code = generateSixDigitCode();
  const matchNumber = generateTwoDigitMatchNumber();
  const pollSecret = generatePollSecret();
  const salt = crypto.randomBytes(16).toString('hex');
  const nowMs = Date.now();

  return {
    code,
    matchNumber,
    pollSecret,
    pollSecretHash: hashPollSecret(pollSecret),
    codeSalt: salt,
    codeHash: hashApprovalCode({ requestId, uid, salt, code }),
    createdAtMs: nowMs,
    expiresAtMs: nowMs + DEVICE_APPROVAL_TTL_MS,
  };
}

export interface TrustedDeviceRecord {
  deviceId: string;
  deviceName: string;
  fcmToken?: string | null;
  lastActiveAtMs: number;
  platform?: string;
}

/**
 * Automatically chooses the best signed-in trusted phone/device to receive a login
 * approval code & push alert when a user signs in on a new device.
 * Prefers other devices (excluding `callerDeviceId`) with active push tokens and
 * the most recent activity timestamp.
 */
export function selectTargetTrustedDevice(
  devices: TrustedDeviceRecord[],
  callerDeviceId?: string | null
): { target: TrustedDeviceRecord | null; otherDevicesCount: number } {
  if (!Array.isArray(devices) || devices.length === 0) {
    return { target: null, otherDevicesCount: 0 };
  }

  const cleanCallerId = String(callerDeviceId || '').trim();
  const candidates = devices.filter((d) => {
    if (!d || !d.deviceId) return false;
    if (cleanCallerId && d.deviceId === cleanCallerId) return false;
    return true;
  });

  if (candidates.length === 0) {
    return { target: null, otherDevicesCount: 0 };
  }

  const sorted = [...candidates].sort((a, b) => {
    const aHasPush = a.fcmToken && String(a.fcmToken).trim().length > 10 ? 1 : 0;
    const bHasPush = b.fcmToken && String(b.fcmToken).trim().length > 10 ? 1 : 0;
    if (aHasPush !== bHasPush) return bHasPush - aHasPush;
    return Number(b.lastActiveAtMs || 0) - Number(a.lastActiveAtMs || 0);
  });

  return {
    target: sorted[0] || null,
    otherDevicesCount: sorted.length,
  };
}

export function summarizeUserAgent(uaRaw: string | null | undefined, modelHint?: string | null): string {
  const ua = String(uaRaw || '');
  const brand = parseDeviceBrandFromUa(ua, modelHint);
  if (!ua) return brand;

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return `${brand} (${browser})`;
}
