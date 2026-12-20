import { adminDb } from '@/lib/firebase-admin';
import { EXPLORE_TOPICS, type ExploreTopicId } from '@/lib/recommendation-engine';
import {
  serializePublicPost,
  type PublicCreatorSpotlight,
  type PublicGuestFeedPayload,
  type PublicLiveStreamSummary,
  type SerializedPublicPost,
} from '@/lib/public-profile';

function toEpochMs(raw: any): number {
  if (!raw) return 0;
  if (typeof raw.toMillis === 'function') return raw.toMillis();
  if (typeof raw.seconds === 'number') return raw.seconds * 1000;
  if (typeof raw._seconds === 'number') return raw._seconds * 1000;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  return 0;
}

function matchesCategory(raw: Record<string, any>, category: ExploreTopicId): boolean {
  if (!category || category === 'all') return true;
  const topicMeta = EXPLORE_TOPICS.find((t) => t.id === category);
  if (!topicMeta || topicMeta.keywords.length === 0) return true;

  const haystack = [
    typeof raw.content === 'string' ? raw.content : '',
    typeof raw.category === 'string' ? raw.category : '',
    ...(Array.isArray(raw.searchKeywords) ? raw.searchKeywords.map(String) : []),
    ...(Array.isArray(raw.hashtags) ? raw.hashtags.map(String) : []),
  ]
    .join(' ')
    .toLowerCase();

  return topicMeta.keywords.some((kw) => haystack.includes(kw.trim().toLowerCase()));
}

export async function fetchPublicGuestDiscoveryPayload(options: {
  postId?: string;
  category?: string;
  cursor?: string | null;
  limit?: number;
} = {}): Promise<PublicGuestFeedPayload> {
  const limitCount = Math.min(Math.max(Number(options.limit) || 12, 4), 20);
  const category = (options.category || 'all') as ExploreTopicId;
  const cleanPostId = typeof options.postId === 'string' ? options.postId.trim() : '';
  const cursorDocId = typeof options.cursor === 'string' ? options.cursor.trim() : '';

  const emptyPayload: PublicGuestFeedPayload = {
    posts: [],
    liveStreams: [],
    risingCreators: [],
    focusedPost: null,
    nextCursor: null,
    hasMore: false,
  };

  if (!adminDb) return emptyPayload;

  try {
    const postsRef = adminDb.collection('posts');

    // 1. Optional shared post spotlight lookup (?post=... or /post/...)
    const focusedPostPromise = cleanPostId
      ? postsRef
          .doc(cleanPostId)
          .get()
          .then((snap) => (snap.exists ? serializePublicPost(snap.id, snap.data()) : null))
          .catch(() => null)
      : Promise.resolve(null);

    // 2. Active live streams lookup
    const liveStreamsPromise = adminDb
      .collection('live_streams')
      .limit(16)
      .get()
      .then((snap) => {
        const nowMs = Date.now();
        const maxAgeMs = 3 * 60 * 60 * 1000;
        const active: PublicLiveStreamSummary[] = [];

        snap.docs.forEach((d) => {
          const data = d.data() || {};
          const status = String(data.status || '').toLowerCase();
          if (data.isHidden === true || status === 'ended' || status === 'offline') return;
          if (status !== 'live' && status !== 'active') return;

          const beatMs = toEpochMs(data.updatedAt) || toEpochMs(data.startedAt);
          if (beatMs > 0 && nowMs - beatMs > maxAgeMs) return;

          const cleanHostUid = String(data.hostUid || d.id.replace(/^live_/, '')).replace(/^live_/, '');
          if (!cleanHostUid) return;

          active.push({
            roomId: d.id,
            hostUid: cleanHostUid,
            hostName: String(data.hostName || 'Lonkind Creator'),
            hostHandle: String(data.hostHandle || '').replace(/^@/, ''),
            hostAvatar: String(data.hostAvatar || ''),
            streamTitle: String(data.streamTitle || 'Live Stream'),
            viewerCount: Math.max(0, Number(data.viewerCount || 0)),
            category: String(data.category || 'Live'),
          });
        });

        active.sort((a, b) => b.viewerCount - a.viewerCount);
        return active.slice(0, 6);
      })
      .catch(() => [] as PublicLiveStreamSummary[]);

    // 3. Public posts feed (cursor-paginated)
    const candidateWindow = Math.min(limitCount * 3, 36);
    let postsQuery = postsRef
      .where('groupId', '==', null)
      .orderBy('timestamp', 'desc')
      .limit(candidateWindow);

    if (cursorDocId) {
      const cursorSnap = await postsRef.doc(cursorDocId).get().catch(() => null);
      if (cursorSnap && cursorSnap.exists) {
        postsQuery = postsRef
          .where('groupId', '==', null)
          .orderBy('timestamp', 'desc')
          .startAfter(cursorSnap)
          .limit(candidateWindow);
      }
    }

    const [focusedPost, liveStreams, postsSnap] = await Promise.all([
      focusedPostPromise,
      liveStreamsPromise,
      postsQuery.get().catch(() => null),
    ]);

    const posts: SerializedPublicPost[] = [];
    const creatorMap = new Map<string, PublicCreatorSpotlight>();
    let lastProcessedDocId: string | null = null;

    if (postsSnap && !postsSnap.empty) {
      for (const docSnap of postsSnap.docs) {
        lastProcessedDocId = docSnap.id;
        const raw = docSnap.data() || {};
        const serialized = serializePublicPost(docSnap.id, raw);
        if (!serialized) continue;

        if (serialized.author.uid && serialized.author.handle && !creatorMap.has(serialized.author.uid)) {
          creatorMap.set(serialized.author.uid, {
            uid: serialized.author.uid,
            name: serialized.author.name,
            handle: serialized.author.handle,
            avatarUrl: serialized.author.avatarUrl,
            isProfessional: Boolean(serialized.author.isProfessional),
          });
        }

        if (cleanPostId && docSnap.id === cleanPostId) {
          continue;
        }

        if (matchesCategory(raw, category) && posts.length < limitCount) {
          posts.push(serialized);
        }
      }
    }

    const hasMore = Boolean(postsSnap && postsSnap.docs.length >= candidateWindow && lastProcessedDocId);

    return {
      posts,
      liveStreams,
      risingCreators: Array.from(creatorMap.values()).slice(0, 8),
      focusedPost,
      nextCursor: hasMore ? lastProcessedDocId : null,
      hasMore,
    };
  } catch (err) {
    console.warn('[Public Feed Server] Lookup fallback:', err);
    return emptyPayload;
  }
}
