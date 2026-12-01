import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/security-shield';
import {
  buildIdempotencyKey,
  commitDoubleEntryJournalInTx,
  type DoubleEntryLeg,
} from '@/lib/ledger';
import {
  computeExtendedProExpiryMs,
  getProPlanPrice,
  PRO_CURRENCY_RATES_FROM_NGN,
  PRO_PLANS,
  resolveTimestampMs,
  type ProPlanId,
} from '@/lib/pro-membership';

export const dynamic = 'force-dynamic';

const FLW_SECRET_KEY = process.env.FLW_SECRET_KEY || process.env.FLUTTERWAVE_SECRET_KEY || '';
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com';

function resolveCanonicalOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  if (host.includes('localhost') || host.includes('127.0.0.1')) {
    return req.nextUrl.origin;
  }
  return APP_URL.replace(/\/$/, '');
}

/**
 * POST /api/pro/subscribe
 * Subscribes or extends Lonkind Pro Membership using either:
 *  - `paymentMethod: 'coins'` (instant atomic ACID Double-Entry Ledger debit)
 *  - `paymentMethod: 'flutterwave'` (direct multi-currency Card/Bank/USSD/MoMo checkout)
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'pro/subscribe');
  if (!appCheck.ok) return appCheck.response;

  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in to subscribe to Lonkind Pro.' }, { status: 401 });
    }

    let decoded: any;
    try {
      decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const uid = decoded.uid as string;
    const rl = checkRateLimit({
      namespace: 'pro_subscribe',
      key: uid,
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const planId = String(body.planId || 'pro_monthly') as ProPlanId;
    const plan = PRO_PLANS[planId];
    if (!plan) {
      return NextResponse.json({ error: 'Please select a valid Lonkind Pro plan.' }, { status: 400 });
    }

    const paymentMethod = body.paymentMethod === 'flutterwave' ? 'flutterwave' : 'coins';

    // ── OPTION A: Instant Coin Subscription (ACID Double-Entry Ledger) ──
    if (paymentMethod === 'coins') {
      const userRef = adminDb.collection('users').doc(uid);
      const orderRef = adminDb.collection('pro_subscriptions').doc();
      const txRef = adminDb.collection('transactions').doc();
      const nowMs = Date.now();
      let newCoinBalance = 0;
      let newExpiresAtMs = nowMs;

      await adminDb.runTransaction(async (tx) => {
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists) {
          throw new Error('USER_NOT_FOUND');
        }
        const userData = userSnap.data()!;
        const currentCoins = Math.floor(Number(userData.coins || 0));
        if (currentCoins < plan.coins) {
          const err: any = new Error('INSUFFICIENT_COINS');
          err.code = 'INSUFFICIENT_COINS';
          err.requiredCoins = plan.coins;
          err.currentCoins = currentCoins;
          throw err;
        }

        newCoinBalance = currentCoins - plan.coins;
        const existingExpiryMs = resolveTimestampMs(userData.proExpiresAt);
        newExpiresAtMs = computeExtendedProExpiryMs(existingExpiryMs, plan.durationDays, nowMs);
        const expiresTs = Timestamp.fromMillis(newExpiresAtMs);

        const legs: DoubleEntryLeg[] = [
          {
            accountId: uid,
            accountKind: 'USER',
            asset: 'COINS',
            direction: 'DEBIT',
            amount: plan.coins,
            balanceBefore: currentCoins,
            balanceAfter: newCoinBalance,
          },
          {
            accountId: 'LONKIND_PRO_REVENUE_COINS',
            accountKind: 'SYSTEM_TREASURY',
            asset: 'COINS',
            direction: 'CREDIT',
            amount: plan.coins,
            balanceBefore: 0,
            balanceAfter: plan.coins,
          },
        ];

        commitDoubleEntryJournalInTx(adminDb, tx, {
          journalType: 'PRO_SUBSCRIPTION',
          idempotencyKey: buildIdempotencyKey('pro_sub', orderRef.id, uid),
          reference: orderRef.id,
          actorUid: uid,
          description: `${plan.name} activated (${plan.coins} Coins)`,
          legs,
          metadata: {
            planId: plan.id,
            durationDays: plan.durationDays,
            paymentMethod: 'coins',
          },
        });

        tx.update(userRef, {
          coins: newCoinBalance,
          isPro: true,
          proTier: 'pro',
          proPlan: plan.id,
          proExpiresAt: expiresTs,
          proActivatedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.set(orderRef, {
          uid,
          planId: plan.id,
          planName: plan.name,
          paymentMethod: 'coins',
          coinsSpent: plan.coins,
          status: 'active',
          expiresAt: expiresTs,
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(txRef, {
          userId: uid,
          type: 'pro_subscription',
          status: 'completed',
          coins: -plan.coins,
          amountCoins: plan.coins,
          planId: plan.id,
          description: `${plan.name} (${plan.coins} Coins)`,
          withdrawable: false,
          countsTowardCreatorPayout: false,
          time: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      return NextResponse.json({
        success: true,
        planId: plan.id,
        remainingCoins: newCoinBalance,
        proExpiresAt: new Date(newExpiresAtMs).toISOString(),
        message: `${plan.name} is now active! Enjoy 150 daily Lonki AI messages and 20% creator payout fees.`,
      });
    }

    // ── OPTION B: Direct Flutterwave Checkout (Multi-Currency) ──
    if (!FLW_SECRET_KEY || FLW_SECRET_KEY.includes('xxxxxxx')) {
      return NextResponse.json(
        { error: 'Direct card/bank checkout is temporarily unavailable. You can subscribe instantly with Coins.' },
        { status: 503 }
      );
    }

    const rawCurrency = String(body.currency || 'NGN').trim().toUpperCase();
    const currency =
      /^[A-Z]{3}$/.test(rawCurrency) && PRO_CURRENCY_RATES_FROM_NGN[rawCurrency]
        ? rawCurrency
        : 'NGN';
    const expectedAmount = getProPlanPrice(plan, currency);

    const userSnap = await adminDb.collection('users').doc(uid).get();
    const userData = userSnap.exists ? userSnap.data()! : {};
    const customerEmail = String(userData.email || decoded.email || '').trim();
    if (!customerEmail || !customerEmail.includes('@')) {
      return NextResponse.json(
        { error: 'Please add a valid email address to your account before card checkout.' },
        { status: 400 }
      );
    }
    const customerName = String(userData.name || decoded.name || 'Lonkind Member').trim();

    const orderRef = adminDb.collection('pro_subscriptions').doc();
    const txRef = `LONKIND_PRO_${orderRef.id}_${Date.now()}`;
    const origin = resolveCanonicalOrigin(req);
    const redirectUrl = `${origin}/api/pro/flutterwave/callback`;

    await orderRef.set({
      uid,
      planId: plan.id,
      planName: plan.name,
      durationDays: plan.durationDays,
      paymentMethod: 'flutterwave',
      expectedAmount,
      currency,
      txRef,
      status: 'pending_payment',
      createdAt: FieldValue.serverTimestamp(),
    });

    const paymentOptions =
      currency === 'NGN'
        ? 'card,banktransfer,ussd'
        : currency === 'GHS' || currency === 'KES'
        ? 'card,mobilemoney'
        : 'card';

    const flwRes = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${FLW_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tx_ref: txRef,
        amount: expectedAmount,
        currency,
        payment_options: paymentOptions,
        redirect_url: redirectUrl,
        customer: {
          email: customerEmail,
          name: customerName,
        },
        meta: {
          purpose: 'lonkind_pro_membership',
          orderId: orderRef.id,
          uid,
          planId: plan.id,
        },
        customizations: {
          title: 'Lonkind Pro Membership',
          description: `${plan.name} — 150 Daily AI + 20% Payout Fee`,
          logo: 'https://lonkind.com/logo.png',
        },
      }),
    });

    const flwJson = await flwRes.json().catch(() => null);
    if (!flwRes.ok || flwJson?.status !== 'success' || !flwJson?.data?.link) {
      await orderRef.delete().catch(() => {});
      return NextResponse.json(
        { error: flwJson?.message || 'Unable to start Flutterwave Pro checkout.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      paymentLink: flwJson.data.link,
      txRef,
      orderId: orderRef.id,
    });
  } catch (err: any) {
    if (err?.code === 'INSUFFICIENT_COINS') {
      return NextResponse.json(
        {
          error: `You need ${err.requiredCoins.toLocaleString()} Coins for this plan (current balance: ${err.currentCoins.toLocaleString()} Coins).`,
          code: 'INSUFFICIENT_COINS',
          requiredCoins: err.requiredCoins,
          currentCoins: err.currentCoins,
        },
        { status: 402 }
      );
    }
    if (err?.message === 'USER_NOT_FOUND') {
      return NextResponse.json({ error: 'Account profile not found.' }, { status: 404 });
    }
    console.error('[POST /api/pro/subscribe] Error:', err);
    return NextResponse.json({ error: 'Unable to process Lonkind Pro subscription.' }, { status: 500 });
  }
}
