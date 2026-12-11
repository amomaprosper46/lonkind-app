'use server';
/**
 * @fileOverview Legacy Genkit Payout Action (DISABLED / FAIL-CLOSED).
 * All creator diamond withdrawals MUST execute through authenticated,
 * App-Check-verified, 2FA/security-guarded API routes:
 *   - POST /api/flutterwave/payout
 *   - POST /api/paystack/payout
 */

export type RequestPayoutInput = {
  userId: string;
  diamondAmount: number;
  destinationCurrency?: string;
  paymentMethod?: string;
  paymentDetails?: string;
};

export type RequestPayoutOutput = {
  success: boolean;
  message: string;
  transactionId?: string;
};

export async function requestPayout(_input: RequestPayoutInput): Promise<RequestPayoutOutput> {
  return {
    success: false,
    message:
      'Legacy unauthenticated payout action is permanently disabled. Use authenticated /api/flutterwave/payout or /api/paystack/payout.',
  };
}
