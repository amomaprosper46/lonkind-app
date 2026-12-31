/**
 * Shared Ads & Promote schema, promotion packages, and validation helpers.
 * Zero React hooks — safe to import in both Server API Routes and Client Components.
 */

export type PromoPackageId = 'starter' | 'growth' | 'spotlight';

export interface PromoPackage {
  id: PromoPackageId;
  name: string;
  coins: number;
  priceNgn: number;
  priceUsd: number;
  durationHours: number;
  durationLabel: string;
  targetImpressions: number;
  tagline: string;
  badge?: string;
}

export const PROMO_PACKAGES: Record<PromoPackageId, PromoPackage> = {
  starter: {
    id: 'starter',
    name: 'Starter Boost',
    coins: 100,
    priceNgn: 1000,
    priceUsd: 1.5,
    durationHours: 24,
    durationLabel: '24 Hours',
    targetImpressions: 1000,
    tagline: 'Interest-based photo & video reach for genuine views, likes & clicks',
  },
  growth: {
    id: 'growth',
    name: 'Growth Reach',
    coins: 300,
    priceNgn: 3000,
    priceUsd: 4.0,
    durationHours: 72,
    durationLabel: '3 Days',
    targetImpressions: 4000,
    tagline: 'Balanced Feed discovery for photo & video posts — genuine views & clicks',
    badge: 'Most Popular',
  },
  spotlight: {
    id: 'spotlight',
    name: 'Spotlight Pro',
    coins: 750,
    priceNgn: 7500,
    priceUsd: 9.5,
    durationHours: 168,
    durationLabel: '7 Days',
    targetImpressions: 12000,
    tagline: 'Maximum Feed discovery for photo & video ads — never paid followers',
    badge: 'Best Value',
  },
};

export const AD_INTEREST_CATEGORIES = [
  'Music',
  'Gaming',
  'Comedy',
  'Lifestyle',
  'Tech',
  'Business',
  'Education',
] as const;

export type AdInterestCategory = (typeof AD_INTEREST_CATEGORIES)[number];

const AD_INTEREST_LOOKUP = new Map<string, AdInterestCategory>(
  AD_INTEREST_CATEGORIES.map((cat) => [cat.toLowerCase(), cat])
);

export function sanitizeAdInterestCategories(raw: unknown): AdInterestCategory[] {
  if (!Array.isArray(raw)) return [];
  const out: AdInterestCategory[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const match = AD_INTEREST_LOOKUP.get(item.trim().toLowerCase());
    if (match && !out.includes(match)) {
      out.push(match);
    }
    if (out.length >= 5) break;
  }
  return out;
}

export const AD_CURRENCY_RATES_FROM_USD: Record<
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

export const AD_CREDIT_TOPUP_PACKS_USD = [5, 15, 50, 150, 350] as const;
export const MIN_AD_CREDIT_TOPUP_USD = 5;
export const MAX_AD_CREDIT_TOPUP_USD = 5000;

/**
 * Custom Slider-Based Ads Credit Pricing Engine:
 * - Creators drag a budget slider up to their available Ads Credit balance (no forced presets).
 * - Fixed transparent rate: 600 estimated views per $1.00 USD spent.
 * - Auto-calculated duration: 1 day per $2.00 USD spent (min 1 day, max 14 days).
 */
export const AD_VIEWS_PER_USD = 600;
export const MIN_CUSTOM_AD_BUDGET_USD = 1;
export const MAX_CUSTOM_AD_BUDGET_USD = 5000;
export const MAX_CUSTOM_AD_DURATION_DAYS = 14;

export interface CustomAdPlan {
  budgetUsd: number;
  targetImpressions: number;
  durationDays: number;
  durationHours: number;
  durationLabel: string;
  budgetTier: string;
  packageId: string;
}

export function calculateCustomAdPlan(rawBudgetUsd: number): CustomAdPlan {
  const safeNum = Number.isFinite(rawBudgetUsd) ? rawBudgetUsd : MIN_CUSTOM_AD_BUDGET_USD;
  const clamped = Math.min(
    MAX_CUSTOM_AD_BUDGET_USD,
    Math.max(MIN_CUSTOM_AD_BUDGET_USD, Math.round(safeNum * 100) / 100)
  );
  const targetImpressions = Math.max(AD_VIEWS_PER_USD, Math.round(clamped * AD_VIEWS_PER_USD));
  const durationDays = Math.min(
    MAX_CUSTOM_AD_DURATION_DAYS,
    Math.max(1, Math.ceil(clamped / 2))
  );
  const durationHours = durationDays * 24;
  const durationLabel = durationDays === 1 ? '24 Hours' : `${durationDays} Days`;
  return {
    budgetUsd: clamped,
    targetImpressions,
    durationDays,
    durationHours,
    durationLabel,
    budgetTier: `Custom ($${clamped.toFixed(2)})`,
    packageId: 'custom_slider',
  };
}

