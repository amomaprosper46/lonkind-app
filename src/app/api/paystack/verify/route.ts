import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { settleCoinPurchaseWithFirstTimeBonus } from '@/lib/first-purchase-bonus';
import { CURRENCY_RATE_PER_COIN } from '@/lib/monetization-regions';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';

async function verifyAndSettlePaystackReference(
  reference: string,
  expectedUid?: string,
  req?: NextRequest
) {
  if (!PAYSTACK_SECRET_KEY || PAYSTACK_SECRET_KEY.includes('xxxxxxx')) {
    return { ok: false as const, status: 503, error: 'Paystack not configured' };
  }

  const verifyResponse = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
      },
    }
  );

  const verifyData = await verifyResponse.json();

  if (!verifyData.status || verifyData.data?.status !== 'success') {
    return {
      ok: false as const,
      status: 400,
      error: 'Payment verification failed',
      details: verifyData.data?.gateway_response,
    };
  }

  const { userId, coinAmount } = verifyData.data.metadata || {};
  const amountPaid = Number(verifyData.data.amount || 0) / 100;
  const currency = (verifyData.data.currency || 'NGN').toUpperCase();

  if (!userId || !coinAmount || Number(coinAmount) <= 0) {
    return { ok: false as const, status: 400, error: 'Invalid payment metadata' };
  }

  if (expectedUid && String(userId) !== expectedUid) {
    if (req) {
      await writeSecurityAuditLog({
        action: 'payment_verify_owner_blocked',
        actorUid: expectedUid,
        ipAddress: getClientIp(req),
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: '/api/paystack/verify', reference },
      });
    }
    return {
      ok: false as const,
      status: 403,
      error: 'You are not authorized to verify this payment.',
    };
  }

  const numCoins = Number(coinAmount);
  const rate = CURRENCY_RATE_PER_COIN[currency] || CURRENCY_RATE_PER_COIN['NGN'];
  const expectedMinAmount = Number((numCoins * rate * 0.55).toFixed(2));

  if (amountPaid + 0.01 < expectedMinAmount) {
    console.error(
      `[Paystack Verify] Fraud/tamper detected for user ${userId}. Paid ${currency} ${amountPaid}, expected minimum ${expectedMinAmount} for ${numCoins} coins.`
    );
    if (req) {
      await writeSecurityAuditLog({
        action: 'payment_amount_mismatch_blocked',
        actorUid: expectedUid || String(userId),
        ipAddress: getClientIp(req),
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: '/api/paystack/verify', reference, currency, amountPaid, expectedMinAmount },
      });
    }
    return {
      ok: false as const,
      status: 400,
      error: 'Payment amount does not match coins requested',
    };
  }

  const txResult = await settleCoinPurchaseWithFirstTimeBonus(adminDb, {
    gateway: 'paystack',
    providerTransactionId: String(verifyData.data.id || reference),
    reference,
    userId,
    baseCoins: numCoins,
    amountPaid,
    currency,
    purpose: 'coin_purchase',
    source: 'paystack_verify',
  });

  return { ok: true as const, txResult };
}

export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'paystack/verify');
  if (!appCheck.ok) return appCheck.response;

  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json({ error: 'Authentication required to verify payment.' }, { status: 401 });
    }

    let verifiedUid: string;
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      verifiedUid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Invalid or expired authentication token.' }, { status: 401 });
    }

    const rl = checkRateLimit({
      namespace: 'paystack_verify',
      key: verifiedUid,
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => ({}));
    const reference = String(body?.reference || '').trim();
    if (!reference) {
      return NextResponse.json({ error: 'Missing payment reference' }, { status: 400 });
    }

    const outcome = await verifyAndSettlePaystackReference(reference, verifiedUid, req);
    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.error, ...(outcome.details ? { details: outcome.details } : {}) },
        { status: outcome.status }
      );
    }

    const { txResult } = outcome;
    if (txResult.alreadyProcessed) {
      return NextResponse.json({
        success: true,
        message: 'Already processed',
        alreadyProcessed: true,
        coinsAdded: txResult.totalCoinsCredited,
        baseCoins: txResult.baseCoins,
        bonusCoins: txResult.bonusCoins,
      });
    }

    return NextResponse.json({
      success: true,
      journalId: txResult.journalId,
      message:
        txResult.bonusCoins > 0
          ? `Successfully credited ${txResult.baseCoins.toLocaleString()} coins + ${txResult.bonusCoins.toLocaleString()} First-Time Bonus coins!`
          : `Successfully credited ${txResult.totalCoinsCredited.toLocaleString()} coins to your account!`,
      coinsAdded: txResult.totalCoinsCredited,
      baseCoins: txResult.baseCoins,
      bonusCoins: txResult.bonusCoins,
    });
  } catch (error: any) {
    console.error('Paystack verify error:', error);
    return NextResponse.json(
      { error: 'Could not verify payment right now. Please try again.' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const rl = checkRateLimit({
    namespace: 'paystack_verify_redirect',
    key: getClientIp(req),
    ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
  });
  if (!rl.allowed) {
    return NextResponse.redirect(new URL('/?payment=failed&reason=rate_limited', req.url));
  }

  const { searchParams } = new URL(req.url);
  const reference = searchParams.get('reference');
  const trxref = searchParams.get('trxref');
  const ref = (reference || trxref || '').trim();

  if (!ref) {
    return NextResponse.redirect(new URL('/?payment=failed', req.url));
  }

  try {
    const outcome = await verifyAndSettlePaystackReference(ref, undefined, req);
    if (outcome.ok) {
      return NextResponse.redirect(
        new URL(`/?payment=success&coins=${outcome.txResult.totalCoinsCredited}`, req.url)
      );
    }
    return NextResponse.redirect(new URL('/?payment=failed', req.url));
  } catch {
    return NextResponse.redirect(new URL('/?payment=failed', req.url));
  }
}
