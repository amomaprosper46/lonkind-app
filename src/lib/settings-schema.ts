import { useEffect, useState, useCallback } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  CONSENT_VERSION,
  LegalConsentSchema,
  AudienceOptionSchema,
  ThemePreferenceSchema,
  LanguageCodeSchema,
  UserSettingsSchema,
  DEFAULT_USER_SETTINGS,
  mergeUserSettings,
  type LegalConsentRecord,
  type AudienceOption,
  type ThemePreference,
  type LanguageCode,
  type UserSettings,
} from '@/lib/personal-settings-policy';

// ============================================================================
// 1. MULTI-LAYERED SETTINGS NAVIGATION STACK ROUTES (3 LEVELS DEEP)
// ============================================================================
export type SettingsRouteId =
  // Level 0: Main Dashboard
  | 'root'
  // Level 1: Primary Categories
  | 'account'
  | 'privacy'
  | 'notifications'
  | 'appearance'
  | 'network'
  | 'network-data-saver'
  | 'network-background-sync'
  | 'network-offline-queue'
  | 'data-storage'
  | 'support-legal'
  // Level 2: Privacy & Security Sub-Menus
  | 'privacy-followers'
  | 'privacy-activity'
  | 'privacy-2fa'
  | 'privacy-blocked'
  // Level 3: Deep Follower Management Tools ("Settings on Top of Settings")
  | 'privacy-pending-requests'
  | 'privacy-remove-followers'
  // Level 2: Notifications Channel Sub-Menus
  | 'notifications-push'
  | 'notifications-email'
  | 'notifications-inapp';

export interface SettingsRouteMeta {
  id: SettingsRouteId;
  title: string;
  subtitle: string;
  parent: SettingsRouteId | null;
  level: 0 | 1 | 2 | 3;
  keywords: string[];
}

