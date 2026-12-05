'use client';

import { useCallback, useEffect, useState } from 'react';

export type GiftAnimationsMode = 'full' | 'reduced' | 'disabled';
export type GiftQualityPreference = 'auto' | 'high' | 'balanced' | 'lite';
export type ResolvedGiftQualityTier = 'high' | 'balanced' | 'lite';

export interface GiftPlaybackPreferences {
  animationsMode: GiftAnimationsMode;
  qualityPreference: GiftQualityPreference;
  soundEnabled: boolean;
}

export interface AdaptiveQualityProfile {
  tier: ResolvedGiftQualityTier;
  maxDpr: number;
  particleScale: number;
  allowHeavy3DGlb: boolean;
  allowAlphaVideo: boolean;
  allowPrefetch: boolean;
  targetFps: number;
  reason: string;
}

export interface DeviceNetworkSnapshot {
  saveData?: boolean;
  effectiveType?: string;
  downlinkMbps?: number;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
  viewportWidth?: number;
  dataSaverMode?: boolean;
}

const PREFS_STORAGE_KEY = 'lonkind_gift_playback_prefs_v1';
const PREFS_EVENT_NAME = 'lonkind-gift-prefs-changed';

export const DEFAULT_GIFT_PREFERENCES: GiftPlaybackPreferences = {
  animationsMode: 'full',
  qualityPreference: 'auto',
  soundEnabled: true,
};

/**
 * Pure deterministic classifier that maps network/device signals + user preference
 * into an actionable rendering profile (`high`, `balanced`, or `lite`).
 */
export function resolveAdaptiveQualityProfile(
  snapshot: DeviceNetworkSnapshot,
  preference: GiftQualityPreference = 'auto'
): AdaptiveQualityProfile {
  const effectiveTier: ResolvedGiftQualityTier = (() => {
    if (preference === 'high' || preference === 'balanced' || preference === 'lite') {
      return preference;
    }

    const effectiveType = String(snapshot.effectiveType || '').toLowerCase();
    const isSlowNetwork =
      snapshot.saveData === true ||
      snapshot.dataSaverMode === true ||
      effectiveType === 'slow-2g' ||
      effectiveType === '2g' ||
      effectiveType === '3g' ||
      (typeof snapshot.downlinkMbps === 'number' && snapshot.downlinkMbps > 0 && snapshot.downlinkMbps < 1.8);

    const isLowMemory =
      typeof snapshot.deviceMemoryGb === 'number' &&
      snapshot.deviceMemoryGb > 0 &&
      snapshot.deviceMemoryGb <= 2;

    const isLowCpu =
      typeof snapshot.hardwareConcurrency === 'number' &&
      snapshot.hardwareConcurrency > 0 &&
      snapshot.hardwareConcurrency <= 4;

    if (isSlowNetwork || (isLowMemory && isLowCpu)) {
      return 'lite';
    }

    const isMidMobile =
      (typeof snapshot.viewportWidth === 'number' && snapshot.viewportWidth > 0 && snapshot.viewportWidth < 768) ||
      isLowMemory ||
      isLowCpu ||
      (typeof snapshot.downlinkMbps === 'number' && snapshot.downlinkMbps > 0 && snapshot.downlinkMbps < 5);

    if (isMidMobile) {
      return 'balanced';
    }

    return 'high';
  })();

  if (effectiveTier === 'lite') {
    return {
      tier: 'lite',
      maxDpr: 1,
      particleScale: 0.32,
      allowHeavy3DGlb: false,
      allowAlphaVideo: false,
      allowPrefetch: false,
      targetFps: 30,
      reason:
        preference === 'lite'
          ? 'Manual Lite mode'
          : 'Slow network, Data Saver, or low-memory device detected',
    };
  }

  if (effectiveTier === 'balanced') {
    return {
      tier: 'balanced',
      maxDpr: 1.5,
      particleScale: 0.62,
      allowHeavy3DGlb: true,
      allowAlphaVideo: true,
      allowPrefetch: true,
      targetFps: 60,
      reason:
        preference === 'balanced'
          ? 'Manual Balanced mode'
          : 'Mobile viewport or moderate device/network profile',
    };
  }

  return {
    tier: 'high',
    maxDpr: 2,
    particleScale: 1,
    allowHeavy3DGlb: true,
    allowAlphaVideo: true,
    allowPrefetch: true,
    targetFps: 60,
    reason:
      preference === 'high'
        ? 'Manual High Cinema mode'
        : 'Fast network and high-performance device detected',
  };
}

/**
 * Resolves effective motion mode honoring explicit user settings AND OS prefers-reduced-motion.
 */
