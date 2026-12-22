import { buildCanonicalShareUrl } from '@/lib/share-url';

export interface AmbassadorTier {
  id: 'connector' | 'squad_leader' | 'ambassador' | 'top_promoter';
  label: string;
  requiredInvites: number;
  xpBonus: number;
}

export const AMBASSADOR_TIERS: AmbassadorTier[] = [
  { id: 'connector', label: 'Community Connector', requiredInvites: 1, xpBonus: 150 },
  { id: 'squad_leader', label: 'Squad Leader', requiredInvites: 3, xpBonus: 300 },
  { id: 'ambassador', label: 'Lonkind Ambassador', requiredInvites: 5, xpBonus: 600 },
  { id: 'top_promoter', label: 'Top Promoter', requiredInvites: 10, xpBonus: 1200 },
];

export const REFERRER_XP_PER_INVITE = 150;
export const INVITEE_WELCOME_XP = 100;

export function normalizeReferralHandle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 32);
}

export function buildReferralInviteUrl(handle: string, currentOrigin?: string): string {
  const cleanHandle = normalizeReferralHandle(handle);
  if (!cleanHandle) {
    return buildCanonicalShareUrl('/signup', currentOrigin);
  }
  return buildCanonicalShareUrl(`/signup?ref=${encodeURIComponent(cleanHandle)}`, currentOrigin);
}

export function buildWhatsAppReferralShareUrl(
  handle: string,
  displayName?: string,
  currentOrigin?: string
): string {
  const inviteUrl = buildReferralInviteUrl(handle, currentOrigin);
  const namePart = displayName ? `${displayName} invited you to` : 'Join me on';
  const text = `${namePart} Lonkind — watch live streams, vote on polls, share posts & hang out with friends! Join free here: ${inviteUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function getUnlockedAmbassadorTiers(verifiedReferralCount: number): AmbassadorTier[] {
  const count = Math.max(0, Math.floor(Number(verifiedReferralCount) || 0));
  return AMBASSADOR_TIERS.filter((tier) => count >= tier.requiredInvites);
}

export function getNextAmbassadorTier(verifiedReferralCount: number): AmbassadorTier | null {
  const count = Math.max(0, Math.floor(Number(verifiedReferralCount) || 0));
  return AMBASSADOR_TIERS.find((tier) => count < tier.requiredInvites) || null;
}

export function validateReferralEligibility(params: {
  callerUid: string;
  callerEmailVerified: boolean;
  callerPhoneVerified?: boolean;
  callerCanonicalEmail?: string;
  referrerCanonicalEmail?: string;
  callerCanonicalPhone?: string;
  referrerCanonicalPhone?: string;
  referrerUid: string;
  alreadyReferred: boolean;
}): { ok: true } | { ok: false; reason: string; status: number } {
  if (!params.callerUid) {
    return { ok: false, reason: 'Authentication required.', status: 401 };
  }
  if (!params.callerEmailVerified && !params.callerPhoneVerified) {
    return {
      ok: false,
      reason: 'Please verify your email or phone number first before claiming an invite reward.',
      status: 403,
    };
  }
  if (!params.referrerUid) {
    return { ok: false, reason: 'Inviter account not found.', status: 404 };
  }
  if (params.callerUid === params.referrerUid) {
    return { ok: false, reason: 'You cannot refer your own account.', status: 400 };
  }
  if (
    params.callerCanonicalEmail &&
    params.referrerCanonicalEmail &&
    params.callerCanonicalEmail === params.referrerCanonicalEmail
  ) {
    return { ok: false, reason: 'Duplicate account referrals are not permitted.', status: 400 };
  }
  if (
    params.callerCanonicalPhone &&
    params.referrerCanonicalPhone &&
    params.callerCanonicalPhone === params.referrerCanonicalPhone
  ) {
    return { ok: false, reason: 'Duplicate account referrals are not permitted.', status: 400 };
  }
  if (params.alreadyReferred) {
    return { ok: false, reason: 'Invite reward already claimed on this account.', status: 409 };
  }
  return { ok: true };
}
