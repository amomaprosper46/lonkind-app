import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  buildReferralInviteUrl,
  buildWhatsAppReferralShareUrl,
  getNextAmbassadorTier,
  getUnlockedAmbassadorTiers,
} from '@/lib/referrals';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!adminAuth || !adminDb) {
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;

    const [userSnap, recentSnap] = await Promise.all([
      adminDb.collection('users').doc(uid).get(),
      adminDb
        .collection('referrals')
        .where('referrerUid', '==', uid)
        .limit(15)
        .get()
        .catch(() => null),
    ]);

    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const handle = String(userData.handle || '').trim();
    const name = String(userData.name || 'Lonkind Creator').trim();
    const verifiedReferralCount = Math.max(0, Number(userData.verifiedReferralCount || 0));

    const recentInvites = recentSnap
      ? recentSnap.docs.map((d) => {
          const r = d.data() || {};
          return {
            uid: d.id,
            name: String(r.referredName || 'Member'),
            handle: String(r.referredHandle || 'member'),
            createdAtMs: r.createdAt?.toMillis ? r.createdAt.toMillis() : 0,
          };
        })
      : [];

    recentInvites.sort((a, b) => b.createdAtMs - a.createdAtMs);

    return NextResponse.json({
      handle,
      name,
      inviteUrl: buildReferralInviteUrl(handle),
      whatsappUrl: buildWhatsAppReferralShareUrl(handle, name),
      verifiedReferralCount,
      unlockedTiers: getUnlockedAmbassadorTiers(verifiedReferralCount),
      nextTier: getNextAmbassadorTier(verifiedReferralCount),
      referredByHandle: typeof userData.referredByHandle === 'string' ? userData.referredByHandle : null,
      recentInvites: recentInvites.slice(0, 8),
    });
  } catch (err: any) {
    console.error('[Referrals Stats API] Error:', err);
    return NextResponse.json({ error: 'Failed to load referral stats.' }, { status: 500 });
  }
}