export const SETTINGS_ROUTE_MAP: Record<SettingsRouteId, SettingsRouteMeta> = {
  root: {
    id: 'root',
    title: 'Settings',
    subtitle: 'Manage your account, privacy, notifications, display, and data preferences.',
    parent: null,
    level: 0,
    keywords: ['settings', 'home', 'preferences'],
  },
  account: {
    id: 'account',
    title: 'Account & Profile Management',
    subtitle: 'Profile photo, cover banner, @handle, bio, password reset, and account deletion.',
    parent: 'root',
    level: 1,
    keywords: ['account', 'profile', 'name', 'handle', 'bio', 'avatar', 'cover', 'password', 'delete'],
  },
  privacy: {
    id: 'privacy',
    title: 'Privacy & Security',
    subtitle: 'Private followers, activity status, telemetry opt-out, 2FA, and blocked users.',
    parent: 'root',
    level: 1,
    keywords: ['privacy', 'security', '2fa', 'telemetry', 'followers', 'private', 'blocked', 'training'],
  },
  'privacy-followers': {
    id: 'privacy-followers',
    title: 'Private Followers & Requests',
    subtitle: 'Require approval for new followers, review pending requests, or remove followers.',
    parent: 'privacy',
    level: 2,
    keywords: ['private account', 'followers', 'approval', 'requests', 'remove'],
  },
  'privacy-pending-requests': {
    id: 'privacy-pending-requests',
    title: 'Pending Follower Requests',
    subtitle: 'Approve or decline people waiting to follow and connect with you.',
    parent: 'privacy-followers',
    level: 3,
    keywords: ['pending', 'requests', 'accept', 'decline', 'approve'],
  },
  'privacy-remove-followers': {
    id: 'privacy-remove-followers',
    title: 'Remove Existing Followers',
    subtitle: 'Search your active followers and remove anyone silently.',
    parent: 'privacy-followers',
    level: 3,
    keywords: ['remove', 'followers', 'friends', 'search', 'unfollow'],
  },
  'privacy-activity': {
    id: 'privacy-activity',
    title: 'Activity Status & Read Receipts',
    subtitle: 'Control online visibility, ghost mode, and direct message read receipts.',
    parent: 'privacy',
    level: 2,
    keywords: ['activity', 'online', 'last seen', 'read receipts', 'ghost mode'],
  },
  'privacy-2fa': {
    id: 'privacy-2fa',
    title: 'Two-Factor Authentication (2FA)',
    subtitle: 'Protect your Lonkind account with an extra verification step on sign-in.',
    parent: 'privacy',
    level: 2,
    keywords: ['2fa', 'two factor', 'authenticator', 'sms', 'security', 'otp', 'login alerts'],
  },
  'privacy-blocked': {
    id: 'privacy-blocked',
    title: 'Blocked Accounts',
    subtitle: 'Accounts you have blocked cannot view your profile, message you, or interact.',
    parent: 'privacy',
    level: 2,
    keywords: ['blocked', 'unblock', 'safety', 'mute'],
  },
  notifications: {
    id: 'notifications',
    title: 'Notifications',
    subtitle: 'Configure Push, Email, and In-App notification channels individually.',
    parent: 'root',
    level: 1,
    keywords: ['notifications', 'push', 'email', 'in-app', 'sounds', 'alerts'],
  },
  'notifications-push': {
    id: 'notifications-push',
    title: 'Push Notifications',
    subtitle: 'Mobile and browser push alerts for messages, calls, live streams, and gifts.',
    parent: 'notifications',
    level: 2,
    keywords: ['push', 'mobile', 'alerts', 'calls', 'live'],
  },
  'notifications-email': {
    id: 'notifications-email',
    title: 'Email Notifications',
    subtitle: 'Security alerts, weekly community digests, and creator payout receipts.',
    parent: 'notifications',
    level: 2,
    keywords: ['email', 'digest', 'payouts', 'security'],
  },
  'notifications-inapp': {
    id: 'notifications-inapp',
    title: 'In-App Alerts & Audio',
    subtitle: '3D live gift cinema audio, message chimes, vibration, and badge counters.',
    parent: 'notifications',
    level: 2,
    keywords: ['in-app', 'sound', 'gift audio', 'chime', 'badges'],
  },
  appearance: {
    id: 'appearance',
    title: 'Appearance & Display',
    subtitle: 'Customize theme appearance, display density, and data saver mode.',
    parent: 'root',
    level: 1,
    keywords: ['appearance', 'display', 'theme', 'dark', 'light', 'language', 'density', 'data saver'],
  },
  network: {
    id: 'network',
    title: 'Network & Connection',
    subtitle: 'Connection status, data saver, background sync, and safe offline retry rules.',
    parent: 'root',
    level: 1,
    keywords: ['network', 'wifi', 'mobile data', 'data saver', 'offline', 'sync', 'connection', 'cache'],
  },
  'network-data-saver': {
    id: 'network-data-saver',
    title: 'Data Usage & Saver',
    subtitle: 'Data saver mode, video auto-play, media download quality, and network cache.',
    parent: 'network',
    level: 2,
    keywords: ['data saver', 'auto-play', 'video quality', 'download quality', 'cache', 'bandwidth'],
  },
  'network-background-sync': {
    id: 'network-background-sync',
    title: 'Background Sync & Notifications',
    subtitle: 'Control how often messages, follow requests, and coin balances refresh.',
    parent: 'network',
    level: 2,
    keywords: ['background sync', 'sync frequency', 'real-time', 'refresh', 'updates'],
  },
  'network-offline-queue': {
    id: 'network-offline-queue',
    title: 'Offline Mode & Queue',
    subtitle: 'Auto-retry safe actions when reconnected while protecting payments and payouts.',
    parent: 'network',
    level: 2,
    keywords: ['offline', 'queue', 'retry', 'reconnect', 'payments safety'],
  },
  'data-storage': {
    id: 'data-storage',
    title: 'Data, Storage & Telemetry',
    subtitle: 'Global telemetry & AI training opt-out, video playback quality, and local cache.',
    parent: 'root',
    level: 1,
    keywords: ['data', 'storage', 'telemetry', 'model training', 'cache', 'video', 'saver'],
  },
  'support-legal': {
    id: 'support-legal',
    title: 'Creator Wallet, Help & Legal',
    subtitle: 'Wallet balance summary, support tickets, privacy policy, and platform rules.',
    parent: 'root',
    level: 1,
    keywords: ['help', 'support', 'wallet', 'legal', 'privacy policy', 'terms', 'rules'],
  },
};

export function getBreadcrumbTrail(routeId: SettingsRouteId): SettingsRouteMeta[] {
  const trail: SettingsRouteMeta[] = [];
  let current: SettingsRouteId | null = routeId;
  let guard = 0;
  while (current && guard < 6) {
    const meta: SettingsRouteMeta = SETTINGS_ROUTE_MAP[current];
    trail.unshift(meta);
    current = meta.parent;
    guard++;
  }
  return trail;
}

