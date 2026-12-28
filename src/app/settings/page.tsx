'use client';

import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  Search,
  User,
  Users,
  Mail,
  ShieldCheck,
  ShieldAlert,
  Bookmark,
  Lock,
  UserPlus,
  Ban,
  Shield,
  Megaphone,
  Wallet,
  Radio,
  Bell,
  Volume2,
  VolumeX,
  KeyRound,
  Phone,
  Info,
  FileText,
  Scale,
  Coins,
  HelpCircle,
  ChevronDown,
  ChevronRight,
  LogOut,
  X,
  BrainCircuit,
  Camera,
  Store,
  Trash2,
  Gem,
  SlidersHorizontal,
  Flame,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { SettingsRowSkeleton } from '@/components/ui/skeletons';
import { useSettingsContext } from './settings-context';
import { useUserSettings } from '@/lib/settings-schema';
import {
  DisplayMediaAndCacheGroupCard,
  PrivacyAndActivityGroupCard,
} from '@/components/social/personal-preferences-controls';
import { toast } from '@/hooks/use-toast';
import { isPhoneVerificationLocked } from '@/lib/phone-verification-lock';
import { ensurePushTokenForUser } from '@/lib/fcm';
import {
  isNotificationSoundMuted,
  setNotificationSoundMuted,
  playNotificationSound,
  subscribeNotificationSoundPref,
} from '@/lib/notification-sound';
import type { ProfileData } from '@/components/social/edit-profile-dialog';

const EditProfileDialog = dynamic(
  () => import('@/components/social/edit-profile-dialog'),
  { ssr: false }
);

type SettingsCategoryId =
  | 'all'
  | 'account'
  | 'money'
  | 'privacy'
  | 'experience'
  | 'legal';

interface SettingsRowItem {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  href?: string;
  onClick?: () => void;
  badge?: string;
  rightSlot?: React.ReactNode;
  danger?: boolean;
  keywords: string;
}

interface SettingsGroupSection {
  id: Exclude<SettingsCategoryId, 'all'>;
  title: string;
  summary: string;
  headerIcon: React.ReactNode;
  items: SettingsRowItem[];
}

const CATEGORY_TABS: Array<{ id: SettingsCategoryId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'account', label: 'Account & Security' },
  { id: 'money', label: 'Wallet & Creator' },
  { id: 'privacy', label: 'Privacy & Safety' },
  { id: 'experience', label: 'App & Media' },
  { id: 'legal', label: 'Legal & Support' },
];

