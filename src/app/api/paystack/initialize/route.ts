import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { assertEmailVerifiedForAction } from '@/lib/email-verification-gate';
import { assertAdultUserForAction } from '@/lib/age-gate-server';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import { CURRENCY_RATE_PER_COIN } from '@/lib/monetization-regions';
import { sanitizeInternalReturnPath } from '@/lib/coin-checkout-popup';
import {
  checkRateLimit,
  parseStrictPositiveInt,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/security-shield';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com';
const PAYSTACK_ALLOWED_PAYIN_CURRENCIES = new Set(['NGN', 'USD', 'GHS', 'KES', 'ZAR']);

function resolveCanonicalOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  if (host.includes('localhost') || host.includes('127.0.0.1')) {
    return req.nextUrl.origin;
  }
  return APP_URL.replace(/\/$/, '');
}

/**
 * POST: Authenticated Global Initialization Checkout Engine for Paystack
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'paystack/initialize');
  if (!appCheck.ok) return appCheck.response;
  try {
    if (!PAYSTACK_SECRET_KEY || PAYSTACK_SECRET_KEY.includes('xxxxxxx')) {
      return NextResponse.json(
        { error: 'Payment service is temporarily unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }

    // Strictly authenticate caller via Firebase ID token (never trust body.userId)
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Authentication required to start checkout.' }, { status: 401 });
    }
    let decodedToken: any;
    try {
      decodedToken = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }
    const userId = decodedToken.uid;

    const body = await req.json();
    const {
      email,
      amount,
      amountNaira,
      coins,
      coinsToCredit: rawCoins,
      currency = 'NGN',
      returnMode,
      returnPath,
    } = body;
    const finalAmount = Number(amount || amountNaira || 0);
    const coinsToCredit = parseStrictPositiveInt(Number(rawCoins || coins), 10_000_000);
    const customerEmail = String(decodedToken.email || email || '').trim();

    // Validate incoming parameters
    if (!customerEmail || !Number.isFinite(finalAmount) || finalAmount <= 0 || coinsToCredit === null) {
      return NextResponse.json({ error: 'Invalid checkout fields: email, positive amount, and positive integer coins required.' }, { status: 400 });
    }

    const cleanCurrency = String(currency || 'NGN').toUpperCase();
    if (!PAYSTACK_ALLOWED_PAYIN_CURRENCIES.has(cleanCurrency)) {
      return NextResponse.json(
        { error: `${cleanCurrency} payments are processed via Flutterwave. Please switch to Flutterwave checkout.` },
        { status: 400 }
      );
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

    const rate = CURRENCY_RATE_PER_COIN[cleanCurrency] || CURRENCY_RATE_PER_COIN['NGN'];
    
    // Allow bundle discount (up to 28%) + 20% first-time buyer bonus (floor = 0.55)
    const expectedMinAmount = Number((coinsToCredit * rate * 0.55).toFixed(2));
    if (finalAmount + 0.01 < expectedMinAmount) {
      console.warn(`[Paystack Init] Price check failed for user ${userId}. Expected min ${cleanCurrency} ${expectedMinAmount}, got ${finalAmount}`);
      return NextResponse.json({ error: 'Pricing mismatch detected. Transaction blocked.' }, { status: 400 });
    }

    const origin = resolveCanonicalOrigin(req);
    const isPopupMode = returnMode === 'popup';
    const safeReturnPath = sanitizeInternalReturnPath(returnPath);
    const callbackParams = new URLSearchParams();
    if (isPopupMode) callbackParams.set('mode', 'popup');
    if (safeReturnPath) callbackParams.set('returnPath', safeReturnPath);
    const callbackQuery = callbackParams.toString();
    const callbackUrl = `${origin}/api/paystack/callback${callbackQuery ? `?${callbackQuery}` : ''}`;

    /**
     * 2. Construct the Paystack Transaction Invoice
     */
    const paystackPayload = {
      email: customerEmail,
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
      callback_url: callbackUrl,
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