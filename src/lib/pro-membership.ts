/**
 * Lonkind Pro / Verified Creator Membership Plans, Global Multi-Currency Pricing,
 * Tiered Lonki AI Daily Quotas, and Creator Payout Fee Tiers.
 *
 * Strictly real-money (fiat) via Flutterwave — Virtual Coins are reserved strictly for gifting.
 * Zero React hooks — safe for Server API Routes, Client Components, and unit tests.
 */

export type ProPlanId = 'pro_weekly' | 'pro_monthly' | 'pro_elite' | 'pro_annual';

export interface ProPlan {
  id: ProPlanId;
  name: string;
  shortName: string;
  billingCycle: 'weekly' | 'monthly' | 'quarterly' | 'annual';
  billingLabel: string;
  durationDays: number;
  priceUsd: number;
  priceNgn: number;
  dailyAiLimit: number;
  badge?: string;
  tagline: string;
  highlights: string[];
}

export const PRO_PLANS: Record<ProPlanId, ProPlan> = {
  pro_weekly: {
    id: 'pro_weekly',
    name: 'Pro Weekly',
    shortName: 'Weekly',
    billingCycle: 'weekly',
    billingLabel: '7 days',
    durationDays: 7,
    priceUsd: 24.99,
    priceNgn: 37500,
    dailyAiLimit: 150,
    tagline: 'Flexible 7-day Pro access for launch weeks & campaigns',
    highlights: [
      '20% creator payout fee (keep 80%)',
      '150 daily Lonki AI messages',
      'Official Pro Creator badge',
    ],
  },
  pro_monthly: {
    id: 'pro_monthly',
    name: 'Pro Monthly',
    shortName: 'Monthly',
    billingCycle: 'monthly',
    billingLabel: '30 days',
    durationDays: 30,
    priceUsd: 79.99,
    priceNgn: 120000,
    dailyAiLimit: 200,
    badge: 'Popular',
    tagline: 'Consistent monthly earnings boost & priority review',
    highlights: [
      '20% creator payout fee (keep 80%)',
      '200 daily Lonki AI messages',
      'Priority payout & ad review queue',
    ],
  },
  pro_elite: {
    id: 'pro_elite',
    name: 'Pro Studio',
    shortName: 'Studio (90d)',
    billingCycle: 'quarterly',
    billingLabel: '90 days',
    durationDays: 90,
    priceUsd: 350,
    priceNgn: 525000,
    dailyAiLimit: 350,
    badge: 'Top Tier',
    tagline: 'High-volume studio & business creator suite',
    highlights: [
      '20% creator payout fee (keep 80%)',
      '350 daily Lonki AI messages',
      'VIP priority payouts, ad review & support',
    ],
  },
  pro_annual: {
    id: 'pro_annual',
    name: 'Pro Annual',
    shortName: 'Yearly',
    billingCycle: 'annual',
    billingLabel: '365 days',
    durationDays: 365,
    priceUsd: 828,
    priceNgn: 1242000,
    dailyAiLimit: 500,
    badge: 'Best Value',
    tagline: 'Full-year executive access — save 14% vs monthly',
    highlights: [
      '20% creator payout fee (keep 80%) all year',
      '500 daily Lonki AI messages',
      'Executive Pro badge & dedicated priority queue',
    ],
  },
};

export const PRO_PLAN_LIST: ProPlan[] = [
  PRO_PLANS.pro_weekly,
  PRO_PLANS.pro_monthly,
  PRO_PLANS.pro_elite,
  PRO_PLANS.pro_annual,
];

export const PRO_CURRENCY_RATES_FROM_USD: Record<
  string,
  { symbol: string; multFromUsd: number; decimals: number }
> = {
  USD: { symbol: '$', multFromUsd: 1, decimals: 2 },
  NGN: { symbol: '₦', multFromUsd: 1500, decimals: 0 },
  GBP: { symbol: '£', multFromUsd: 0.79, decimals: 2 },
  EUR: { symbol: '€', multFromUsd: 0.92, decimals: 2 },
  GHS: { symbol: '₵', multFromUsd: 15.5, decimals: 2 },
  KES: { symbol: 'KSh ', multFromUsd: 129, decimals: 0 },
  ZAR: { symbol: 'R ', multFromUsd: 18.5, decimals: 2 },
};

export function getProPlanPrice(plan: ProPlan, currency: string): number {
  const code = String(currency || 'USD').toUpperCase();
  if (code === 'USD') return plan.priceUsd;
  if (code === 'NGN') return plan.priceNgn;
  const meta = PRO_CURRENCY_RATES_FROM_USD[code];
  if (!meta) return plan.priceUsd;
  const raw = plan.priceUsd * meta.multFromUsd;
  return meta.decimals === 0 ? Math.round(raw) : Number(raw.toFixed(meta.decimals));
}

export function formatProCurrencyAmount(amount: number, currency: string): string {
  const code = String(currency || 'USD').toUpperCase();
  const meta = PRO_CURRENCY_RATES_FROM_USD[code] || PRO_CURRENCY_RATES_FROM_USD.USD;
  const formatted = amount.toLocaleString(undefined, {
    minimumFractionDigits: meta.decimals === 0 || Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: meta.decimals,
  });
  return `${meta.symbol}${formatted}`;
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
    const planRaw = String(userData?.proPlan || '') as ProPlanId;
    const matchedPlan = PRO_PLANS[planRaw] || PRO_PLANS.pro_monthly;
    return {
      isPro: true,
      isSuperAdmin: false,
      tier: 'pro',
      proPlan: matchedPlan.id,
      proExpiresAtMs: expiresAtMs,
      daysRemaining,
      dailyAiLimit: matchedPlan.dailyAiLimit,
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
