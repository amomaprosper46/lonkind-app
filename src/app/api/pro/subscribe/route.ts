import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/security-shield';
import {
  getProPlanPrice,
  PRO_CURRENCY_RATES_FROM_USD,
  PRO_PLANS,
  type ProPlanId,
} from '@/lib/pro-membership';
import {
  buildPromoRedemptionDocId,
  calculateProPromoDiscount,
  lookupProPromoCode,
  normalizePromoCode,
} from '@/lib/promo-codes';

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
 * Initializes a direct multi-currency Flutterwave checkout for Lonkind Pro Membership.
 * Virtual Coins are strictly reserved for gifting and are not accepted for Pro subscriptions.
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

    if (String(body.paymentMethod || '').toLowerCase() === 'coins') {
      return NextResponse.json(
        {
          error:
            'Virtual Coins are strictly for gifting. Lonkind Pro memberships are paid via Card, Bank Transfer, USSD, or Mobile Money.',
        },
        { status: 400 }
      );
    }

    const planId = String(body.planId || 'pro_monthly') as ProPlanId;
    const plan = PRO_PLANS[planId];
    if (!plan) {
      return NextResponse.json({ error: 'Please select a valid Lonkind Pro plan.' }, { status: 400 });
    }

    if (!FLW_SECRET_KEY || FLW_SECRET_KEY.includes('xxxxxxx')) {
      return NextResponse.json(
        { error: 'Payment gateway is temporarily unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }

    const rawCurrency = String(body.currency || 'USD').trim().toUpperCase();
    const currency =
      /^[A-Z]{3}$/.test(rawCurrency) && PRO_CURRENCY_RATES_FROM_USD[rawCurrency]
        ? rawCurrency
        : 'USD';
    const originalAmount = getProPlanPrice(plan, currency);
    let expectedAmount = originalAmount;
    let appliedPromoCode: string | null = null;
    let appliedDiscountPercent = 0;
    let appliedDiscountAmount = 0;

    const rawPromoInput = normalizePromoCode(body.promoCode);
    if (rawPromoInput) {
      const promo = lookupProPromoCode(rawPromoInput);
      if (!promo) {
        return NextResponse.json(
          { error: 'Invalid or expired promo code. Please remove it or enter a valid code.' },
          { status: 400 }
        );
      }
      if (promo.onePerUser) {
        const redemptionId = buildPromoRedemptionDocId(promo.code, uid);
        const existingRedemption = await adminDb
          .collection('promo_redemptions')
          .doc(redemptionId)
          .get();
        if (existingRedemption.exists) {
          return NextResponse.json(
            {
              error: `You have already redeemed ${promo.code} on this account (limit: 1 use per founder/member).`,
              alreadyRedeemed: true,
            },
            { status: 409 }
          );
        }
      }
      const discountCalc = calculateProPromoDiscount(originalAmount, currency, promo);
      expectedAmount = discountCalc.finalAmount;
      appliedPromoCode = promo.code;
      appliedDiscountPercent = discountCalc.discountPercent;
      appliedDiscountAmount = discountCalc.discountAmount;
    }

    const userSnap = await adminDb.collection('users').doc(uid).get();
    const userData = userSnap.exists ? userSnap.data()! : {};
    const customerEmail = String(userData.email || decoded.email || '').trim();
    if (!customerEmail || !customerEmail.includes('@')) {
      return NextResponse.json(
        { error: 'Please add a valid email address to your account before checkout.' },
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
      originalAmount,
      expectedAmount,
      promoCode: appliedPromoCode,
      promoDiscountPercent: appliedDiscountPercent,
      promoDiscountAmount: appliedDiscountAmount,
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
          promoCode: appliedPromoCode || '',
        },
        customizations: {
          title: 'Lonkind Pro Membership',
          description: appliedPromoCode
            ? `${plan.name} (${plan.billingLabel}) — ${appliedPromoCode} (${appliedDiscountPercent}% OFF)`
            : `${plan.name} (${plan.billingLabel}) — 20% Payout Fee & Priority Lonki AI`,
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
    console.error('[POST /api/pro/subscribe] Error:', err);
    return NextResponse.json({ error: 'Unable to process Lonkind Pro checkout.' }, { status: 500 });
  }
}
