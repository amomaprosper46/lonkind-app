'use client';

import React, { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import {
  Lock,
  Eye,
  EyeOff,
  CheckCheck,
  Users,
  Sparkles,
  MessageSquare,
  AtSign,
  Moon,
  Sun,
  Monitor,
  Globe,
  Film,
  Wifi,
  Upload,
  VolumeX,
  HardDrive,
  Trash2,
  Loader2,
  Compass,
  Shield,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import type {
  AudienceOption,
  LanguageCode,
  ThemePreference,
  UserSettings,
} from '@/lib/personal-settings-policy';
import {
  clearNetworkCacheSafely,
  estimateNetworkCacheBytes,
  formatBytesHuman,
  loadNetworkSettingsSafe,
  saveNetworkSettingsSafe,
} from '@/lib/network-settings';

interface PreferenceCardProps {
  settings: UserSettings;
  isSaving?: boolean;
  updateSettings: (updater: (prev: UserSettings) => UserSettings) => Promise<boolean>;
}

const AUDIENCE_OPTIONS: Array<{ value: AudienceOption; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'followers', label: 'Followers' },
  { value: 'nobody', label: 'Nobody' },
];

const LANGUAGE_OPTIONS: Array<{ value: LanguageCode; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'yo', label: 'Yorùbá' },
  { value: 'ig', label: 'Igbo' },
  { value: 'ha', label: 'Hausa' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
  { value: 'pt', label: 'Português' },
  { value: 'ar', label: 'العربية' },
];

function SegmentedPills<T extends string>({
  value,
  options,
  onSelect,
  disabled,
}: {
  value: T;
  options: Array<{ value: T; label: string; icon?: React.ReactNode }>;
  onSelect: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(opt.value)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
              active
                ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                : 'bg-muted/40 text-muted-foreground border-border/60 hover:text-foreground hover:bg-muted/70'
            }`}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Unified Privacy, Activity Status & Social Interaction Settings Card.
 * Groups all personal visibility and messaging preferences in one place.
 */
export function PrivacyAndActivityGroupCard({
  settings,
  isSaving = false,
  updateSettings,
}: PreferenceCardProps) {
  const p = settings.privacy;

  const updatePrivacy = async (
    patch: Partial<UserSettings['privacy']>,
    title: string,
    description: string
  ) => {
    const ok = await updateSettings((prev) => ({
      ...prev,
      privacy: { ...prev.privacy, ...patch },
    }));
    if (ok) {
      toast({ title, description });
    } else {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: 'Could not update your privacy setting. Check your connection.',
      });
    }
  };

  return (
    <Card className="rounded-2xl border-border/70 overflow-hidden shadow-sm">
      <CardHeader className="px-4 py-3 bg-muted/25 border-b border-border/50">
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Privacy, Activity &amp; Social Controls
            </CardTitle>
            <CardDescription className="text-[11px] mt-0.5">
              Private account, online/last seen status, read receipts, discovery &amp; messaging in one place.
            </CardDescription>
          </div>
          {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400 shrink-0" />}
        </div>
      </CardHeader>

      <CardContent className="p-0 divide-y divide-border/50">
        {/* Private Account */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <Lock className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Private Account</p>
              <p className="text-xs text-muted-foreground">
                Require approval before new people can follow you
              </p>
            </div>
          </div>
          <Switch
            checked={p.privateAccount}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void updatePrivacy(
                { privateAccount: checked },
                checked ? 'Private Account Enabled' : 'Public Account Enabled',
                checked
                  ? 'New followers must wait for your approval.'
                  : 'Anyone on Lonkind can follow your public profile.'
              )
            }
            aria-label="Toggle Private Account"
          />
        </div>

        {/* Family-Safe Feed Filter (Hide 18+ Mature Content) */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
              <Shield className="h-4 w-4 text-amber-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Family-Safe Content Filter</p>
              <p className="text-xs text-muted-foreground">
                Hide 18+ mature posts, VIP paywalled posts, and adult discussions across Feed, Reels &amp; Explore
              </p>
            </div>
          </div>
          <Switch
            checked={Boolean(p.familySafeMode)}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void updatePrivacy(
                { familySafeMode: checked },
                checked ? 'Family-Safe Filter Enabled' : 'Family-Safe Filter Turned Off',
                checked
                  ? '18+ mature posts are now hidden across your feeds.'
                  : 'Age-appropriate 18+ community posts can appear in your feed.'
              )
            }
            aria-label="Toggle Family-Safe Content Filter"
          />
        </div>

        {/* Show Activity & Last Seen Status */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
              <Eye className="h-4 w-4 text-sky-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Show Activity &amp; Last Seen Status</p>
              <p className="text-xs text-muted-foreground">
                {p.showActivityStatus
                  ? 'Contacts can see when you are online or last active'
                  : 'Your online indicator & last-seen timestamp are hidden'}
              </p>
            </div>
          </div>
          <Switch
            checked={p.showActivityStatus}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void updatePrivacy(
                { showActivityStatus: checked },
                checked ? 'Activity Status Visible' : 'Activity Status Hidden',
                checked
                  ? 'Friends can see when you were last active.'
                  : 'Your online and last-seen status is now hidden.'
              )
            }
            aria-label="Toggle Activity and Last Seen Status"
          />
        </div>

        {/* Direct Message Read Receipts */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0">
              <CheckCheck className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Direct Message Read Receipts</p>
              <p className="text-xs text-muted-foreground">
                {p.readReceipts
                  ? 'Senders see checkmarks when you open their messages'
                  : 'Read checkmarks disabled for incoming messages'}
              </p>
            </div>
          </div>
          <Switch
            checked={p.readReceipts}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void updatePrivacy(
                { readReceipts: checked },
                checked ? 'Read Receipts On' : 'Read Receipts Off',
                checked
                  ? 'Friends can see when you have read their chats.'
                  : 'Read receipts are turned off.'
              )
            }
            aria-label="Toggle Read Receipts"
          />
        </div>

        {/* Ghost Mode */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center shrink-0">
              <EyeOff className="h-4 w-4 text-violet-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Ghost Mode</p>
              <p className="text-xs text-muted-foreground">
                Browse feeds and minimize live presence indicators
              </p>
            </div>
          </div>
          <Switch
            checked={p.ghostMode}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void updatePrivacy(
                { ghostMode: checked },
                checked ? 'Ghost Mode Active' : 'Ghost Mode Disabled',
                checked
                  ? 'Presence cues are minimized while you browse.'
                  : 'Standard profile presence restored.'
              )
            }
            aria-label="Toggle Ghost Mode"
          />
        </div>

        {/* Hide Followers List */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
              <Users className="h-4 w-4 text-amber-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Hide Followers List</p>
              <p className="text-xs text-muted-foreground">
                Keep your follower directory private while showing follower counts
              </p>
            </div>
          </div>
          <Switch
            checked={p.hideFollowersList}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void updatePrivacy(
                { hideFollowersList: checked },
                checked ? 'Followers List Hidden' : 'Followers List Visible',
                checked
                  ? 'Only you can browse your full follower list.'
                  : 'People can view your public followers list.'
              )
            }
            aria-label="Toggle Hide Followers List"
          />
        </div>

        {/* Show Profile in Discovery & Matching */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center shrink-0">
              <Compass className="h-4 w-4 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Show Me in Discovery &amp; Creator Matching</p>
              <p className="text-xs text-muted-foreground">
                Let Lonkind suggest your profile to new creators &amp; friends
              </p>
            </div>
          </div>
          <Switch
            checked={p.showProfileInDiscovery}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void updatePrivacy(
                { showProfileInDiscovery: checked },
                checked ? 'Discovery Enabled' : 'Hidden from Discovery',
                checked
                  ? 'Your profile can appear in Creator Matching and Suggestions.'
                  : 'Your profile is hidden from automated discovery suggestions.'
              )
            }
            aria-label="Toggle Discovery Visibility"
          />
        </div>

        {/* Who Can Message Me */}
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="h-4 w-4 text-indigo-400 shrink-0" />
            <div>
              <p className="text-sm font-bold">Who Can Message Me</p>
              <p className="text-xs text-muted-foreground">
                Filter incoming direct message requests
              </p>
            </div>
          </div>
          <SegmentedPills
            value={p.whoCanMessage}
            options={AUDIENCE_OPTIONS}
            disabled={isSaving}
            onSelect={(val) =>
              void updatePrivacy(
                { whoCanMessage: val },
                'Messaging Preference Updated',
                `Direct messages set to: ${val}.`
              )
            }
          />
        </div>

        {/* Who Can Tag & Mention Me */}
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <AtSign className="h-4 w-4 text-pink-400 shrink-0" />
            <div>
              <p className="text-sm font-bold">Who Can Tag &amp; Mention Me</p>
              <p className="text-xs text-muted-foreground">
                Control who can @mention you in posts and comments
              </p>
            </div>
          </div>
          <SegmentedPills
            value={p.whoCanTag}
            options={AUDIENCE_OPTIONS}
            disabled={isSaving}
            onSelect={(val) =>
              void updatePrivacy(
                { whoCanTag: val },
                'Tagging Preference Updated',
                `Mentions & tags set to: ${val}.`
              )
            }
          />
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Unified Appearance (Dark Mode, Language, Motion), Advanced Media & Local Cache Card.
 */
export function DisplayMediaAndCacheGroupCard({
  settings,
  isSaving = false,
  updateSettings,
}: PreferenceCardProps) {
  const { theme, setTheme } = useTheme();
  const [cacheBytes, setCacheBytes] = useState(0);
  const [clearingCache, setClearingCache] = useState(false);

  const a = settings.appearance;
  const ds = settings.dataStorage;

  useEffect(() => {
    setCacheBytes(estimateNetworkCacheBytes());
  }, []);

  const currentThemePref: ThemePreference =
    theme === 'light' || theme === 'dark' || theme === 'system'
      ? theme
      : a.themePreference;

  const handleThemeChange = (nextTheme: ThemePreference) => {
    setTheme(nextTheme);
    void updateSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, themePreference: nextTheme },
    }));
    toast({
      title: `Theme: ${nextTheme === 'dark' ? 'Dark Mode' : nextTheme === 'light' ? 'Light Mode' : 'System Auto'}`,
      description: 'Display theme updated immediately.',
    });
  };

  const syncDataStorage = async (
    patch: Partial<UserSettings['dataStorage']>,
    title: string,
    description: string
  ) => {
    const currentNet = loadNetworkSettingsSafe();
    saveNetworkSettingsSafe({
      ...currentNet,
      ...(patch.dataSaverMode !== undefined ? { dataSaverMode: patch.dataSaverMode } : {}),
      ...(patch.autoPlayVideos !== undefined ? { autoPlayVideos: patch.autoPlayVideos } : {}),
      ...(patch.mediaDownloadQuality !== undefined
        ? { mediaDownloadQuality: patch.mediaDownloadQuality }
        : {}),
    });

    const ok = await updateSettings((prev) => ({
      ...prev,
      dataStorage: { ...prev.dataStorage, ...patch },
    }));
    if (ok) {
      toast({ title, description });
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      await clearNetworkCacheSafely();
      setCacheBytes(estimateNetworkCacheBytes());
      toast({
        title: 'App & Media Cache Cleared',
        description: 'Temporary feed and thumbnail cache freed safely without signing you out.',
      });
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <Card className="rounded-2xl border-border/70 overflow-hidden shadow-sm">
      <CardHeader className="px-4 py-3 bg-muted/25 border-b border-border/50">
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Dark Mode, Advanced Media &amp; Cache
            </CardTitle>
            <CardDescription className="text-[11px] mt-0.5">
              Theme, language, HD uploads, video auto-play, data saver &amp; safe cache cleanup together.
            </CardDescription>
          </div>
          {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400 shrink-0" />}
        </div>
      </CardHeader>

      <CardContent className="p-0 divide-y divide-border/50">
        {/* Theme & Dark Mode */}
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            {currentThemePref === 'light' ? (
              <Sun className="h-4 w-4 text-amber-500 shrink-0" />
            ) : (
              <Moon className="h-4 w-4 text-violet-400 shrink-0" />
            )}
            <div>
              <p className="text-sm font-bold">Appearance &amp; Dark Mode</p>
              <p className="text-xs text-muted-foreground">
                Switch between Dark, Light, or your device System theme
              </p>
            </div>
          </div>
          <SegmentedPills
            value={currentThemePref}
            options={[
              { value: 'dark', label: 'Dark', icon: <Moon className="h-3 w-3" /> },
              { value: 'light', label: 'Light', icon: <Sun className="h-3 w-3" /> },
              { value: 'system', label: 'System', icon: <Monitor className="h-3 w-3" /> },
            ]}
            onSelect={handleThemeChange}
          />
        </div>

        {/* Language */}
        <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
              <Globe className="h-4 w-4 text-sky-400" />
            </div>
            <div>
              <p className="text-sm font-bold">Preferred Language</p>
              <p className="text-xs text-muted-foreground">
                Customize display &amp; translation language
              </p>
            </div>
          </div>
          <select
            value={a.language}
            disabled={isSaving}
            onChange={(e) => {
              const lang = e.target.value as LanguageCode;
              void updateSettings((prev) => ({
                ...prev,
                appearance: { ...prev.appearance, language: lang },
              }));
              toast({ title: 'Language Updated', description: `Preferred language set to ${lang.toUpperCase()}.` });
            }}
            aria-label="Select Preferred Language"
            className="h-9 rounded-xl border border-border/70 bg-background px-3 text-xs font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* 3D Gift Animations & Reduce Motion */}
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
              <div>
                <p className="text-sm font-bold">Live 3D Gift Animations &amp; Effects</p>
                <p className="text-xs text-muted-foreground">
                  Choose full 3D cinema, lighter reduced effects, or off
                </p>
              </div>
            </div>
          </div>
          <SegmentedPills
            value={a.giftAnimationsMode}
            disabled={isSaving}
            options={[
              { value: 'full', label: 'Full Cinema' },
              { value: 'reduced', label: 'Reduced' },
              { value: 'disabled', label: 'Off' },
            ]}
            onSelect={(val) => {
              void updateSettings((prev) => ({
                ...prev,
                appearance: {
                  ...prev.appearance,
                  giftAnimationsMode: val,
                  reduceMotion: val === 'reduced' || val === 'disabled',
                },
              }));
              toast({ title: 'Animation Mode Updated', description: `Gift effects set to ${val}.` });
            }}
          />
        </div>

        {/* Auto-Play Videos */}
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <Film className="h-4 w-4 text-cyan-400 shrink-0" />
            <div>
              <p className="text-sm font-bold">Video Auto-Play</p>
              <p className="text-xs text-muted-foreground">
                Control when feed reels and previews start playing automatically
              </p>
            </div>
          </div>
          <SegmentedPills
            value={ds.autoPlayVideos}
            disabled={isSaving}
            options={[
              { value: 'always', label: 'Always' },
              { value: 'wifi_only', label: 'Wi-Fi Only' },
              { value: 'never', label: 'Never' },
            ]}
            onSelect={(val) =>
              void syncDataStorage(
                { autoPlayVideos: val },
                'Video Auto-Play Updated',
                val === 'never'
                  ? 'Videos will wait for your tap to play.'
                  : val === 'wifi_only'
                  ? 'Videos auto-play on Wi-Fi only.'
                  : 'Videos auto-play on all connections.'
              )
            }
          />
        </div>

        {/* Media Download Quality */}
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <Wifi className="h-4 w-4 text-sky-500 shrink-0" />
            <div>
              <p className="text-sm font-bold">Media Playback &amp; Download Quality</p>
              <p className="text-xs text-muted-foreground">
                Balance sharp HD resolution against mobile cellular data usage
              </p>
            </div>
          </div>
          <SegmentedPills
            value={ds.mediaDownloadQuality}
            disabled={isSaving}
            options={[
              { value: 'high', label: 'High HD' },
              { value: 'standard', label: 'Standard' },
              { value: 'data_saver', label: 'Data Saver' },
            ]}
            onSelect={(val) =>
              void syncDataStorage(
                {
                  mediaDownloadQuality: val,
                  dataSaverMode: val === 'data_saver',
                  ...(val === 'data_saver' ? { autoPlayVideos: 'never' } : {}),
                },
                'Media Quality Updated',
                `Media quality set to ${val.replace('_', ' ')}.`
              )
            }
          />
        </div>

        {/* High Quality Uploads */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0">
              <Upload className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Upload Photos &amp; Videos in HD</p>
              <p className="text-xs text-muted-foreground">
                Preserve sharper detail on posts, avatars &amp; stories
              </p>
            </div>
          </div>
          <Switch
            checked={ds.highQualityUploads}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void syncDataStorage(
                { highQualityUploads: checked },
                checked ? 'HD Uploads Enabled' : 'Standard Uploads Enabled',
                checked
                  ? 'Media uploads preserve high resolution.'
                  : 'Uploads use lighter compression to save mobile data.'
              )
            }
            aria-label="Toggle HD Media Uploads"
          />
        </div>

        {/* Data Saver Mode */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
              <Wifi className="h-4 w-4 text-sky-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Data Saver Mode</p>
              <p className="text-xs text-muted-foreground">
                {ds.dataSaverMode
                  ? 'Active — minimizes mobile data & stops video auto-play'
                  : 'Reduce cellular bandwidth on slower connections'}
              </p>
            </div>
          </div>
          <Switch
            checked={ds.dataSaverMode}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void syncDataStorage(
                {
                  dataSaverMode: checked,
                  mediaDownloadQuality: checked ? 'data_saver' : 'standard',
                  autoPlayVideos: checked ? 'never' : 'wifi_only',
                },
                checked ? 'Data Saver Enabled' : 'Data Saver Disabled',
                checked
                  ? 'Videos will not auto-play and media uses low-bandwidth mode.'
                  : 'Standard media quality restored.'
              )
            }
            aria-label="Toggle Data Saver Mode"
          />
        </div>

        {/* Mute Live Audio on Join */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0">
              <VolumeX className="h-4 w-4 text-rose-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Mute Live Streams When Joining</p>
              <p className="text-xs text-muted-foreground">
                Start Live broadcasts muted until you tap unmute
              </p>
            </div>
          </div>
          <Switch
            checked={ds.muteLiveAudioOnJoin}
            disabled={isSaving}
            onCheckedChange={(checked) =>
              void syncDataStorage(
                { muteLiveAudioOnJoin: checked },
                checked ? 'Live Streams Start Muted' : 'Live Audio Unmuted on Join',
                checked
                  ? 'Live rooms will join quietly until you unmute.'
                  : 'Live room audio will play right away.'
              )
            }
            aria-label="Toggle Mute Live Audio on Join"
          />
        </div>

        {/* App & Media Cache */}
        <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <HardDrive className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold">App &amp; Media Cache</p>
                <Badge variant="secondary" className="text-[10px] font-mono">
                  {formatBytesHuman(cacheBytes)}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Clear temporary cached media without logging you out
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={clearingCache}
            onClick={() => void handleClearCache()}
            className="rounded-xl h-8 px-3 text-xs font-bold gap-1.5 border-rose-500/35 text-rose-400 hover:bg-rose-500/10 self-start sm:self-center shrink-0"
          >
            {clearingCache ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            {clearingCache ? 'Clearing...' : 'Clear Cache'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
