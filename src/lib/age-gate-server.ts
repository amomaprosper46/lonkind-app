import { adminDb } from '@/lib/firebase-admin';
import { calculateAgeFromDob, MINIMUM_PLATFORM_AGE } from '@/lib/age-and-ad-safety';

export type AdultGateResult =
  | { allowed: true; age: number | null; isAdult: boolean; hasDobOnFile: boolean }
  | { allowed: false; error: string; code?: 'UNDERAGE' | 'DOB_REQUIRED' | 'VERIFICATION_UNAVAILABLE' };

/**
 * Server-side 18+ age verification gate for coin purchases, gifting,
 * ad promotions, creator monetization, and creator payouts.
 *
 * Security guarantees:
 * - Fails CLOSED if Firestore is unavailable (never bypasses age compliance on error).
 * - Super-admin accounts (`role === 'super_admin'`) are exempt.
 * - Any account with `isAdult === false` or verified `age < 18` is strictly blocked.
 * - When `requireDobConfirmed` is true (e.g., payouts), legacy accounts lacking DOB/age
 *   are asked to confirm their date of birth before proceeding.
 */
export async function assertAdultUserForAction(
  uid: string,
  actionLabel: string,
  options?: { requireDobConfirmed?: boolean }
): Promise<AdultGateResult> {
  if (!uid) {
    return { allowed: false, error: 'Authentication required.' };
  }

  try {
    const snap = await adminDb.collection('users').doc(uid).get();
    if (!snap.exists) {
      return { allowed: false, error: 'User profile not found.' };
    }

    const data = snap.data()!;
    if (data.role === 'super_admin' || data.isAdmin === true) {
      return {
        allowed: true,
        age: typeof data.age === 'number' ? data.age : 25,
        isAdult: true,
        hasDobOnFile: true,
      };
    }

    // Recompute from stored DOB if available, else check stored numeric `age`
    const computedAge =
      typeof data.dateOfBirth === 'string' && data.dateOfBirth.trim()
        ? calculateAgeFromDob(data.dateOfBirth)
        : typeof data.age === 'number'
        ? data.age
        : null;

    const hasDobOnFile = computedAge !== null || data.isAdult === true;

    if (data.isAdult === false || (computedAge !== null && computedAge < MINIMUM_PLATFORM_AGE)) {
      return {
        allowed: false,
        code: 'UNDERAGE',
        error: `You must be at least ${MINIMUM_PLATFORM_AGE} years old to unlock ${actionLabel} on Lonkind.`,
      };
    }

    if (options?.requireDobConfirmed && !hasDobOnFile) {
      return {
        allowed: false,
        code: 'DOB_REQUIRED',
        error: `Please confirm your date of birth (18+ required) in Wallet > Eligibility & Protection before ${actionLabel}.`,
      };
    }

    return {
      allowed: true,
      age: computedAge,
      isAdult: true,
      hasDobOnFile,
    };
  } catch (err) {
    console.error('[assertAdultUserForAction] Fail-closed check error:', err);
    return {
      allowed: false,
      code: 'VERIFICATION_UNAVAILABLE',
      error: 'Unable to verify account age eligibility right now. Please try again shortly.',
    };
  }
}
