import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { writeSecurityAuditLog } from '@/lib/security-shield';
import { sendAdminAlertEmail } from '@/lib/admin-alert-email';
import {
  computeBankBeneficiaryHash,
  evaluatePayoutRiskPolicy,
  NEW_BANK_AUTO_DISPATCH_LIMIT_USD,
} from '@/lib/payout-risk-policy';

export {
  computeBankBeneficiaryHash,
  evaluatePayoutRiskPolicy,
  NEW_BANK_AUTO_DISPATCH_LIMIT_USD,
};

export interface PayoutSecurityEvaluationInput {
  uid: string;
  userData: Record<string, any>;
  country: string;
  bankCode: string;
  accountNumber: string;
  equivalentUsd: number;
  provider: 'flutterwave' | 'paystack';
  ip?: string;
}

export interface PayoutSecurityEvaluationResult {
  allowed: boolean;
  httpStatus?: number;
  errorCode?: string;
  errorMessage?: string;
  forceManualReview: boolean;
  isNewBeneficiary: boolean;
  bankBeneficiaryHash: string;
  holdReasons: string[];
}

/**
 * Evaluates platform kill switch, user standing, and beneficiary history against Firestore.
 */
export async function evaluatePayoutSecurity(
  input: PayoutSecurityEvaluationInput
): Promise<PayoutSecurityEvaluationResult> {
  const bankBeneficiaryHash = computeBankBeneficiaryHash(
    input.country,
    input.bankCode,
    input.accountNumber
  );

  const [controlsSnap, profileSnap] = await Promise.all([
    adminDb.collection('platform_settings').doc('payout_controls').get(),
    adminDb.collection('payout_security_profiles').doc(input.uid).get(),
  ]);

  const payoutsFrozen = Boolean(controlsSnap.data()?.payoutsFrozen);
  const profileData = profileSnap.data() || {};
  const verifiedBankHashes: string[] = Array.isArray(profileData.verifiedBankHashes)
    ? profileData.verifiedBankHashes
    : [];

  const decision = evaluatePayoutRiskPolicy({
    payoutsFrozen,
    userData: input.userData,
    verifiedBankHashes,
    bankBeneficiaryHash,
    equivalentUsd: input.equivalentUsd,
  });

  if (!decision.allowed) {
    await writeSecurityAuditLog({
      action: 'payout_security_blocked',
      actorUid: input.uid,
      ipAddress: input.ip,
      status: 'blocked',
      details: {
        provider: input.provider,
        errorCode: decision.errorCode,
        holdReasons: decision.holdReasons,
        equivalentUsd: input.equivalentUsd,
      },
    }).catch(() => {});
  }

  return {
    ...decision,
    bankBeneficiaryHash,
  };
}

/**
 * Registers a bank beneficiary hash after a payout succeeds or is approved by admin
 * so subsequent routine payouts under $150 to the same bank can auto-settle smoothly.
 */
export async function markBankBeneficiaryVerified(
  uid: string,
  bankBeneficiaryHash: string
): Promise<void> {
  if (!uid || !bankBeneficiaryHash) return;
  await adminDb
    .collection('payout_security_profiles')
    .doc(uid)
    .set(
      {
        uid,
        verifiedBankHashes: FieldValue.arrayUnion(bankBeneficiaryHash),
        lastVerifiedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    )
    .catch((err) => {
      console.warn('[PayoutSecurityGuard] Failed to persist verified bank hash:', err);
    });
}

/**
 * Notifies founder via email whenever real money moves via bank API or a payout
 * is placed under manual review by the security guard.
 */
export async function sendPayoutSecurityAlert(params: {
  uid: string;
  handle?: string;
  provider: 'flutterwave' | 'paystack';
  payoutId: string;
  mode: 'auto_dispatched' | 'held_for_review' | 'dispatch_failed';
  diamondsDeducted: number;
  netLocalAmount: number;
  localCurrency: string;
  equivalentUsd: number;
  bankName: string;
  maskedAccount: string;
  holdReasons: string[];
}): Promise<void> {
  const modeLabel =
    params.mode === 'auto_dispatched'
      ? 'AUTO-DISPATCHED BANK TRANSFER'
      : params.mode === 'dispatch_failed'
      ? 'BANK API DISPATCH FAILED (MANUAL FALLBACK)'
      : 'HELD FOR MANUAL SECURITY REVIEW';

  await sendAdminAlertEmail({
    kind: 'payout_security_alert',
    subject: `[Lonkind Security] ${modeLabel} - ${params.localCurrency} ${params.netLocalAmount.toLocaleString()} (@${params.handle || params.uid})`,
    headline: modeLabel,
    fields: [
      { label: 'Creator', value: `@${params.handle || 'unknown'} (${params.uid})` },
      { label: 'Provider', value: params.provider.toUpperCase() },
      { label: 'Payout ID', value: params.payoutId },
      {
        label: 'Amount',
        value: `${params.localCurrency} ${params.netLocalAmount.toLocaleString()} (~$${params.equivalentUsd.toFixed(2)} USD / ${params.diamondsDeducted.toLocaleString()} Diamonds)`,
      },
      { label: 'Destination', value: `${params.bankName} (${params.maskedAccount})` },
      {
        label: 'Security Triggers',
        value:
          params.holdReasons.length > 0
            ? params.holdReasons.join(', ')
            : 'Verified existing bank beneficiary',
      },
    ],
    bodyText:
      params.mode === 'auto_dispatched'
        ? 'An automated bank transfer was executed to a verified creator beneficiary. If you do not recognize this transfer, open the Admin Dashboard immediately and click "Emergency Freeze All Bank Payouts".'
        : 'This withdrawal was automatically held before reaching the bank API so you can verify the bank details and creator earnings inside the Admin Dashboard.',
    actionUrl: 'https://lonkind.com/?view=admin',
    actionLabel: 'Review Payout in Admin Dashboard',
  }).catch((err) => {
    console.warn('[PayoutSecurityGuard] Admin security alert failed (non-fatal):', err);
  });
}
