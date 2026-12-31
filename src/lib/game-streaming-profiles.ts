export type GamePerformanceTier = 'zero_lag' | 'balanced' | 'hd';

export interface GameStreamingProfile {
  id: string;
  name: string;
  shortName: string;
  badgeEmoji: string;
  genre: string;
  description: string;
  androidPackages: string[];
  recommendedTier: GamePerformanceTier;
  presets: Record<
    GamePerformanceTier,
    {
      maxLongEdge: number;
      targetFps: number;
      jpegQuality: number;
      maxVideoBitrateBps: number;
      label: string;
    }
  >;
}

export interface ResolvedGameCaptureConfig {
  gameId: string;
  gameName: string;
  shortName: string;
  badgeEmoji: string;
  tier: GamePerformanceTier;
  androidPackages: string[];
  maxLongEdge: number;
  targetFps: number;
  jpegQuality: number;
  maxVideoBitrateBps: number;
}

export const GAME_PERFORMANCE_TIER_META: Record<
  GamePerformanceTier,
  { label: string; badge: string; hint: string }
> = {
  zero_lag: {
    label: 'Zero-Lag Boost',
    badge: '⚡ Ultra Smooth',
    hint: 'Lowest CPU & thermal load so 3D shooters stay responsive.',
  },
  balanced: {
    label: 'Balanced',
    badge: '🎮 Balanced',
    hint: 'Crisp HUD readability with steady frame pacing.',
  },
  hd: {
    label: 'HD Crisp',
    badge: '✨ High Detail',
    hint: 'Higher detail for flagship devices & strong Wi-Fi.',
  },
};

