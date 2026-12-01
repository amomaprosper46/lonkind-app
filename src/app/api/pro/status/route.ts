import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { resolveProEntitlements } from '@/lib/pro-membership';
import { readDailyLonkiAiUsage } from '@/lib/ai-quota-server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/pro/status
 * Returns the authenticated user's Lonkind Pro entitlement, expiry, payout fee tier,
 * Coin balance, and today's Lonki AI daily usage vs limit.
 */
export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in to view Pro status.' }, { status: 401 });
    }

    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const [userSnap, aiUsage] = await Promise.all([
      adminDb.collection('users').doc(uid).get(),
      readDailyLonkiAiUsage(uid),
    ]);

    const userData = userSnap.exists ? userSnap.data()! : {};
    const entitlements = resolveProEntitlements(userData);

    return NextResponse.json({
      isPro: entitlements.isPro,
      tier: entitlements.tier,
      proPlan: entitlements.proPlan,
      proExpiresAt: entitlements.proExpiresAtMs
        ? new Date(entitlements.proExpiresAtMs).toISOString()
        : null,
      daysRemaining: entitlements.daysRemaining,
      payoutFeePercent: Math.round(entitlements.payoutFeeRate * 100),
      creatorKeepPercent: Math.round(entitlements.creatorKeepRate * 100),
      priorityPayoutQueue: entitlements.priorityPayoutQueue,
      userCoins: Math.floor(Number(userData.coins || 0)),
      aiQuota: {
        dayKey: aiUsage.dayKey,
        used: aiUsage.used,
        limit: entitlements.dailyAiLimit,
        remaining: Math.max(0, entitlements.dailyAiLimit - aiUsage.used),
      },
    });
  } catch (err: any) {
    console.error('[GET /api/pro/status] Error:', err);
    return NextResponse.json({ error: 'Unable to load Pro membership status.' }, { status: 500 });
  }
}
