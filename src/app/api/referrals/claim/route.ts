import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { checkRateLimit, getClientIp } from '@/lib/security-shield';
import { validateLegitEmail } from '@/lib/gmail-validation';
import {
  AMBASSADOR_TIERS,
  INVITEE_WELCOME_XP,
  REFERRER_XP_PER_INVITE,
  normalizeReferralHandle,
  validateReferralEligibility,
} from '@/lib/referrals';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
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
    const callerUid = decoded.uid;

    const ip = getClientIp(request);
    const userRl = checkRateLimit({
      namespace: 'referral_claim_uid',
      key: callerUid,
      maxRequests: 6,
      windowMs: 60_000,
    });
    if (!userRl.allowed) {
      return NextResponse.json(
        { error: 'Too many attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(userRl.retryAfterSeconds) } }
      );
    }

    const ipRl = checkRateLimit({
      namespace: 'referral_claim_ip',
      key: ip,
      maxRequests: 10,
      windowMs: 24 * 60 * 60 * 1000,
    });
    if (!ipRl.allowed) {
      return NextResponse.json(
        { error: 'Referral claim limit reached from this network today.' },
        { status: 429, headers: { 'Retry-After': String(ipRl.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const cleanHandle = normalizeReferralHandle(body.referrerHandle || body.ref || '');
    if (!cleanHandle) {
      return NextResponse.json({ error: 'Invalid referral handle.' }, { status: 400 });
    }

    // Look up inviter by handle
    const inviterSnap = await adminDb
      .collection('users')
      .where('handle', '==', cleanHandle)
      .limit(1)
      .get();

    if (inviterSnap.empty) {
      return NextResponse.json({ error: 'Inviter account not found.' }, { status: 404 });
    }

    const referrerDoc = inviterSnap.docs[0]!;
    const referrerUid = referrerDoc.id;

    const callerRef = adminDb.collection('users').doc(callerUid);
    const referrerRef = adminDb.collection('users').doc(referrerUid);
    const referralRecordRef = adminDb.collection('referrals').doc(callerUid);

    type ReferralTxOutcome =
      | { ok: true; referrerHandle: string; inviteeXp: number; newReferrerCount: number }
      | { ok: false; reason: string; status: number };

    const outcome: ReferralTxOutcome = await adminDb.runTransaction(async (tx: any): Promise<ReferralTxOutcome> => {
      const [referralSnap, callerSnap, freshReferrerSnap] = await Promise.all([
        tx.get(referralRecordRef),
        tx.get(callerRef),
        tx.get(referrerRef),
      ]);

      const callerData = callerSnap.exists ? callerSnap.data() || {} : {};
      const referrerData = freshReferrerSnap.exists ? freshReferrerSnap.data() || {} : {};

      const callerEmail = String(callerData.email || decoded.email || '').trim().toLowerCase();
      const referrerEmail = String(referrerData.email || '').trim().toLowerCase();
      const callerCheck = callerEmail ? validateLegitEmail(callerEmail) : null;
      const referrerCheck = referrerEmail ? validateLegitEmail(referrerEmail) : null;
      const callerCanon = callerCheck && callerCheck.valid ? callerCheck.canonicalEmail : '';
      const referrerCanon = referrerCheck && referrerCheck.valid ? referrerCheck.canonicalEmail : '';

      const callerPhone = String(decoded.phone_number || callerData.phoneNumber || callerData.phone || '').trim();
      const referrerPhone = String(referrerData.phoneNumber || referrerData.phone || '').trim();
      const callerEmailVerified = Boolean(decoded.email_verified === true || callerData.emailVerified === true);
      const callerPhoneVerified = Boolean(callerPhone && callerData.phoneVerified === true);
      const alreadyReferred = referralSnap.exists || Boolean(callerData.referredByUid);

      const eligibility = validateReferralEligibility({
        callerUid,
        callerEmailVerified,
        callerPhoneVerified,
        callerCanonicalEmail: callerCanon,
        referrerCanonicalEmail: referrerCanon,
        callerCanonicalPhone: callerPhone,
        referrerCanonicalPhone: referrerPhone,
        referrerUid,
        alreadyReferred,
      });

      if (!eligibility.ok) {
        return eligibility;
      }

      const prevCount = Math.max(0, Number(referrerData.verifiedReferralCount || 0));
      const nextCount = prevCount + 1;
      const crossedTier = AMBASSADOR_TIERS.find((t) => t.requiredInvites === nextCount);
      const totalReferrerXp = REFERRER_XP_PER_INVITE + (crossedTier ? crossedTier.xpBonus : 0);
      const badges: string[] = Array.isArray(referrerData.ambassadorBadges)
        ? [...referrerData.ambassadorBadges]
        : [];
      if (crossedTier && !badges.includes(crossedTier.label)) {
        badges.push(crossedTier.label);
      }

      // 1. Record immutable verified referral ledger doc
      tx.set(referralRecordRef, {
        referredUid: callerUid,
        referredHandle: String(callerData.handle || 'member'),
        referredName: String(callerData.name || 'New Member'),
        referrerUid,
        referrerHandle: String(referrerData.handle || cleanHandle),
        status: 'verified',
        referrerXpAwarded: totalReferrerXp,
        inviteeXpAwarded: INVITEE_WELCOME_XP,
        createdAt: FieldValue.serverTimestamp(),
      });

      // 2. Credit inviter non-cashable XP + referral count + Ambassador badge + warm follow
      tx.set(
        referrerRef,
        {
          verifiedReferralCount: nextCount,
          xp: FieldValue.increment(totalReferrerXp),
          ambassadorBadges: badges,
          followersCount: FieldValue.increment(1),
        },
        { merge: true }
      );

      // 3. Mark invitee attribution + award welcome XP + warm follow
      tx.set(
        callerRef,
        {
          referredByUid: referrerUid,
          referredByHandle: String(referrerData.handle || cleanHandle),
          xp: FieldValue.increment(INVITEE_WELCOME_XP),
          followingCount: FieldValue.increment(1),
        },
        { merge: true }
      );

      // 4. Auto-connect invitee -> inviter following so Day-1 Home Feed isn't blank
      tx.set(
        callerRef.collection('following').doc(referrerUid),
        {
          uid: referrerUid,
          name: String(referrerData.name || cleanHandle),
          handle: String(referrerData.handle || cleanHandle),
          avatarUrl: String(referrerData.avatarUrl || ''),
          followedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      tx.set(
        referrerRef.collection('followers').doc(callerUid),
        {
          uid: callerUid,
          name: String(callerData.name || 'New Member'),
          handle: String(callerData.handle || 'member'),
          avatarUrl: String(callerData.avatarUrl || ''),
          followedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      // 5. Notify inviter of verified signup & XP earned
      tx.set(referrerRef.collection('notifications').doc(`ref_${callerUid}`), {
        type: 'referral_verified',
        fromUser: {
          uid: callerUid,
          name: String(callerData.name || 'New Member'),
          handle: String(callerData.handle || 'member'),
          avatarUrl: String(callerData.avatarUrl || ''),
        },
        messageSnippet: crossedTier
          ? `joined via your invite! You unlocked "${crossedTier.label}" (+${totalReferrerXp} XP).`
          : `joined via your invite link! You earned +${totalReferrerXp} XP.`,
        timestamp: FieldValue.serverTimestamp(),
        read: false,
      });

      return {
        ok: true,
        referrerHandle: String(referrerData.handle || cleanHandle),
        inviteeXp: INVITEE_WELCOME_XP,
        newReferrerCount: nextCount,
      };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.reason }, { status: outcome.status });
    }

    return NextResponse.json({
      success: true,
      referrerHandle: outcome.referrerHandle,
      inviteeXpAwarded: outcome.inviteeXp,
    });
  } catch (err: any) {
    console.error('[Referrals Claim API] Error:', err);
    return NextResponse.json({ error: 'Failed to process referral claim.' }, { status: 500 });
  }
}
