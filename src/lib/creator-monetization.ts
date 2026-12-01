/**
 * Shared schema, pricing splits, and safety validation for:
 *  - Pillar 3: Creator Monthly VIP Subscriptions & Paid Communities (20% platform fee / 80% creator Diamonds)
 *  - Pillar 4: Creator Digital Marketplace & Paid Services (10% platform fee / 90% creator Diamonds)
 * Zero React hooks — safe for Server API Routes, Client Components, and unit tests.
 */

export const CREATOR_SUB_MIN_COINS = 100;
export const CREATOR_SUB_MAX_COINS = 25000;
export const CREATOR_SUB_PLATFORM_FEE_RATE = 0.2;
export const CREATOR_SUB_DURATION_DAYS = 30;

export const MARKETPLACE_MIN_COINS = 50;
export const MARKETPLACE_MAX_COINS = 100000;
export const MARKETPLACE_PLATFORM_FEE_RATE = 0.1;

export const MARKETPLACE_CATEGORIES = [
  'Digital Downloads',
  'Music & Beats',
  'Presets & Templates',
  'Courses & Guides',
  '1-on-1 Coaching',
  'Shoutouts & Services',
] as const;

export type MarketplaceCategory = (typeof MARKETPLACE_CATEGORIES)[number];

export interface RevenueSplit {
  totalCoins: number;
  platformFeeCoins: number;
  creatorDiamonds: number;
  platformFeePercent: number;
  creatorKeepPercent: number;
}

/**
 * Computes an exact integer zero-sum split where `platformFeeCoins + creatorDiamonds === totalCoins`.
 */
export function calculateCreatorSubscriptionSplit(priceCoins: number): RevenueSplit {
  const totalCoins = Math.floor(Number(priceCoins || 0));
  if (!Number.isFinite(totalCoins) || totalCoins < CREATOR_SUB_MIN_COINS) {
    throw new Error(`Monthly VIP price must be at least ${CREATOR_SUB_MIN_COINS} Coins.`);
  }
  const platformFeeCoins = Math.max(1, Math.round(totalCoins * CREATOR_SUB_PLATFORM_FEE_RATE));
  const creatorDiamonds = totalCoins - platformFeeCoins;
  return {
    totalCoins,
    platformFeeCoins,
    creatorDiamonds,
    platformFeePercent: 20,
    creatorKeepPercent: 80,
  };
}

/**
 * Computes an exact integer zero-sum split for Marketplace purchases (10% platform fee / 90% creator).
 */
export function calculateMarketplaceSplit(priceCoins: number): RevenueSplit {
  const totalCoins = Math.floor(Number(priceCoins || 0));
  if (!Number.isFinite(totalCoins) || totalCoins < MARKETPLACE_MIN_COINS) {
    throw new Error(`Listing price must be at least ${MARKETPLACE_MIN_COINS} Coins.`);
  }
  const platformFeeCoins = Math.max(1, Math.round(totalCoins * MARKETPLACE_PLATFORM_FEE_RATE));
  const creatorDiamonds = totalCoins - platformFeeCoins;
  return {
    totalCoins,
    platformFeeCoins,
    creatorDiamonds,
    platformFeePercent: 10,
    creatorKeepPercent: 90,
  };
}

const BLOCKED_DELIVERY_EXT_RE =
  /\.(exe|apk|bat|cmd|scr|msi|sh|dmg|ps1|vbs|jar|dll|com|pif)(\?|#|$)/i;

export function isSafeDeliveryUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length > 2048 || /[\s<>'"`]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return false;
    if (BLOCKED_DELIVERY_EXT_RE.test(parsed.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function sanitizeMarketplaceCategory(raw: unknown): MarketplaceCategory {
  const str = String(raw || '').trim().toLowerCase();
  const match = MARKETPLACE_CATEGORIES.find((c) => c.toLowerCase() === str);
  return match || 'Digital Downloads';
}

export function sanitizePerksList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => String(item || '').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 6);
}
