'use server';
/**
 * @fileOverview Legacy Genkit Tipping Action (DISABLED / FAIL-CLOSED).
 * All coin gifts MUST execute through authenticated, double-entry API routes:
 *   - POST /api/wallet/send-gift
 */

export type SendTipInput = {
  fromUserId: string;
  toUserId: string;
  coinAmount: number;
  giftName: string;
  giftEmoji: string;
  spaceId?: string;
};

export type SendTipOutput = {
  success: boolean;
  message: string;
};

export async function sendTip(_input: SendTipInput): Promise<SendTipOutput> {
  return {
    success: false,
    message:
      'Legacy unauthenticated tipping action is permanently disabled. Use authenticated /api/wallet/send-gift.',
  };
}
