export interface PublicCreatorProfileData {
  found: boolean;
  uid: string;
  name: string;
  handle: string;
  avatarUrl: string;
  coverUrl: string;
  bio: string;
  businessUrl: string;
  isProfessional: boolean;
  friendsCount: number;
  followerPrivacy: 'public' | 'private';
}

export interface SerializedTimestamp {
  seconds: number;
  nanoseconds: number;
}

export interface SerializedPublicPost {
  id: string;
  author: {
    uid: string;
    name: string;
    handle: string;
    avatarUrl: string;
    isProfessional?: boolean;
  };
  content: string;
  imageUrl?: string;
  videoUrl?: string;
  timestamp: SerializedTimestamp;
  reactions?: Record<string, number>;
  comments?: any[];
  likesCount?: number;
  commentsCount?: number;
  sharesCount?: number;
  isPublic?: boolean;
  isVipOnly?: boolean;
  unlockCoins?: number;
  isCause?: boolean;
  causeTitle?: string;
  targetCoins?: number;
  raisedCoins?: number;
  poll?: {
    question: string;
    options: Array<{ id: string; label: string; votes: number }>;
    totalVotes: number;
  };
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

export interface PublicCreatorSpotlight {
  uid: string;
  name: string;
  handle: string;
  avatarUrl: string;
  isProfessional: boolean;
}

export interface PublicGuestFeedPayload {
  posts: SerializedPublicPost[];
  liveStreams: PublicLiveStreamSummary[];
  risingCreators: PublicCreatorSpotlight[];
  focusedPost: SerializedPublicPost | null;
  nextCursor: string | null;
  hasMore: boolean;
}

function coerceTimestamp(rawTs: unknown): SerializedTimestamp {
  if (rawTs && typeof rawTs === 'object') {
    const anyTs = rawTs as { toMillis?: () => number; seconds?: number; _seconds?: number; nanoseconds?: number; _nanoseconds?: number };
    if (typeof anyTs.toMillis === 'function') {
      const ms = anyTs.toMillis();
      return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
    }
    if (typeof anyTs.seconds === 'number') {
      return { seconds: anyTs.seconds, nanoseconds: Number(anyTs.nanoseconds || 0) };
    }
    if (typeof anyTs._seconds === 'number') {
      return { seconds: anyTs._seconds, nanoseconds: Number(anyTs._nanoseconds || 0) };
    }
  }
  if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
    const ms = rawTs > 10_000_000_000 ? rawTs : rawTs * 1000;
    return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
  }
  if (typeof rawTs === 'string') {
    const ms = Date.parse(rawTs);
    if (!Number.isNaN(ms)) {
      return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
    }
  }
  return { seconds: 0, nanoseconds: 0 };
}

