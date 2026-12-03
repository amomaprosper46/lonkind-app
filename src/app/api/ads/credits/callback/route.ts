import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';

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
 * GET /api/ads/credits/callback
 * Verifies a Flutterwave Ads Credit top-up server-side and atomically credits `users/{uid}.adCreditUsd`.
 */
export async function GET(req: NextRequest) {
  const origin = resolveCanonicalOrigin(req);
  const status = req.nextUrl.searchParams.get('status') || '';
  const txRef = req.nextUrl.searchParams.get('tx_ref') || '';
  const transactionId = req.nextUrl.searchParams.get('transaction_id') || '';

  if (status === 'cancelled' || !transactionId || !txRef.startsWith('LONKIND_ADCRED_')) {
    return NextResponse.redirect(`${origin}/settings/promotions?adCreditTopup=cancelled`);
  }

  if (!FLW_SECRET_KEY) {
    return NextResponse.redirect(`${origin}/settings/promotions?adCreditTopup=error`);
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
      return NextResponse.redirect(`${origin}/settings/promotions?adCreditTopup=failed`);
    }

    const flwData = verifyJson.data;
    const paidAmount = Number(flwData.amount || 0);
    const paidCurrency = String(flwData.currency || 'USD').toUpperCase();

    const topupSnap = await adminDb
      .collection('ad_credit_topups')
      .where('txRef', '==', txRef)
      .limit(1)
      .get();

    if (topupSnap.empty) {
      return NextResponse.redirect(`${origin}/settings/promotions?adCreditTopup=failed`);
    }

    const topupDoc = topupSnap.docs[0];
    const topupData = topupDoc.data();
    const uid = String(topupData.uid || '');
    const amountUsd = Number(Number(topupData.amountUsd || 0).toFixed(2));
    const expectedAmount = Number(topupData.expectedAmount || 0);
    const expectedCurrency = String(topupData.currency || 'USD').toUpperCase();

    if (!uid || amountUsd <= 0 || paidCurrency !== expectedCurrency || paidAmount + 0.01 < expectedAmount) {
      return NextResponse.redirect(`${origin}/settings/promotions?adCreditTopup=mismatch`);
    }

    const userRef = adminDb.collection('users').doc(uid);
    const ledgerRef = adminDb.collection('ad_credit_ledger').doc(`topup_${transactionId}`);
    const revRef = adminDb.collection('ad_revenue_ledger').doc(`adcred_${transactionId}`);

    await adminDb.runTransaction(async (tx) => {
      const [freshTopup, freshUser, freshLedger] = await Promise.all([
        tx.get(topupDoc.ref),
        tx.get(userRef),
        tx.get(ledgerRef),
      ]);
      if (freshTopup.data()?.status === 'completed' || freshLedger.exists) {
        return; // Idempotent replay protection
      }

      const prevCredit = Number(freshUser.exists ? freshUser.data()?.adCreditUsd || 0 : 0);
      const nextCredit = Number((prevCredit + amountUsd).toFixed(2));

      tx.set(
        userRef,
        {
          adCreditUsd: nextCredit,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      tx.update(topupDoc.ref, {
        status: 'completed',
        flutterwaveTransactionId: String(transactionId),
        amountPaid: paidAmount,
        currencyPaid: paidCurrency,
        completedAt: FieldValue.serverTimestamp(),
      });

      tx.set(ledgerRef, {
        uid,
        type: 'topup',
        amountUsd,
        balanceBeforeUsd: prevCredit,
        balanceAfterUsd: nextCredit,
        amountPaid: paidAmount,
        currencyPaid: paidCurrency,
        reference: txRef,
        transactionId: String(transactionId),
        description: `Ads Credit Top-Up (+$${amountUsd.toFixed(2)} USD via Flutterwave)`,
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.set(revRef, {
        transactionId: String(transactionId),
        txRef,
        type: 'direct_ad_revenue',
        provider: 'flutterwave',
        campaignId: `ad_credit_topup_${topupDoc.id}`,
        payerUid: uid,
        payerHandle: String(topupData.payerHandle || 'advertiser'),
        amount: paidAmount,
        currency: paidCurrency,
        status: 'settled',
        refundStatus: 'none',
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.redirect(
      `${origin}/settings/promotions?adCreditTopup=success&addedUsd=${encodeURIComponent(amountUsd.toFixed(2))}`
    );
  } catch (err) {
    console.error('[GET /api/ads/credits/callback] Error:', err);
    return NextResponse.redirect(`${origin}/settings/promotions?adCreditTopup=error`);
  }
}
