import {
  extractPostSignals,
  isColdStartProfile,
  type UserInterestProfile,
} from './recommendation-engine';
import {
  filterPostsForAudience,
  type ViewerAudienceOptions,
} from './content-safety-tier';

export interface FeedRankablePost {
  id: string;
  author?: {
    uid?: string;
    handle?: string;
    name?: string;
  } | null;
  content?: string;
  imageUrl?: string;
  mediaUrl?: string;
  videoUrl?: string;
  music?: { title?: string; url?: string } | null;
  poll?: { question?: string } | null;
  hashtags?: string[];
  searchKeywords?: string[];
  reactions?: Record<string, number | undefined>;
  comments?: number;
  timestamp?: any;
  isPinned?: boolean;
  sharesCount?: number;
  isLiveClip?: boolean;
  isAutomated?: boolean;
  botKind?: string;
  attribution?: Record<string, any> | null;
  videoScript?: Record<string, any> | null;
}

export interface FeedDiversityOptions {
  /** Maximum automated news posts shown in a single For You batch (default: 2). */
  maxNewsPosts?: number;
  /** Maximum total automated bot posts (News + Vibes) per slice (default: scaled, min 3). */
  maxAutomatedPosts?: number;
  /** Reference epoch ms for deterministic freshness decay (defaults to Date.now()). */
  nowMs?: number;
  /** Optional user recommendation profile for personalized & cold-start ranking. */
  userProfile?: Partial<UserInterestProfile> | null;
  /** Followed creator UIDs for relationship affinity boost. */
  followingUids?: string[];
  /** Optional audience safety filter (separates 18+ mature posts from minor/Safe Mode feeds). */
  audienceAccess?: ViewerAudienceOptions;
  /** Incrementing seed from pull-to-refresh / refresh tap to rotate surfaced posts cleanly. */
  refreshSeed?: number;
}

export function isNewsBotPost(post: FeedRankablePost | null | undefined): boolean {
  if (!post) return false;
  const uid = String(post.author?.uid || '');
  const handle = String(post.author?.handle || '').toLowerCase();
  if (uid === 'system-news-reporter' || handle === 'lonkindnews') return true;
  if (post.botKind === 'news') return true;
  return Boolean(post.attribution || post.videoScript);
}

export function isVibesBotPost(post: FeedRankablePost | null | undefined): boolean {
  if (!post) return false;
  const uid = String(post.author?.uid || '');
  const handle = String(post.author?.handle || '').toLowerCase();
  return uid === 'system-vibes-bot' || handle === 'lonkindvibes' || post.botKind === 'vibes';
}

export function isAutomatedBotPost(post: FeedRankablePost | null | undefined): boolean {
  if (!post) return false;
  return Boolean(post.isAutomated) || isNewsBotPost(post) || isVibesBotPost(post);
}

const TEST_NOISE_PATTERNS = [
  /^(?:hey+|hi+|hello+|yo+|sup+|gm|gn)[!.\s]*$/i,
  /^(?:hey+\s+wass?up+|what'?s\s+up)[!.\s]*$/i,
  /comment\s*salver/i,
  /who\s+is\s+the\s+(?:onwer|owner)\s+of\s+this\s+app/i,
  /^(?:test|testing|first\s*post)[!.\s\d]*$/i,
];

/**
 * Identifies zero-media, ultra-low-effort chatter / old test posts (e.g. "Hey wassup",
 * "HELLO comment salver", "Who is the onwer of this app") so public discovery feeds
 * lead with real, engaging creator posts.
 */
export function isLowQualityTestOrFillerPost(post: FeedRankablePost | null | undefined): boolean {
  if (!post) return true;
  if (post.isPinned) return false;
  const hasMedia = Boolean(post.videoUrl || post.imageUrl || post.mediaUrl || post.poll?.question || post.music?.url);
  if (hasMedia) return false;

  const reactions = post.reactions || {};
  const totalReactions =
    Math.max(0, Number(reactions.like || 0)) +
    Math.max(0, Number(reactions.love || 0)) +
    Math.max(0, Number(reactions.laugh || 0)) +
    Math.max(0, Number(reactions.sad || 0));
  const comments = Math.max(0, Number(post.comments || 0));

  const trimmed = String(post.content || '').trim();
  if (!trimmed) return true;

  if (totalReactions < 5 && comments < 2) {
    if (TEST_NOISE_PATTERNS.some((rx) => rx.test(trimmed))) {
      return true;
    }
  }

  if (totalReactions < 2 && comments === 0) {
    const hasHashtagOrUrl = /#\w+|https?:\/\//i.test(trimmed);
    if (!hasHashtagOrUrl && trimmed.length < 24) {
      return true;
    }
  }

  return false;
}

function getTimestampMs(ts: any, fallbackMs: number): number {
  if (!ts) return fallbackMs;
  if (typeof ts?.toDate === 'function') {
    const d = ts.toDate();
    return Number.isFinite(d?.getTime?.()) ? d.getTime() : fallbackMs;
  }
  if (typeof ts?.seconds === 'number') {
    return ts.seconds * 1000;
  }
  if (ts instanceof Date) {
    return ts.getTime();
  }
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts;
  }
  return fallbackMs;
}