function toJsonSafe(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(toJsonSafe);
  }
  if (typeof value === 'object') {
    const maybeTs = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof maybeTs.toMillis === 'function' || typeof maybeTs.seconds === 'number' || typeof maybeTs._seconds === 'number') {
      return coerceTimestamp(value);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = toJsonSafe(v);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Strictly allow-lists public creator profile fields for unauthenticated SSR/API delivery.
 * Sensitive account attributes (email, phone, wallet/coin balances, bank info, 2FA, private metadata)
 * are never included in the returned object.
 */
export function sanitizePublicCreatorProfile(
  uid: string,
  raw: Record<string, any> | undefined | null,
  fallbackHandle: string
): PublicCreatorProfileData {
  const data = raw || {};
  const cleanFallback = String(fallbackHandle || '').replace(/^@/, '').trim();
  const handle = String(data.handle || cleanFallback || '').trim();
  const name = String(data.name || handle || 'Lonkind Creator').trim();
  const followerPrivacy: 'public' | 'private' = data.followerPrivacy === 'private' ? 'private' : 'public';

  return {
    found: Boolean(uid),
    uid: String(uid || ''),
    name,
    handle,
    avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl.trim() : '',
    coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl.trim() : '',
    bio: typeof data.bio === 'string' ? data.bio.trim() : '',
    businessUrl: typeof data.businessUrl === 'string' ? data.businessUrl.trim() : '',
    isProfessional: Boolean(data.isProfessional),
    friendsCount: typeof data.friendsCount === 'number' && Number.isFinite(data.friendsCount) ? Math.max(0, data.friendsCount) : 0,
    followerPrivacy,
  };
}

/**
 * Serializes a public creator post document into a plain JSON object safe for Server->Client props.
 * Hidden, deleted, moderation-hidden, or explicitly private posts return null.
 * Paywalled VIP posts withhold locked content/media from unauthenticated SSR payloads.
 */
export function serializePublicPost(
  id: string,
  raw: Record<string, any> | undefined | null
): SerializedPublicPost | null {
  if (
    !raw ||
    raw.isHidden === true ||
    raw.isDeleted === true ||
    raw.moderationStatus === 'hidden' ||
    raw.visibility === 'private'
  ) {
    return null;
  }

  const authorRaw = raw.author && typeof raw.author === 'object' ? raw.author : {};
  const isVipOnly = Boolean(raw.isVipOnly);
  const safeComments = Array.isArray(raw.comments)
    ? raw.comments.slice(0, 10).map((c: any) => ({
        id: String(c?.id || ''),
        text: typeof c?.text === 'string' ? c.text : '',
        author: c?.author && typeof c.author === 'object'
          ? {
              uid: String(c.author.uid || ''),
              name: String(c.author.name || 'Member'),
              handle: String(c.author.handle || ''),
              avatarUrl: String(c.author.avatarUrl || ''),
            }
          : undefined,
        timestamp: coerceTimestamp(c?.timestamp),
      }))
    : undefined;

  return {
    id: String(id),
    author: {
      uid: String(authorRaw.uid || ''),
      name: String(authorRaw.name || 'Lonkind Creator'),
      handle: String(authorRaw.handle || ''),
      avatarUrl: String(authorRaw.avatarUrl || ''),
      isProfessional: Boolean(authorRaw.isProfessional),
    },
    content: isVipOnly ? '' : (typeof raw.content === 'string' ? raw.content : ''),
    ...(!isVipOnly && typeof raw.imageUrl === 'string' && raw.imageUrl ? { imageUrl: raw.imageUrl } : {}),
    ...(!isVipOnly && typeof raw.videoUrl === 'string' && raw.videoUrl ? { videoUrl: raw.videoUrl } : {}),
    timestamp: coerceTimestamp(raw.timestamp || raw.createdAt),
    ...(raw.reactions && typeof raw.reactions === 'object'
      ? { reactions: toJsonSafe(raw.reactions) as Record<string, number> }
      : {}),
    ...(safeComments ? { comments: safeComments } : {}),
    ...(typeof raw.likesCount === 'number' ? { likesCount: raw.likesCount } : {}),
    ...(typeof raw.commentsCount === 'number' ? { commentsCount: raw.commentsCount } : {}),
    ...(typeof raw.sharesCount === 'number' ? { sharesCount: raw.sharesCount } : {}),
    ...(isVipOnly ? { isVipOnly: true, unlockCoins: Number(raw.unlockCoins || 50) } : {}),
    ...(raw.isCause
      ? {
          isCause: true,
          causeTitle: typeof raw.causeTitle === 'string' ? raw.causeTitle : 'Community Cause',
          targetCoins: Number(raw.targetCoins || 5000),
          raisedCoins: Number(raw.raisedCoins || 0),
        }
      : {}),
    ...(!isVipOnly &&
    raw.poll &&
    typeof raw.poll === 'object' &&
    Array.isArray(raw.poll.options) &&
    raw.poll.options.length >= 2
      ? {
          poll: {
            question: String(raw.poll.question || ''),
            options: raw.poll.options.slice(0, 4).map((o: any, idx: number) => ({
              id: String(o?.id || `opt_${idx + 1}`),
              label: String(o?.label || ''),
              votes: Math.max(0, Number(o?.votes || 0)),
            })),
            totalVotes: Math.max(0, Number(raw.poll.totalVotes || 0)),
          },
        }
      : {}),
  };
}
