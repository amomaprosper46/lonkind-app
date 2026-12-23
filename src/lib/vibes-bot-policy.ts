export type VibesCategory =
  | 'auto'
  | 'pop_culture'
  | 'entertainment'
  | 'sports'
  | 'memes'
  | 'creator_trends';

export type ResolvedVibesCategory = Exclude<VibesCategory, 'auto'>;

export type VibesFormat = 'auto' | 'poll' | 'visual' | 'hot_take';

export interface VibesBotStateDoc {
  dailyDate?: string;
  postsToday?: number;
  maxDailyPosts?: number;
  cooldownMinutes?: number;
  lastPostedAtMs?: number;
  recentSeeds?: string[];
  lastCategory?: ResolvedVibesCategory;
}

export interface VibesQuotaCheck {
  allowed: boolean;
  reason?: string;
  dailyDate: string;
  postsToday: number;
  maxDailyPosts: number;
  cooldownMinutes: number;
  remainingToday: number;
  nextEligibleAtMs: number;
}

export const VIBES_BOT_IDENTITY = {
  uid: 'system-vibes-bot',
  name: 'Lonkind Vibes',
  handle: 'lonkindvibes',
  avatarUrl: 'https://api.dicebear.com/7.x/fun-emoji/svg?seed=lonkindvibes',
} as const;

export const VIBES_BOT_DEFAULTS = {
  maxDailyPosts: 4,
  cooldownMinutes: 120,
} as const;

export const VIBES_CATEGORIES: Array<{
  id: ResolvedVibesCategory;
  label: string;
  searchQuery: string;
  hashtags: string[];
}> = [
  {
    id: 'pop_culture',
    label: 'Pop Culture',
    searchQuery: 'viral celebrity pop culture music festival internet trend',
    hashtags: ['#popculture', '#trending', '#lonkindvibes'],
  },
  {
    id: 'entertainment',
    label: 'Music & Movies',
    searchQuery: 'Afrobeats music album concert movie release viral',
    hashtags: ['#music', '#afrobeats', '#entertainment'],
  },
  {
    id: 'sports',
    label: 'Sports Banter',
    searchQuery: 'Premier League Champions League NBA viral match highlight',
    hashtags: ['#matchday', '#sports', '#banter'],
  },
  {
    id: 'memes',
    label: 'Memes & Relatable',
    searchQuery: 'relatable comedy internet joke weekend mood',
    hashtags: ['#relatable', '#comedy', '#vibes'],
  },
  {
    id: 'creator_trends',
    label: 'Creator Trends',
    searchQuery: 'content creator lifestyle travel food aesthetics',
    hashtags: ['#creators', '#lifestyle', '#lonkind'],
  },
];

export function getUtcDateKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function evaluateVibesBotQuota(
  state: VibesBotStateDoc | null | undefined,
  options?: { force?: boolean; nowMs?: number }
): VibesQuotaCheck {
  const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now();
  const dailyDate = getUtcDateKey(nowMs);
  const maxDailyPosts = Math.max(
    1,
    Math.min(20, Number(state?.maxDailyPosts ?? VIBES_BOT_DEFAULTS.maxDailyPosts))
  );
  const cooldownMinutes = Math.max(
    0,
    Math.min(720, Number(state?.cooldownMinutes ?? VIBES_BOT_DEFAULTS.cooldownMinutes))
  );

  const isSameDay = state?.dailyDate === dailyDate;
  const postsToday = isSameDay ? Math.max(0, Number(state?.postsToday || 0)) : 0;
  const remainingToday = Math.max(0, maxDailyPosts - postsToday);
  const lastPostedAtMs = Math.max(0, Number(state?.lastPostedAtMs || 0));
  const cooldownMs = cooldownMinutes * 60 * 1000;
  const nextEligibleAtMs = lastPostedAtMs > 0 ? lastPostedAtMs + cooldownMs : 0;

  if (!options?.force) {
    if (postsToday >= maxDailyPosts) {
      return {
        allowed: false,
        reason: `Daily limit reached (${postsToday}/${maxDailyPosts} Vibes posts today).`,
        dailyDate,
        postsToday,
        maxDailyPosts,
        cooldownMinutes,
        remainingToday: 0,
        nextEligibleAtMs,
      };
    }

    if (lastPostedAtMs > 0 && nowMs < nextEligibleAtMs) {
      const waitMinutes = Math.max(1, Math.ceil((nextEligibleAtMs - nowMs) / 60000));
      return {
        allowed: false,
        reason: `Cooldown active. Next automated Vibes post unlocks in ~${waitMinutes} min.`,
        dailyDate,
        postsToday,
        maxDailyPosts,
        cooldownMinutes,
        remainingToday,
        nextEligibleAtMs,
      };
    }
  }

  return {
    allowed: true,
    dailyDate,
    postsToday,
    maxDailyPosts,
    cooldownMinutes,
    remainingToday,
    nextEligibleAtMs,
  };
}

export function resolveVibesCategory(
  requested: VibesCategory | undefined,
  lastCategory?: ResolvedVibesCategory
): ResolvedVibesCategory {
  if (requested && requested !== 'auto') {
    const valid = VIBES_CATEGORIES.some((c) => c.id === requested);
    if (valid) return requested;
  }
  const pool = VIBES_CATEGORIES.filter((c) => c.id !== lastCategory);
  const pick = pool[Math.floor(Math.random() * pool.length)] || VIBES_CATEGORIES[0];
  return pick.id;
}
