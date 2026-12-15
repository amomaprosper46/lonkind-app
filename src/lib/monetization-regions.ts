/**
 * Lonkind Monetization Region, Currency & Provider Capability Registry
 *
 * IMPORTANT: Preserves all existing verified Coin packages, Coin/Diamond
 * conversion rates, platform commission tiers (25% Standard / 20% Pro),
 * and minimum withdrawal threshold (1,000 Diamonds) unchanged.
 */

export type SupportedCountryCode = 'NG' | 'US' | 'GH' | 'KE' | 'GB' | 'EU' | 'ZA';
export type SupportedCurrencyCode = 'NGN' | 'USD' | 'GHS' | 'KES' | 'GBP' | 'EUR' | 'ZAR';
export type PaymentGatewayId = 'flutterwave' | 'paystack';
export type PayoutCorridorMode = 'automated' | 'manual_review';

export interface MonetizationRegionConfig {
  country: SupportedCountryCode;
  name: string;
  currency: SupportedCurrencyCode;
  locale: string;
  flag: string;
  symbol: string;
  /** Existing Coin price rate per 1 Coin (unchanged) */
  coinRate: number;
  /** Existing gross Diamond payout rate per 1 Diamond (unchanged) */
  diamondRate: number;
  /** Verified pay-in gateways for this country/currency */
  payInGateways: PaymentGatewayId[];
  /** Verified pay-in methods label shown to user */
  payInMethodsLabel: string;
  /** Verified payout gateways (Paystack restricted to NGN local rails) */
  payoutGateways: PaymentGatewayId[];
  /** Whether automated bank transfer dispatch is verified end-to-end */
  payoutMode: PayoutCorridorMode;
  /** Account identifier label for payout form */
  accountNumberLabel: string;
  accountNumberPlaceholder: string;
  /** Optional secondary routing/SWIFT/branch field for international accounts */
  requiresRoutingCode?: boolean;
  routingCodeLabel?: string;
  routingCodePlaceholder?: string;
  /** Verified processing timeframe copy */
  expectedProcessingTime: string;
  /** Truthful corridor note for users */
  payoutCorridorNote: string;
}

export const MINIMUM_PAYOUT_DIAMONDS = 1_000;
export const ANY_AMOUNT_WITHDRAWAL_ADMIN_EMAIL = 'admin@lonkind.com';

/**
 * Returns true strictly for the platform admin account (`admin@lonkind.com`)
 * once email verification is satisfied. Standard creators always use the 1,000-Diamond floor.
 */
export function isAnyAmountWithdrawalAdmin(
  email?: string | null,
  emailVerified = true
): boolean {
  if (!emailVerified) return false;
  return String(email || '').trim().toLowerCase() === ANY_AMOUNT_WITHDRAWAL_ADMIN_EMAIL;
}

export function resolveMinimumPayoutDiamonds(
  email?: string | null,
  emailVerified = true
): number {
  return isAnyAmountWithdrawalAdmin(email, emailVerified) ? 1 : MINIMUM_PAYOUT_DIAMONDS;
}

export const COIN_PACKAGES = [
  { coins: 500, priceMult: 500, bonus: 'Starter Pack' },
  { coins: 1200, priceMult: 1000, bonus: '20% Extra Coins' },
  { coins: 3000, priceMult: 2500, bonus: '25% Extra Coins' },
  { coins: 10000, priceMult: 7500, bonus: '33% Extra Coins' },
  { coins: 25000, priceMult: 18000, bonus: 'Super Value' },
] as const;

