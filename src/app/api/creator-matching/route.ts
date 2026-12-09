import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/security-shield';
import {
  buildCreatorMatchId,
  buildCreatorSwipeId,
  computeCreatorMatchScore,
  sanitizeCreatorMatchProfile,
  type CreatorCandidateInput,
} from '@/lib/creator-matching';

export const dynamic = 'force-dynamic';

async function authenticateUid(req: NextRequest): Promise<string | null> {
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    return decoded.uid;
  } catch {
    return null;
  }
}

function toCandidateInput(uid: string, d: Record<string, any>): CreatorCandidateInput {
  const followersCount = Array.isArray(d.followers)
    ? d.followers.length
    : Number(d.followersCount || 0);
  return {
    uid,
    name: String(d.name || 'Lonkind Creator'),
    handle: String(d.handle || 'creator'),
    avatarUrl: String(d.avatarUrl || ''),
    bio: String(d.bio || '').slice(0, 180),
    followersCount,
    isLive: Boolean(d.isLive),
    isPro: Boolean(d.isPro),
    isProfessional: Boolean(d.isProfessional),
    interests: Array.isArray(d.interests) ? d.interests : [],
    creatorMatchProfile: d.creatorMatchProfile || null,
  };
}

/**
 * GET /api/creator-matching
 * Returns scored Creator & Live Co-Host candidates, incoming collab requests,
 * mutual creator matches, and the caller's own collab card settings.
 */
