export interface NormalizedAdminPayoutRequest {
  id: string;
  userId: string;
  amount: number;
  amountNaira: number;
  currency: string;
  diamondAmount: number;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  payoutMethod: string;
  corridorMode: string;
  status: string;
  flagReasons: string[];
  createdAt: string | null;
  recipientCode?: string;
}

function safeFiniteNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function safeIsoDate(value: any): string | null {
  if (!value) return null;
  if (typeof value?.toDate === 'function') {
    try {
      const d = value.toDate();
      return d instanceof Date && Number.isFinite(d.getTime()) ? d.toISOString() : null;
    } catch {
      return null;
    }
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? new Date(value).toISOString() : null;
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  return null;
}

/**
 * Normalizes raw Firestore/API payout queue documents so AdminPanelView never crashes
 * when legacy or multi-currency payout records omit `flagReasons`, `amountNaira`, or `createdAt`.
 */
export function normalizeAdminPayoutRequest(
  raw: Record<string, any> | null | undefined,
  fallbackId = ''
): NormalizedAdminPayoutRequest {
  const src = raw && typeof raw === 'object' ? raw : {};
  const amountNaira = safeFiniteNumber(src.amountNaira, safeFiniteNumber(src.amount, 0));
  const amount = safeFiniteNumber(src.amount, amountNaira);
  const currency = String(src.currency || 'NGN').trim().toUpperCase() || 'NGN';
  const payoutMethod = String(src.payoutMethod || src.gateway || 'flutterwave')
    .trim()
    .toLowerCase();
  const corridorMode = String(
    src.corridorMode || (currency === 'NGN' ? 'automated' : 'manual_review')
  )
    .trim()
    .toLowerCase();

  const rawReasons = Array.isArray(src.flagReasons)
    ? src.flagReasons
    : Array.isArray(src.holdReasons)
    ? src.holdReasons
    : [];
  const flagReasons = rawReasons
    .filter((item) => item !== null && item !== undefined && String(item).trim().length > 0)
    .map((item) => String(item).trim());

  const id = String(src.id || src.reference || fallbackId || 'unknown_payout');

  return {
    id,
    userId: String(src.userId || ''),
    amount,
    amountNaira,
    currency,
    diamondAmount: Math.max(0, Math.floor(safeFiniteNumber(src.diamondAmount, 0))),
    bankCode: String(src.bankCode || ''),
    bankName: String(src.bankName || src.bankCode || ''),
    accountNumber: String(src.accountNumber || '****'),
    accountName: String(src.accountName || 'Account Holder'),
    payoutMethod,
    corridorMode,
    status: String(src.status || 'pending_review'),
    flagReasons,
    createdAt: safeIsoDate(src.createdAt),
    ...(src.recipientCode ? { recipientCode: String(src.recipientCode) } : {}),
  };
}
