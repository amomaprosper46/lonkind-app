/**
 * Lonkind Checkout Promo Code Engine
 * ==================================
 * Pure, server-verified promo code definitions & exact multi-currency discount math.
 * Strictly preserves base Lonkind Pro pricing; discounts are computed server-side and
 * locked to ONE redemption per account via `promo_redemptions/{CODE}__{UID}`.
 */

import { PRO_CURRENCY_RATES_FROM_USD } from './pro-membership';

export interface ProPromoCodeConfig {
  code: string;
  label: string;
  partner: string;
  discountPercent: number;
  onePerUser: boolean;
  active: boolean;
  appliesTo: 'pro_membership';
}

export const PRO_PROMO_CODES: Record<string, ProPromoCodeConfig> = {
  LAUNCHPACT30: {
    code: 'LAUNCHPACT30',
    label: 'Launchpact Founder Exclusive — 30% OFF',
    partner: 'Launchpact',
    discountPercent: 30,
    onePerUser: true,
    active: true,
    appliesTo: 'pro_membership',
  },
};

export function normalizePromoCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, '').toUpperCase().slice(0, 32);
}

export function lookupProPromoCode(raw: unknown): ProPromoCodeConfig | null {
  const code = normalizePromoCode(raw);
  if (!code) return null;
  const match = PRO_PROMO_CODES[code];
  if (!match || !match.active) return null;
  return match;
}

export function buildPromoRedemptionDocId(code: string, uid: string): string {
  return `${normalizePromoCode(code)}__${String(uid || '').trim()}`;
}

export function calculateProPromoDiscount(
  baseAmount: number,
  currency: string,
  promo: ProPromoCodeConfig
): {
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
  discountPercent: number;
} {
  const safeBase = Math.max(0, Number(baseAmount || 0));
  const rateMeta = PRO_CURRENCY_RATES_FROM_USD[currency.toUpperCase()] || PRO_CURRENCY_RATES_FROM_USD.USD;
  const decimals = rateMeta.decimals;
  const pct = Math.min(90, Math.max(1, Number(promo.discountPercent || 0)));

  const rawFinal = safeBase * (1 - pct / 100);
  const finalAmount =
    decimals === 0
      ? Math.max(1, Math.round(rawFinal))
      : Math.max(0.5, Number(rawFinal.toFixed(decimals)));
  const discountAmount =
    decimals === 0
      ? Math.max(0, Math.round(safeBase - finalAmount))
      : Math.max(0, Number((safeBase - finalAmount).toFixed(decimals)));

  return {
    originalAmount: safeBase,
    discountAmount,
    finalAmount,
    discountPercent: pct,
  };
}
