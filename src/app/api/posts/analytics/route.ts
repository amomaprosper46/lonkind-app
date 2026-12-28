import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  aggregatePostViewWindows,
  mergeAuthorPostViewWindows,
  type AuthorPostViewBreakdown,
  type PostViewTimeseriesDoc,
} from '@/lib/post-view-analytics';

export const dynamic = 'force-dynamic';

function extractTimestampMs(raw: any): number {
  if (!raw) return 0;
  if (typeof raw?.toMillis === 'function') return raw.toMillis();
  if (typeof raw?._seconds === 'number') return raw._seconds * 1000;
  if (typeof raw?.seconds === 'number') return raw.seconds * 1000;
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

function summarizePostTitle(postData: Record<string, any>): string {
  const raw = String(postData?.content || '').trim();
  if (raw) {
    return raw.length > 72 ? `${raw.slice(0, 69)}...` : raw;
  }
  if (postData?.videoUrl) return 'Video Post';
  if (postData?.imageUrl) return 'Photo Post';
  if (postData?.musicTrackName || postData?.musicUrl) return 'Audio / Music Post';
  if (postData?.poll) return 'Poll Post';
  return 'Lonkind Post';
}

function resolvePostMediaType(postData: Record<string, any>): string {
  if (postData?.videoUrl) return 'video';
  if (postData?.imageUrl) return 'photo';
  if (postData?.musicUrl || postData?.musicTrackName) return 'music';
  if (postData?.poll) return 'poll';
  return 'text';
}

/**
 * GET /api/posts/analytics
 * Strict author-only view analytics endpoint:
 * - `?postId=<id>` returns hourly (1h/6h/24h), weekly (7d/14d), monthly (30d/90d), and all-time stats for a single post authored by caller.
 * - Without `postId`, returns creator-wide aggregated stats + ranked post breakdown for caller's posts.
 */
export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;

    const { searchParams } = new URL(req.url);
    const postId = String(searchParams.get('postId') || '').trim();
    const nowMs = Date.now();

    if (postId) {
      const postRef = adminDb.collection('posts').doc(postId);
      const tsRef = postRef.collection('analytics').doc('timeseries');
      const [postSnap, tsSnap] = await Promise.all([postRef.get(), tsRef.get()]);

      if (!postSnap.exists) {
        return NextResponse.json({ error: 'Post not found.' }, { status: 404 });
      }

      const postData = postSnap.data() || {};
      const authorUid = String(postData?.author?.uid || postData?.authorId || '');
      if (!authorUid || authorUid !== uid) {
        return NextResponse.json(
          { error: 'Only the post author can inspect detailed post view analytics.' },
          { status: 403 }
        );
      }

      const tsData = tsSnap.exists ? (tsSnap.data() as PostViewTimeseriesDoc) : null;
      const flatViews = Number(postData?.viewsCount ?? 0);
      const stats = aggregatePostViewWindows(tsData, flatViews, nowMs);

      const postBreakdown: AuthorPostViewBreakdown = {
        postId: postSnap.id,
        title: summarizePostTitle(postData),
        mediaType: resolvePostMediaType(postData),
        timestampMs: extractTimestampMs(postData?.timestamp),
        ...stats,
      };

      return NextResponse.json({
        success: true,
        scope: 'single',
        post: postBreakdown,
      });
    }

    // Author overview across all their posts (single-field query needs zero composite indexes)
    const postsSnap = await adminDb
      .collection('posts')
      .where('author.uid', '==', uid)
      .limit(60)
      .get();

    if (postsSnap.empty) {
      return NextResponse.json({
        success: true,
        scope: 'overview',
        overview: mergeAuthorPostViewWindows([]),
      });
    }

    const tsRefs = postsSnap.docs.map((docSnap) =>
      docSnap.ref.collection('analytics').doc('timeseries')
    );
    const tsSnaps = tsRefs.length > 0 ? await adminDb.getAll(...tsRefs) : [];

    const breakdowns: AuthorPostViewBreakdown[] = postsSnap.docs.map((docSnap, idx) => {
      const postData = docSnap.data() || {};
      const tsSnap = tsSnaps[idx];
      const tsData = tsSnap?.exists ? (tsSnap.data() as PostViewTimeseriesDoc) : null;
      const flatViews = Number(postData?.viewsCount ?? 0);
      const stats = aggregatePostViewWindows(tsData, flatViews, nowMs);

      return {
        postId: docSnap.id,
        title: summarizePostTitle(postData),
        mediaType: resolvePostMediaType(postData),
        timestampMs: extractTimestampMs(postData?.timestamp),
        ...stats,
      };
    });

    const overview = mergeAuthorPostViewWindows(breakdowns);

    return NextResponse.json({
      success: true,
      scope: 'overview',
      overview,
    });
  } catch (err: any) {
    if (err?.code === 'auth/id-token-expired' || err?.code === 'auth/argument-error') {
      return NextResponse.json({ error: 'Invalid or expired session.' }, { status: 401 });
    }
    console.error('[GET /api/posts/analytics] error:', err);
    return NextResponse.json(
      { error: 'Unable to load post view analytics right now.' },
      { status: 500 }
    );
  }
}
