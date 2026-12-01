/**
 * Lonkind Pro / Verified Membership Plans, Multi-Currency Pricing,
 * Tiered Lonki AI Daily Quotas, and Creator Payout Fee Tiers.
 * Zero React hooks — safe for both Server API Routes and Client Components.
 */

export type ProPlanId = 'pro_monthly' | 'pro_annual';

export interface ProPlan {
  id: ProPlanId;
  name: string;
  billingCycle: 'monthly' | 'annual';
  durationDays: number;
  coins: number;
  priceNgn: number;
  priceUsd: number;
  badge?: string;
  savingsLabel?: string;
}

export const PRO_PLANS: Record<ProPlanId, ProPlan> = {
  pro_monthly: {
    id: 'pro_monthly',
    name: 'Lonkind Pro Monthly',
    billingCycle: 'monthly',
    durationDays: 30,
    coins: 350,
    priceNgn: 3500,
    priceUsd: 4.99,
  },
  pro_annual: {
    id: 'pro_annual',
    name: 'Lonkind Pro Annual',
    billingCycle: 'annual',
    durationDays: 365,
    coins: 3500,
    priceNgn: 35000,
    priceUsd: 49.99,
    badge: 'Best Value',
    savingsLabel: 'Save 17% (2 months free)',
  },
};

export const PRO_PLAN_LIST: ProPlan[] = [PRO_PLANS.pro_monthly, PRO_PLANS.pro_annual];

export const PRO_CURRENCY_RATES_FROM_NGN: Record<string, { symbol: string; multFromNgn: number }> = {
  NGN: { symbol: '₦', multFromNgn: 1 },
  USD: { symbol: '$', multFromNgn: 0.00143 },
  GHS: { symbol: '₵', multFromNgn: 0.015 },
  KES: { symbol: 'KSh', multFromNgn: 0.15 },
  GBP: { symbol: '£', multFromNgn: 0.00115 },
  EUR: { symbol: '€', multFromNgn: 0.00132 },
  ZAR: { symbol: 'R', multFromNgn: 0.025 },
};

export function getProPlanPrice(plan: ProPlan, currency: string): number {
  const code = String(currency || 'NGN').toUpperCase();
  if (code === 'NGN') return plan.priceNgn;
  if (code === 'USD') return plan.priceUsd;
  const meta = PRO_CURRENCY_RATES_FROM_NGN[code];
  if (!meta) return plan.priceNgn;
  return Number((plan.priceNgn * meta.multFromNgn).toFixed(2));
}

export const FREE_DAILY_AI_LIMIT = 15;
export const PRO_DAILY_AI_LIMIT = 150;
export const STANDARD_PAYOUT_FEE_RATE = 0.25;
export const PRO_PAYOUT_FEE_RATE = 0.2;

export interface ProEntitlements {
  isPro: boolean;
  isSuperAdmin: boolean;
  tier: 'free' | 'pro' | 'super_admin';
  proPlan: ProPlanId | null;
  proExpiresAtMs: number | null;
  daysRemaining: number;
  dailyAiLimit: number;
  payoutFeeRate: number;
  creatorKeepRate: number;
  priorityPayoutQueue: boolean;
}

export function resolveTimestampMs(raw: any): number | null {
  if (!raw) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof raw.toMillis === 'function') return raw.toMillis();
  if (typeof raw.toDate === 'function') return raw.toDate().getTime();
  if (typeof raw._seconds === 'number') return raw._seconds * 1000;
  return null;
}

export function resolveProEntitlements(
  userData: Record<string, any> | null | undefined,
  nowMs: number = Date.now()
): ProEntitlements {
  const role = String(userData?.role || '').toLowerCase();
  const isSuperAdmin = role === 'super_admin' || role === 'admin';

  if (isSuperAdmin) {
    return {
      isPro: true,
      isSuperAdmin: true,
      tier: 'super_admin',
      proPlan: 'pro_annual',
      proExpiresAtMs: null,
      daysRemaining: 9999,
      dailyAiLimit: 10000,
      payoutFeeRate: PRO_PAYOUT_FEE_RATE,
      creatorKeepRate: Number((1 - PRO_PAYOUT_FEE_RATE).toFixed(2)),
      priorityPayoutQueue: true,
    };
  }

  const expiresAtMs = resolveTimestampMs(userData?.proExpiresAt);
  const activePro = Boolean(userData?.isPro === true && expiresAtMs !== null && expiresAtMs > nowMs);
  const daysRemaining =
    activePro && expiresAtMs ? Math.max(1, Math.ceil((expiresAtMs - nowMs) / (24 * 60 * 60 * 1000))) : 0;

  if (activePro) {
    const planRaw = String(userData?.proPlan || '');
    const proPlan: ProPlanId = planRaw === 'pro_annual' ? 'pro_annual' : 'pro_monthly';
    return {
      isPro: true,
      isSuperAdmin: false,
      tier: 'pro',
      proPlan,
      proExpiresAtMs: expiresAtMs,
      daysRemaining,
      dailyAiLimit: PRO_DAILY_AI_LIMIT,
      payoutFeeRate: PRO_PAYOUT_FEE_RATE,
      creatorKeepRate: Number((1 - PRO_PAYOUT_FEE_RATE).toFixed(2)),
      priorityPayoutQueue: true,
    };
  }

  return {
    isPro: false,
    isSuperAdmin: false,
    tier: 'free',
    proPlan: null,
    proExpiresAtMs: null,
    daysRemaining: 0,
    dailyAiLimit: FREE_DAILY_AI_LIMIT,
    payoutFeeRate: STANDARD_PAYOUT_FEE_RATE,
    creatorKeepRate: Number((1 - STANDARD_PAYOUT_FEE_RATE).toFixed(2)),
    priorityPayoutQueue: false,
  };
}

export function getProPayoutFeeRate(
  userData: Record<string, any> | null | undefined,
  nowMs: number = Date.now()
): number {
  return resolveProEntitlements(userData, nowMs).payoutFeeRate;
}

export function computeExtendedProExpiryMs(
  existingExpiresAtMs: number | null,
  durationDays: number,
  nowMs: number = Date.now()
): number {
  const baseMs = existingExpiresAtMs && existingExpiresAtMs > nowMs ? existingExpiresAtMs : nowMs;
  return baseMs + durationDays * 24 * 60 * 60 * 1000;
}

export function getUtcDayKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}
