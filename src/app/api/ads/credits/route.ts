import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

/**
 * GET /api/ads/credits
 * Returns the signed-in user's live Ads Credit balance (`adCreditUsd`) and recent
 * Ads Credit ledger history (top-ups, ad spends, and rejected-campaign refunds).
 */
export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in to view your Ads Credit.' }, { status: 401 });
    }

    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const [userSnap, ledgerSnap] = await Promise.all([
      adminDb.collection('users').doc(uid).get(),
      adminDb.collection('ad_credit_ledger').where('uid', '==', uid).limit(30).get(),
    ]);

    const adCreditUsd = Number(Number(userSnap.data()?.adCreditUsd || 0).toFixed(2));
    const history = ledgerSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          type: String(data.type || 'topup'),
          amountUsd: Number(data.amountUsd || 0),
          balanceAfterUsd: Number(data.balanceAfterUsd || 0),
          currencyPaid: data.currencyPaid || 'USD',
          amountPaid: Number(data.amountPaid || 0),
          description: String(data.description || ''),
          reference: String(data.reference || d.id),
          createdAt: data.createdAt?.toDate?.()?.toISOString?.() || null,
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    return NextResponse.json({
      adCreditUsd,
      history,
    });
  } catch (err: any) {
    console.error('[GET /api/ads/credits] Error:', err);
    return NextResponse.json({ error: 'Unable to load Ads Credit balance.' }, { status: 500 });
  }
}
