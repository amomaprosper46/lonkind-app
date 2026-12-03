/**
 * Central feature lock for Phone / SMS / WhatsApp OTP verification.
 *
 * Locked by default (`NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION !== 'true'`) so:
 *  - Zero SMS / WhatsApp OTP API calls or carrier costs can be triggered.
 *  - Users are NOT blocked from creator payouts or settings while phone verification is paused;
 *    verified Gmail 6-digit OTP remains active for authentication and security.
 *  - To re-enable phone verification later, simply set:
 *      NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION=true
 */

export const PHONE_VERIFICATION_LOCKED_CODE = 'PHONE_VERIFICATION_LOCKED' as const;

export const PHONE_VERIFICATION_LOCKED_MESSAGE =
  'Phone verification is temporarily locked. Please use your verified Email (6-digit code) instead.';

export function isPhoneVerificationLocked(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION !== 'true';
}