export function convertUsdToAdCurrency(usdAmount: number, currency: string): number {
  const code = String(currency || 'USD').toUpperCase();
  const meta = AD_CURRENCY_RATES_FROM_USD[code] || AD_CURRENCY_RATES_FROM_USD.USD;
  const raw = Number(usdAmount || 0) * meta.multFromUsd;
  return meta.decimals === 0 ? Math.round(raw) : Number(raw.toFixed(meta.decimals));
}

export function formatAdCurrency(amount: number, currency: string): string {
  const code = String(currency || 'USD').toUpperCase();
  const meta = AD_CURRENCY_RATES_FROM_USD[code] || AD_CURRENCY_RATES_FROM_USD.USD;
  const formatted = Number(amount || 0).toLocaleString(undefined, {
    minimumFractionDigits: meta.decimals === 0 ? 0 : 2,
    maximumFractionDigits: meta.decimals,
  });
  return `${meta.symbol}${formatted}`;
}

export const AD_CURRENCY_RATES_FROM_NGN: Record<string, { symbol: string; multFromNgn: number }> = {
  NGN: { symbol: '₦', multFromNgn: 1 },
  USD: { symbol: '$', multFromNgn: 0.0015 },
  GHS: { symbol: '₵', multFromNgn: 0.015 },
  KES: { symbol: 'KSh', multFromNgn: 0.15 },
  GBP: { symbol: '£', multFromNgn: 0.0012 },
  EUR: { symbol: '€', multFromNgn: 0.0014 },
  ZAR: { symbol: 'R', multFromNgn: 0.025 },
};

export function getPromoPackagePrice(pkg: PromoPackage, currency: string): number {
  const code = String(currency || 'USD').toUpperCase();
  if (code === 'USD') return pkg.priceUsd;
  return convertUsdToAdCurrency(pkg.priceUsd, code);
}

export const PROMO_PACKAGE_LIST: PromoPackage[] = [
  PROMO_PACKAGES.starter,
  PROMO_PACKAGES.growth,
  PROMO_PACKAGES.spotlight,
];

export const AD_CTA_OPTIONS = [
  'Learn More',
  'Visit Site',
  'Watch Now',
  'View Post',
  'Shop Now',
] as const;

export type AdCtaLabel = (typeof AD_CTA_OPTIONS)[number];

/**
 * Lonkind Ads & Promotions are strictly for photo and video ads/posts (never live streams).
 */
export function isLiveAdTarget(targetType: unknown, destinationUrl?: string): boolean {
  if (String(targetType || '').trim().toLowerCase() === 'live') return true;
  if (typeof destinationUrl === 'string' && destinationUrl.trim().toLowerCase().startsWith('/live')) {
    return true;
  }
  return false;
}

export function hasPromotableMediaUrl(mediaUrl: unknown): boolean {
  if (typeof mediaUrl !== 'string') return false;
  const trimmed = mediaUrl.trim();
  if (!trimmed) return false;
  return trimmed.startsWith('https://') || trimmed.startsWith('/');
}

export type AdCampaignStatus =
  | 'active'
  | 'paused'
  | 'completed'
  | 'awaiting_payment'
  | 'pending_review'
  | 'pending_approval'
  | 'rejected'
  | 'rejected_refund_needed'
  | 'deleted';
export type AdRefundStatus =
  | 'none'
  | 'refund_processing'
  | 'refunded'
  | 'manual_refund_required'
  | 'refunded_manually';
export type AdCampaignKind = 'brand_ad' | 'user_promote';
export type AdTargetType = 'external' | 'post' | 'live';
export type AdTargetAudience = '18+' | '21+';
export type AdTargetRegion = 'global' | 'nigeria';

export const AD_TARGET_REGIONS: { id: AdTargetRegion; label: string; hint: string }[] = [
  {
    id: 'global',
    label: 'Global / Outside Nigeria',
    hint: 'Standard Lonkind international ad safety & disclosure rules.',
  },
  {
    id: 'nigeria',
    label: 'Nigeria (ARCON / ASP Rules)',
    hint: 'Requires ARCON / Advertising Standards Panel compliance & clear Sponsored labeling.',
  },
];

export function sanitizeArconVettingCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\-\/_.]/g, '')
    .slice(0, 40);
  return cleaned.length >= 3 ? cleaned : null;
}