export async function GET(req: NextRequest) {
  try {
    const uid = await authenticateUid(req);
    if (!uid) {
      return NextResponse.json({ error: 'Please sign in to access Creator Matching.' }, { status: 401 });
    }

    const goalFilter = (req.nextUrl.searchParams.get('goal') || '').trim().toLowerCase();
    const nicheFilter = (req.nextUrl.searchParams.get('niche') || '').trim().toLowerCase();
    const liveOnly = req.nextUrl.searchParams.get('liveOnly') === '1';

    const [
      meSnap,
      usersSnap,
      mySwipesSnap,
      incomingSwipesSnap,
      mutualMatchesSnap,
      blockedSnap,
    ] = await Promise.all([
      adminDb.collection('users').doc(uid).get(),
      adminDb.collection('users').limit(80).get(),
      adminDb.collection('creator_match_swipes').where('actorUid', '==', uid).limit(200).get(),
      adminDb
        .collection('creator_match_swipes')
        .where('targetUid', '==', uid)
        .where('decision', '==', 'like')
        .limit(40)
        .get(),
      adminDb
        .collection('creator_matches')
        .where('participantUids', 'array-contains', uid)
        .limit(50)
        .get(),
      adminDb.collection('users').doc(uid).collection('blockedUsers').limit(100).get().catch(() => null),
    ]);

    const meData = meSnap.exists ? meSnap.data() || {} : {};
    const meCandidate = toCandidateInput(uid, meData);
    const myMatchProfile = sanitizeCreatorMatchProfile(meData.creatorMatchProfile);

    const swipedTargetUids = new Set<string>();
    mySwipesSnap.docs.forEach((docSnap) => {
      const target = String(docSnap.data()?.targetUid || '');
      if (target) swipedTargetUids.add(target);
    });

    const blockedUids = new Set<string>();
    if (blockedSnap) {
      blockedSnap.docs.forEach((docSnap) => blockedUids.add(docSnap.id));
    }

    const matchedPartnerUids = new Set<string>();
    const mutualMatches = mutualMatchesSnap.docs.map((docSnap) => {
      const d = docSnap.data() || {};
      const uids: string[] = Array.isArray(d.participantUids) ? d.participantUids : [];
      const partnerUid = uids.find((id) => id !== uid) || '';
      if (partnerUid) matchedPartnerUids.add(partnerUid);
      const participants: any[] = Array.isArray(d.participants) ? d.participants : [];
      const partnerInfo = participants.find((p) => p?.uid === partnerUid) || {};
      return {
        matchId: docSnap.id,
        partnerUid,
        partnerName: String(partnerInfo.name || 'Creator'),
        partnerHandle: String(partnerInfo.handle || 'creator'),
        partnerAvatar: String(partnerInfo.avatarUrl || ''),
        score: Number(d.score || 80),
        sharedNiches: Array.isArray(d.sharedNiches) ? d.sharedNiches : [],
        sharedGoals: Array.isArray(d.sharedGoals) ? d.sharedGoals : [],
        conversationId: String(d.conversationId || ''),
        matchedAt: d.matchedAt?.toDate ? d.matchedAt.toDate().toISOString() : null,
      };
    });

    const userMap = new Map<string, CreatorCandidateInput>();
    usersSnap.docs.forEach((docSnap) => {
      userMap.set(docSnap.id, toCandidateInput(docSnap.id, docSnap.data() || {}));
    });

    // Hydrate live status on mutual matches
    const hydratedMatches = mutualMatches.map((m) => {
      const fresh = userMap.get(m.partnerUid);
      return {
        ...m,
        isLive: Boolean(fresh?.isLive),
        followersCount: fresh?.followersCount || 0,
      };
    });

    // Build incoming collab requests (people who liked us & aren't matched/swiped yet)
    const incomingRequests: Array<any> = [];
    for (const swipeDoc of incomingSwipesSnap.docs) {
      const actorUid = String(swipeDoc.data()?.actorUid || '');
      if (!actorUid || actorUid === uid || blockedUids.has(actorUid) || matchedPartnerUids.has(actorUid)) {
        continue;
      }
      if (swipedTargetUids.has(actorUid)) continue;
      let actor = userMap.get(actorUid);
      if (!actor) {
        const snap = await adminDb.collection('users').doc(actorUid).get();
        if (snap.exists) actor = toCandidateInput(actorUid, snap.data() || {});
      }
      if (!actor) continue;
      const match = computeCreatorMatchScore(meCandidate, actor);
      incomingRequests.push({
        ...actor,
        matchProfile: sanitizeCreatorMatchProfile(actor.creatorMatchProfile),
        match,
      });
    }

    // Score & rank discovery candidates
    const candidates: Array<any> = [];
    for (const [candUid, cand] of userMap.entries()) {
      if (candUid === uid) continue;
      if (blockedUids.has(candUid) || swipedTargetUids.has(candUid) || matchedPartnerUids.has(candUid)) {
        continue;
      }
      const candProfile = sanitizeCreatorMatchProfile(cand.creatorMatchProfile);
      if (cand.creatorMatchProfile && cand.creatorMatchProfile.openToCollab === false) {
        continue;
      }
      if (liveOnly && !cand.isLive) continue;
      if (goalFilter && !candProfile.goals.includes(goalFilter as any)) continue;
      if (
        nicheFilter &&
        !candProfile.niches.includes(nicheFilter) &&
        !(cand.interests || []).map((i) => i.toLowerCase()).includes(nicheFilter)
      ) {
        continue;
      }

      const match = computeCreatorMatchScore(meCandidate, cand);
      candidates.push({
        ...cand,
        matchProfile: candProfile,
        match,
      });
    }

    candidates.sort((a, b) => {
      if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
      return b.match.score - a.match.score;
    });

    return NextResponse.json({
      myMatchProfile,
      candidates: candidates.slice(0, 30),
      incomingRequests,
      mutualMatches: hydratedMatches,
    });
  } catch (err) {
    console.error('[GET /api/creator-matching] Error:', err);
    return NextResponse.json(
      { error: 'Unable to load Creator Matching right now.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/creator-matching
 * - `action: 'update_profile'`: saves caller's creator collab/PK matching preferences.
 * - `action: 'swipe'`: records 'like' (Connect & Collab) or 'pass'. On mutual 'like',
 *   atomically creates a `creator_matches` record, opens a 1-on-1 DM with an icebreaker,
 *   and notifies both creators!
 * - `action: 'reset_passes'`: clears previous 'pass' swipes so user can browse fresh again.
 */
export async function POST(req: NextRequest) {
  try {
    const uid = await authenticateUid(req);
    if (!uid) {
      return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 });
    }

    const rl = checkRateLimit({
      namespace: 'creator_matching',
      key: uid,
      ...RATE_LIMIT_PRESETS.GIFT_COMBO_BURST,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const action = String(body.action || '');

    if (action === 'update_profile') {
      const sanitized = sanitizeCreatorMatchProfile(body.profile);
      await adminDb.collection('users').doc(uid).set(
        {
          creatorMatchProfile: sanitized,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return NextResponse.json({ success: true, myMatchProfile: sanitized });
    }

    if (action === 'reset_passes') {
      const passSnap = await adminDb
        .collection('creator_match_swipes')
        .where('actorUid', '==', uid)
        .where('decision', '==', 'pass')
        .limit(100)
        .get();
      if (!passSnap.empty) {
        const batch = adminDb.batch();
        passSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      return NextResponse.json({ success: true, cleared: passSnap.size });
    }

    if (action === 'swipe') {
      const targetUid = String(body.targetUid || '').trim();
      const decision = body.decision === 'like' ? 'like' : 'pass';
      if (!targetUid || targetUid === uid) {
        return NextResponse.json({ error: 'Valid target creator required.' }, { status: 400 });
      }

      const swipeRef = adminDb
        .collection('creator_match_swipes')
        .doc(buildCreatorSwipeId(uid, targetUid));

      await swipeRef.set(
        {
          actorUid: uid,
          targetUid,
          decision,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      if (decision === 'pass') {
        return NextResponse.json({ success: true, matched: false });
      }

      // Check for mutual interest from the target creator
      const reverseSnap = await adminDb
        .collection('creator_match_swipes')
        .doc(buildCreatorSwipeId(targetUid, uid))
        .get();

      const [meSnap, targetSnap] = await Promise.all([
        adminDb.collection('users').doc(uid).get(),
        adminDb.collection('users').doc(targetUid).get(),
      ]);

      const meData = meSnap.exists ? meSnap.data() || {} : {};
      const targetData = targetSnap.exists ? targetSnap.data() || {} : {};
      const meCand = toCandidateInput(uid, meData);
      const targetCand = toCandidateInput(targetUid, targetData);
      const matchResult = computeCreatorMatchScore(meCand, targetCand);

      const isMutual = reverseSnap.exists && reverseSnap.data()?.decision === 'like';

      if (!isMutual) {
        // Send friendly one-way collab interest notification
        await adminDb.collection('users').doc(targetUid).collection('notifications').add({
          type: 'creator_match_interest',
          fromUser: {
            uid,
            name: meCand.name,
            handle: meCand.handle,
            avatarUrl: meCand.avatarUrl || '',
          },
          matchScore: matchResult.score,
          read: false,
          timestamp: FieldValue.serverTimestamp(),
        });

        return NextResponse.json({
          success: true,
          matched: false,
          message: `Collab invite sent to @${targetCand.handle}!`,
        });
      }

      // MUTUAL CREATOR MATCH -> Create match record + DM icebreaker + notify both creators!
      const matchId = buildCreatorMatchId(uid, targetUid);
      const matchRef = adminDb.collection('creator_matches').doc(matchId);

      // Find or create 1-on-1 DM conversation
      const existingConvos = await adminDb
        .collection('conversations')
        .where('participantUids', 'array-contains', uid)
        .limit(50)
        .get();
      let conversationId = '';
      for (const cDoc of existingConvos.docs) {
        const uids: string[] = Array.isArray(cDoc.data()?.participantUids)
          ? cDoc.data()!.participantUids
          : [];
        if (uids.length === 2 && uids.includes(targetUid)) {
          conversationId = cDoc.id;
          break;
        }
      }

      if (!conversationId) {
        const newConvo = await adminDb.collection('conversations').add({
          participantUids: [uid, targetUid],
          participants: [
            { uid, name: meCand.name, avatarUrl: meCand.avatarUrl || '' },
            { uid: targetUid, name: targetCand.name, avatarUrl: targetCand.avatarUrl || '' },
          ],
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        conversationId = newConvo.id;
      }

      const icebreakerText = `🤝 Creator Match (${matchResult.score}% Compatibility)! Ready to plan a Collab, Co-Host Stream, or Live PK Battle on Lonkind?`;

      await Promise.all([
        matchRef.set(
          {
            participantUids: [uid, targetUid].sort(),
            participants: [
              { uid, name: meCand.name, handle: meCand.handle, avatarUrl: meCand.avatarUrl || '' },
              {
                uid: targetUid,
                name: targetCand.name,
                handle: targetCand.handle,
                avatarUrl: targetCand.avatarUrl || '',
              },
            ],
            score: matchResult.score,
            sharedNiches: matchResult.sharedNiches,
            sharedGoals: matchResult.sharedGoals,
            conversationId,
            status: 'matched',
            matchedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        adminDb.collection('conversations').doc(conversationId).collection('messages').add({
          senderId: uid,
          text: icebreakerText,
          type: 'text',
          creatorMatchId: matchId,
          timestamp: FieldValue.serverTimestamp(),
        }),
        adminDb.collection('conversations').doc(conversationId).set(
          {
            lastMessage: icebreakerText,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        adminDb.collection('users').doc(targetUid).collection('notifications').add({
          type: 'creator_match',
          fromUser: {
            uid,
            name: meCand.name,
            handle: meCand.handle,
            avatarUrl: meCand.avatarUrl || '',
          },
          matchScore: matchResult.score,
          conversationId,
          read: false,
          timestamp: FieldValue.serverTimestamp(),
        }),
      ]);

      return NextResponse.json({
        success: true,
        matched: true,
        matchId,
        conversationId,
        score: matchResult.score,
        partner: {
          uid: targetUid,
          name: targetCand.name,
          handle: targetCand.handle,
          avatarUrl: targetCand.avatarUrl || '',
          isLive: targetCand.isLive,
        },
        message: `It's a Creator Match with @${targetCand.handle} (${matchResult.score}%)!`,
      });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    console.error('[POST /api/creator-matching] Error:', err);
    return NextResponse.json(
      { error: 'Unable to process Creator Matching request.' },
      { status: 500 }
    );
  }
}
