import { z } from 'zod';

/**
 * Pure Personal Settings Schema, Defaults & Legacy Merger
 * ----------------------------------------------------------------------------
 * Kept free of Firebase Client SDK imports so both UI hooks and CI Node tests
 * validate user preference invariants identically.
 */

export const CONSENT_VERSION = '2026-11-v1';

export const LegalConsentSchema = z.object({
  consentVersion: z.string().default(CONSENT_VERSION),
  agreedAt: z.string(),
  termsAndPrivacyAccepted: z.boolean(),
  ageVerified: z.boolean(),
  realNameAndGuidelinesAccepted: z.boolean(),
});

export type LegalConsentRecord = z.infer<typeof LegalConsentSchema>;

export const AudienceOptionSchema = z.enum(['everyone', 'followers', 'nobody']);
export type AudienceOption = z.infer<typeof AudienceOptionSchema>;

export const ThemePreferenceSchema = z.enum(['dark', 'light', 'system']);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

export const LanguageCodeSchema = z.enum(['en', 'es', 'fr', 'pt', 'ar', 'yo', 'ig', 'ha']);
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

export const UserSettingsSchema = z.object({
  privacy: z.object({
    privateAccount: z.boolean().default(false),
    hideFollowersList: z.boolean().default(false),
    showActivityStatus: z.boolean().default(true),
    readReceipts: z.boolean().default(true),
    ghostMode: z.boolean().default(false),
    showProfileInDiscovery: z.boolean().default(true),
    disableTelemetryAndTraining: z.boolean().default(true),
    twoFactorEnabled: z.boolean().default(false),
    twoFactorMethod: z.enum(['authenticator', 'sms', 'email']).default('authenticator'),
    loginAlerts: z.boolean().default(true),
    whoCanMessage: AudienceOptionSchema.default('everyone'),
    whoCanTag: AudienceOptionSchema.default('everyone'),
    familySafeMode: z.boolean().default(false),
  }),
  notifications: z.object({
    push: z.object({
      enabled: z.boolean().default(true),
      directMessages: z.boolean().default(true),
      calls: z.boolean().default(true),
      followerRequests: z.boolean().default(true),
      liveStreams: z.boolean().default(true),
      gifts: z.boolean().default(true),
    }),
    email: z.object({
      enabled: z.boolean().default(true),
      securityAlerts: z.boolean().default(true),
      weeklyDigest: z.boolean().default(false),
      creatorPayouts: z.boolean().default(true),
      productUpdates: z.boolean().default(false),
    }),
    inApp: z.object({
      enabled: z.boolean().default(true),
      giftCinemaSounds: z.boolean().default(true),
      messageSounds: z.boolean().default(true),
      hapticVibration: z.boolean().default(true),
      badgeCounters: z.boolean().default(true),
    }),
  }),
  appearance: z.object({
    themePreference: ThemePreferenceSchema.default('dark'),
    language: LanguageCodeSchema.default('en'),
    layoutStyle: z.enum(['knowledge_work', 'software_engineering']).default('knowledge_work'),
    reduceMotion: z.boolean().default(false),
    compactSidebar: z.boolean().default(false),
    giftAnimationsMode: z.enum(['full', 'reduced', 'disabled']).default('full'),
    giftQualityPreference: z.enum(['auto', 'high', 'balanced', 'lite']).default('auto'),
  }),
  dataStorage: z.object({
    autoPlayVideos: z.enum(['always', 'wifi_only', 'never']).default('always'),
    highQualityUploads: z.boolean().default(true),
    dataSaverMode: z.boolean().default(false),
    mediaDownloadQuality: z.enum(['high', 'standard', 'data_saver']).default('standard'),
    muteLiveAudioOnJoin: z.boolean().default(false),
    backgroundDataSync: z.boolean().default(true),
    syncFrequency: z.enum(['realtime', 'every_15_min', 'manual']).default('realtime'),
    autoRetryFailedRequests: z.boolean().default(true),
  }),
  appPermissions: z.object({
    notifications: z.object({
      masterEnabled: z.boolean().default(false),
      followRequests: z.boolean().default(true),
      messages: z.boolean().default(true),
      coinWalletAlerts: z.boolean().default(true),
      browserPermission: z.enum(['default', 'granted', 'denied', 'unsupported']).default('default'),
    }),
    media: z.object({
      cameraEnabled: z.boolean().default(false),
      microphoneEnabled: z.boolean().default(false),
      photoLibraryEnabled: z.boolean().default(false),
      cameraStatus: z.enum(['prompt', 'granted', 'denied', 'unsupported']).default('prompt'),
      microphoneStatus: z.enum(['prompt', 'granted', 'denied', 'unsupported']).default('prompt'),
    }),
    contactsDiscovery: z.object({
      findFriendsViaContacts: z.boolean().default(false),
      allowFindByEmailOrPhone: z.boolean().default(false),
      contactsStatus: z.enum(['prompt', 'granted', 'denied', 'unsupported']).default('prompt'),
    }),
  }),
});

