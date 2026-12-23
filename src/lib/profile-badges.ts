export interface ResolvedProfileBadge {
  id: string;
  label: string;
  emoji: string;
  description: string;
  howToEarn: string;
  toneClass: string;
  earned: boolean;
  progressText?: string;
}

export interface BadgeProfileInput {
  handle?: string;
  isProfessional?: boolean;
  isVerified?: boolean;
  badges?: string[];
  proPlan?: string;
  proStatus?: string;
  verifiedReferralCount?: number;
  streakDays?: number;
  currentStreak?: number;
  postsCount?: number;
  lifetimeTipsGiven?: number;
  lifetimeTipsReceived?: number;
}

/**
 * Resolves both explicitly-stored account badges (`Top Creator`, `Top Supporter`, `Whale`, `Rising Star`)
 * and dynamic milestone badges (`Verified`, `Lonkind Pro`, `Connector`, `Ambassador`, `Streak Master`, `Active Creator`)
 * from safe, non-sensitive public profile fields.
 */
export function resolveProfileBadges(
  profile: BadgeProfileInput | null | undefined,
  postCountOverride?: number
): ResolvedProfileBadge[] {
  const data = profile || {};
  const stored = new Set(Array.isArray(data.badges) ? data.badges : []);
  const handleLower = String(data.handle || '').toLowerCase();

  const isVerified = Boolean(
    data.isProfessional ||
      data.isVerified ||
      handleLower === 'lonkind' ||
      handleLower === 'admin_lonkind' ||
      stored.has('Verified')
  );
  const isPro = Boolean(
    data.proStatus === 'active' ||
      (data.proPlan && data.proPlan !== 'free') ||
      stored.has('Lonkind Pro')
  );
  const invites = Math.max(0, Number(data.verifiedReferralCount || 0));
  const streak = Math.max(0, Number(data.currentStreak ?? data.streakDays ?? 0));
  const posts = Math.max(0, Number(postCountOverride ?? data.postsCount ?? 0));
  const tipsGiven = Math.max(0, Number(data.lifetimeTipsGiven || 0));
  const tipsReceived = Math.max(0, Number(data.lifetimeTipsReceived || 0));

  const catalog: ResolvedProfileBadge[] = [
    {
      id: 'verified',
      label: 'Verified',
      emoji: '✓',
      description: 'Confirmed authentic creator or public profile on Lonkind.',
      howToEarn: 'Granted automatically to qualifying creators and verified accounts.',
      toneClass: 'bg-indigo-500/15 text-indigo-500 border-indigo-500/30',
      earned: isVerified,
    },
    {
      id: 'pro',
      label: 'Lonkind Pro',
      emoji: '⚡',
      description: 'Active Lonkind Pro member with boosted AI limits & 80% creator payout share.',
      howToEarn: 'Upgrade to Lonkind Pro in Settings → Pro Membership.',
      toneClass: 'bg-violet-500/15 text-violet-500 border-violet-500/30',
      earned: isPro,
    },
    {
      id: 'top_creator',
      label: 'Top Creator',
      emoji: '👑',
      description: 'Recognized top community creator on Lonkind.',
      howToEarn: 'Publish engaging posts & live streams to earn Top Creator status.',
      toneClass: 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-400 border-yellow-500/30',
      earned: stored.has('Top Creator'),
    },
    {
      id: 'rising_star',
      label: 'Rising Star',
      emoji: '⭐',
      description: 'Received 1,000+ Coins in community gifts and tips.',
      howToEarn: 'Go Live or share posts to receive 1,000 Coins in gifts.',
      toneClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
      earned: stored.has('Rising Star') || tipsReceived >= 1000,
      progressText: stored.has('Rising Star') || tipsReceived >= 1000 ? undefined : `${Math.min(tipsReceived, 1000)}/1,000 Coins received`,
    },
    {
      id: 'top_supporter',
      label: 'Top Supporter',
      emoji: '💖',
      description: 'Supported creators with 1,000+ Coins in virtual gifts.',
      howToEarn: 'Send 1,000+ Coins in gifts to creators.',
      toneClass: 'bg-pink-500/15 text-pink-600 dark:text-pink-400 border-pink-500/30',
      earned: stored.has('Top Supporter') || tipsGiven >= 1000,
      progressText: stored.has('Top Supporter') || tipsGiven >= 1000 ? undefined : `${Math.min(tipsGiven, 1000)}/1,000 Coins gifted`,
    },
    {
      id: 'whale',
      label: 'Whale',
      emoji: '🐋',
      description: 'VIP patron who gifted 10,000+ Coins across Lonkind creators.',
      howToEarn: 'Support creators with 10,000+ Coins in lifetime gifts.',
      toneClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
      earned: stored.has('Whale') || tipsGiven >= 10000,
      progressText: stored.has('Whale') || tipsGiven >= 10000 ? undefined : `${Math.min(tipsGiven, 10000)}/10,000 Coins gifted`,
    },
    {
      id: 'ambassador',
      label: invites >= 5 ? 'Ambassador' : 'Connector',
      emoji: invites >= 5 ? '🏆' : '🤝',
      description:
        invites >= 5
          ? 'Lonkind Ambassador with 5+ verified friend invites.'
          : 'Invited friends who joined and verified on Lonkind.',
      howToEarn: 'Invite friends using your referral link (1 invite = Connector, 5 = Ambassador).',
      toneClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
      earned: invites >= 1 || stored.has('Connector') || stored.has('Ambassador'),
      progressText: invites >= 5 ? undefined : `${invites}/5 verified invites`,
    },
    {
      id: 'streak_master',
      label: 'Streak Master',
      emoji: '🔥',
      description: 'Checked in and engaged for 7+ consecutive days.',
      howToEarn: 'Maintain a 7-day activity streak on Lonkind.',
      toneClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
      earned: streak >= 7 || stored.has('Streak Master'),
      progressText: streak >= 7 ? undefined : `${streak}/7 day streak`,
    },
    {
      id: 'active_creator',
      label: 'Storyteller',
      emoji: '✍️',
      description: 'Shared 10+ posts or videos with the Lonkind community.',
      howToEarn: 'Publish 10 posts or videos on your timeline.',
      toneClass: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30',
      earned: posts >= 10 || stored.has('Storyteller'),
      progressText: posts >= 10 ? undefined : `${posts}/10 posts`,
    },
  ];

  // Append any custom admin-granted badges not covered above
  const knownLabels = new Set(catalog.map((b) => b.label));
  stored.forEach((rawLabel) => {
    if (rawLabel && !knownLabels.has(rawLabel)) {
      catalog.push({
        id: `custom_${rawLabel.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
        label: rawLabel,
        emoji: '🏅',
        description: `Special recognition badge: ${rawLabel}.`,
        howToEarn: 'Awarded by Lonkind.',
        toneClass: 'bg-primary/15 text-primary border-primary/30',
        earned: true,
      });
    }
  });

  return catalog;
}
