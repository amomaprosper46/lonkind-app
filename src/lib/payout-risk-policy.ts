import crypto from 'crypto';

/**
 * Pure Bank-Grade Payout Risk Policy & Beneficiary Fingerprinting
 * ---------------------------------------------------------------------------
 * Kept free of Firebase Admin / Next.js runtime imports so security policies
 * can be unit-tested deterministically across CI and Node test runners.
 */

export const NEW_BANK_AUTO_DISPATCH_LIMIT_USD = 150;

/**
 * Computes a deterministic salted SHA-256 HMAC fingerprint for a payout destination
 * so raw bank account numbers never need to be stored or compared in cleartext logs.
 */
export function computeBankBeneficiaryHash(
  country: string,
  bankCode: string,
  accountNumber: string
): string {
  const salt = process.env.BANK_HASH_SALT || 'lonkind-bank-guard';
  const normalized = [
    String(country || '').trim().toUpperCase(),
    String(bankCode || '').trim().toUpperCase(),
    String(accountNumber || '').replace(/\s+/g, ''),
  ].join(':');
  return crypto.createHmac('sha256', salt).update(normalized).digest('hex');
}

/**
 * Evaluates platform kill switch, account standing, and new-bank / high-value rules.
 */
export function evaluatePayoutRiskPolicy(params: {
  payoutsFrozen: boolean;
  userData: Record<string, any>;
  verifiedBankHashes: string[];
  bankBeneficiaryHash: string;
  equivalentUsd: number;
}): {
  allowed: boolean;
  httpStatus?: number;
  errorCode?: string;
  errorMessage?: string;
  forceManualReview: boolean;
  isNewBeneficiary: boolean;
  holdReasons: string[];
} {
  if (params.payoutsFrozen) {
    return {
      allowed: false,
      httpStatus: 503,
      errorCode: 'PAYOUTS_FROZEN',
      errorMessage:
        'Withdrawals are temporarily paused for scheduled security maintenance. Your Diamonds remain safely in your wallet.',
      forceManualReview: true,
      isNewBeneficiary: false,
      holdReasons: ['global_payout_kill_switch'],
    };
  }

  const standing = String(params.userData?.accountStanding || '').toLowerCase();
  if (
    params.userData?.isBanned === true ||
    params.userData?.withdrawalsLocked === true ||
    params.userData?.payoutsFrozen === true ||
    standing === 'suspended' ||
    standing === 'banned'
  ) {
    return {
      allowed: false,
      httpStatus: 403,
      errorCode: 'WITHDRAWALS_LOCKED',
      errorMessage:
        'Withdrawals are currently locked on this account pending compliance verification. Contact support@lonkind.com.',
      forceManualReview: true,
      isNewBeneficiary: false,
      holdReasons: ['account_withdrawals_locked'],
    };
  }

  const holdReasons: string[] = [];
  const isNewBeneficiary =
    !Array.isArray(params.verifiedBankHashes) ||
    !params.verifiedBankHashes.includes(params.bankBeneficiaryHash);

  if (isNewBeneficiary) {
    holdReasons.push('new_or_changed_bank_beneficiary');
  }
  if (params.equivalentUsd >= NEW_BANK_AUTO_DISPATCH_LIMIT_USD) {
    holdReasons.push('amount_above_150_usd_auto_cap');
  }
  if (params.userData?.fraudFlagged === true) {
    holdReasons.push('account_fraud_flagged');
  }

  return {
    allowed: true,
    forceManualReview: holdReasons.length > 0,
    isNewBeneficiary,
    holdReasons,
  };
}
