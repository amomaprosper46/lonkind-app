import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { settleCoinPurchaseWithFirstTimeBonus } from '@/lib/first-purchase-bonus';
import { CURRENCY_RATE_PER_COIN } from '@/lib/monetization-regions';
import { buildPopupCheckoutCallbackResponse } from '@/lib/coin-checkout-popup';

const FLW_SECRET_KEY = process.env.FLW_SECRET_KEY || process.env.FLUTTERWAVE_SECRET_KEY || '';
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com';

function resolveCanonicalOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  if (host.includes('localhost') || host.includes('127.0.0.1')) {
    return req.nextUrl.origin;
  }
  return APP_URL.replace(/\/$/, '');
}

export async function GET(req: NextRequest) {
  const origin = resolveCanonicalOrigin(req);
  const { searchParams } = new URL(req.url);
  const status = searchParams.get('status');
  const txRef = searchParams.get('tx_ref');
  const transactionId = searchParams.get('transaction_id');
  const isPopupMode = searchParams.get('mode') === 'popup';
  const returnPath = searchParams.get('returnPath');

  const respondFailure = (reason: string, type: 'failed' | 'error' = 'failed') => {
    if (isPopupMode) {
      return buildPopupCheckoutCallbackResponse({
        status: 'failed',
        reason,
        returnPath,
        origin,
      });
    }
    return NextResponse.redirect(
      `${origin}/settings/wallet?payment=${type}&reason=${encodeURIComponent(reason)}`
    );
  };

  if (status && status !== 'successful' && status !== 'completed') {
    return respondFailure(status);
  }

  if (!txRef && !transactionId) {
    return respondFailure('no_reference');
  }

  try {
    if (!FLW_SECRET_KEY || FLW_SECRET_KEY.includes('xxxxxxx')) {
      console.error('[Flutterwave Callback Error]: FLW_SECRET_KEY missing');
      return respondFailure('gateway_offline');
    }

    const verifyUrl = transactionId
      ? `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`
      : `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef!)}`;

    const verifyResponse = await fetch(verifyUrl, {
      headers: {
        Authorization: `Bearer ${FLW_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
    });

    const verifyData = await verifyResponse.json();

    if (verifyData.status !== 'success' || verifyData.data?.status !== 'successful') {
      console.warn('[Flutterwave Callback Verification Failure]:', verifyData.message);
      return respondFailure('verification_failed');
    }

    const txData = verifyData.data;
    const meta = txData.meta || {};
    let userId = meta.userId;
    let numCoins = Number(meta.coinAmount || meta.coins || 0);
    const amountPaid = Number(txData.amount || 0);
    const currency = txData.currency || 'NGN';
    const referenceId = String(txData.tx_ref || txRef || transactionId);

    // Fallback: recover userId / coinsAdded from pre-saved pending `transactions/{referenceId}` doc
    if (!userId || !numCoins) {
      const pendingSnap = await adminDb.collection('transactions').doc(referenceId).get();
      if (pendingSnap.exists) {
        const p = pendingSnap.data() || {};
        if (!userId && p.userId) userId = p.userId;
        if (!numCoins && p.coinsAdded) numCoins = Number(p.coinsAdded);
      }
    }

    if (!userId || !numCoins || numCoins <= 0) {
      console.error('[Flutterwave Callback Missing Metadata]:', txData.meta);
      return respondFailure('invalid_metadata');
    }

    // Cross-check paid amount against expected currency rate floor (prevents amount tampering)
    const cleanCurrency = String(currency || 'NGN').toUpperCase();
    const unitRate = CURRENCY_RATE_PER_COIN[cleanCurrency] || CURRENCY_RATE_PER_COIN.NGN;
    const expectedMinAmount = Number((numCoins * unitRate * 0.55).toFixed(2));
    if (amountPaid + 0.01 < expectedMinAmount) {
      console.error(
        `[Flutterwave Callback Amount Mismatch] Paid ${cleanCurrency} ${amountPaid}, min expected ${expectedMinAmount} for ${numCoins} coins`
      );
      return respondFailure('amount_mismatch');
    }

    const settled = await settleCoinPurchaseWithFirstTimeBonus(adminDb, {
      gateway: 'flutterwave',
      providerTransactionId: String(txData.id || transactionId || referenceId),
      reference: referenceId,
      userId,
      baseCoins: numCoins,
      amountPaid,
      currency: cleanCurrency,
      purpose: meta.purpose || 'coin_purchase',
      source: 'flutterwave_callback',
    });

    if (isPopupMode) {
      return buildPopupCheckoutCallbackResponse({
        status: 'success',
        coins: settled.totalCoinsCredited,
        bonus: settled.bonusCoins,
        reference: referenceId,
        returnPath,
        origin,
      });
    }

    const bonusParam = settled.bonusCoins > 0 ? `&bonus=${settled.bonusCoins}` : '';
    return NextResponse.redirect(
      `${origin}/settings/wallet?payment=success&coins=${settled.totalCoinsCredited}${bonusParam}&reference=${encodeURIComponent(referenceId)}`
    );
  } catch (error: any) {
    console.error('[Flutterwave Callback Exception]:', error);
    return respondFailure('processing_exception', 'error');
  }
}
