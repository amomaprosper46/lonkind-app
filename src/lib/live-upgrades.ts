/**
 * Pure Lonkind Live Stream Upgrades Policy & Helpers
 * ----------------------------------------------------------------------------
 * Zero Firebase / DOM-only assumptions so CI unit tests validate all helpers:
 *   - #2 VIP & Top-Gifter Entrance Banner Classification
 *   - #3 Studio Ring-Light / Filter Styling & Adaptive Network Health Meter
 *   - #4 Slow Mode & Followers-Only Anti-Spam Chat Guard
 */

export type LiveEntranceTier = 'top_mvp' | 'creator_vip' | 'pro';

export interface LiveEntranceBannerData {
  tier: LiveEntranceTier;
  senderName: string;
  senderAvatar?: string;
  headline: string;
  badgeText: string;
}

/**
 * Classifies whether an arriving viewer qualifies for a VIP / #1 MVP Entrance Banner.
 */
export function buildEntranceBannerData(params: {
  senderName: string;
  senderAvatar?: string;
  isTopGifter?: boolean;
  vipLevel?: number;
  vipBadge?: string;
  isPro?: boolean;
}): LiveEntranceBannerData | null {
  const cleanName = String(params.senderName || '').trim() || 'Viewer';
  if (params.isTopGifter) {
    return {
      tier: 'top_mvp',
      senderName: cleanName,
      senderAvatar: params.senderAvatar,
      headline: `#1 MVP ${cleanName} just entered the live room!`,
      badgeText: '👑 #1 MVP',
    };
  }
  if ((params.vipLevel || 0) >= 2 || params.vipBadge) {
    return {
      tier: 'creator_vip',
      senderName: cleanName,
      senderAvatar: params.senderAvatar,
      headline: `${params.vipBadge || '✨ VIP'} ${cleanName} joined the stream!`,
      badgeText: params.vipBadge || '✨ VIP',
    };
  }
  if (params.isPro) {
    return {
      tier: 'pro',
      senderName: cleanName,
      senderAvatar: params.senderAvatar,
      headline: `⭐ Lonkind Pro ${cleanName} entered the live room!`,
      badgeText: '⭐ PRO',
    };
  }
  return null;
}

export type LiveNetworkGrade = 'hd' | 'fair' | 'low';

export interface LiveNetworkHealthInfo {
  grade: LiveNetworkGrade;
  label: string;
  detail: string;
}

/**
 * Computes real-time connection quality badge from browser Network Information API.
 */
export function getLiveNetworkHealth(params: {
  online: boolean;
  effectiveType?: string;
  downlinkMbps?: number;
  rttMs?: number;
}): LiveNetworkHealthInfo {
  if (!params.online) {
    return { grade: 'low', label: 'Offline', detail: 'Reconnecting stream...' };
  }

  const eff = String(params.effectiveType || '').toLowerCase();
  const downlink = typeof params.downlinkMbps === 'number' ? params.downlinkMbps : 10;
  const rtt = typeof params.rttMs === 'number' ? params.rttMs : 50;

  if (eff === 'slow-2g' || eff === '2g' || downlink < 1.2 || rtt > 500) {
    return { grade: 'low', label: 'Low Data', detail: 'Audio/Voice Seat recommended' };
  }
  if (eff === '3g' || downlink < 3.5 || rtt > 220) {
    return { grade: 'fair', label: 'Adaptive', detail: 'Balanced mobile stream' };
  }
  return { grade: 'hd', label: 'HD Smooth', detail: 'Optimal video & audio bitrate' };
}

/**
 * Computes inline CSS filter string for Ring-Light Soft Glow + AR filters.
 */
export function getStudioVideoFilterStyle(params: {
  ringLightLevel: 0 | 1 | 2 | 3;
  activeFilter: 'normal' | 'sparkles' | 'warm' | 'neon' | 'vintage' | 'golden';
}): string | undefined {
  const parts: string[] = [];

  if (params.ringLightLevel === 1) parts.push('brightness(1.1) contrast(1.03)');
  else if (params.ringLightLevel === 2) parts.push('brightness(1.22) contrast(1.06) saturate(1.05)');
  else if (params.ringLightLevel === 3) parts.push('brightness(1.36) contrast(1.08) saturate(1.08)');

  if (params.activeFilter === 'sparkles') parts.push('brightness(1.08) contrast(1.05)');
  else if (params.activeFilter === 'warm') parts.push('sepia(0.2) hue-rotate(15deg)');
  else if (params.activeFilter === 'neon') parts.push('saturate(1.9) contrast(1.2)');
  else if (params.activeFilter === 'vintage') parts.push('sepia(0.38) contrast(0.92)');
  else if (params.activeFilter === 'golden') parts.push('brightness(1.12) sepia(0.22)');

  return parts.length > 0 ? parts.join(' ') : undefined;
}

export const SLOW_MODE_OPTIONS = [0, 5, 15, 30] as const;
export type SlowModeSeconds = (typeof SLOW_MODE_OPTIONS)[number];

/**
 * Enforces Host Slow Mode & Followers-Only Chat rules consistently across UI & sender guard.
 * Hosts and appointed moderators are always exempt so they can moderate without cooldowns.
 */
export function evaluateChatSendGuard(params: {
  slowModeSeconds: number;
  lastSentAtMs: number;
  nowMs: number;
  followersOnlyChat: boolean;
  isHost: boolean;
  isMod: boolean;
  isFollower: boolean;
}): { allowed: boolean; waitSeconds?: number; reason?: string } {
  if (params.isHost || params.isMod) {
    return { allowed: true };
  }

  if (params.followersOnlyChat && !params.isFollower) {
    return {
      allowed: false,
      reason: 'Followers-Only Chat is active. Follow the host to join the conversation!',
    };
  }

  const cooldownMs = Math.max(0, Number(params.slowModeSeconds || 0)) * 1000;
  if (cooldownMs > 0 && params.lastSentAtMs > 0) {
    const elapsed = params.nowMs - params.lastSentAtMs;
    if (elapsed < cooldownMs) {
      const waitSeconds = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
      return {
        allowed: false,
        waitSeconds,
        reason: `Slow mode active (${params.slowModeSeconds}s). Wait ${waitSeconds}s before sending another message.`,
      };
    }
  }

  return { allowed: true };
}
