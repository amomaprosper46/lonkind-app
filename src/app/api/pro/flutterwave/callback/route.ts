import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { computeExtendedProExpiryMs, PRO_PLANS, resolveTimestampMs, type ProPlanId } from '@/lib/pro-membership';
import { buildPromoRedemptionDocId, normalizePromoCode } from '@/lib/promo-codes';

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
 * GET /api/pro/flutterwave/callback
 * Verifies a Lonkind Pro Flutterwave payment server-side and atomically activates Pro membership.
 */
export async function GET(req: NextRequest) {
  const origin = resolveCanonicalOrigin(req);
  const status = req.nextUrl.searchParams.get('status') || '';
  const txRef = req.nextUrl.searchParams.get('tx_ref') || '';
  const transactionId = req.nextUrl.searchParams.get('transaction_id') || '';

  if (status === 'cancelled' || !transactionId || !txRef.startsWith('LONKIND_PRO_')) {
    return NextResponse.redirect(`${origin}/settings/pro?proPayment=cancelled`);
  }

  if (!FLW_SECRET_KEY) {
    return NextResponse.redirect(`${origin}/settings/pro?proPayment=error`);
  }

  try {
    const verifyRes = await fetch(
      `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`,
      {
        headers: {
          Authorization: `Bearer ${FLW_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
      }
    );
    const verifyJson = await verifyRes.json().catch(() => null);
    if (
      !verifyRes.ok ||
      verifyJson?.status !== 'success' ||
      verifyJson?.data?.status !== 'successful' ||
      verifyJson?.data?.tx_ref !== txRef
    ) {
      return NextResponse.redirect(`${origin}/settings/pro?proPayment=failed`);
    }

    const flwData = verifyJson.data;
    const paidAmount = Number(flwData.amount || 0);
    const paidCurrency = String(flwData.currency || 'NGN').toUpperCase();

    const orderSnap = await adminDb
      .collection('pro_subscriptions')
      .where('txRef', '==', txRef)
      .limit(1)
      .get();

    if (orderSnap.empty) {
      return NextResponse.redirect(`${origin}/settings/pro?proPayment=failed`);
    }

    const orderDoc = orderSnap.docs[0];
    const orderData = orderDoc.data();
    const uid = String(orderData.uid || '');
    const planId = String(orderData.planId || 'pro_monthly') as ProPlanId;
    const plan = PRO_PLANS[planId] || PRO_PLANS.pro_monthly;
    const expectedAmount = Number(orderData.expectedAmount || 0);
    const expectedCurrency = String(orderData.currency || 'NGN').toUpperCase();

    if (!uid || paidCurrency !== expectedCurrency || paidAmount + 0.01 < expectedAmount) {
      return NextResponse.redirect(`${origin}/settings/pro?proPayment=mismatch`);
    }

    const userRef = adminDb.collection('users').doc(uid);
    const revenueRef = adminDb.collection('pro_revenue_ledger').doc(`flw_${transactionId}`);
    const orderPromoCode = normalizePromoCode(orderData.promoCode);
    const promoRedemptionRef = orderPromoCode
      ? adminDb.collection('promo_redemptions').doc(buildPromoRedemptionDocId(orderPromoCode, uid))
      : null;

    await adminDb.runTransaction(async (tx) => {
      const [freshOrder, freshUser, freshRev, freshPromoSnap] = await Promise.all([
        tx.get(orderDoc.ref),
        tx.get(userRef),
        tx.get(revenueRef),
        promoRedemptionRef ? tx.get(promoRedemptionRef) : Promise.resolve(null),
      ]);
      if (freshOrder.data()?.status === 'active' || freshRev.exists) {
        return; // Idempotent replay
      }
      const existingExpiryMs = freshUser.exists
        ? resolveTimestampMs(freshUser.data()?.proExpiresAt)
        : null;
      const nextExpiryMs = computeExtendedProExpiryMs(existingExpiryMs, plan.durationDays);
      const expiresTs = Timestamp.fromMillis(nextExpiryMs);

      tx.update(userRef, {
        isPro: true,
        proTier: 'pro',
        proPlan: plan.id,
        proExpiresAt: expiresTs,
        proActivatedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(orderDoc.ref, {
        status: 'active',
        flutterwaveTransactionId: String(transactionId),
        amountPaid: paidAmount,
        currencyPaid: paidCurrency,
        expiresAt: expiresTs,
        activatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(revenueRef, {
        provider: 'flutterwave',
        transactionId: String(transactionId),
        txRef,
        orderId: orderDoc.id,
        uid,
        planId: plan.id,
        promoCode: orderPromoCode || null,
        originalAmount: Number(orderData.originalAmount || expectedAmount),
        amount: paidAmount,
        currency: paidCurrency,
        createdAt: FieldValue.serverTimestamp(),
      });

      // Lock 1-time promo redemption permanently for this user upon successful checkout
      if (promoRedemptionRef && orderPromoCode && !freshPromoSnap?.exists) {
        tx.set(promoRedemptionRef, {
          code: orderPromoCode,
          uid,
          orderId: orderDoc.id,
          planId: plan.id,
          transactionId: String(transactionId),
          discountPercent: Number(orderData.promoDiscountPercent || 0),
          originalAmount: Number(orderData.originalAmount || expectedAmount),
          amountPaid: paidAmount,
          currency: paidCurrency,
          redeemedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.redirect(`${origin}/settings/pro?proPayment=success`);
  } catch (err) {
    console.error('[GET /api/pro/flutterwave/callback] Error:', err);
    return NextResponse.redirect(`${origin}/settings/pro?proPayment=error`);
  }
}
