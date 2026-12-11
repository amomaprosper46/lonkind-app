'use server';
/**
 * @fileOverview Legacy Genkit Coin Checkout Action (DISABLED / FAIL-CLOSED).
 * All coin purchases MUST execute through authenticated API routes:
 *   - POST /api/flutterwave/initialize
 *   - POST /api/paystack/initialize
 */

export type PurchaseCoinsInput = {
  userId: string;
  userEmail: string;
  coinAmount: number;
  currencyCode?: string;
};

export type PurchaseCoinsOutput = {
  success: boolean;
  message: string;
  authorizationUrl?: string;
};

export async function purchaseCoins(_input: PurchaseCoinsInput): Promise<PurchaseCoinsOutput> {
  return {
    success: false,
    message:
      'Legacy unauthenticated coin purchase action is permanently disabled. Use authenticated /api/flutterwave/initialize or /api/paystack/initialize.',
  };
}
