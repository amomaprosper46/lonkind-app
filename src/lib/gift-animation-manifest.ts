/**
 * Lonkind Lumina Cinema — Original Animated Gift Manifest
 * =======================================================
 * Purely visual/choreographic metadata for EXISTING Lonkind gifts.
 * Does NOT define or alter gift prices, coin values, or financial logic.
 * Does NOT add any new gifts or Cloudflare dependencies.
 */

export type GiftPhysicsArchetype =
  | 'sovereign_crown'
  | 'hyper_velocity'
  | 'orbital_launch'
  | 'bioluminescent_voyage'
  | 'solar_phoenix'
  | 'golden_lion'
  | 'cosmic_singularity'
  | 'prism_diamond'
  | 'lumina_bloom';

export type GiftRenderStrategy =
  | 'alpha_video'
  | 'lottie'
  | 'glb_3d'
  | 'procedural_physics';

export interface GiftActTimings {
  /** Normalized 0..1 boundary where Entrance transitions into Showcase */
  entranceEnd: number;
  /** Normalized 0..1 boundary where Showcase transitions into Exit */
  showcaseEnd: number;
  /** Total playback duration in ms */
  totalDurationMs: number;
}

export interface GiftVisualSpec {
  giftId: string;
  displayName: string;
  archetype: GiftPhysicsArchetype;
  /** Original Lonkind Lumina Cinema palette [primary, secondary, accent, glow] */
  palette: [string, string, string, string];
  /** Preferred rendering strategy order (automatically adapted by device tier) */
  strategyOrder: GiftRenderStrategy[];
  /** Optional local 3D GLB model path (existing files in public/gifts/ only) */
  localGlbPath?: string;
  /** 3-Act choreography timeline */
  acts: GiftActTimings;
  /** Base particle count at `high` tier (scaled by 0.6 in balanced, 0.3 in lite) */
  baseParticleCount: number;
  /** Subtle camera parallax intensity (disabled in reduced motion) */
  parallaxIntensity: number;
}