export const POPULAR_MOBILE_GAMES: GameStreamingProfile[] = [
  {
    id: 'codm',
    name: 'Call of Duty: Mobile',
    shortName: 'CODM',
    badgeEmoji: '🎯',
    genre: 'FPS / Battle Royale',
    description: 'Tuned for 120Hz/60Hz touch response with low capture overhead.',
    androidPackages: [
      'com.activision.callofduty.shooter',
      'com.garena.game.codm',
      'com.vng.codmvn',
      'com.tencent.tmgp.cod',
    ],
    recommendedTier: 'zero_lag',
    presets: {
      zero_lag: {
        maxLongEdge: 720,
        targetFps: 24,
        jpegQuality: 60,
        maxVideoBitrateBps: 1_400_000,
        label: '720p • 24fps Smooth',
      },
      balanced: {
        maxLongEdge: 854,
        targetFps: 28,
        jpegQuality: 68,
        maxVideoBitrateBps: 1_900_000,
        label: '854p • 28fps',
      },
      hd: {
        maxLongEdge: 960,
        targetFps: 30,
        jpegQuality: 76,
        maxVideoBitrateBps: 2_500_000,
        label: '960p • 30fps',
      },
    },
  },
  {
    id: 'pubg',
    name: 'PUBG Mobile',
    shortName: 'PUBG',
    badgeEmoji: '🪖',
    genre: 'Battle Royale',
    description: 'Protects match FPS and long-range scope clarity during matches.',
    androidPackages: [
      'com.tencent.ig',
      'com.pubg.imobile',
      'com.pubg.krmobile',
      'com.rekoo.pubgm',
      'com.vng.pubgmobile',
    ],
    recommendedTier: 'zero_lag',
    presets: {
      zero_lag: {
        maxLongEdge: 720,
        targetFps: 24,
        jpegQuality: 60,
        maxVideoBitrateBps: 1_400_000,
        label: '720p • 24fps Smooth',
      },
      balanced: {
        maxLongEdge: 854,
        targetFps: 28,
        jpegQuality: 68,
        maxVideoBitrateBps: 1_900_000,
        label: '854p • 28fps',
      },
      hd: {
        maxLongEdge: 960,
        targetFps: 30,
        jpegQuality: 76,
        maxVideoBitrateBps: 2_500_000,
        label: '960p • 30fps',
      },
    },
  },
  {
    id: 'freefire',
    name: 'Free Fire / MAX',
    shortName: 'Free Fire',
    badgeEmoji: '🔥',
    genre: 'Battle Royale',
    description: 'Lightweight encoder profile built for fast close-range fights.',
    androidPackages: ['com.dts.freefireth', 'com.dts.freefiremax'],
    recommendedTier: 'zero_lag',
    presets: {
      zero_lag: {
        maxLongEdge: 720,
        targetFps: 24,
        jpegQuality: 60,
        maxVideoBitrateBps: 1_350_000,
        label: '720p • 24fps Smooth',
      },
      balanced: {
        maxLongEdge: 854,
        targetFps: 28,
        jpegQuality: 68,
        maxVideoBitrateBps: 1_800_000,
        label: '854p • 28fps',
      },
      hd: {
        maxLongEdge: 960,
        targetFps: 30,
        jpegQuality: 75,
        maxVideoBitrateBps: 2_400_000,
        label: '960p • 30fps',
      },
    },
  },
  {
    id: 'efootball',
    name: 'eFootball / EA FC',
    shortName: 'Football',
    badgeEmoji: '⚽',
    genre: 'Sports',
    description: 'Smooth pitch motion with clean scoreboard & radar readability.',
    androidPackages: ['jp.konami.pesam', 'com.ea.gp.fifamobile'],
    recommendedTier: 'balanced',
    presets: {
      zero_lag: {
        maxLongEdge: 720,
        targetFps: 24,
        jpegQuality: 62,
        maxVideoBitrateBps: 1_400_000,
        label: '720p • 24fps',
      },
      balanced: {
        maxLongEdge: 854,
        targetFps: 30,
        jpegQuality: 70,
        maxVideoBitrateBps: 2_000_000,
        label: '854p • 30fps',
      },
      hd: {
        maxLongEdge: 960,
        targetFps: 30,
        jpegQuality: 78,
        maxVideoBitrateBps: 2_600_000,
        label: '960p • 30fps',
      },
    },
  },
  {
    id: 'mlbb',
    name: 'Mobile Legends',
    shortName: 'MLBB',
    badgeEmoji: '⚔️',
    genre: 'MOBA',
    description: 'Sharp minimap + teamfight frames without dropping touch FPS.',
    androidPackages: ['com.mobile.legends', 'com.mobilelegends.hwag'],
    recommendedTier: 'balanced',
    presets: {
      zero_lag: {
        maxLongEdge: 720,
        targetFps: 24,
        jpegQuality: 62,
        maxVideoBitrateBps: 1_350_000,
        label: '720p • 24fps',
      },
      balanced: {
        maxLongEdge: 854,
        targetFps: 28,
        jpegQuality: 70,
        maxVideoBitrateBps: 1_850_000,
        label: '854p • 28fps',
      },
      hd: {
        maxLongEdge: 960,
        targetFps: 30,
        jpegQuality: 76,
        maxVideoBitrateBps: 2_400_000,
        label: '960p • 30fps',
      },
    },
  },
  {
    id: 'roblox',
    name: 'Roblox',
    shortName: 'Roblox',
    badgeEmoji: '🧱',
    genre: 'Sandbox / Worlds',
    description: 'Balanced color & stable bandwidth for creator worlds.',
    androidPackages: ['com.roblox.client'],
    recommendedTier: 'balanced',
    presets: {
      zero_lag: {
        maxLongEdge: 720,
        targetFps: 22,
        jpegQuality: 62,
        maxVideoBitrateBps: 1_300_000,
        label: '720p • 22fps',
      },
      balanced: {
        maxLongEdge: 854,
        targetFps: 26,
        jpegQuality: 70,
        maxVideoBitrateBps: 1_800_000,
        label: '854p • 26fps',
      },
      hd: {
        maxLongEdge: 960,
        targetFps: 30,
        jpegQuality: 76,
        maxVideoBitrateBps: 2_300_000,
        label: '960p • 30fps',
      },
    },
  },
  {
    id: 'minecraft',
    name: 'Minecraft / Brawl Stars',
    shortName: 'Arcade',
    badgeEmoji: '⛏️',
    genre: 'Sandbox / Action',
    description: 'Crisp block & arena detail with minimal battery drain.',
    androidPackages: ['com.mojang.minecraftpe', 'com.supercell.brawlstars'],
    recommendedTier: 'balanced',
    presets: {
      zero_lag: {
        maxLongEdge: 720,
        targetFps: 22,
        jpegQuality: 62,
        maxVideoBitrateBps: 1_300_000,
        label: '720p • 22fps',
      },
      balanced: {
        maxLongEdge: 854,
        targetFps: 26,
        jpegQuality: 70,
        maxVideoBitrateBps: 1_800_000,
        label: '854p • 26fps',
      },
      hd: {
        maxLongEdge: 960,
        targetFps: 30,
        jpegQuality: 76,
        maxVideoBitrateBps: 2_300_000,
        label: '960p • 30fps',
      },
    },
  },
  {
    id: 'custom',
    name: 'Other / Custom Game',
    shortName: 'Game',
    badgeEmoji: '🎮',
    genre: 'Any Mobile Game',
    description: 'Adaptive screen capture for any mobile game or emulator.',
    androidPackages: [],
    recommendedTier: 'zero_lag',
    presets: {
      zero_lag: {
        maxLongEdge: 720,
        targetFps: 24,
        jpegQuality: 60,
        maxVideoBitrateBps: 1_400_000,
        label: '720p • 24fps Smooth',
      },
      balanced: {
        maxLongEdge: 854,
        targetFps: 28,
        jpegQuality: 68,
        maxVideoBitrateBps: 1_900_000,
        label: '854p • 28fps',
      },
      hd: {
        maxLongEdge: 960,
        targetFps: 30,
        jpegQuality: 75,
        maxVideoBitrateBps: 2_400_000,
        label: '960p • 30fps',
      },
    },
  },
];

export function getGameStreamingProfile(gameId?: string | null): GameStreamingProfile {
  if (!gameId) return POPULAR_MOBILE_GAMES[0];
  return (
    POPULAR_MOBILE_GAMES.find((g) => g.id === gameId) ||
    POPULAR_MOBILE_GAMES[POPULAR_MOBILE_GAMES.length - 1]
  );
}

export function resolveGameCaptureConfig(options?: {
  gameId?: string | null;
  customGameName?: string | null;
  tier?: GamePerformanceTier | null;
}): ResolvedGameCaptureConfig {
  const profile = getGameStreamingProfile(options?.gameId);
  const tier = options?.tier || profile.recommendedTier;
  const preset = profile.presets[tier] || profile.presets[profile.recommendedTier];
  const trimmedCustom = options?.customGameName?.trim();
  const displayName =
    profile.id === 'custom' && trimmedCustom ? trimmedCustom : profile.name;
  const shortName =
    profile.id === 'custom' && trimmedCustom ? trimmedCustom : profile.shortName;

  return {
    gameId: profile.id,
    gameName: displayName,
    shortName,
    badgeEmoji: profile.badgeEmoji,
    tier,
    androidPackages: profile.androidPackages,
    maxLongEdge: preset.maxLongEdge,
    targetFps: preset.targetFps,
    jpegQuality: preset.jpegQuality,
    maxVideoBitrateBps: preset.maxVideoBitrateBps,
  };
}