export {
  CONSENT_VERSION,
  LegalConsentSchema,
  AudienceOptionSchema,
  ThemePreferenceSchema,
  LanguageCodeSchema,
  UserSettingsSchema,
  DEFAULT_USER_SETTINGS,
  mergeUserSettings,
};
export type {
  LegalConsentRecord,
  AudienceOption,
  ThemePreference,
  LanguageCode,
  UserSettings,
};

// ============================================================================
// 3. REAL-TIME STATE MANAGEMENT & FIRESTORE PERSISTENCE HOOK
// ============================================================================
export function useUserSettings(uid?: string) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Sync visual layout style & audio flags to DOM/localStorage immediately
  const applyLocalRuntimeEffects = useCallback((next: UserSettings) => {
    if (typeof window === 'undefined') return;
    localStorage.setItem('lonkind_user_settings_cache', JSON.stringify(next));
    localStorage.setItem('lonkind_gift_sounds', String(next.notifications.inApp.giftCinemaSounds));
    localStorage.setItem('lonkind_msg_sounds', String(next.notifications.inApp.messageSounds));
    localStorage.setItem('lonkind_layout_style', next.appearance.layoutStyle);
    localStorage.setItem('lonkind_language', next.appearance.language);
    localStorage.setItem('lonkind_mute_live_join', String(next.dataStorage.muteLiveAudioOnJoin));
    localStorage.setItem('lonkind_hd_uploads', String(next.dataStorage.highQualityUploads));
    localStorage.setItem('lonkind_gift_anim_mode', next.appearance.giftAnimationsMode);
    localStorage.setItem(
      'lonkind_telemetry_disabled',
      String(next.privacy.disableTelemetryAndTraining)
    );
    document.documentElement.dataset.layoutStyle = next.appearance.layoutStyle;
    document.documentElement.dataset.reduceMotion = String(next.appearance.reduceMotion);
  }, []);

  // Hydrate immediately from localStorage cache before Firestore responds
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const cached = localStorage.getItem('lonkind_user_settings_cache');
      if (cached) {
        const parsed = mergeUserSettings(JSON.parse(cached));
        setSettings(parsed);
        applyLocalRuntimeEffects(parsed);
      }
    } catch {
      // Ignore malformed cache
    }
  }, [applyLocalRuntimeEffects]);

  // Subscribe to users/{uid} in Firestore for live multi-device settings sync
  useEffect(() => {
    if (!uid) return;
    const userRef = doc(db, 'users', uid);
    const unsub = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const hydrated = mergeUserSettings(data?.settings, data);
          setSettings(hydrated);
          applyLocalRuntimeEffects(hydrated);
        }
        setIsLoaded(true);
      },
      (err) => {
        console.warn('[useUserSettings] Firestore read warning:', err);
        setIsLoaded(true);
      }
    );
    return () => unsub();
  }, [uid, applyLocalRuntimeEffects]);

  // Atomic optimistic updater + Firestore persistence handler
  const updateSettings = useCallback(
    async (updater: (prev: UserSettings) => UserSettings): Promise<boolean> => {
      let nextState: UserSettings = settings;
      setSettings((prev) => {
        nextState = updater(prev);
        applyLocalRuntimeEffects(nextState);
        return nextState;
      });

      if (!uid) return true;
      setIsSaving(true);
      try {
        const userRef = doc(db, 'users', uid);
        await setDoc(
          userRef,
          {
            settings: nextState,
            // Mirror key privacy flags to top-level user document so ProfileView & presence read them directly
            followerPrivacy: nextState.privacy.hideFollowersList ? 'private' : 'public',
            privateAccount: nextState.privacy.privateAccount,
            whoCanMessage: nextState.privacy.whoCanMessage,
            whoCanTag: nextState.privacy.whoCanTag,
            lastSeenVisible: nextState.privacy.showActivityStatus,
            readReceipts: nextState.privacy.readReceipts,
            ghostMode: nextState.privacy.ghostMode,
            showProfileInDiscovery: nextState.privacy.showProfileInDiscovery,
            telemetryOptOut: nextState.privacy.disableTelemetryAndTraining,
            twoFactorEnabled: nextState.privacy.twoFactorEnabled,
            settingsUpdatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        return true;
      } catch (err) {
        console.error('[useUserSettings] Persist error:', err);
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [uid, settings, applyLocalRuntimeEffects]
  );

  return {
    settings,
    isLoaded,
    isSaving,
    updateSettings,
  };
}
