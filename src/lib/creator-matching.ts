/**
 * Lonkind Creator & Live Co-Host Matching Engine
 * ==============================================
 * Pure, deterministic compatibility scoring for pairing creators by:
 *   1. Shared Niche & Interests (42 pts max)
 *   2. Collab & Live PK Goal Alignment (24 pts max)
 *   3. Fair Audience Size Compatibility (18 pts max)
 *   4. Live Readiness, Pro/Creator Activity & Availability (16 pts max)
 *
 * Zero React hooks — safe for Server API Routes, Client Components, and unit tests.
 */

export type CreatorCollabGoal =
  | 'live_pk'
  | 'co_host'
  | 'content_collab'
  | 'podcast_space'
  | 'brand_squad';

export type AudienceRangePref = 'any' | 'similar' | 'growing' | 'established';
export type AvailabilitySlot = 'live_now' | 'evenings' | 'weekends' | 'flexible';

export interface CreatorMatchProfile {
  openToCollab: boolean;
  goals: CreatorCollabGoal[];
  niches: string[];
  preferredAudienceRange: AudienceRangePref;
  collabPitch: string;
  availability: AvailabilitySlot;
}

export interface CreatorCandidateInput {
  uid: string;
  name: string;
  handle: string;
  avatarUrl?: string;
  bio?: string;
  followersCount?: number;
  isLive?: boolean;
  isPro?: boolean;
  isProfessional?: boolean;
  interests?: string[];
  creatorMatchProfile?: Partial<CreatorMatchProfile> | null;
}

export interface CreatorMatchScoreResult {
  score: number; // 25..99
  tierLabel: 'Ideal Match' | 'Strong Fit' | 'Good Collab' | 'Rising Peer';
  sharedNiches: string[];
  sharedGoals: CreatorCollabGoal[];
  audienceTier: 'Rising' | 'Growing' | 'Established' | 'Star';
  reasons: string[];
}

export const CREATOR_COLLAB_GOALS: Array<{
  id: CreatorCollabGoal;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'live_pk',
    label: 'Live PK Battles',
    shortLabel: 'Live PK',
    description: 'High-energy head-to-head gift battles with matched hosts',
  },
  {
    id: 'co_host',
    label: 'Live Co-Hosting',
    shortLabel: 'Co-Host',
    description: 'Split-screen multi-guest broadcasts & talk shows',
  },
  {
    id: 'content_collab',
    label: 'Content Collabs',
    shortLabel: 'Collabs',
    description: 'Joint videos, skits, music drops & cross-promotions',
  },
  {
    id: 'podcast_space',
    label: 'Audio Spaces & Podcasts',
    shortLabel: 'Spaces',
    description: 'Panel discussions, interviews & community live rooms',
  },
  {
    id: 'brand_squad',
    label: 'Brand & Campaign Squads',
    shortLabel: 'Campaigns',
    description: 'Team up for sponsored launches and creator challenges',
  },
];

export const CREATOR_MATCH_NICHES: Array<{ id: string; label: string }> = [
  { id: 'music', label: 'Music & Afrobeats' },
  { id: 'comedy', label: 'Comedy & Skits' },
  { id: 'lifestyle', label: 'Lifestyle & Vlog' },
  { id: 'gaming', label: 'Gaming & Esports' },
  { id: 'business', label: 'Business & Founders' },
  { id: 'tech', label: 'Tech & AI' },
  { id: 'fashion', label: 'Fashion & Beauty' },
  { id: 'sports', label: 'Sports & Fitness' },
  { id: 'education', label: 'Education & Coaching' },
  { id: 'food', label: 'Food & Cooking' },
  { id: 'art', label: 'Art & Design' },
  { id: 'entertainment', label: 'News & Pop Culture' },
];

export const DEFAULT_CREATOR_MATCH_PROFILE: CreatorMatchProfile = {
  openToCollab: true,
  goals: ['live_pk', 'co_host'],
  niches: ['lifestyle', 'entertainment'],
  preferredAudienceRange: 'similar',
  collabPitch: '',
  availability: 'flexible',
};