function getMediaFormat(post: FeedRankablePost): 'video' | 'poll' | 'image' | 'music' | 'text' {
  if (post.videoUrl) return 'video';
  if (post.poll?.question) return 'poll';
  if (post.imageUrl || post.mediaUrl) return 'image';
  if (post.music?.url) return 'music';
  return 'text';
}

interface ScoreContext {
  nowMs: number;
  coldStart: boolean;
  profile: Partial<UserInterestProfile> | null;
  followingSet: Set<string>;
  seenSet: Set<string>;
  skippedVideoSet: Set<string>;
  dismissedTopicsSet: Set<string>;
}

/**
 * Computes a personalized + cold-start-aware social score that rewards fast-rising
 * creator posts, Reels/videos, polls, and topic/creator affinities while demoting
 * seen/skipped posts and dampening automated news dominance.
 */
export function scoreSocialFeedPost(
  post: FeedRankablePost,
  nowMs: number = Date.now(),
  ctx?: Partial<ScoreContext>
): number {
  const reactions = post.reactions || {};
  const likes = Math.max(0, Number(reactions.like || 0));
  const loves = Math.max(0, Number(reactions.love || 0));
  const laughs = Math.max(0, Number(reactions.laugh || 0));
  const sads = Math.max(0, Number(reactions.sad || 0));
  const totalReactions = likes + loves + laughs + sads;
  const comments = Math.max(0, Number(post.comments || 0));

  const weightedInteractions = likes * 1.4 + (loves + laughs + sads) * 2.4 + comments * 3.5;

  const postedMs = getTimestampMs(post.timestamp, nowMs);
  const ageHours = Math.max(0, (nowMs - postedMs) / (1000 * 60 * 60));
  const ageDays = ageHours / 24;
  const recencyDecay =
    ageHours <= 48
      ? ageHours * 0.55
      : ageDays <= 30
        ? 48 * 0.55 + (ageHours - 48) * 0.85
        : 48 * 0.55 + 672 * 0.85 + (ageDays - 30) * 3.5;

  const pinnedBoost = post.isPinned ? 500 : 0;

  // Virality velocity reward: fresh posts gaining quick discussion/expressive reactions jump up
  const velocityBonus = Math.min(20, (weightedInteractions / Math.sqrt(1 + ageHours)) * 3.2);

  // Media / Cold-start mix weights
  const coldStart = ctx?.coldStart ?? !ctx?.profile;
  const format = getMediaFormat(post);
  let vibeBoost = 0;
  if (format === 'video') vibeBoost += coldStart ? 22 : 14;
  else if (format === 'poll') vibeBoost += coldStart ? 15 : 11;
  else if (format === 'image') vibeBoost += coldStart ? 12 : 7;
  else if (format === 'music') vibeBoost += coldStart ? 11 : 9;
  else if ((post.content || '').trim().length < 60) vibeBoost -= 3;
  if (post.isLiveClip) vibeBoost += 8;

  // Creator & Origin weights
  const authorUid = String(post.author?.uid || '');
  let originWeight = 0;
  if (isNewsBotPost(post)) {
    originWeight = coldStart ? -18 : -14;
  } else if (isVibesBotPost(post)) {
    originWeight = coldStart ? 4 : 2;
  } else if (!post.isAutomated) {
    originWeight = 18;
  }

  // Personalization signals (when user history exists & personalization is enabled)
  let personalizationScore = 0;
  const profile = ctx?.profile;
  const allowPersonalization = profile && profile.personalizationEnabled !== false;
  const signals = extractPostSignals(post);

  if (allowPersonalization && profile) {
    if (authorUid && ctx?.followingSet?.has(authorUid)) {
      personalizationScore += 12;
    }

    const creatorAffinity = Number(profile.creatorAffinities?.[authorUid] || 0);
    if (creatorAffinity > 0) {
      personalizationScore += Math.min(14, Math.log1p(creatorAffinity) * 4.5);
    }

    const explicitTopics = new Set((profile.explicitTopics || []).map((t) => String(t).toLowerCase()));
    let topicBoost = 0;
    for (const topic of signals.topics) {
      if (ctx?.dismissedTopicsSet?.has(topic)) {
        topicBoost -= 16;
      }
      if (explicitTopics.has(topic)) {
        topicBoost += 6;
      }
      const tsScore = Number(profile.topicScores?.[topic] || 0);
      if (tsScore > 0) {
        topicBoost += Math.min(10, tsScore * 1.4);
      }
    }
    personalizationScore += Math.max(-18, Math.min(16, topicBoost));

    let tagBoost = 0;
    for (const tag of signals.hashtags) {
      const hs = Number(profile.hashtagScores?.[tag] || 0);
      if (hs > 0) tagBoost += Math.min(5, hs * 1.2);
    }
    personalizationScore += Math.min(10, tagBoost);

    const mediaPref = Number(profile.mediaPreferences?.[signals.mediaType] ?? 1.0);
    if (Number.isFinite(mediaPref)) {
      personalizationScore += Math.max(-6, Math.min(8, (mediaPref - 1.0) * 10));
    }
  }

  // Negative & already-seen penalties so feed stays fresh across visits
  let suppressionPenalty = 0;
  if (ctx?.seenSet?.has(post.id)) {
    suppressionPenalty += totalReactions + comments >= 5 ? 12 : 18;
  }
  if (ctx?.skippedVideoSet?.has(post.id)) {
    suppressionPenalty += 22;
  }

  return (
    pinnedBoost +
    Math.min(35, Math.log10(1 + weightedInteractions) * 14) +
    velocityBonus +
    vibeBoost +
    originWeight +
    personalizationScore -
    recencyDecay -
    suppressionPenalty
  );
}