export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const DEFAULT_USER_SETTINGS: UserSettings = {
  privacy: {
    privateAccount: false,
    hideFollowersList: false,
    showActivityStatus: true,
    readReceipts: true,
    ghostMode: false,
    showProfileInDiscovery: true,
    disableTelemetryAndTraining: true,
    twoFactorEnabled: false,
    twoFactorMethod: 'authenticator',
    loginAlerts: true,
    whoCanMessage: 'everyone',
    whoCanTag: 'everyone',
    familySafeMode: false,
  },
  notifications: {
    push: {
      enabled: true,
      directMessages: true,
      calls: true,
      followerRequests: true,
      liveStreams: true,
      gifts: true,
    },
    email: {
      enabled: true,
      securityAlerts: true,
      weeklyDigest: false,
      creatorPayouts: true,
      productUpdates: false,
    },
    inApp: {
      enabled: true,
      giftCinemaSounds: true,
      messageSounds: true,
      hapticVibration: true,
      badgeCounters: true,
    },
  },
  appearance: {
    themePreference: 'dark',
    language: 'en',
    layoutStyle: 'knowledge_work',
    reduceMotion: false,
    compactSidebar: false,
    giftAnimationsMode: 'full',
    giftQualityPreference: 'auto',
  },
  dataStorage: {
    autoPlayVideos: 'always',
    highQualityUploads: true,
    dataSaverMode: false,
    mediaDownloadQuality: 'standard',
    muteLiveAudioOnJoin: false,
    backgroundDataSync: true,
    syncFrequency: 'realtime',
    autoRetryFailedRequests: true,
  },
  appPermissions: {
    notifications: {
      masterEnabled: false,
      followRequests: true,
      messages: true,
      coinWalletAlerts: true,
      browserPermission: 'default',
    },
    media: {
      cameraEnabled: false,
      microphoneEnabled: false,
      photoLibraryEnabled: false,
      cameraStatus: 'prompt',
      microphoneStatus: 'prompt',
    },
    contactsDiscovery: {
      findFriendsViaContacts: false,
      allowFindByEmailOrPhone: false,
      contactsStatus: 'prompt',
    },
  },
};

export function mergeUserSettings(
  raw?: Partial<UserSettings> | null,
  legacyDoc?: any
): UserSettings {
  return {
    privacy: {
      ...DEFAULT_USER_SETTINGS.privacy,
      ...(raw?.privacy || {}),
      ...(legacyDoc?.followerPrivacy !== undefined
        ? { hideFollowersList: legacyDoc.followerPrivacy === 'private' }
        : {}),
      ...(legacyDoc?.privateAccount !== undefined
        ? { privateAccount: Boolean(legacyDoc.privateAccount) }
        : {}),
      ...(legacyDoc?.whoCanMessage !== undefined
        ? { whoCanMessage: legacyDoc.whoCanMessage }
        : {}),
      ...(legacyDoc?.whoCanTag !== undefined
        ? { whoCanTag: legacyDoc.whoCanTag }
        : {}),
      ...(legacyDoc?.lastSeenVisible !== undefined
        ? { showActivityStatus: Boolean(legacyDoc.lastSeenVisible) }
        : {}),
      ...(legacyDoc?.readReceipts !== undefined
        ? { readReceipts: Boolean(legacyDoc.readReceipts) }
        : {}),
      ...(legacyDoc?.ghostMode !== undefined ? { ghostMode: Boolean(legacyDoc.ghostMode) } : {}),
      ...(legacyDoc?.showProfileInDiscovery !== undefined
        ? { showProfileInDiscovery: Boolean(legacyDoc.showProfileInDiscovery) }
        : {}),
    },
    notifications: {
      push: { ...DEFAULT_USER_SETTINGS.notifications.push, ...(raw?.notifications?.push || {}) },
      email: { ...DEFAULT_USER_SETTINGS.notifications.email, ...(raw?.notifications?.email || {}) },
      inApp: { ...DEFAULT_USER_SETTINGS.notifications.inApp, ...(raw?.notifications?.inApp || {}) },
    },
    appearance: {
      ...DEFAULT_USER_SETTINGS.appearance,
      ...(raw?.appearance || {}),
    },
    dataStorage: {
      ...DEFAULT_USER_SETTINGS.dataStorage,
      ...(raw?.dataStorage || {}),
    },
    appPermissions: {
      notifications: {
        ...DEFAULT_USER_SETTINGS.appPermissions.notifications,
        ...(raw?.appPermissions?.notifications || {}),
      },
      media: {
        ...DEFAULT_USER_SETTINGS.appPermissions.media,
        ...(raw?.appPermissions?.media || {}),
      },
      contactsDiscovery: {
        ...DEFAULT_USER_SETTINGS.appPermissions.contactsDiscovery,
        ...(raw?.appPermissions?.contactsDiscovery || {}),
      },
    },
  };
}