const VALID_GOALS = new Set<string>(CREATOR_COLLAB_GOALS.map((g) => g.id));
const VALID_NICHES = new Set<string>(CREATOR_MATCH_NICHES.map((n) => n.id));
const VALID_AUDIENCE = new Set<AudienceRangePref>(['any', 'similar', 'growing', 'established']);
const VALID_AVAIL = new Set<AvailabilitySlot>(['live_now', 'evenings', 'weekends', 'flexible']);

export function sanitizeCreatorMatchProfile(raw: any): CreatorMatchProfile {
  const input = raw && typeof raw === 'object' ? raw : {};
  const goals = Array.isArray(input.goals)
    ? Array.from(
        new Set(
          input.goals
            .map((g: unknown) => String(g || '').trim().toLowerCase())
            .filter((g: string) => VALID_GOALS.has(g))
        )
      ).slice(0, 5) as CreatorCollabGoal[]
    : [];

  const niches = Array.isArray(input.niches)
    ? Array.from(
        new Set(
          input.niches
            .map((n: unknown) => String(n || '').trim().toLowerCase())
            .filter((n: string) => VALID_NICHES.has(n))
        )
      ).slice(0, 6) as string[]
    : [];

  const prefRaw = String(input.preferredAudienceRange || 'similar').toLowerCase() as AudienceRangePref;
  const availRaw = String(input.availability || 'flexible').toLowerCase() as AvailabilitySlot;
  const pitchRaw = typeof input.collabPitch === 'string' ? input.collabPitch.replace(/<[^>]*>/g, '').trim().slice(0, 140) : '';

  return {
    openToCollab: input.openToCollab !== false,
    goals: goals.length > 0 ? goals : [...DEFAULT_CREATOR_MATCH_PROFILE.goals],
    niches: niches.length > 0 ? niches : [],
    preferredAudienceRange: VALID_AUDIENCE.has(prefRaw) ? prefRaw : 'similar',
    collabPitch: pitchRaw,
    availability: VALID_AVAIL.has(availRaw) ? availRaw : 'flexible',
  };
}

export function getAudienceTier(followersCount = 0): 'Rising' | 'Growing' | 'Established' | 'Star' {
  const n = Math.max(0, Number(followersCount || 0));
  if (n >= 50_000) return 'Star';
  if (n >= 5_000) return 'Established';
  if (n >= 500) return 'Growing';
  return 'Rising';
}

export function buildCreatorMatchId(uidA: string, uidB: string): string {
  const pair = [String(uidA || '').trim(), String(uidB || '').trim()].sort();
  return `${pair[0]}__${pair[1]}`;
}

export function buildCreatorSwipeId(actorUid: string, targetUid: string): string {
  return `${String(actorUid || '').trim()}__${String(targetUid || '').trim()}`;
}

function collectNormalizedNiches(user: CreatorCandidateInput): string[] {
  const set = new Set<string>();
  const profileNiches = user.creatorMatchProfile?.niches;
  if (Array.isArray(profileNiches)) {
    profileNiches.forEach((n) => {
      const clean = String(n || '').trim().toLowerCase();
      if (clean) set.add(clean);
    });
  }
  if (Array.isArray(user.interests)) {
    user.interests.forEach((n) => {
      const clean = String(n || '').trim().toLowerCase();
      if (clean) set.add(clean);
    });
  }
  return Array.from(set);
}

/**
 * Computes a transparent, multi-signal compatibility score (25–99%) between two creators.
 */