/**
 * Ranks posts for `For You`, applying personalization, cold-start Reel/media mix,
 * author spacing, and strict automated-bot diversity caps.
 */
export function rankAndDiversifyForYouFeed<T extends FeedRankablePost>(
  posts: T[],
  options: FeedDiversityOptions = {}
): T[] {
  if (!Array.isArray(posts) || posts.length === 0) return [];

  const filteredByAudience = options.audienceAccess
    ? filterPostsForAudience(posts as any[], options.audienceAccess) as T[]
    : posts;
  if (filteredByAudience.length === 0) return [];

  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const profile = options.userProfile || null;
  const coldStart = isColdStartProfile(profile);

  const dismissedPostsSet = new Set(profile?.dismissedPostIds || []);
  const dismissedCreatorsSet = new Set(profile?.dismissedCreatorUids || []);

  const ctx: ScoreContext = {
    nowMs,
    coldStart,
    profile,
    followingSet: new Set([...(profile?.followingUids || []), ...(options.followingUids || [])]),
    seenSet: new Set(profile?.seenPostIds || []),
    skippedVideoSet: new Set(profile?.skippedVideoIds || []),
    dismissedTopicsSet: new Set((profile?.dismissedTopics || []).map((t) => String(t).toLowerCase())),
  };

  const maxNewsPosts = Math.max(0, options.maxNewsPosts ?? 2);
  const maxAutomatedPosts = Math.max(
    maxNewsPosts,
    options.maxAutomatedPosts ?? Math.max(3, Math.ceil(filteredByAudience.length / 5))
  );

  // Deduplicate, filter dismissed posts/creators, and keep low-quality filler/test posts out of For You
  const seenIds = new Set<string>();
  const nonFillerPosts: T[] = [];
  const fallbackPosts: T[] = [];
  for (const post of filteredByAudience) {
    if (!post?.id || seenIds.has(post.id)) continue;
    if (dismissedPostsSet.has(post.id)) continue;
    const authorUid = String(post.author?.uid || '');
    if (authorUid && dismissedCreatorsSet.has(authorUid)) continue;
    seenIds.add(post.id);

    const isFollowed = Boolean(authorUid && ctx.followingSet.has(authorUid));
    if (!isFollowed && isLowQualityTestOrFillerPost(post)) {
      fallbackPosts.push(post);
    } else {
      nonFillerPosts.push(post);
    }
  }
  const uniquePosts = nonFillerPosts.length > 0 ? nonFillerPosts : fallbackPosts;

  const refreshSeed = Math.max(0, Math.floor(options.refreshSeed || 0));
  const computeRefreshRotationDelta = (post: T): number => {
    if (refreshSeed <= 0 || post.isPinned) return 0;
    const id = String(post.id || '');
    let hash = (refreshSeed * 2654435761) >>> 0;
    for (let i = 0; i < id.length; i++) {
      hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
    }
    return ((hash % 1000) / 1000) * 40 - 20;
  };

  // Deterministic score sort (rotated deterministically when user refreshes)
  const scored = [...uniquePosts].sort((a, b) => {
    const scoreA = scoreSocialFeedPost(a, nowMs, ctx) + computeRefreshRotationDelta(a);
    const scoreB = scoreSocialFeedPost(b, nowMs, ctx) + computeRefreshRotationDelta(b);
    const diff = scoreB - scoreA;
    if (Math.abs(diff) > 0.0001) return diff;
    return getTimestampMs(b.timestamp, nowMs) - getTimestampMs(a.timestamp, nowMs);
  });

  const humans: T[] = [];
  for (const post of scored) {
    if (!isAutomatedBotPost(post)) {
      humans.push(post);
    }
  }

  const effectiveNewsCap = humans.length === 0 ? Math.max(maxNewsPosts, 4) : maxNewsPosts;
  const effectiveAutoCap = humans.length === 0 ? Math.max(maxAutomatedPosts, 6) : maxAutomatedPosts;

  const allowedBots: T[] = [];
  let newsCount = 0;
  for (const post of scored) {
    if (!isAutomatedBotPost(post)) continue;
    if (allowedBots.length >= effectiveAutoCap) break;
    if (isNewsBotPost(post)) {
      if (newsCount >= effectiveNewsCap) continue;
      newsCount += 1;
    }
    allowedBots.push(post);
  }

  if (humans.length === 0) {
    return allowedBots;
  }

  // Pick next human post with author & media-format spacing (avoid same creator twice in a row
  // and rotate formats like video -> poll/image so feed doesn't clump identically)
  const remainingHumans = [...humans];
  const pickNextHuman = (result: T[]): T | null => {
    if (remainingHumans.length === 0) return null;
    const prev = result[result.length - 1];
    const prevAuthor = prev?.author?.uid;
    const prevFormat = prev ? getMediaFormat(prev) : null;

    // Look ahead among top 4 highest-scoring remaining human posts for diversity
    const lookahead = Math.min(4, remainingHumans.length);
    for (let i = 0; i < lookahead; i++) {
      const candidate = remainingHumans[i];
      const sameAuthor = Boolean(prevAuthor && candidate.author?.uid === prevAuthor);
      const samePlainText = Boolean(prevFormat === 'text' && getMediaFormat(candidate) === 'text');
      if (!sameAuthor && !samePlainText) {
        return remainingHumans.splice(i, 1)[0];
      }
    }
    // Second pass: relax format diversity, still avoid back-to-back same author
    for (let i = 0; i < lookahead; i++) {
      const candidate = remainingHumans[i];
      if (!prevAuthor || candidate.author?.uid !== prevAuthor) {
        return remainingHumans.splice(i, 1)[0];
      }
    }
    return remainingHumans.shift() || null;
  };

  const result: T[] = [];
  let bIdx = 0;

  while (remainingHumans.length > 0 || bIdx < allowedBots.length) {
    let emittedHuman = 0;
    while (remainingHumans.length > 0 && emittedHuman < 2) {
      const nextH = pickNextHuman(result);
      if (!nextH) break;
      result.push(nextH);
      emittedHuman++;
    }

    if (bIdx < allowedBots.length) {
      const prevWasBot = result.length > 0 && isAutomatedBotPost(result[result.length - 1]);
      if (!prevWasBot || remainingHumans.length === 0) {
        result.push(allowedBots[bIdx++]);
      }
    }
  }

  return result;
}
