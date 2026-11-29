import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { assertEmailVerifiedForAction } from '@/lib/email-verification-gate';
import { assertAdultUserForAction } from '@/lib/age-gate-server';
import {
  checkRateLimit,
  parseStrictPositiveInt,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/security-shield';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com';

function resolveCanonicalOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  if (host.includes('localhost') || host.includes('127.0.0.1')) {
    return req.nextUrl.origin;
  }
  return APP_URL.replace(/\/$/, '');
}

/**
 * Supported Global Currency Rates (Price per coin in local currency)
 * 1 Coin = ~₦20 NGN | ~$0.02 USD | ~0.30 GHS | ~3.00 KES | ~£0.016 GBP | ~€0.018 EUR
 */
const CURRENCY_RATE_PER_COIN: Record<string, number> = {
  'NGN': 10,
  'USD': 0.01,
  'GHS': 0.15,
  'KES': 1.50,
  'GBP': 0.008,
  'EUR': 0.009,
  'ZAR': 0.18,
};

/**
 * POST: Secure Global Initialization Checkout Engine for Paystack
 */
export async function POST(req: NextRequest) {
  try {
    if (!PAYSTACK_SECRET_KEY || PAYSTACK_SECRET_KEY.includes('xxxxxxx')) {
      return NextResponse.json(
        { error: 'Payment service is temporarily unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const { email, userId, amount, amountNaira, coins, coinsToCredit: rawCoins, currency = 'NGN' } = body;
    const finalAmount = Number(amount || amountNaira || 0);
    const coinsToCredit = parseStrictPositiveInt(Number(rawCoins || coins), 10_000_000);

    // Validate incoming parameters
    if (!email || !userId || !Number.isFinite(finalAmount) || finalAmount <= 0 || coinsToCredit === null) {
      return NextResponse.json({ error: 'Invalid checkout fields: email, userId, positive amount, and positive integer coins required.' }, { status: 400 });
    }

    const rl = checkRateLimit({
      namespace: 'ps_coin_init',
      key: String(userId),
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    // Require verified email & 18+ age before unlocking coin purchases
    const [verificationGate, ageGate] = await Promise.all([
      assertEmailVerifiedForAction(String(userId), 'coin purchases'),
      assertAdultUserForAction(String(userId), 'purchasing coins'),
    ]);
    if (!verificationGate.allowed) {
      return NextResponse.json({ error: verificationGate.error }, { status: 403 });
    }
    if (!ageGate.allowed) {
      return NextResponse.json({ error: ageGate.error }, { status: 403 });
    }

    const cleanCurrency = currency.toUpperCase();
    const rate = CURRENCY_RATE_PER_COIN[cleanCurrency] || CURRENCY_RATE_PER_COIN['NGN'];
    
    // Allow bundle discount (up to 28%) + 20% first-time buyer bonus (floor = 0.55)
    const expectedMinAmount = Number((coinsToCredit * rate * 0.55).toFixed(2));
    if (finalAmount + 0.01 < expectedMinAmount) {
      console.warn(`[Paystack Init] Price check failed for user ${userId}. Expected min ${cleanCurrency} ${expectedMinAmount}, got ${finalAmount}`);
      return NextResponse.json({ error: 'Pricing mismatch detected. Transaction blocked.' }, { status: 400 });
    }

    const origin = resolveCanonicalOrigin(req);

    /**
     * 2. Construct the Paystack Transaction Invoice
     */
    const paystackPayload = {
      email,
      amount: Math.round(finalAmount * 100), // Convert authenticated currency to sub-units (kobo/cents)
      currency: cleanCurrency,
      metadata: {
        userId,
        coinAmount: coinsToCredit, 
        purpose: 'coin_purchase',
        custom_fields: [
          { display_name: 'User ID', variable_name: 'userId', value: userId },
          { display_name: 'Coins Allocated', variable_name: 'coinAmount', value: String(coinsToCredit) },
        ],
      },
      callback_url: `${origin}/api/paystack/callback`,
    };

    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(paystackPayload),
    });

    const data = await response.json();

    if (!data.status) {
      console.error('[Paystack Core Rejection Details]:', data.message);
      return NextResponse.json({ error: data.message || 'Payment initiation rejected by settlement server.' }, { status: 400 });
    }

    // Immediately save transaction reference to Firestore so history is permanently recorded
    try {
      await adminDb.collection('transactions').doc(data.data.reference).set({
        id: data.data.reference,
        userId,
        paystackReference: data.data.reference,
        amount: finalAmount,
        amountNaira: finalAmount,
        currency: cleanCurrency,
        coinsAdded: Number(coinsToCredit),
        status: 'pending',
        type: 'coin_purchase',
        time: FieldValue.serverTimestamp(),
      });
    } catch (dbError) {
      console.error('Failed to pre-save pending transaction reference:', dbError);
    }

    return NextResponse.json({
      authorizationUrl: data.data.authorization_url,
      accessCode: data.data.access_code,
      reference: data.data.reference,
    });

  } catch (error: any) {
    console.error('Critical Paystack initial checkout loop collapse:', error);
    return NextResponse.json({ error: 'An unexpected checkout failure occurred.' }, { status: 500 });
  }
}