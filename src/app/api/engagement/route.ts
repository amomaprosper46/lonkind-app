import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import {
  guardEngagementEndpoint,
  type EngagementGuardType,
} from '@/lib/anti-manipulation-guard';
import { formatUtcDayKey, formatUtcHourKey } from '@/lib/post-view-analytics';

export const dynamic = 'force-dynamic';

type EngagementAction = 'follow' | 'unfollow' | 'like' | 'view';

function resolveGuardType(action: EngagementAction): EngagementGuardType {
  if (action === 'follow' || action === 'unfollow') return 'follow';
  if (action === 'like') return 'like';
  return 'view';
}

/**
 * POST /api/engagement
 * Hardened server-side Follow / Unfollow / Like / View endpoint protected by:
 * - Verified Firebase Auth ID token
 * - Firebase App Check verification
 * - Automated bot & third-party script User-Agent blocking
 * - Strict per-user rate limiting & abnormal follow-spike auto-throttling
 * - Immutable `security_audit_logs` reporting for Super-Admin (`mow`)
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const action = String(body?.action || '').trim().toLowerCase() as EngagementAction;
  if (!['follow', 'unfollow', 'like', 'view'].includes(action)) {
    return NextResponse.json(
      { error: 'Unsupported engagement action.' },
      { status: 400 }
    );
  }

  const guard = await guardEngagementEndpoint(
    req,
    `engagement/${action}`,
    resolveGuardType(action)
  );
  if (!guard.ok) return guard.response;

  const actorUid = guard.uid;

  try {
    if (action === 'follow' || action === 'unfollow') {
      const targetUid = String(body?.targetUid || '').trim();
      if (!targetUid || targetUid === actorUid || targetUid.length > 128) {
        return NextResponse.json({ error: 'Valid target user is required.' }, { status: 400 });
      }

      const targetRef = adminDb.collection('users').doc(targetUid);
      const actorRef = adminDb.collection('users').doc(actorUid);
      const followerDocRef = targetRef.collection('followers').doc(actorUid);
      const followingDocRef = actorRef.collection('following').doc(targetUid);

      if (action === 'follow') {
        let outcomeStatus: 'ACCEPTED' | 'PENDING' = 'ACCEPTED';
        await adminDb.runTransaction(async (tx) => {
          const [targetSnap, actorSnap, existingFollower] = await Promise.all([
            tx.get(targetRef),
            tx.get(actorRef),
            tx.get(followerDocRef),
          ]);
          if (!targetSnap.exists) {
            throw new Error('TARGET_NOT_FOUND');
          }
          const targetData = targetSnap.data() || {};
          const actorData = actorSnap.exists ? actorSnap.data() || {} : {};
          const isPrivate =
            targetData.privateAccount === true || targetData.followerPrivacy === 'private';

          if (isPrivate) {
            outcomeStatus = 'PENDING';
            tx.set(
              targetRef.collection('followRequests').doc(actorUid),
              {
                uid: actorUid,
                name: actorData.name || 'Lonkind User',
                handle: actorData.handle || 'user',
                avatarUrl: actorData.avatarUrl || '',
                status: 'PENDING',
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
            return;
          }

          if (!existingFollower.exists) {
            tx.set(followerDocRef, {
              uid: actorUid,
              name: actorData.name || 'Lonkind User',
              handle: actorData.handle || 'user',
              avatarUrl: actorData.avatarUrl || '',
              createdAt: FieldValue.serverTimestamp(),
            });
            tx.set(followingDocRef, {
              uid: targetUid,
              name: targetData.name || 'Lonkind User',
              handle: targetData.handle || 'user',
              avatarUrl: targetData.avatarUrl || '',
              createdAt: FieldValue.serverTimestamp(),
            });
            tx.update(targetRef, { followersCount: FieldValue.increment(1) });
            tx.update(actorRef, { followingCount: FieldValue.increment(1) });
          }
        });

        return NextResponse.json({ success: true, action: 'follow', status: outcomeStatus });
      }

      // Unfollow
      await adminDb.runTransaction(async (tx) => {
        const existingFollower = await tx.get(followerDocRef);
        if (existingFollower.exists) {
          tx.delete(followerDocRef);
          tx.delete(followingDocRef);
          tx.update(targetRef, { followersCount: FieldValue.increment(-1) });
          tx.update(actorRef, { followingCount: FieldValue.increment(-1) });
        }
      });

      return NextResponse.json({ success: true, action: 'unfollow' });
    }

    if (action === 'like') {
      const postId = String(body?.postId || '').trim();
      const reactionType = String(body?.reactionType || 'like').trim().toLowerCase();
      if (!postId || !['like', 'love', 'laugh', 'sad'].includes(reactionType)) {
        return NextResponse.json({ error: 'Valid postId and reactionType required.' }, { status: 400 });
      }

      const postRef = adminDb.collection('posts').doc(postId);
      const reactionRef = postRef.collection('reactions').doc(actorUid);

      await adminDb.runTransaction(async (tx) => {
        const [postSnap, existingSnap] = await Promise.all([tx.get(postRef), tx.get(reactionRef)]);
        if (!postSnap.exists) throw new Error('POST_NOT_FOUND');

        const prevType = existingSnap.exists ? String(existingSnap.data()?.type || '') : '';
        if (prevType === reactionType) {
          tx.delete(reactionRef);
          tx.update(postRef, { [`reactions.${reactionType}`]: FieldValue.increment(-1) });
          return;
        }

        if (prevType && ['like', 'love', 'laugh', 'sad'].includes(prevType)) {
          tx.update(postRef, {
            [`reactions.${prevType}`]: FieldValue.increment(-1),
            [`reactions.${reactionType}`]: FieldValue.increment(1),
          });
        } else {
          tx.update(postRef, { [`reactions.${reactionType}`]: FieldValue.increment(1) });
        }

        tx.set(reactionRef, {
          type: reactionType,
          user: { uid: actorUid },
          timestamp: FieldValue.serverTimestamp(),
        });
      });

      return NextResponse.json({ success: true, action: 'like', postId, reactionType });
    }

    // action === 'view'
    const postId = String(body?.postId || '').trim();
    if (!postId) {
      return NextResponse.json({ error: 'Valid postId required.' }, { status: 400 });
    }

    const postRef = adminDb.collection('posts').doc(postId);
    const viewerRef = postRef.collection('unique_views').doc(actorUid);
    const timeseriesRef = postRef.collection('analytics').doc('timeseries');

    const viewResult = await adminDb.runTransaction(async (tx) => {
      const [postSnap, viewerSnap] = await Promise.all([
        tx.get(postRef),
        tx.get(viewerRef),
      ]);

      if (!postSnap.exists) {
        throw new Error('POST_NOT_FOUND');
      }

      const postData = postSnap.data() || {};
      const postAuthorUid = String(postData?.author?.uid || postData?.authorId || '');
      if (postAuthorUid && postAuthorUid === actorUid) {
        return { counted: false, reason: 'author' as const };
      }

      // Strictly 1 unique view per user per post (revisits/refreshes do not recount)
      if (viewerSnap.exists) {
        return { counted: false, reason: 'duplicate' as const };
      }

      const nowMs = Date.now();
      const hourKey = formatUtcHourKey(nowMs);
      const dayKey = formatUtcDayKey(nowMs);

      tx.set(viewerRef, {
        uid: actorUid,
        viewedAt: FieldValue.serverTimestamp(),
      });
      tx.update(postRef, { viewsCount: FieldValue.increment(1) });
      tx.set(
        timeseriesRef,
        {
          totalViews: FieldValue.increment(1),
          hourlyCounts: { [hourKey]: FieldValue.increment(1) },
          dailyCounts: { [dayKey]: FieldValue.increment(1) },
          lastViewedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return { counted: true, reason: 'counted' as const };
    });

    return NextResponse.json({
      success: true,
      action: 'view',
      postId,
      counted: viewResult.counted,
      ...(viewResult.reason === 'author' ? { skippedAuthorView: true } : {}),
      ...(viewResult.reason === 'duplicate' ? { skippedDuplicateView: true } : {}),
    });
  } catch (err: any) {
    if (err?.message === 'TARGET_NOT_FOUND' || err?.message === 'POST_NOT_FOUND') {
      return NextResponse.json({ error: 'Requested item was not found.' }, { status: 404 });
    }
    console.error(`[POST /api/engagement] (${action}) error:`, err);
    return NextResponse.json({ error: 'Unable to complete action right now.' }, { status: 500 });
  }
}
