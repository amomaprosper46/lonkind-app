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
  AD_CURRENCY_RATES_FROM_USD,
  convertUsdToAdCurrency,
  MAX_AD_CREDIT_TOPUP_USD,
  MIN_AD_CREDIT_TOPUP_USD,
} from '@/lib/ads-schema';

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
 * POST /api/ads/credits/topup
 * Initializes a real-money Flutterwave checkout to top up a user's Lonkind Ads Credit balance.
 * Strictly real money — completely isolated from Virtual Coins (gifting only) and Creator Diamonds.
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'ads/credits/topup');
  if (!appCheck.ok) return appCheck.response;

  try {
    if (!FLW_SECRET_KEY || FLW_SECRET_KEY.includes('xxxxxxx')) {
      return NextResponse.json(
        { error: 'Ads Credit checkout is temporarily unavailable.' },
        { status: 503 }
      );
    }

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in to top up Ads Credit.' }, { status: 401 });
    }

    let decoded: any;
    try {
      decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const uid = decoded.uid as string;
    const rl = checkRateLimit({
      namespace: 'ads_credit_topup',
      key: uid,
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const body = await req.json().catch(() => null);
    const amountUsd = Number(Number(body?.amountUsd || 0).toFixed(2));
    if (
      !Number.isFinite(amountUsd) ||
      amountUsd < MIN_AD_CREDIT_TOPUP_USD ||
      amountUsd > MAX_AD_CREDIT_TOPUP_USD
    ) {
      return NextResponse.json(
        {
          error: `Top-up amount must be between $${MIN_AD_CREDIT_TOPUP_USD} and $${MAX_AD_CREDIT_TOPUP_USD.toLocaleString()} USD equivalent.`,
        },
        { status: 400 }
      );
    }

    const rawCurrency = String(body?.currency || 'USD').trim().toUpperCase();
    const currency =
      /^[A-Z]{3}$/.test(rawCurrency) && AD_CURRENCY_RATES_FROM_USD[rawCurrency]
        ? rawCurrency
        : 'USD';
    const expectedAmount = convertUsdToAdCurrency(amountUsd, currency);

    const userSnap = await adminDb.collection('users').doc(uid).get();
    const userData = userSnap.exists ? userSnap.data()! : {};
    const customerEmail = String(userData.email || decoded.email || '').trim();
    if (!customerEmail || !customerEmail.includes('@')) {
      return NextResponse.json(
        { error: 'Please add a valid email address before topping up Ads Credit.' },
        { status: 400 }
      );
    }
    const customerName = String(userData.name || decoded.name || 'Lonkind Advertiser').trim();

    const topupRef = adminDb.collection('ad_credit_topups').doc();
    const txRef = `LONKIND_ADCRED_${topupRef.id}_${Date.now()}`;
    const origin = resolveCanonicalOrigin(req);
    const redirectUrl = `${origin}/api/ads/credits/callback`;

    await topupRef.set({
      uid,
      payerHandle: userData.handle || userData.username || 'advertiser',
      amountUsd,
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
          purpose: 'lonkind_ad_credit_topup',
          topupId: topupRef.id,
          uid,
          amountUsd,
        },
        customizations: {
          title: 'Lonkind Ads Credit Top-Up',
          description: `Add $${amountUsd.toFixed(2)} USD Ads Credit for Photo & Video Promotions`,
          logo: 'https://lonkind.com/logo.png',
        },
      }),
    });

    const flwJson = await flwRes.json().catch(() => null);
    if (!flwRes.ok || flwJson?.status !== 'success' || !flwJson?.data?.link) {
      await topupRef.delete().catch(() => {});
      return NextResponse.json(
        { error: flwJson?.message || 'Unable to start Flutterwave Ads Credit checkout.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      paymentLink: flwJson.data.link,
      txRef,
      topupId: topupRef.id,
      amountUsd,
      amountLocal: expectedAmount,
      currency,
    });
  } catch (err: any) {
    console.error('[POST /api/ads/credits/topup] Error:', err);
    return NextResponse.json({ error: 'Unable to start Ads Credit top-up.' }, { status: 500 });
  }
}