export const MONETIZATION_REGIONS: MonetizationRegionConfig[] = [
  {
    country: 'NG',
    name: 'Nigeria',
    currency: 'NGN',
    locale: 'en-NG',
    flag: '🇳🇬',
    symbol: '₦',
    coinRate: 10,
    diamondRate: 15,
    payInGateways: ['flutterwave', 'paystack'],
    payInMethodsLabel: 'Cards, Bank Transfer, USSD (Flutterwave & Paystack)',
    payoutGateways: ['flutterwave', 'paystack'],
    payoutMode: 'automated',
    accountNumberLabel: '10-Digit NUBAN Account Number',
    accountNumberPlaceholder: '0123456789',
    expectedProcessingTime: 'Typically 5 minutes – 24 hours after verification',
    payoutCorridorNote: 'Verified Nigerian local bank transfer with instant account name lookup.',
  },
  {
    country: 'US',
    name: 'United States',
    currency: 'USD',
    locale: 'en-US',
    flag: '🇺🇸',
    symbol: '$',
    coinRate: 0.01,
    diamondRate: 0.015,
    payInGateways: ['flutterwave'],
    payInMethodsLabel: 'International Cards (Visa / Mastercard / Amex via Flutterwave)',
    payoutGateways: ['flutterwave'],
    payoutMode: 'manual_review',
    accountNumberLabel: 'USD Bank Account Number',
    accountNumberPlaceholder: 'Enter account number',
    requiresRoutingCode: true,
    routingCodeLabel: 'ACH Routing / SWIFT BIC Code',
    routingCodePlaceholder: '9-digit ABA Routing or SWIFT',
    expectedProcessingTime: '2 – 5 business days (manual settlement review)',
    payoutCorridorNote:
      'Eligible USD bank accounts are reviewed and settled manually once bank details and account compliance are confirmed.',
  },
  {
    country: 'GH',
    name: 'Ghana',
    currency: 'GHS',
    locale: 'en-GH',
    flag: '🇬🇭',
    symbol: 'GHS ',
    coinRate: 0.15,
    diamondRate: 0.22,
    payInGateways: ['flutterwave'],
    payInMethodsLabel: 'Cards & Mobile Money (Flutterwave)',
    payoutGateways: ['flutterwave'],
    payoutMode: 'manual_review',
    accountNumberLabel: 'Bank Account or Mobile Money Number',
    accountNumberPlaceholder: 'e.g. 0241234567',
    requiresRoutingCode: false,
    expectedProcessingTime: '1 – 3 business days (settlement review)',
    payoutCorridorNote:
      'Ghana bank and mobile money payouts undergo settlement review before disbursement.',
  },
  {
    country: 'KE',
    name: 'Kenya',
    currency: 'KES',
    locale: 'en-KE',
    flag: '🇰🇪',
    symbol: 'KES ',
    coinRate: 1.5,
    diamondRate: 2.25,
    payInGateways: ['flutterwave'],
    payInMethodsLabel: 'Cards & M-Pesa (Flutterwave)',
    payoutGateways: ['flutterwave'],
    payoutMode: 'manual_review',
    accountNumberLabel: 'Bank Account or M-Pesa Number',
    accountNumberPlaceholder: 'e.g. 254712345678',
    requiresRoutingCode: false,
    expectedProcessingTime: '1 – 3 business days (settlement review)',
    payoutCorridorNote:
      'Kenya M-Pesa and local bank payouts undergo settlement review before disbursement.',
  },
  {
    country: 'GB',
    name: 'United Kingdom',
    currency: 'GBP',
    locale: 'en-GB',
    flag: '🇬🇧',
    symbol: '£',
    coinRate: 0.008,
    diamondRate: 0.012,
    payInGateways: ['flutterwave'],
    payInMethodsLabel: 'International Cards (Flutterwave)',
    payoutGateways: ['flutterwave'],
    payoutMode: 'manual_review',
    accountNumberLabel: 'UK Account Number / IBAN',
    accountNumberPlaceholder: '8-digit account number or GB IBAN',
    requiresRoutingCode: true,
    routingCodeLabel: 'UK Sort Code (6 digits) or SWIFT',
    routingCodePlaceholder: 'e.g. 20-00-00',
    expectedProcessingTime: '2 – 5 business days (manual settlement review)',
    payoutCorridorNote:
      'UK bank payouts undergo compliance and manual settlement review before disbursement.',
  },
  {
    country: 'EU',
    name: 'Europe (SEPA)',
    currency: 'EUR',
    locale: 'de-DE',
    flag: '🇪🇺',
    symbol: '€',
    coinRate: 0.009,
    diamondRate: 0.014,
    payInGateways: ['flutterwave'],
    payInMethodsLabel: 'International Cards (Flutterwave)',
    payoutGateways: ['flutterwave'],
    payoutMode: 'manual_review',
    accountNumberLabel: 'SEPA IBAN',
    accountNumberPlaceholder: 'e.g. DE89370400440532013000',
    requiresRoutingCode: true,
    routingCodeLabel: 'BIC / SWIFT Code',
    routingCodePlaceholder: 'e.g. COBADEFFXXX',
    expectedProcessingTime: '2 – 5 business days (manual settlement review)',
    payoutCorridorNote:
      'SEPA EUR payouts undergo compliance and manual settlement review before disbursement.',
  },
  {
    country: 'ZA',
    name: 'South Africa',
    currency: 'ZAR',
    locale: 'en-ZA',
    flag: '🇿🇦',
    symbol: 'R ',
    coinRate: 0.18,
    diamondRate: 0.27,
    payInGateways: ['flutterwave'],
    payInMethodsLabel: 'Cards & Instant EFT (Flutterwave)',
    payoutGateways: ['flutterwave'],
    payoutMode: 'manual_review',
    accountNumberLabel: 'South African Bank Account Number',
    accountNumberPlaceholder: 'Enter bank account number',
    requiresRoutingCode: false,
    expectedProcessingTime: '1 – 3 business days (settlement review)',
    payoutCorridorNote:
      'South African bank payouts undergo compliance and settlement review before disbursement.',
  },
];