export default function SettingsHomePage() {
  const {
    currentUser,
    savedPostIds,
    pendingRequestsCount,
    blockedUsers,
    onUpdateProfile,
    onSignOut,
    onPasswordReset,
    onOpenPhoneVerification,
    onDeleteAccount,
  } = useSettingsContext();

  const {
    settings: userSettings,
    isSaving: isSavingUserSettings,
    updateSettings: updateUserSettings,
  } = useUserSettings(currentUser?.uid);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>('all');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    account: true,
    money: true,
    privacy: true,
    experience: true,
    legal: true,
  });
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);

  const toggleGroup = (id: string) =>
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(
    'unsupported'
  );
  const [enablingPush, setEnablingPush] = useState(false);
  const [notifSoundEnabled, setNotifSoundEnabled] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPushPermission(Notification.permission);
    }
    setNotifSoundEnabled(!isNotificationSoundMuted());
    return subscribeNotificationSoundPref((muted) => setNotifSoundEnabled(!muted));
  }, []);

  const handleEnablePush = async () => {
    if (!currentUser?.uid) return;
    setEnablingPush(true);
    try {
      const result = await ensurePushTokenForUser(currentUser.uid);
      setPushPermission(result.permission);
      if (result.permission === 'granted') {
        void playNotificationSound({ force: true });
        toast({
          title: 'Push Alerts Enabled',
          description: 'You will receive alerts for messages, replies, and live streams.',
        });
      } else if (result.permission === 'denied') {
        toast({
          variant: 'destructive',
          title: 'Browser Notifications Blocked',
          description: 'Allow notifications for lonkind.com in your browser site settings.',
        });
      }
    } finally {
      setEnablingPush(false);
    }
  };

  const handleSaveProfileFromSettings = async (data: ProfileData) => {
    const ok = await onUpdateProfile(data);
    if (ok) setIsEditProfileOpen(false);
    return ok;
  };

  const isSuperAdmin =
    (currentUser as any)?.role === 'super_admin' || (currentUser as any)?.isAdmin === true;

  const groups: SettingsGroupSection[] = useMemo(() => {
    if (!currentUser) return [];
    return [
      {
        id: 'account',
        title: '1. Account, Profile & Security',
        summary: 'Profile, photo, cover, password, 2FA, phone & saved posts',
        headerIcon: <User className="h-4 w-4 text-indigo-400" />,
        items: [
          {
            id: 'profile-identity',
            title: 'View My Profile',
            subtitle: `@${currentUser.handle || 'member'} • Posts, Shop tab, cover & bio`,
            icon: <User className="h-4 w-4 text-indigo-500" />,
            href: `/profile/${currentUser.handle || currentUser.uid}`,
            badge: 'Profile',
            keywords: 'account identity profile posts shop handle view',
          },
          {
            id: 'edit-profile-inline',
            title: 'Edit Profile, Photo, Cover & Bio',
            subtitle: 'Update display name, @handle, profile picture, cover banner & website link',
            icon: <Camera className="h-4 w-4 text-cyan-500" />,
            onClick: () => setIsEditProfileOpen(true),
            badge: 'Edit',
            keywords: 'edit profile picture avatar cover photo banner bio name handle business url',
          },
          {
            id: 'password-2fa',
            title: 'Password, Email & 2FA Security',
            subtitle: 'Change password, update Gmail, or verify 2FA with 6-digit email codes',
            icon: <KeyRound className="h-4 w-4 text-amber-500" />,
            onClick: () => {
              onPasswordReset();
            },
            keywords: 'security password email change otp 2fa two factor login',
          },
          {
            id: 'phone-verification',
            title: 'Phone Number & Payout Verification',
            subtitle: isPhoneVerificationLocked()
              ? 'Temporarily locked — your verified Gmail covers account security & payouts'
              : (currentUser as any)?.phoneVerified && (currentUser as any)?.phoneNumber
              ? `Verified: ${(currentUser as any).phoneNumber}`
              : 'Add & verify a mobile number for payout security',
            icon: isPhoneVerificationLocked() ? (
              <Lock className="h-4 w-4 text-amber-500" />
            ) : (
              <Phone className="h-4 w-4 text-emerald-500" />
            ),
            badge: isPhoneVerificationLocked()
              ? 'Locked'
              : (currentUser as any)?.phoneVerified
              ? 'Verified'
              : undefined,
            onClick: () => {
              onOpenPhoneVerification();
            },
            keywords: 'phone number mobile sms otp payout withdrawal verification link',
          },
          {
            id: 'gmail-status',
            title: 'Verified Email & 18+ Status',
            subtitle: `${currentUser.email || 'Connected'} • ${(currentUser as any)?.isAdult !== false ? '18+ Verified' : 'Age Check'}`,
            icon: <Mail className="h-4 w-4 text-emerald-500" />,
            badge: '18+ ✓',
            keywords: 'email verification yahoo outlook gmail age 18+ dob date of birth',
          },
          {
            id: 'saved-posts',
            title: 'Saved Posts',
            subtitle: `${savedPostIds.size} bookmarked ${savedPostIds.size === 1 ? 'post' : 'posts'}`,
            icon: <Bookmark className="h-4 w-4 text-purple-500" />,
            href: '/settings/saved',
            keywords: 'saved posts bookmarks favorites',
          },
          {
            id: 'delete-account',
            title: 'Delete Account Permanently',
            subtitle: 'Permanently remove your Lonkind profile and account data',
            icon: <Trash2 className="h-4 w-4 text-rose-500" />,
            danger: true,
            onClick: () => setIsDeleteConfirmOpen(true),
            keywords: 'delete close remove account permanently deactivate',
          },
        ],
      },
      {
        id: 'money',
        title: '2. Wallet, Money & Creator Tools',
        summary: 'Coins, Diamonds, payouts, Marketplace, Pro, Ads & AI',
        headerIcon: <Wallet className="h-4 w-4 text-emerald-400" />,
        items: [
          {
            id: 'wallet-payouts',
            title: 'Creator Wallet, Payouts & Spending Limits',
            subtitle: `${(currentUser.coins || 0).toLocaleString()} Coins • ${(currentUser.diamonds || 0).toLocaleString()} Diamonds • Bank payouts & safeguards`,
            icon: <Wallet className="h-4 w-4 text-emerald-500" />,
            href: '/settings/wallet',
            badge: 'Money',
            keywords: 'wallet coins diamonds top up payouts withdraw bank safeguards spending limit flutterwave paystack',
          },
          {
            id: 'creator-marketplace',
            title: 'Lonkind Marketplace',
            subtitle: 'Buy & sell local physical items via DM or instant digital products (keep 90%)',
            icon: <Store className="h-4 w-4 text-emerald-500" />,
            href: '/marketplace',
            badge: 'Shop',
            keywords: 'marketplace shop sell physical digital products services earn',
          },
          {
            id: 'creator-vip-clubs',
            title: 'Creator VIP Clubs (80%)',
            subtitle: 'Launch your monthly VIP Club or manage fan subscriptions',
            icon: <Users className="h-4 w-4 text-indigo-400" />,
            href: '/settings/creator-vip',
            badge: 'VIP',
            keywords: 'creator vip club subscriptions recurring membership diamonds',
          },
          {
            id: 'lonkind-pro',
            title: 'Lonkind Pro Membership',
            subtitle: '20% creator payout fee (keep 80%), 150 daily Lonki AI chats & Pro badge',
            icon: <ShieldCheck className="h-4 w-4 text-indigo-500" />,
            href: '/settings/pro',
            badge: (currentUser as any)?.isPro ? 'Active' : 'Pro',
            keywords: 'pro membership verified badge payout fee ai quota subscription',
          },
          {
            id: 'streaks-and-referrals',
            title: 'Daily Streaks & Invite Friends',
            subtitle: 'Check in daily, complete missions & earn referral Coin rewards (moved from feed)',
            icon: <Flame className="h-4 w-4 text-orange-500" />,
            href: '/?view=profile',
            badge: 'Rewards',
            keywords: 'daily streak invite friends earn referral coins rewards missions',
          },
          {
            id: 'ads-promotions',
            title: 'Photo & Video Ads Manager',
            subtitle: 'Boost photo & video posts and track views, clicks, CTR & status',
            icon: <Megaphone className="h-4 w-4 text-amber-500" />,
            href: '/settings/promotions',
            badge: 'Boost',
            keywords: 'ads promotions promote boost photo video campaign sponsored impressions clicks ctr',
          },
          {
            id: 'lonkind-ai',
            title: 'Lonkind AI Assistant',
            subtitle: 'Private saved AI chats & two-way voice conversation',
            icon: <BrainCircuit className="h-4 w-4 text-indigo-500" />,
            href: '/?view=personal-ai',
            badge: 'Voice',
            keywords: 'lonkind ai assistant voice chat history creator helper',
          },
          ...(isSuperAdmin
            ? [
                {
                  id: 'super-admin-console',
                  title: 'Super-Admin Console (/admin)',
                  subtitle: 'Ad approvals, @lonkind brand ads, payouts, 2FA & daily backups',
                  icon: <Shield className="h-4 w-4 text-rose-500" />,
                  href: '/admin',
                  badge: 'Admin',
                  keywords: 'admin super_admin mow console approvals backups 2fa',
                },
              ]
            : []),
        ],
      },
      {
        id: 'privacy',
        title: '3. Privacy, Activity & Social Controls',
        summary: 'Private account, last seen, read receipts, ghost mode, messaging & blocked',
        headerIcon: <Lock className="h-4 w-4 text-emerald-400" />,
        items: [
          {
            id: 'follow-requests',
            title: 'Follow Requests',
            subtitle: 'Approve or decline pending follower requests',
            icon: <UserPlus className="h-4 w-4 text-cyan-500" />,
            href: '/settings/privacy/followers',
            badge: pendingRequestsCount > 0 ? String(pendingRequestsCount) : undefined,
            keywords: 'follow requests pending followers approve private account activity last seen read receipts ghost mode message tag discovery',
          },
          {
            id: 'blocked-users',
            title: 'Blocked Users, 2FA & Safety Controls',
            subtitle: `${blockedUsers.length} blocked ${blockedUsers.length === 1 ? 'account' : 'accounts'} • 2FA & AI telemetry privacy`,
            icon: <Ban className="h-4 w-4 text-rose-500" />,
            href: '/settings/privacy',
            keywords: 'blocked restricted muted users privacy interactions messages tags telemetry 2fa',
          },
        ],
      },
      {
        id: 'experience',
        title: '4. Dark Mode, Display, Media & Cache',
        summary: 'Dark/Light theme, language, 3D gifts, auto-play, HD uploads, cache & alerts',
        headerIcon: <SlidersHorizontal className="h-4 w-4 text-violet-400" />,
        items: [
          {
            id: 'personal-preferences-hub',
            title: 'All Personal Settings (Privacy, Dark Mode, Media & Cache)',
            subtitle: 'Standalone view of all your display, media quality, HD uploads & cache controls',
            icon: <SlidersHorizontal className="h-4 w-4 text-indigo-400" />,
            href: '/settings/preferences',
            keywords: 'dark light theme language media quality hd uploads autoplay data saver cache live audio mute',
          },
          {
            id: 'push-notifications-inline',
            title: 'Push Notifications',
            subtitle:
              pushPermission === 'granted'
                ? 'Enabled — alerts active for messages, replies & live streams'
                : pushPermission === 'denied'
                ? 'Blocked in browser site settings'
                : pushPermission === 'unsupported'
                ? 'Not supported in this browser'
                : 'Opt-in alerts for messages, replies & live rooms',
            icon: <Bell className="h-4 w-4 text-indigo-500" />,
            badge: pushPermission === 'granted' ? 'On' : undefined,
            rightSlot:
              pushPermission === 'default' ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={enablingPush}
                  onClick={handleEnablePush}
                  className="h-7 px-3 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white"
                >
                  {enablingPush ? 'Enabling...' : 'Enable'}
                </Button>
              ) : undefined,
            href: pushPermission !== 'default' ? '/settings/permissions' : undefined,
            keywords: 'notifications push alerts sound live reminders',
          },
          {
            id: 'notification-sound-inline',
            title: 'Lonkind Notification Sound',
            subtitle: notifSoundEnabled
              ? 'Custom chime plays when alerts arrive while Lonkind is open'
              : 'Muted — foreground alerts arrive silently',
            icon: notifSoundEnabled ? (
              <Volume2 className="h-4 w-4 text-indigo-500" />
            ) : (
              <VolumeX className="h-4 w-4 text-muted-foreground" />
            ),
            rightSlot: (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void playNotificationSound({ force: true });
                    toast({
                      title: 'Lonkind Notification Sound',
                      description: 'Playing your custom foreground alert chime.',
                    });
                  }}
                  className="h-7 px-2.5 rounded-lg text-[11px] font-semibold"
                >
                  Test
                </Button>
                <Switch
                  checked={notifSoundEnabled}
                  onCheckedChange={(checked) => {
                    setNotifSoundEnabled(checked);
                    setNotificationSoundMuted(!checked);
                    if (checked) {
                      void playNotificationSound({ force: true });
                    }
                    toast({
                      title: checked ? 'Notification Sound Enabled' : 'Notification Sound Muted',
                      description: checked
                        ? 'Custom chime will play for new foreground alerts.'
                        : 'In-app alerts are now muted.',
                    });
                  }}
                  aria-label="Toggle Notification Sound"
                />
              </div>
            ),
            keywords: 'notification sound chime audio alert tone mute ringtone test',
          },
          {
            id: 'network-advanced',
            title: 'Network Speed & Offline Queue',
            subtitle: 'Live connection test, background sync frequency & offline retries',
            icon: <SlidersHorizontal className="h-4 w-4 text-cyan-500" />,
            href: '/settings/network',
            keywords: 'network cache clear storage speed test video quality background sync',
          },
          {
            id: 'live-permissions',
            title: 'Camera, Microphone & Live Permissions',
            subtitle: 'Manage device permissions for live streams and calls',
            icon: <Radio className="h-4 w-4 text-rose-500" />,
            href: '/settings/permissions',
            keywords: 'live stream camera microphone permissions studio preferences',
          },
        ],
      },
      {
        id: 'legal',
        title: '5. Legal, Policies & Support',
        summary: 'Help Center, support tickets, Terms, Privacy Policy, Refunds & About',
        headerIcon: <Scale className="h-4 w-4 text-sky-400" />,
        items: [
          {
            id: 'safety-rules-link',
            title: 'Safety & Community Rules',
            subtitle: '13+ age rule, zero tolerance for child exploitation & 24h reviews',
            icon: <ShieldAlert className="h-4 w-4 text-rose-500" />,
            href: '/settings/safety',
            keywords: 'safety community rules child safety 13+ report block mute guidelines',
          },
          {
            id: 'help-center',
            title: 'Help & Support Center',
            subtitle: 'FAQs, support@lonkind.com & contact form',
            icon: <HelpCircle className="h-4 w-4 text-sky-500" />,
            href: '/contact',
            keywords: 'help support contact faq email',
          },
          {
            id: 'support-ticket-hub',
            title: 'Submit a Support Ticket',
            subtitle: 'In-app help hub, status updates & privacy requests',
            icon: <Mail className="h-4 w-4 text-indigo-400" />,
            href: '/settings/support',
            keywords: 'support ticket complaint help report submit',
          },
          {
            id: 'terms-link',
            title: 'Terms of Service (v3.6)',
            subtitle: 'Nigerian Governing Law, 18+ rules, Marketplace & Virtual Coins',
            icon: <Scale className="h-4 w-4 text-muted-foreground" />,
            href: '/terms',
            keywords: 'terms of service legal rules nigeria governing law',
          },
          {
            id: 'privacy-link',
            title: 'Privacy Policy (v3.6)',
            subtitle: 'NDPA 2023, Firebase security, global rights & data deletion',
            icon: <FileText className="h-4 w-4 text-muted-foreground" />,
            href: '/privacy',
            keywords: 'privacy policy ndpa gdpr ccpa data',
          },
          {
            id: 'refund-link',
            title: 'Virtual Coins, Gifts, Ads & Refund Policy',
            subtitle: 'PCI-DSS security, 20% bonus, Diamonds, ads & refund rules',
            icon: <Coins className="h-4 w-4 text-amber-500" />,
            href: '/refund-policy',
            keywords: 'virtual coins gifts ads refund policy bonus flutterwave payouts chargeback diamonds',
          },
          {
            id: 'about-lonkind',
            title: 'About Lonkind Technologies',
            subtitle: 'Global creator platform (CAC, Federal Republic of Nigeria)',
            icon: <Info className="h-4 w-4 text-primary" />,
            href: '/about',
            keywords: 'about lonkind technologies company cac nigeria global',
          },
        ],
      },
    ];
  }, [
    currentUser,
    savedPostIds.size,
    pendingRequestsCount,
    blockedUsers.length,
    pushPermission,
    enablingPush,
    notifSoundEnabled,
    isSuperAdmin,
    onPasswordReset,
    onOpenPhoneVerification,
  ]);

  if (!currentUser) {
    return (
      <div className="space-y-4">
        <SettingsRowSkeleton count={4} />
        <SettingsRowSkeleton count={4} />
      </div>
    );
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleGroups = groups
    .filter((group) => normalizedQuery !== '' || activeCategory === 'all' || group.id === activeCategory)
    .map((group) => ({
      ...group,
      items: normalizedQuery
        ? group.items.filter(
            (item) =>
              item.title.toLowerCase().includes(normalizedQuery) ||
              item.subtitle.toLowerCase().includes(normalizedQuery) ||
              item.keywords.toLowerCase().includes(normalizedQuery)
          )
        : group.items,
    }))
    .filter((group) => group.items.length > 0);

  return (
    <div className="space-y-4">
      {/* Unified Account, Profile & Wallet Summary Card */}
      <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <Link
            href={`/profile/${currentUser.handle || currentUser.uid}`}
            className="flex items-center gap-3 min-w-0 flex-1 group"
          >
            <Avatar className="h-12 w-12 border border-border/60 shrink-0 group-hover:ring-2 group-hover:ring-indigo-500/60 transition-all">
              <AvatarImage src={currentUser.avatarUrl} alt={currentUser.name} />
              <AvatarFallback>{currentUser.name?.charAt(0) || 'L'}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="font-extrabold text-sm sm:text-base truncate flex items-center gap-1.5 group-hover:text-indigo-400 transition-colors">
                {currentUser.name}
                <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
              </p>
              <p className="text-xs text-muted-foreground truncate">
                @{currentUser.handle} • View Profile
              </p>
            </div>
          </Link>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setIsEditProfileOpen(true)}
            className="rounded-xl h-8 px-3 text-xs font-bold gap-1.5 shrink-0"
          >
            <Camera className="h-3.5 w-3.5 text-indigo-400" />
            Edit Profile
          </Button>
        </div>

        {/* Instant Wallet Balance & Quick Actions Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-border/50">
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1 font-bold text-amber-500">
              <Coins className="h-3.5 w-3.5" />
              {(currentUser.coins || 0).toLocaleString()} Coins
            </span>
            <span className="inline-flex items-center gap-1 font-bold text-cyan-400">
              <Gem className="h-3.5 w-3.5" />
              {(currentUser.diamonds || 0).toLocaleString()} Diamonds
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Link href="/settings/wallet">
              <Button size="sm" variant="secondary" className="rounded-lg h-7 px-2.5 text-[11px] font-bold gap-1">
                <Wallet className="h-3 w-3 text-emerald-500" />
                Wallet
              </Button>
            </Link>
            <Link href="/settings/promotions">
              <Button size="sm" className="rounded-lg h-7 px-2.5 text-[11px] font-bold gap-1 bg-amber-500 hover:bg-amber-600 text-black">
                <Megaphone className="h-3 w-3" />
                Promote
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {/* Live Instant Search Bar */}
      <div className="relative">
        <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search any setting (Profile, Cover, Wallet, 2FA, Privacy, Data Saver)..."
          className="h-10 pl-10 pr-9 rounded-xl bg-card border-border/70 text-sm"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Clean Category Filter Pills (All Relevant Settings Organized in One Hub) */}
      {!normalizedQuery && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {CATEGORY_TABS.map((tab) => {
            const active = activeCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveCategory(tab.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors border ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                    : 'bg-card text-muted-foreground border-border/70 hover:text-foreground hover:bg-muted/50'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Unified Click-to-Open Collapsible Settings Groups */}
      {visibleGroups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/70 p-8 text-center text-sm text-muted-foreground">
          No settings match &ldquo;{searchQuery}&rdquo;. Try another keyword.
        </div>
      ) : (
        visibleGroups.map((group) => {
          const isOpen =
            normalizedQuery !== '' ||
            activeCategory !== 'all' ||
            Boolean(expandedGroups[group.id]);

          return (
            <Card key={group.id} className="rounded-2xl border-border/70 overflow-hidden shadow-sm">
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isOpen}
                className="w-full px-4 py-3.5 bg-muted/25 hover:bg-muted/40 transition-colors flex items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-background/80 border border-border/60 flex items-center justify-center shrink-0">
                    {group.headerIcon}
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="text-sm font-extrabold text-foreground">
                      {group.title}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">
                      {group.summary}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="secondary" className="text-[10px] font-bold px-2 py-0.5 rounded-full">
                    {isOpen ? 'Open' : 'Tap to open'}
                  </Badge>
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4 text-indigo-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  )}
                </div>
              </button>

              {isOpen && (
                <CardContent className="p-0 border-t border-border/50">
                  {group.id === 'privacy' && (
                    <div className="p-3 bg-muted/10 border-b border-border/50">
                      <PrivacyAndActivityGroupCard
                        settings={userSettings}
                        isSaving={isSavingUserSettings}
                        updateSettings={updateUserSettings}
                      />
                    </div>
                  )}
                  {group.id === 'experience' && (
                    <div className="p-3 bg-muted/10 border-b border-border/50">
                      <DisplayMediaAndCacheGroupCard
                        settings={userSettings}
                        isSaving={isSavingUserSettings}
                        updateSettings={updateUserSettings}
                      />
                    </div>
                  )}
                  <div className="divide-y divide-border/50">
                    {group.items.map((item) => {
                      const rowInner = (
                        <div className="min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="h-9 w-9 rounded-xl bg-muted/50 border border-border/60 flex items-center justify-center shrink-0">
                              {item.icon}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`text-sm font-bold truncate ${
                                  item.danger ? 'text-rose-500' : 'text-foreground'
                                }`}
                              >
                                {item.title}
                              </p>
                              <p className="text-xs text-muted-foreground truncate">{item.subtitle}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {item.badge && (
                              <Badge
                                variant="secondary"
                                className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                              >
                                {item.badge}
                              </Badge>
                            )}
                            {item.rightSlot ? (
                              item.rightSlot
                            ) : item.href || item.onClick ? (
                              <ChevronRight className="h-4 w-4 text-muted-foreground" />
                            ) : null}
                          </div>
                        </div>
                      );

                      if (item.href) {
                        return (
                          <Link key={item.id} href={item.href} className="block">
                            {rowInner}
                          </Link>
                        );
                      }

                      if (item.onClick) {
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={item.onClick}
                            className="w-full text-left block"
                          >
                            {rowInner}
                          </button>
                        );
                      }

                      return <div key={item.id}>{rowInner}</div>;
                    })}
                  </div>
                </CardContent>
              )}
            </Card>
          );
        })
      )}

      {/* Sign Out Button & Footer Copyright */}
      <div className="pt-2 space-y-4">
        <Button
          type="button"
          variant="outline"
          onClick={onSignOut}
          className="w-full h-11 rounded-xl font-bold text-rose-500 border-rose-500/35 hover:bg-rose-500/10 gap-2"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </Button>
        <p className="text-center text-[11px] text-muted-foreground">
          © 2026 Lonkind Technologies (CAC, Nigeria). All rights reserved.
        </p>
      </div>

      {/* Inline Edit Profile Dialog (Photo, Cover, Bio, Handle, Business URL) */}
      {isEditProfileOpen && (
        <EditProfileDialog
          isOpen={isEditProfileOpen}
          onOpenChange={setIsEditProfileOpen}
          currentUser={currentUser}
          onSave={handleSaveProfileFromSettings}
        />
      )}

      {/* Permanent Account Deletion Confirmation Dialog */}
      <AlertDialog open={isDeleteConfirmOpen} onOpenChange={setIsDeleteConfirmOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your Lonkind account permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              This action permanently deletes your profile and login account and cannot be undone.
              Any remaining Coin or Diamond balances should be settled before deleting.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void onDeleteAccount()}
              className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              Delete Account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