export function computeCreatorMatchScore(
  viewer: CreatorCandidateInput,
  candidate: CreatorCandidateInput
): CreatorMatchScoreResult {
  const viewerProfile = sanitizeCreatorMatchProfile(viewer.creatorMatchProfile);
  const candProfile = sanitizeCreatorMatchProfile(candidate.creatorMatchProfile);

  const viewerNiches = collectNormalizedNiches(viewer);
  const candNiches = collectNormalizedNiches(candidate);
  const sharedNiches = viewerNiches.filter((n) => candNiches.includes(n));

  const sharedGoals = viewerProfile.goals.filter((g) => candProfile.goals.includes(g));

  // 1. Niche Overlap (up to 42 pts; neutral baseline 16 pts if either user hasn't set niches yet)
  let nichePts = 16;
  if (viewerNiches.length > 0 && candNiches.length > 0) {
    const unionCount = new Set([...viewerNiches, ...candNiches]).size;
    const jaccard = unionCount > 0 ? sharedNiches.length / unionCount : 0;
    nichePts = Math.round(12 + Math.min(1, jaccard * 1.45 + sharedNiches.length * 0.14) * 30);
  }

  // 2. Goal Alignment (up to 24 pts)
  const goalPts =
    sharedGoals.length >= 2 ? 24 : sharedGoals.length === 1 ? 18 : 8;

  // 3. Fair Audience Size Compatibility (up to 18 pts using log10 ratio)
  const vFollowers = Math.max(10, Number(viewer.followersCount || 0));
  const cFollowers = Math.max(10, Number(candidate.followersCount || 0));
  const logDiff = Math.abs(Math.log10(vFollowers) - Math.log10(cFollowers));
  let audiencePts = 14;
  if (viewerProfile.preferredAudienceRange === 'similar') {
    audiencePts = Math.max(6, Math.round(18 - logDiff * 5.5));
  } else if (viewerProfile.preferredAudienceRange === 'growing') {
    audiencePts = cFollowers >= 100 && cFollowers <= 10_000 ? 18 : 11;
  } else if (viewerProfile.preferredAudienceRange === 'established') {
    audiencePts = cFollowers >= 5_000 ? 18 : 10;
  } else {
    audiencePts = 15;
  }

  // 4. Live Readiness & Activity Bonus (up to 16 pts)
  let activityPts = 4;
  if (candidate.isLive) activityPts += 6;
  if (candidate.isPro || candidate.isProfessional) activityPts += 3;
  if (candProfile.openToCollab) activityPts += 2;
  if (
    viewerProfile.availability === 'flexible' ||
    candProfile.availability === 'flexible' ||
    viewerProfile.availability === candProfile.availability
  ) {
    activityPts += 1;
  }
  activityPts = Math.min(16, activityPts);

  const score = Math.min(99, Math.max(25, nichePts + goalPts + audiencePts + activityPts));
  const tierLabel =
    score >= 85
      ? 'Ideal Match'
      : score >= 70
      ? 'Strong Fit'
      : score >= 55
      ? 'Good Collab'
      : 'Rising Peer';

  const reasons: string[] = [];
  if (candidate.isLive) {
    reasons.push('Live right now — ready for instant PK / Co-Host');
  }
  if (sharedNiches.length > 0) {
    const labels = sharedNiches
      .slice(0, 3)
      .map((id) => CREATOR_MATCH_NICHES.find((n) => n.id === id)?.label || id);
    reasons.push(`Shared niche: ${labels.join(', ')}`);
  }
  if (sharedGoals.length > 0) {
    const goalLabels = sharedGoals
      .slice(0, 2)
      .map((id) => CREATOR_COLLAB_GOALS.find((g) => g.id === id)?.shortLabel || id);
    reasons.push(`Both open for ${goalLabels.join(' & ')}`);
  }
  if (logDiff <= 0.7) {
    reasons.push('Balanced audience size for fair PK battles');
  }
  if (reasons.length === 0) {
    reasons.push('Active Lonkind creator open to collaborating');
  }

  return {
    score,
    tierLabel,
    sharedNiches,
    sharedGoals,
    audienceTier: getAudienceTier(candidate.followersCount),
    reasons: reasons.slice(0, 3),
  };
}