export const CURRENCY_RATE_PER_COIN: Record<string, number> = Object.fromEntries(
  MONETIZATION_REGIONS.map((r) => [r.currency, r.coinRate])
);

export const DIAMOND_PAYOUT_RATE: Record<string, number> = Object.fromEntries(
  MONETIZATION_REGIONS.map((r) => [r.currency, r.diamondRate])
);

export function getRegionByCountry(country?: string | null): MonetizationRegionConfig {
  const upper = String(country || 'NG').toUpperCase();
  return MONETIZATION_REGIONS.find((r) => r.country === upper) || MONETIZATION_REGIONS[0];
}

export function getRegionByCurrency(currency?: string | null): MonetizationRegionConfig {
  const upper = String(currency || 'NGN').toUpperCase();
  return MONETIZATION_REGIONS.find((r) => r.currency === upper) || MONETIZATION_REGIONS[0];
}

/**
 * Formats an amount accurately using `Intl.NumberFormat` for supported ISO currencies.
 */
export function formatCurrencyAmount(
  amount: number,
  currency: string = 'NGN',
  options?: { maximumFractionDigits?: number; minimumFractionDigits?: number }
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const region = getRegionByCurrency(currency);
  const defaultDecimals = region.currency === 'NGN' || region.currency === 'KES' ? 0 : 2;
  const maxDigits = options?.maximumFractionDigits ?? (Number.isInteger(safeAmount) ? defaultDecimals : 2);
  const minDigits = options?.minimumFractionDigits ?? (maxDigits === 0 ? 0 : 2);

  try {
    return new Intl.NumberFormat(region.locale, {
      style: 'currency',
      currency: region.currency,
      minimumFractionDigits: minDigits,
      maximumFractionDigits: Math.max(minDigits, maxDigits),
    }).format(safeAmount);
  } catch {
    return `${region.symbol}${safeAmount.toLocaleString(undefined, {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: Math.max(minDigits, maxDigits),
    })}`;
  }
}

export type NormalizedPayoutStatus =
  | 'pending_review'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'reversed'
  | 'rejected';

export interface PayoutStatusDisplay {
  normalized: NormalizedPayoutStatus;
  label: string;
  description: string;
  tone: 'amber' | 'sky' | 'emerald' | 'rose' | 'slate';
}

/**
 * Normalizes internal payout statuses into safe, transparent user-facing descriptions.
 * Never exposes internal velocity/fraud threshold details.
 */
export function describePayoutStatus(
  rawStatus?: string | null,
  reason?: string | null
): PayoutStatusDisplay {
  const s = String(rawStatus || 'processing').toLowerCase();

  if (s === 'completed' || s === 'paid' || s === 'success' || s === 'settled') {
    return {
      normalized: 'completed',
      label: 'Completed',
      description: 'Funds were settled to your designated payout account.',
      tone: 'emerald',
    };
  }
  if (s === 'processing' || s === 'dispatched' || s === 'in_progress') {
    return {
      normalized: 'processing',
      label: 'Processing',
      description: 'Your payout has been dispatched to the payment provider and is awaiting bank settlement confirmation.',
      tone: 'sky',
    };
  }
  if (s === 'reversed') {
    return {
      normalized: 'reversed',
      label: 'Reversed (Refunded)',
      description:
        reason ||
        'The receiving bank reversed this transfer. Your full Diamond balance has been automatically refunded.',
      tone: 'rose',
    };
  }
  if (s === 'failed' || s === 'error') {
    return {
      normalized: 'failed',
      label: 'Failed (Refunded)',
      description:
        reason ||
        'The payment provider could not complete the transfer. Your full Diamond balance has been automatically refunded.',
      tone: 'rose',
    };
  }
  if (s === 'rejected' || s === 'cancelled') {
    return {
      normalized: 'rejected',
      label: 'Declined (Refunded)',
      description:
        reason ||
        'This payout request could not be approved. Your full Diamond balance has been returned to your wallet.',
      tone: 'slate',
    };
  }

  // `pending_review`, `flagged_velocity`, `pending`, etc. — keep messaging transparent yet security-safe
  return {
    normalized: 'pending_review',
    label: 'Pending Review',
    description:
      'Your payout is in routine compliance & settlement verification. Diamonds remain safely held in escrow until processed.',
    tone: 'amber',
  };
}