export function resolveEffectiveAnimationsMode(params: {
  userMode?: GiftAnimationsMode | null;
  settingsReduceMotion?: boolean;
  osPrefersReducedMotion?: boolean;
}): GiftAnimationsMode {
  if (params.userMode === 'disabled') return 'disabled';
  if (params.userMode === 'reduced') return 'reduced';
  if (params.settingsReduceMotion || params.osPrefersReducedMotion) {
    return 'reduced';
  }
  return 'full';
}

export function readStoredGiftPreferences(): GiftPlaybackPreferences {
  if (typeof window === 'undefined') return DEFAULT_GIFT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_GIFT_PREFERENCES;
    const parsed = JSON.parse(raw);
    return {
      animationsMode: ['full', 'reduced', 'disabled'].includes(parsed?.animationsMode)
        ? parsed.animationsMode
        : 'full',
      qualityPreference: ['auto', 'high', 'balanced', 'lite'].includes(parsed?.qualityPreference)
        ? parsed.qualityPreference
        : 'auto',
      soundEnabled: typeof parsed?.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
    };
  } catch {
    return DEFAULT_GIFT_PREFERENCES;
  }
}

export function writeStoredGiftPreferences(patch: Partial<GiftPlaybackPreferences>): GiftPlaybackPreferences {
  const next: GiftPlaybackPreferences = {
    ...readStoredGiftPreferences(),
    ...patch,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(PREFS_EVENT_NAME, { detail: next }));
    } catch {
      // Ignore storage quota issues
    }
  }
  return next;
}

function captureDeviceNetworkSnapshot(dataSaverMode?: boolean): DeviceNetworkSnapshot {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { dataSaverMode };
  }
  const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
  return {
    saveData: Boolean(conn?.saveData),
    effectiveType: typeof conn?.effectiveType === 'string' ? conn.effectiveType : undefined,
    downlinkMbps: typeof conn?.downlink === 'number' ? conn.downlink : undefined,
    deviceMemoryGb: typeof (navigator as any).deviceMemory === 'number' ? (navigator as any).deviceMemory : undefined,
    hardwareConcurrency: typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : undefined,
    viewportWidth: window.innerWidth,
    dataSaverMode,
  };
}

/**
 * Shared React hook delivering live adaptive quality tier + reduced-motion / disable mode
 * across Live Stream overlays, Feed SuperGiftOverlay, Settings, and Preview Studio.
 */
export function useGiftPlaybackPreferences(options?: {
  settingsReduceMotion?: boolean;
  dataSaverMode?: boolean;
  explicitModeOverride?: GiftAnimationsMode;
  explicitQualityOverride?: GiftQualityPreference;
}) {
  const [prefs, setPrefs] = useState<GiftPlaybackPreferences>(() => readStoredGiftPreferences());
  const [osReducedMotion, setOsReducedMotion] = useState<boolean>(false);
  const [netSnapshot, setNetSnapshot] = useState<DeviceNetworkSnapshot>(() =>
    captureDeviceNetworkSnapshot(options?.dataSaverMode)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq) {
      setOsReducedMotion(mq.matches);
      const onMqChange = (e: MediaQueryListEvent) => setOsReducedMotion(e.matches);
      mq.addEventListener?.('change', onMqChange);
      return () => mq.removeEventListener?.('change', onMqChange);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const refresh = () => setNetSnapshot(captureDeviceNetworkSnapshot(options?.dataSaverMode));
    refresh();

    const onPrefsChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<GiftPlaybackPreferences>).detail;
      if (detail) setPrefs(detail);
      else setPrefs(readStoredGiftPreferences());
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === PREFS_STORAGE_KEY) setPrefs(readStoredGiftPreferences());
    };

    const conn = (navigator as any).connection;
    conn?.addEventListener?.('change', refresh);
    window.addEventListener('resize', refresh);
    window.addEventListener(PREFS_EVENT_NAME, onPrefsChanged);
    window.addEventListener('storage', onStorage);

    return () => {
      conn?.removeEventListener?.('change', refresh);
      window.removeEventListener('resize', refresh);
      window.removeEventListener(PREFS_EVENT_NAME, onPrefsChanged);
      window.removeEventListener('storage', onStorage);
    };
  }, [options?.dataSaverMode]);

  const updatePreferences = useCallback((patch: Partial<GiftPlaybackPreferences>) => {
    const next = writeStoredGiftPreferences(patch);
    setPrefs(next);
  }, []);

  const effectiveMode = options?.explicitModeOverride
    ? options.explicitModeOverride
    : resolveEffectiveAnimationsMode({
        userMode: prefs.animationsMode,
        settingsReduceMotion: options?.settingsReduceMotion,
        osPrefersReducedMotion: osReducedMotion,
      });

  const effectiveQualityPref = options?.explicitQualityOverride ?? prefs.qualityPreference;
  const qualityProfile = resolveAdaptiveQualityProfile(netSnapshot, effectiveQualityPref);

  return {
    preferences: prefs,
    effectiveMode,
    osReducedMotion,
    qualityProfile,
    updatePreferences,
  };
}
