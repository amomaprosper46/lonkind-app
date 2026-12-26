export type AudienceRating = 'general' | 'mature_18';

export interface AudienceClassifiablePost {
  id?: string;
  author?: { uid?: string } | null;
  content?: string;
  hashtags?: string[];
  searchKeywords?: string[];
  isVipOnly?: boolean;
  unlockCoins?: number;
  isAdultOnly?: boolean;
  audienceRating?: string;
}

export interface ViewerAudienceOptions {
  viewerUid?: string;
  isGuest?: boolean;
  isAdult?: boolean | null;
  age?: number | null;
  safeModeEnabled?: boolean;
}

const MATURE_HASHTAGS = new Set([
  '18plus',
  'nsfw',
  'adult',
  'adultonly',
  'mature18',
  'xxx',
  'onlyfans',
  'uncensored',
  'afterdark',
]);

const MATURE_PHRASES = [
  '18+',
  'adults only',
  'mature content',
  'explicit content',
  'not safe for work',
  'nsfw',
  'strip club',
  'erotic',
  'porn',
  'escort',
  'betting slip',
  'sportsbook',
  'casino bonus',
];

/**
 * Classifies a post as either general all-ages (`'general'`) or adult-only (`'mature_18'`)
 * using explicit creator flags, VIP paywalls, and conservative adult/mature keyword detection.
 */
export function classifyPostAudienceRating(
  post: AudienceClassifiablePost | null | undefined
): AudienceRating {
  if (!post) return 'general';
  if (post.audienceRating === 'mature_18' || post.isAdultOnly === true) {
    return 'mature_18';
  }
  if (post.isVipOnly === true || Number(post.unlockCoins || 0) > 0) {
    return 'mature_18';
  }

  const tags = Array.isArray(post.hashtags) ? post.hashtags : [];
  for (const rawTag of tags) {
    const clean = String(rawTag || '').replace(/^#/, '').toLowerCase().trim();
    if (clean && MATURE_HASHTAGS.has(clean)) {
      return 'mature_18';
    }
  }

  const lowerContent = String(post.content || '').toLowerCase();
  const inlineHashtags = lowerContent.match(/#[a-z0-9_]+/g) || [];
  for (const tag of inlineHashtags) {
    const clean = tag.slice(1);
    if (MATURE_HASHTAGS.has(clean)) {
      return 'mature_18';
    }
  }

  if (lowerContent) {
    for (const phrase of MATURE_PHRASES) {
      if (lowerContent.includes(phrase)) {
        return 'mature_18';
      }
    }
  }

  return 'general';
}

export function resolveViewerAudienceAccess(options: ViewerAudienceOptions = {}): {
  allowMature18: boolean;
} {
  if (options.isGuest) return { allowMature18: false };
  if (options.safeModeEnabled) return { allowMature18: false };
  if (options.isAdult === false) return { allowMature18: false };
  if (typeof options.age === 'number' && options.age < 18) return { allowMature18: false };
  return { allowMature18: true };
}

/**
 * Separates `'mature_18'` content away from under-18, guest, or Safe Mode viewers
 * while allowing authors to see their own created posts.
 */
export function filterPostsForAudience<T extends AudienceClassifiablePost>(
  posts: T[],
  options: ViewerAudienceOptions = {}
): T[] {
  if (!Array.isArray(posts) || posts.length === 0) return [];
  const { allowMature18 } = resolveViewerAudienceAccess(options);
  if (allowMature18) return posts;

  return posts.filter((post) => {
    if (options.viewerUid && post?.author?.uid === options.viewerUid) {
      return true;
    }
    return classifyPostAudienceRating(post) === 'general';
  });
}