export const LONKIND_GIFT_VISUAL_MANIFEST: Record<string, GiftVisualSpec> = {
  crown: {
    giftId: 'crown',
    displayName: 'Royal Crown',
    archetype: 'sovereign_crown',
    palette: ['#F5C451', '#FEF08A', '#F43F5E', '#D97706'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    localGlbPath: '/gifts/golden_crown.glb',
    acts: { entranceEnd: 0.18, showcaseEnd: 0.80, totalDurationMs: 4800 },
    baseParticleCount: 68,
    parallaxIntensity: 0.6,
  },
  car: {
    giftId: 'car',
    displayName: 'Neon Supercar',
    archetype: 'hyper_velocity',
    palette: ['#10E8B5', '#38BDF8', '#E879F9', '#0EA5E9'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.16, showcaseEnd: 0.82, totalDurationMs: 5600 },
    baseParticleCount: 84,
    parallaxIntensity: 0.9,
  },
  neon_supercar: {
    giftId: 'neon_supercar',
    displayName: 'Neon Supercar',
    archetype: 'hyper_velocity',
    palette: ['#10E8B5', '#38BDF8', '#E879F9', '#0EA5E9'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.16, showcaseEnd: 0.82, totalDurationMs: 5600 },
    baseParticleCount: 84,
    parallaxIntensity: 0.9,
  },
  rocket: {
    giftId: 'rocket',
    displayName: 'Space Rocket',
    archetype: 'orbital_launch',
    palette: ['#38BDF8', '#818CF8', '#F59E0B', '#F97316'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.18, showcaseEnd: 0.82, totalDurationMs: 5400 },
    baseParticleCount: 92,
    parallaxIntensity: 0.85,
  },
  yacht: {
    giftId: 'yacht',
    displayName: 'Luxury Yacht',
    archetype: 'bioluminescent_voyage',
    palette: ['#10E8B5', '#38BDF8', '#F5C451', '#0284C7'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.22, showcaseEnd: 0.78, totalDurationMs: 6400 },
    baseParticleCount: 96,
    parallaxIntensity: 0.55,
  },
  luxury_yacht: {
    giftId: 'luxury_yacht',
    displayName: 'Luxury Yacht',
    archetype: 'bioluminescent_voyage',
    palette: ['#10E8B5', '#38BDF8', '#F5C451', '#0284C7'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.22, showcaseEnd: 0.78, totalDurationMs: 6400 },
    baseParticleCount: 96,
    parallaxIntensity: 0.55,
  },
  phoenix: {
    giftId: 'phoenix',
    displayName: 'Fire Phoenix',
    archetype: 'solar_phoenix',
    palette: ['#FDE047', '#F97316', '#EF4444', '#F59E0B'],
    strategyOrder: ['glb_3d', 'alpha_video', 'lottie', 'procedural_physics'],
    localGlbPath: '/gifts/phoenix_bird.glb',
    acts: { entranceEnd: 0.16, showcaseEnd: 0.84, totalDurationMs: 7200 },
    baseParticleCount: 110,
    parallaxIntensity: 0.9,
  },
  lion: {
    giftId: 'lion',
    displayName: 'Golden Lion',
    archetype: 'golden_lion',
    palette: ['#F5C451', '#FDE047', '#EA580C', '#B45309'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.18, showcaseEnd: 0.82, totalDurationMs: 5800 },
    baseParticleCount: 96,
    parallaxIntensity: 0.75,
  },
  majestic_lion: {
    giftId: 'majestic_lion',
    displayName: 'Golden Lion',
    archetype: 'golden_lion',
    palette: ['#F5C451', '#FDE047', '#EA580C', '#B45309'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.18, showcaseEnd: 0.82, totalDurationMs: 5800 },
    baseParticleCount: 96,
    parallaxIntensity: 0.75,
  },
  universe: {
    giftId: 'universe',
    displayName: 'Universe',
    archetype: 'cosmic_singularity',
    palette: ['#38BDF8', '#A855F7', '#F5C451', '#10E8B5'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.15, showcaseEnd: 0.85, totalDurationMs: 8000 },
    baseParticleCount: 120,
    parallaxIntensity: 0.8,
  },
  diamond: {
    giftId: 'diamond',
    displayName: 'Diamond Radiance',
    archetype: 'prism_diamond',
    palette: ['#38BDF8', '#E0F2FE', '#10E8B5', '#818CF8'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.20, showcaseEnd: 0.78, totalDurationMs: 4200 },
    baseParticleCount: 72,
    parallaxIntensity: 0.5,
  },
};

export function resolveGiftVisualSpec(giftId?: string | null, fallbackName?: string): GiftVisualSpec {
  const key = String(giftId || '')
    .trim()
    .toLowerCase();
  if (key && LONKIND_GIFT_VISUAL_MANIFEST[key]) {
    return LONKIND_GIFT_VISUAL_MANIFEST[key];
  }
  return {
    giftId: key || 'custom',
    displayName: fallbackName || 'Lonkind Gift',
    archetype: 'lumina_bloom',
    palette: ['#F5C451', '#10E8B5', '#38BDF8', '#A855F7'],
    strategyOrder: ['alpha_video', 'lottie', 'procedural_physics'],
    acts: { entranceEnd: 0.20, showcaseEnd: 0.78, totalDurationMs: 3800 },
    baseParticleCount: 56,
    parallaxIntensity: 0.45,
  };
}

export type ChoreographyAct = 'entrance' | 'showcase' | 'exit';

export interface ChoreographyPhaseState {
  act: ChoreographyAct;
  /** Overall normalized progress 0..1 */
  progress: number;
  /** Progress within the current act 0..1 */
  actProgress: number;
  /** Smooth 0..1 entrance + exit opacity envelope */
  envelopeAlpha: number;
  /** Spring-damped scale factor for smooth arrival and departure */
  stageScale: number;
}

/**
 * Computes smooth, deterministic 3-Act Entrance -> Showcase -> Exit transitions.
 */
export function evaluateChoreographyPhase(
  elapsedMs: number,
  acts: GiftActTimings
): ChoreographyPhaseState {
  const total = Math.max(1000, acts.totalDurationMs);
  const progress = Math.min(1, Math.max(0, elapsedMs / total));

  if (progress < acts.entranceEnd) {
    const t = progress / Math.max(0.01, acts.entranceEnd);
    // Cubic ease-out with subtle spring settle (no jarring pop)
    const eased = 1 - Math.pow(1 - t, 3);
    const springOvershoot = Math.sin(t * Math.PI) * 0.045;
    return {
      act: 'entrance',
      progress,
      actProgress: t,
      envelopeAlpha: eased,
      stageScale: 0.84 + eased * 0.16 + springOvershoot,
    };
  }

  if (progress <= acts.showcaseEnd) {
    const span = Math.max(0.01, acts.showcaseEnd - acts.entranceEnd);
    const t = (progress - acts.entranceEnd) / span;
    return {
      act: 'showcase',
      progress,
      actProgress: t,
      envelopeAlpha: 1,
      stageScale: 1 + Math.sin(t * Math.PI) * 0.02,
    };
  }

  const exitSpan = Math.max(0.01, 1 - acts.showcaseEnd);
  const t = Math.min(1, (progress - acts.showcaseEnd) / exitSpan);
  // Smooth ease-in-out fade and gentle lift on exit
  const easedOut = t * t * (3 - 2 * t);
  return {
    act: 'exit',
    progress,
    actProgress: t,
    envelopeAlpha: Math.max(0, 1 - easedOut),
    stageScale: 1 + easedOut * 0.06,
  };
}
