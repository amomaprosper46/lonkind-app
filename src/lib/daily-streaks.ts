/**
 * Lonkind Phase 6 — Daily-Habit Retention Engine (Pure Logic)
 * ============================================================
 * Deterministic UTC-day streak tracking, creator XP level progression,
 * and daily creator missions. Zero virtual Coin inflation — rewards
 * are strictly XP, Streak Flames, Levels, and Profile Badges.
 */

export type DailyMissionId = 'check_in' | 'social_spark' | 'creator_connect';

export interface DailyMissionSpec {
  id: DailyMissionId;
  title: string;
  description: string;
  xpReward: number;
  actionLabel: string;
  actionType: 'check_in' | 'post_or_react' | 'live_or_match';
}

export const DAILY_MISSIONS: DailyMissionSpec[] = [
  {
    id: 'check_in',
    title: 'Daily Check-In',
    description: 'Keep your Lonkind streak alive today',
    xpReward: 25,
    actionLabel: 'Check In',
    actionType: 'check_in',
  },
  {
    id: 'social_spark',
    title: 'Community Spark',
    description: 'React, comment, or share a post in the feed',
    xpReward: 35,
    actionLabel: 'Claim +35 XP',
    actionType: 'post_or_react',
  },
  {
    id: 'creator_connect',
    title: 'Creator Energy',
    description: 'Explore a Live room or Creator Match card',
    xpReward: 40,
    actionLabel: 'Claim +40 XP',
    actionType: 'live_or_match',
  },
];

export const STREAK_DAY_XP: Record<number, { xp: number; milestoneBadge?: string }> = {
  1: { xp: 25 },
  2: { xp: 40 },
  3: { xp: 60, milestoneBadge: '3-Day Spark' },
  4: { xp: 80 },
  5: { xp: 100, milestoneBadge: '5-Day Momentum' },
  6: { xp: 140 },
  7: { xp: 250, milestoneBadge: '7-Day Flame' },
};

export interface CreatorLevelInfo {
  level: number;
  title: 'Rising' | 'Active' | 'Trailblazer' | 'Icon' | 'Legend';
  currentLevelMinXp: number;
  nextLevelXp: number;
  progressPercent: number;
}

const LEVEL_TIERS: Array<{
  level: number;
  title: CreatorLevelInfo['title'];
  minXp: number;
}> = [
  { level: 1, title: 'Rising', minXp: 0 },
  { level: 2, title: 'Active', minXp: 200 },
  { level: 3, title: 'Trailblazer', minXp: 600 },
  { level: 4, title: 'Icon', minXp: 1500 },
  { level: 5, title: 'Legend', minXp: 3200 },
];

export function getUtcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10); // YYYY-MM-DD
}

export function getPreviousUtcDayKey(date: Date = new Date()): string {
  const prev = new Date(date.getTime() - 24 * 60 * 60 * 1000);
  return getUtcDayKey(prev);
}

export function getCheckInXpForStreak(streakDays: number): { xp: number; milestoneBadge?: string } {
  const cycleDay = ((Math.max(1, streakDays) - 1) % 7) + 1;
  return STREAK_DAY_XP[cycleDay] || { xp: 25 };
}

export function computeCreatorLevel(totalXp: number): CreatorLevelInfo {
  const xp = Math.max(0, Math.floor(Number(totalXp) || 0));
  let current = LEVEL_TIERS[0];
  let next = LEVEL_TIERS[1];

  for (let i = 0; i < LEVEL_TIERS.length; i++) {
    if (xp >= LEVEL_TIERS[i].minXp) {
      current = LEVEL_TIERS[i];
      next = LEVEL_TIERS[i + 1] || {
        level: current.level + 1,
        title: current.title,
        minXp: current.minXp + 2000,
      };
    }
  }

  const span = Math.max(1, next.minXp - current.minXp);
  const progressPercent = Math.min(100, Math.max(0, Math.round(((xp - current.minXp) / span) * 100)));

  return {
    level: current.level,
    title: current.title,
    currentLevelMinXp: current.minXp,
    nextLevelXp: next.minXp,
    progressPercent,
  };
}

export interface StoredStreakState {
  currentStreak: number;
  longestStreak: number;
  totalXp: number;
  lastCheckInDay: string | null;
  claimedMissionsDay: string | null;
  claimedMissionsToday: DailyMissionId[];
  unlockedBadges: string[];
}

export function computeNextCheckInState(
  prev: Partial<StoredStreakState> | null | undefined,
  now: Date = new Date()
): {
  alreadyCheckedIn: boolean;
  nextState: StoredStreakState;
  xpAwarded: number;
  unlockedBadge: string | null;
} {
  const today = getUtcDayKey(now);
  const yesterday = getPreviousUtcDayKey(now);

  const currentStreakPrev = Math.max(0, Number(prev?.currentStreak || 0));
  const longestStreakPrev = Math.max(0, Number(prev?.longestStreak || 0));
  const totalXpPrev = Math.max(0, Number(prev?.totalXp || 0));
  const lastDay = prev?.lastCheckInDay ? String(prev.lastCheckInDay) : null;
  const existingBadges = Array.isArray(prev?.unlockedBadges)
    ? Array.from(new Set(prev!.unlockedBadges.map(String)))
    : [];
  const prevClaimedToday: DailyMissionId[] =
    prev?.claimedMissionsDay === today && Array.isArray(prev?.claimedMissionsToday)
      ? (prev!.claimedMissionsToday as DailyMissionId[])
      : [];

  if (lastDay === today) {
    return {
      alreadyCheckedIn: true,
      xpAwarded: 0,
      unlockedBadge: null,
      nextState: {
        currentStreak: currentStreakPrev,
        longestStreak: Math.max(longestStreakPrev, currentStreakPrev),
        totalXp: totalXpPrev,
        lastCheckInDay: today,
        claimedMissionsDay: today,
        claimedMissionsToday: Array.from(new Set<DailyMissionId>([...prevClaimedToday, 'check_in'])),
        unlockedBadges: existingBadges,
      },
    };
  }

  const nextStreak = lastDay === yesterday ? currentStreakPrev + 1 : 1;
  const reward = getCheckInXpForStreak(nextStreak);
  const nextTotalXp = totalXpPrev + reward.xp;
  const nextBadges = reward.milestoneBadge
    ? Array.from(new Set([...existingBadges, reward.milestoneBadge]))
    : existingBadges;

  return {
    alreadyCheckedIn: false,
    xpAwarded: reward.xp,
    unlockedBadge: reward.milestoneBadge || null,
    nextState: {
      currentStreak: nextStreak,
      longestStreak: Math.max(longestStreakPrev, nextStreak),
      totalXp: nextTotalXp,
      lastCheckInDay: today,
      claimedMissionsDay: today,
      claimedMissionsToday: Array.from(new Set<DailyMissionId>([...prevClaimedToday, 'check_in'])),
      unlockedBadges: nextBadges,
    },
  };
}
