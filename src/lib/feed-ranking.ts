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
  reactions?: Record<string, number | undefined>;
  comments?: number;
  timestamp?: any;
  isAutomated?: boolean;
  botKind?: string;
  attribution?: Record<string, any> | null;
  videoScript?: Record<string, any> | null;
}

export interface FeedDiversityOptions {
  /** Maximum automated news posts shown in a single For You batch (default: 2). */
  maxNewsPosts?: number;
  /** Maximum total automated bot posts (News + Vibes) per 20-post slice (default: 4). */
  maxAutomatedPosts?: number;
  /** Reference epoch ms for deterministic freshness decay (defaults to Date.now()). */
  nowMs?: number;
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

/**
 * Computes a social-first score that elevates real creators, video clips, audio,
 * and interactive polls while gently dampening automated news posts so the
 * For You feed retains a vibrant creator community feel.
 */
export function scoreSocialFeedPost(
  post: FeedRankablePost,
  nowMs: number = Date.now()
): number {
  const reactionsScore =
    Object.values(post.reactions || {}).reduce<number>(
      (sum, val) => sum + Math.max(0, Number(val || 0)),
      0
    ) * 2.2;
  const commentsScore = Math.max(0, Number(post.comments || 0)) * 3.5;

  const postedMs = getTimestampMs(post.timestamp, nowMs);
  const hoursSincePosted = Math.max(0, (nowMs - postedMs) / (1000 * 60 * 60));
  const recencyDecay = hoursSincePosted * 0.55;

  let vibeBoost = 0;
  if (post.videoUrl) vibeBoost += 12;
  else if (post.music?.url) vibeBoost += 9;
  else if (post.imageUrl || post.mediaUrl) vibeBoost += 6;
  if (post.poll?.question) vibeBoost += 10;

  let originWeight = 0;
  if (isNewsBotPost(post)) {
    originWeight = -14;
  } else if (isVibesBotPost(post)) {
    originWeight = 2;
  } else if (!post.isAutomated) {
    originWeight = 18;
  }

  return reactionsScore + commentsScore + vibeBoost + originWeight - recencyDecay;
}

/**
 * Ranks posts for `For You` and prevents automated bots (especially Lonkind News Bot)
 * from clustering back-to-back or drowning out everyday creators.
 */
export function rankAndDiversifyForYouFeed<T extends FeedRankablePost>(
  posts: T[],
  options: FeedDiversityOptions = {}
): T[] {
  if (!Array.isArray(posts) || posts.length === 0) return [];

  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const maxNewsPosts = Math.max(0, options.maxNewsPosts ?? 2);
  const maxAutomatedPosts = Math.max(
    maxNewsPosts,
    options.maxAutomatedPosts ?? Math.max(3, Math.ceil(posts.length / 5))
  );

  // Deduplicate by id first, keeping insertion stability
  const seenIds = new Set<string>();
  const uniquePosts: T[] = [];
  for (const post of posts) {
    if (!post?.id || seenIds.has(post.id)) continue;
    seenIds.add(post.id);
    uniquePosts.push(post);
  }

  // Sort deterministically by social-first score
  const scored = [...uniquePosts].sort((a, b) => {
    const diff = scoreSocialFeedPost(b, nowMs) - scoreSocialFeedPost(a, nowMs);
    if (Math.abs(diff) > 0.0001) return diff;
    return getTimestampMs(b.timestamp, nowMs) - getTimestampMs(a.timestamp, nowMs);
  });

  const humans: T[] = [];
  const vibesQueue: T[] = [];
  const newsQueue: T[] = [];

  for (const post of scored) {
    if (isNewsBotPost(post)) {
      newsQueue.push(post);
    } else if (isAutomatedBotPost(post)) {
      vibesQueue.push(post);
    } else {
      humans.push(post);
    }
  }

  // Apply caps to automated queues (if zero human posts exist, allow fallback bots so feed isn't blank)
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

  // Interleave human posts and allowed bots:
  // Never start with a news post when humans exist; never put two bot posts back-to-back while humans remain.
  const result: T[] = [];
  let hIdx = 0;
  let bIdx = 0;

  while (hIdx < humans.length || bIdx < allowedBots.length) {
    // Emit 2 human posts before inserting 1 spaced bot post (slot 0 is always human)
    const targetHumanBurst = result.length === 0 ? 2 : 2;
    let emittedHuman = 0;
    while (hIdx < humans.length && emittedHuman < targetHumanBurst) {
      result.push(humans[hIdx++]);
      emittedHuman++;
    }

    if (bIdx < allowedBots.length) {
      const prevWasBot = result.length > 0 && isAutomatedBotPost(result[result.length - 1]);
      if (!prevWasBot || hIdx >= humans.length) {
        result.push(allowedBots[bIdx++]);
      }
    } else if (hIdx < humans.length) {
      // Drain remaining human posts
      while (hIdx < humans.length) {
        result.push(humans[hIdx++]);
      }
    }
  }

  return result;
}
