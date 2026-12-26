import { adminDb } from '@/lib/firebase-admin';
import { serializePublicPost, type SerializedPublicPost } from '@/lib/public-profile';
import { classifyPostAudienceRating } from '@/lib/content-safety-tier';

export interface PublicDirectoryCreator {
  uid: string;
  name: string;
  handle: string;
  avatarUrl: string;
  bio: string;
  isProfessional: boolean;
  isVerified: boolean;
  friendsCount: number;
}

export interface PublicCommunitySummary {
  id: string;
  name: string;
  description: string;
  coverUrl: string;
  memberCount: number;
  category: string;
  createdAtIso: string | null;
}

export interface PublicLiveStreamSummary {
  roomId: string;
  hostUid: string;
  hostName: string;
  hostHandle: string;
  hostAvatar: string;
  streamTitle: string;
  viewerCount: number;
  category: string;
}

export interface PublicPopularPostEntry {
  post: SerializedPublicPost;
  engagementScore: number;
  createdAtIso: string | null;
}

function toIsoDate(raw: unknown): string | null {
  try {
    if (!raw) return null;
    if (typeof raw === 'object') {
      const anyTs = raw as { toDate?: () => Date; seconds?: number; _seconds?: number };
      if (typeof anyTs.toDate === 'function') {
        const d = anyTs.toDate();
        return Number.isNaN(d.getTime()) ? null : d.toISOString();
      }
      const secs = typeof anyTs.seconds === 'number' ? anyTs.seconds : anyTs._seconds;
      if (typeof secs === 'number') {
        return new Date(secs * 1000).toISOString();
      }
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const ms = raw > 10_000_000_000 ? raw : raw * 1000;
      return new Date(ms).toISOString();
    }
    if (typeof raw === 'string') {
      const ms = Date.parse(raw);
      return Number.isNaN(ms) ? null : new Date(ms).toISOString();
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizePublicText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sumReactions(rawReactions: unknown): number {
  if (!rawReactions || typeof rawReactions !== 'object') return 0;
  let total = 0;
  for (const val of Object.values(rawReactions as Record<string, unknown>)) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      total += val;
    }
  }
  return total;
}

/**
 * Determines whether a Firestore post document is safe & eligible for public crawler indexing
 * under /posts and /posts/[postId]. Strictly blocks private, hidden, VIP-locked, and 18+ posts.
 */
export function isPopularPublicPostEligible(
  postData: Record<string, unknown> | null | undefined,
  authorData?: Record<string, unknown> | null
): { eligible: boolean; engagementScore: number } {
  if (!postData) return { eligible: false, engagementScore: 0 };

  if (postData.moderationStatus === 'hidden' || postData.isHidden === true || postData.deleted === true) {
    return { eligible: false, engagementScore: 0 };
  }

  if (postData.isVipOnly === true || Number(postData.unlockCoins || 0) > 0) {
    return { eligible: false, engagementScore: 0 };
  }

  const visibility = typeof postData.visibility === 'string' ? postData.visibility.toLowerCase() : 'public';
  if (visibility === 'private' || visibility === 'friends' || visibility === 'followers_only' || postData.isPublic === false) {
    return { eligible: false, engagementScore: 0 };
  }

  if (postData.groupIsPrivate === true) {
    return { eligible: false, engagementScore: 0 };
  }

  if (
    authorData &&
    (authorData.isPrivateAccount === true ||
      authorData.isPrivate === true ||
      (authorData.settings as any)?.privacy?.privateAccount === true ||
      authorData.isAdult === false ||
      authorData.accountStatus === 'suspended' ||
      authorData.accountStatus === 'banned')
  ) {
    return { eligible: false, engagementScore: 0 };
  }

  const safety = classifyPostAudienceRating(postData as Record<string, any>);
  if (safety !== 'general') {
    return { eligible: false, engagementScore: 0 };
  }

  const reactionsCount = sumReactions(postData.reactions);
  const likesCount = typeof postData.likesCount === 'number' ? postData.likesCount : 0;
  const commentsCount = typeof postData.commentsCount === 'number'
    ? postData.commentsCount
    : Array.isArray(postData.comments)
      ? postData.comments.length
      : 0;
  const sharesCount = typeof postData.sharesCount === 'number' ? postData.sharesCount : 0;

  const engagementScore = Math.max(reactionsCount, likesCount) + commentsCount * 2 + sharesCount * 3;
  const textLen = typeof postData.content === 'string' ? postData.content.trim().length : 0;
  const hasMedia = Boolean(postData.imageUrl || postData.videoUrl);
  const isFeaturedCreator = Boolean(
    postData.isTrending ||
      (postData.author as Record<string, unknown> | undefined)?.isProfessional ||
      authorData?.isProfessional ||
      authorData?.isVerified
  );

  const hasSignal = engagementScore >= 1 || (isFeaturedCreator && (textLen >= 16 || hasMedia));
  if (!hasSignal || (textLen === 0 && !hasMedia)) {
    return { eligible: false, engagementScore: 0 };
  }

  return { eligible: true, engagementScore };
}

export async function fetchPublicCreatorsDirectory(
  searchQuery?: string,
  limitCount = 48
): Promise<PublicDirectoryCreator[]> {
  if (!adminDb) return [];
  try {
    const snap = await adminDb.collection('users').limit(180).get();
    const q = sanitizePublicText(searchQuery, 80).toLowerCase();
    const creators: PublicDirectoryCreator[] = [];

    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      if (
        data.isAdult === false ||
        data.isPrivateAccount === true ||
        data.isPrivate === true ||
        data?.settings?.privacy?.privateAccount === true ||
        data?.settings?.privacy?.showProfileInDiscovery === false
      ) {
        continue;
      }
      if (data.accountStatus === 'suspended' || data.accountStatus === 'banned') continue;
      if (data.moderationStatus === 'hidden') continue;

      const handle = sanitizePublicText(data.handle, 50).replace(/^@+/, '');
      const name = sanitizePublicText(data.name, 80);
      if (!handle || !name) continue;

      const bio = sanitizePublicText(data.bio, 180);
      if (q) {
        const hay = `${name} ${handle} ${bio}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const friendsCount = typeof data.friendsCount === 'number'
        ? data.friendsCount
        : Array.isArray(data.friends)
          ? data.friends.length
          : 0;

      creators.push({
        uid: docSnap.id,
        name,
        handle,
        avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : '',
        bio,
        isProfessional: Boolean(data.isProfessional),
        isVerified: Boolean(data.isVerified),
        friendsCount,
      });
    }

    creators.sort((a, b) => {
      const scoreA = (a.isVerified ? 500 : 0) + (a.isProfessional ? 200 : 0) + a.friendsCount;
      const scoreB = (b.isVerified ? 500 : 0) + (b.isProfessional ? 200 : 0) + b.friendsCount;
      return scoreB - scoreA;
    });

    return creators.slice(0, limitCount);
  } catch (err) {
    console.warn('[public-discovery-seo] fetchPublicCreatorsDirectory fallback:', err);
    return [];
  }
}

export async function fetchPublicCommunitiesDirectory(
  limitCount = 48
): Promise<PublicCommunitySummary[]> {
  if (!adminDb) return [];
  try {
    const snap = await adminDb
      .collection('groups')
      .orderBy('memberCount', 'desc')
      .limit(Math.max(limitCount * 2, 60))
      .get();

    const groups: PublicCommunitySummary[] = [];
    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      if (data.isPrivate === true || data.moderationStatus === 'hidden') continue;
      const name = sanitizePublicText(data.name, 90);
      if (!name) continue;

      groups.push({
        id: docSnap.id,
        name,
        description: sanitizePublicText(data.description, 260),
        coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : '',
        memberCount:
          typeof data.memberCount === 'number'
            ? data.memberCount
            : Array.isArray(data.members)
              ? data.members.length
              : 1,
        category: sanitizePublicText(data.category, 40) || 'Community',
        createdAtIso: toIsoDate(data.createdAt),
      });

      if (groups.length >= limitCount) break;
    }

    return groups;
  } catch (err) {
    console.warn('[public-discovery-seo] fetchPublicCommunitiesDirectory fallback:', err);
    return [];
  }
}

export async function fetchPublicCommunityById(groupId: string): Promise<{
  community: PublicCommunitySummary;
  posts: PublicPopularPostEntry[];
} | null> {
  if (!adminDb || !groupId || !/^[a-zA-Z0-9_-]{2,128}$/.test(groupId)) return null;
  try {
    const docSnap = await adminDb.collection('groups').doc(groupId).get();
    if (!docSnap.exists) return null;
    const data = docSnap.data() || {};
    if (data.isPrivate === true || data.moderationStatus === 'hidden') return null;

    const name = sanitizePublicText(data.name, 90);
    if (!name) return null;

    const community: PublicCommunitySummary = {
      id: docSnap.id,
      name,
      description: sanitizePublicText(data.description, 400),
      coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : '',
      memberCount:
        typeof data.memberCount === 'number'
          ? data.memberCount
          : Array.isArray(data.members)
            ? data.members.length
            : 1,
      category: sanitizePublicText(data.category, 40) || 'Community',
      createdAtIso: toIsoDate(data.createdAt),
    };

    let posts: PublicPopularPostEntry[] = [];
    try {
      const postsSnap = await adminDb
        .collection('posts')
        .where('groupId', '==', groupId)
        .limit(30)
        .get();
      for (const pDoc of postsSnap.docs) {
        const pData = pDoc.data() || {};
        const check = isPopularPublicPostEligible(pData);
        if (!check.eligible) continue;
        const serialized = serializePublicPost(pDoc.id, pData);
        if (!serialized || !serialized.author?.handle) continue;
        posts.push({
          post: serialized,
          engagementScore: check.engagementScore,
          createdAtIso: toIsoDate(pData.timestamp),
        });
      }
      posts.sort((a, b) => b.engagementScore - a.engagementScore);
      posts = posts.slice(0, 12);
    } catch {
      posts = [];
    }

    return { community, posts };
  } catch (err) {
    console.warn('[public-discovery-seo] fetchPublicCommunityById fallback:', err);
    return null;
  }
}

export async function fetchPublicLiveStreams(limitCount = 24): Promise<PublicLiveStreamSummary[]> {
  if (!adminDb) return [];
  try {
    const snap = await adminDb
      .collection('live_streams')
      .where('isLive', '==', true)
      .limit(limitCount * 2)
      .get();

    const streams: PublicLiveStreamSummary[] = [];
    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      if (data.moderationStatus === 'hidden' || data.isAdultStream === true || data.isPrivate === true) {
        continue;
      }
      const hostUid = (typeof data.hostUid === 'string' && data.hostUid) || docSnap.id.replace(/^live_/, '');
      const hostName = sanitizePublicText(data.hostName, 80) || 'Lonkind Creator';
      const streamTitle = sanitizePublicText(data.streamTitle, 140) || `${hostName}'s Live Broadcast`;

      streams.push({
        roomId: docSnap.id,
        hostUid,
        hostName,
        hostHandle: sanitizePublicText(data.hostHandle, 50).replace(/^@+/, ''),
        hostAvatar: typeof data.hostAvatar === 'string' ? data.hostAvatar : '',
        streamTitle,
        viewerCount: typeof data.viewerCount === 'number' && data.viewerCount >= 0 ? data.viewerCount : 0,
        category: sanitizePublicText(data.category, 40) || 'Live Showcase',
      });

      if (streams.length >= limitCount) break;
    }

    streams.sort((a, b) => b.viewerCount - a.viewerCount);
    return streams;
  } catch (err) {
    console.warn('[public-discovery-seo] fetchPublicLiveStreams fallback:', err);
    return [];
  }
}

export async function fetchPopularPublicPosts(limitCount = 30): Promise<PublicPopularPostEntry[]> {
  if (!adminDb) return [];
  try {
    const snap = await adminDb
      .collection('posts')
      .orderBy('timestamp', 'desc')
      .limit(Math.max(limitCount * 4, 120))
      .get();

    const entries: PublicPopularPostEntry[] = [];
    const authorPrivacyCache = new Map<string, Record<string, unknown> | null>();

    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      if (data.groupId) {
        // Keep community-specific posts on community routes unless standalone
        continue;
      }
      const authorUid = typeof data.author?.uid === 'string' ? data.author.uid : '';
      let authorDoc: Record<string, unknown> | null = null;
      if (authorUid) {
        if (authorPrivacyCache.has(authorUid)) {
          authorDoc = authorPrivacyCache.get(authorUid) ?? null;
        } else {
          try {
            const uSnap = await adminDb.collection('users').doc(authorUid).get();
            authorDoc = uSnap.exists ? (uSnap.data() as Record<string, unknown>) : null;
          } catch {
            authorDoc = null;
          }
          authorPrivacyCache.set(authorUid, authorDoc);
        }
      }

      const check = isPopularPublicPostEligible(data, authorDoc);
      if (!check.eligible) continue;

      const serialized = serializePublicPost(docSnap.id, data);
      if (!serialized || !serialized.author?.handle) continue;

      entries.push({
        post: {
          ...serialized,
          // Keep public crawler preview lightweight & free of raw comment user metadata
          comments: undefined,
        },
        engagementScore: check.engagementScore,
        createdAtIso: toIsoDate(data.timestamp),
      });
    }

    entries.sort((a, b) => b.engagementScore - a.engagementScore);
    return entries.slice(0, limitCount);
  } catch (err) {
    console.warn('[public-discovery-seo] fetchPopularPublicPosts fallback:', err);
    return [];
  }
}

export async function fetchPopularPublicPostById(postId: string): Promise<PublicPopularPostEntry | null> {
  if (!adminDb || !postId || !/^[a-zA-Z0-9_-]{2,128}$/.test(postId)) return null;
  try {
    const docSnap = await adminDb.collection('posts').doc(postId).get();
    if (!docSnap.exists) return null;
    const data = docSnap.data() || {};

    let authorDoc: Record<string, unknown> | null = null;
    const authorUid = typeof data.author?.uid === 'string' ? data.author.uid : '';
    if (authorUid) {
      const uSnap = await adminDb.collection('users').doc(authorUid).get();
      authorDoc = uSnap.exists ? (uSnap.data() as Record<string, unknown>) : null;
    }

    const check = isPopularPublicPostEligible(data, authorDoc);
    if (!check.eligible) return null;

    const serialized = serializePublicPost(docSnap.id, data);
    if (!serialized || !serialized.author?.handle) return null;

    return {
      post: {
        ...serialized,
        comments: undefined,
      },
      engagementScore: check.engagementScore,
      createdAtIso: toIsoDate(data.timestamp),
    };
  } catch (err) {
    console.warn('[public-discovery-seo] fetchPopularPublicPostById fallback:', err);
    return null;
  }
}
