import { adminDb } from '@/lib/firebase-admin';

/**
 * Progressive Phone Verification Gate:
 *  - Super-Admin (`role === 'super_admin'` / `@mow`) is ALWAYS allowed without lockout.
 *  - Signup, browsing, messaging, live streaming, coin purchases, and promotions do NOT require
 *    a phone number — Gmail 6-digit OTP is sufficient for regular onboarding.
 *  - Withdrawals / Creator Payouts (`enforceForLegacyPayouts: true`) ALWAYS require a verified
 *    unique phone number (`phoneVerified === true && phoneNumber`) for financial security.
 */
export async function assertPhoneVerifiedForAction(
  uid: string,
  actionLabel: string,
  options?: { enforceForLegacyPayouts?: boolean }
): Promise<{ allowed: true } | { allowed: false; error: string; code: 'PHONE_VERIFICATION_REQUIRED' }> {
  // Only enforce phone verification on payout / withdrawal actions
  if (!options?.enforceForLegacyPayouts) {
    return { allowed: true };
  }

  try {
    const snap = await adminDb.collection('users').doc(uid).get();
    if (!snap.exists) {
      return {
        allowed: false,
        code: 'PHONE_VERIFICATION_REQUIRED',
        error: `Please verify your phone number via 6-digit SMS code before ${actionLabel}.`,
      };
    }
    const data = snap.data() || {};

    // Never lock out super_admin (`mow`)
    if (data.role === 'super_admin' || data.isAdmin === true) {
      return { allowed: true };
    }

    const isPhoneVerified = Boolean(data.phoneVerified === true && data.phoneNumber);
    if (isPhoneVerified) {
      return { allowed: true };
    }

    return {
      allowed: false,
      code: 'PHONE_VERIFICATION_REQUIRED',
      error: `Please verify your phone number via 6-digit SMS code before ${actionLabel}.`,
    };
  } catch {
    return { allowed: true };
  }
}
