'use client';

/**
 * Lonkind Custom Notification Sound Engine
 * ========================================
 * Plays the custom Lonkind chime (`/sounds/notification.wav`) when a foreground
 * FCM push or live in-app Firestore notification arrives.
 *
 * Includes:
 * - User mute preference persisted in localStorage
 * - Automatic browser audio unlock on first user interaction
 * - Deduplication cooldown so simultaneous FCM + Firestore events never double-chime
 * - Lightweight Web Audio API fallback if HTMLAudio playback fails
 */

export const NOTIFICATION_SOUND_URL = '/sounds/notification.wav?v=2';

const MUTE_STORAGE_KEY = 'lonkind-notif-sound-muted';
const SOUND_EVENT_NAME = 'lonkind:notif-sound-pref';
const DEFAULT_COOLDOWN_MS = 1200;
const DEDUPE_TTL_MS = 4500;

let sharedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
let unlockListenersAttached = false;
let lastPlayedAt = 0;
const recentDedupeKeys = new Map<string, number>();

export function isNotificationSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setNotificationSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    window.dispatchEvent(new CustomEvent(SOUND_EVENT_NAME, { detail: { muted } }));
  } catch {
    // Ignore restricted storage errors
  }
}

export function subscribeNotificationSoundPref(
  callback: (muted: boolean) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<{ muted?: boolean }>).detail;
    callback(typeof detail?.muted === 'boolean' ? detail.muted : isNotificationSoundMuted());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === MUTE_STORAGE_KEY) {
      callback(e.newValue === '1');
    }
  };
  window.addEventListener(SOUND_EVENT_NAME, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SOUND_EVENT_NAME, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

function getOrCreateAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudio) {
    sharedAudio = new Audio(NOTIFICATION_SOUND_URL);
    sharedAudio.preload = 'auto';
    sharedAudio.volume = 1.0;
  }
  return sharedAudio;
}

/**
 * Unlocks browser audio playback on the user's first pointer/key gesture so
 * incoming foreground notifications can play sound reliably.
 */
export function initNotificationAudioUnlock(): void {
  if (typeof window === 'undefined' || audioUnlocked || unlockListenersAttached) return;
  unlockListenersAttached = true;

  const unlock = () => {
    if (audioUnlocked) return;
    audioUnlocked = true;
    const audio = getOrCreateAudio();
    if (audio) {
      try {
        audio.load();
      } catch {
        // Non-fatal
      }
    }
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };

  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true, passive: true });
}

function playWebAudioFallback(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const triggerTone = (
      startOffset: number,
      freq: number,
      gainPeak: number,
      decay: number,
      type: OscillatorType = 'triangle'
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(gainPeak, now + startOffset + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + decay);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + decay + 0.02);
    };

    // Loud, crisp 3-note Lonkind chime (C6 -> E6 -> G6)
    triggerTone(0, 1046.5, 0.55, 0.24, 'triangle');
    triggerTone(0.11, 1318.51, 0.62, 0.28, 'triangle');
    triggerTone(0.22, 1567.98, 0.72, 0.44, 'sine');

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 850);
    return true;
  } catch {
    return false;
  }
}

export interface PlayNotificationSoundOptions {
  /** Ignore mute preference and cooldown (used for the Settings "Test Sound" button). */
  force?: boolean;
  /** Optional key to prevent double-chime when FCM + Firestore fire for the same alert. */
  dedupeKey?: string;
}

/**
 * Plays the custom Lonkind notification chime.
 * Returns true if audio playback started, false if muted, throttled, or blocked.
 */
export async function playNotificationSound(
  options?: PlayNotificationSoundOptions
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const force = Boolean(options?.force);
  if (!force && isNotificationSoundMuted()) {
    return false;
  }

  const now = Date.now();
  if (!force) {
    if (now - lastPlayedAt < DEFAULT_COOLDOWN_MS) {
      return false;
    }
    if (options?.dedupeKey) {
      const prev = recentDedupeKeys.get(options.dedupeKey);
      if (prev && now - prev < DEDUPE_TTL_MS) {
        return false;
      }
      recentDedupeKeys.set(options.dedupeKey, now);
      // Prune stale keys periodically
      if (recentDedupeKeys.size > 40) {
        for (const [k, ts] of recentDedupeKeys.entries()) {
          if (now - ts > DEDUPE_TTL_MS) recentDedupeKeys.delete(k);
        }
      }
    }
  }

  lastPlayedAt = now;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([120, 60, 120]);
    }
  } catch {
    // Ignore unsupported vibration
  }

  try {
    const audio = getOrCreateAudio();
    if (audio) {
      audio.volume = 1.0;
      audio.currentTime = 0;
      await audio.play();
      return true;
    }
  } catch {
    // Fall back to Web Audio API if HTMLAudioElement playback failed
    return playWebAudioFallback();
  }

  return playWebAudioFallback();
}