export function evaluateNigeriaArconPolicy(input: {
  targetRegion?: AdTargetRegion | null;
  arconVettingNumber?: string | null;
  arconComplianceConfirmed?: boolean;
  ctaLabel?: string;
  budgetUsd?: number;
}): { decision: 'pass' | 'escalated_admin' | 'auto_rejected'; summary?: string } {
  if (input.targetRegion !== 'nigeria') {
    return { decision: 'pass' };
  }
  if (input.arconComplianceConfirmed === false) {
    return {
      decision: 'auto_rejected',
      summary: 'Nigeria-targeted promotions require ARCON / ASP compliance and Sponsored disclosure confirmation.',
    };
  }
  const cleanArcon = sanitizeArconVettingCode(input.arconVettingNumber);
  const isCommercialPromoCta = /^(shop now|visit site|learn more)$/i.test(
    String(input.ctaLabel || '').trim()
  );
  if (!cleanArcon && (Number(input.budgetUsd || 0) >= 10 || isCommercialPromoCta)) {
    return {
      decision: 'escalated_admin',
      summary:
        'Nigeria-targeted commercial promotion without ARCON/ASP vetting certificate queued for compliance review.',
    };
  }
  return { decision: 'pass' };
}

export interface AdRevenueLedgerEntry {
  id: string;
  transactionId: string;
  txRef: string;
  type: 'direct_ad_revenue' | 'ad_refund';
  provider: string;
  campaignId: string;
  payerUid: string;
  payerHandle: string;
  amount: number;
  currency: string;
  status: string;
  refundStatus?: AdRefundStatus;
  flutterwaveRefundId?: string | null;
  reason?: string | null;
  createdAt: string | null;
}

export const AD_REJECTION_REASONS = [
  'Misleading Claim',
  'Inappropriate Media',
  'Invalid Link',
  'Follower-Selling / Unauthorized Automation',
  'Policy Violation',
] as const;

export interface AdCampaign {
  id: string;
  kind: AdCampaignKind;
  status: AdCampaignStatus;
  targetAudience: AdTargetAudience;
  interestCategories?: AdInterestCategory[];
  publisherUid: string;
  publisherName: string;
  publisherHandle: string;
  publisherAvatar: string;
  publisherVerifiedAge?: number | null;
  publisherIsAdult?: boolean;
  publisherAccountStanding?: string;
  isOfficialBrand: boolean;
  title: string;
  description: string;
  mediaUrl: string;
  thumbnailUrl?: string;
  mediaType: 'image' | 'video';
  ctaLabel: string;
  destinationUrl: string;
  targetType: AdTargetType;
  targetPostId?: string | null;
  targetHostUid?: string | null;
  placement: 'all' | 'feed' | 'live';
  packageId: string;
  budgetTier: string;
  coinsSpent: number;
  targetImpressions: number;
  durationHours: number;
  impressions: number;
  uniqueClicks: number;
  blockedInvalidViews?: number;
  paymentMethod?: 'ad_credit' | 'flutterwave' | 'brand_free' | 'coins';
  paymentStatus?: 'paid' | 'pending' | 'refund_needed' | 'refunded';
  refundStatus?: AdRefundStatus;
  flutterwaveTxRef?: string | null;
  flutterwaveTransactionId?: string | null;
  flutterwaveRefundId?: string | null;
  refundErrorMessage?: string | null;
  refundedAt?: string | null;
  amountPaid?: number;
  currencyPaid?: string | null;
  reportCount?: number;
  rejectionReason?: string | null;
  refundId?: string | null;
  autoReviewDecision?: 'auto_approved' | 'escalated_admin' | 'auto_rejected' | null;
  autoReviewConfidence?: number | null;
  autoReviewSummary?: string | null;
  targetRegion?: AdTargetRegion;
  arconVettingNumber?: string | null;
  arconComplianceConfirmed?: boolean;
  createdAt: string | null;
  expiresAt: string | null;
}

export const OFFICIAL_BRAND_UID = 'lonkind_official_brand';
export const OFFICIAL_BRAND_PROFILE = {
  uid: OFFICIAL_BRAND_UID,
  name: 'Lonkind',
  handle: 'lonkind',
  username: 'lonkind',
  avatarUrl: '/logo.png',
  bio: 'Official Lonkind Brand & Sponsored Partner Announcements — https://lonkind.com',
  isOfficialBrand: true,
  isVerified: true,
  isAdmin: false,
  role: 'brand',
};

const BLOCKED_AD_EXT_RE = /\.(exe|apk|bat|cmd|scr|msi|sh|dmg|ps1|vbs|jar|dll|com|pif)(\?|#|$)/i;

export function isSafeAdDestinationUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length > 2048 || /[\s<>'"`]/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return false;
    if (BLOCKED_AD_EXT_RE.test(parsed.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function formatCtrPercent(impressions: number, uniqueClicks: number): string {
  if (!impressions || impressions <= 0) return '0.00%';
  const pct = (Math.max(0, uniqueClicks) / impressions) * 100;
  return `${pct.toFixed(2)}%`;
}
