'use client';

import React, { useState, useEffect, useCallback, useRef, Suspense, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { MessageSquare, Search, Bell, Home, User, Sparkles, Loader2, Lightbulb, Heart, UserPlus, Cog, Video, LogOut, Bookmark, Users, Wand2, Mic, BrainCircuit, DollarSign, BadgeCheck, Compass, FileText, Radio, MapPin, Wallet, UserCheck, Trophy, ShieldAlert, ArrowLeft, Menu, Check, Store, Swords, Volume2, VolumeX, RefreshCw, X } from 'lucide-react';
import { PullToRefresh } from '@/components/ui/pull-to-refresh';
import type { Post, ReactionType } from './post-card';
import { Input } from '@/components/ui/input';
import { db, storage, auth } from '@/lib/firebase';
import { collection, addDoc, getDocs, doc, updateDoc, increment, serverTimestamp, query, orderBy, getDoc, writeBatch, where, limit, onSnapshot, collectionGroup, deleteDoc, setDoc, runTransaction } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { type User as FirebaseUser, updateProfile, deleteUser } from 'firebase/auth';
import Link from 'next/link';
import { requestNotificationPermission, setupForegroundMessageListener } from '@/lib/fcm';
import {
    initNotificationAudioUnlock,
    playNotificationSound,
    isNotificationSoundMuted,
    setNotificationSoundMuted,
    subscribeNotificationSoundPref,
} from '@/lib/notification-sound';
import { sendClientPushNotification } from '@/lib/push-client';
import { NotificationPermission } from '@/components/NotificationPermission';
import { runPrePublishSafetyCheck } from '@/lib/pre-publish-moderation-client';
import Image from 'next/image';
import { toast } from '@/hooks/use-toast';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { formatDistanceToNow } from 'date-fns';
import dynamic from 'next/dynamic';

const Joyride = dynamic<any>(() => import('react-joyride').then(mod => mod.Joyride as any), { ssr: false });
const DayOneOnboardingCard = dynamic(
  () => import('./day-one-onboarding-card').then((m) => m.DayOneOnboardingCard),
  { ssr: false }
);
import { stopLonkindAiSpeech } from '@/lib/lonkind-ai-voice';

import type { ProfileData } from './edit-profile-dialog';
import HomeFeed from './home-feed';
import type { ScheduledStreamDoc } from './upcoming-lives-banner';

import { DockedChatProvider, useDockedChat } from './docked-chat-context';

// Dynamically code-split heavy overlays & secondary screens so initial Home Feed paints fast
const SuperGiftOverlay = dynamic(() => import('./super-gift-overlay'), { ssr: false });
const DeviceApprovalPrompt = dynamic(
  () => import('./device-approval-prompt').then((m) => m.DeviceApprovalPrompt),
  { ssr: false }
);
const DockedChatContainer = dynamic(() => import('./docked-chat-container'), { ssr: false });
const AccountSecurityDialog = dynamic(
  () => import('./account-security-dialog').then((m) => m.AccountSecurityDialog),
  { ssr: false }
);

// ✅ Decoupled Import Architecture
import { postAuthedJson } from '@/lib/authed-fetch';
import type { SearchPostsOutput } from '@/ai/flows/search-posts';
import { recommendationTracker } from '@/lib/recommendation-tracker';

import { Separator } from '../ui/separator';
import { useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { compressImage } from '@/lib/image-compression';
import SkeletonCard from './skeleton-card';
import { LonkindLoader } from '@/components/ui/lonkind-loader';
import { VerifiedBadge, isVerifiedAccount } from '@/components/ui/verified-badge';

const LoadingComponent = () => <LonkindLoader variant="inline" label="Loading view..." />;

const MobileNavItem = ({
    icon: Icon,
    label,
    active,
    onClick,
    onPreload,
    href,
    badge,
}: {
    icon: any;
    label: string;
    active: boolean;
    onClick?: () => void;
    onPreload?: () => void;
    href?: string;
    badge?: React.ReactNode;
}) => {
    const content = (
        <div
            className={cn(
                "relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl transition-transform duration-150 active:scale-[0.92] select-none",
                active ? "text-indigo-400" : "text-muted-foreground hover:text-foreground"
            )}
        >
            {active && (
                <span className="absolute -top-1.5 w-6 h-0.5 rounded-full bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.8)]" />
            )}
            <div className="relative">
                <Icon className={cn("h-5 w-5 transition-transform duration-150", active ? "scale-110" : "scale-100")} />
                {badge}
            </div>
            <span className={cn("text-[10px] leading-tight tracking-tight whitespace-nowrap", active ? "font-bold text-indigo-400" : "font-medium")}>
                {label}
            </span>
        </div>
    );

    if (href) {
        return (
            <Link href={href} prefetch={true} className="flex items-center justify-center w-full" aria-label={label}>
                {content}
            </Link>
        );
    }

    return (
        <button
            type="button"
            onClick={onClick}
            onPointerEnter={onPreload}
            onTouchStart={onPreload}
            className="flex items-center justify-center w-full"
            aria-label={label}
        >
            {content}
        </button>
    );
};

import {
  FeedCardSkeleton,
  LiveStreamGridSkeleton,
  ProfileHeaderSkeleton,
  WalletBalanceSkeleton,
  SettingsRowSkeleton,
} from '@/components/ui/skeletons';

const PersonalAiView = dynamic(() => import('./personal-ai-view'), { loading: () => <SettingsRowSkeleton count={4} />, ssr: false });
const AICommandCenterView = dynamic(() => import('./ai-command-center-view'), { loading: () => <SettingsRowSkeleton count={4} />, ssr: false });
const LeaderboardView = dynamic(() => import('./leaderboard-view'), { loading: () => <SettingsRowSkeleton count={5} />, ssr: false });
const MessagingView = dynamic(() => import('./messaging-view').then(mod => mod.default), { loading: () => <SettingsRowSkeleton count={5} />, ssr: false });
const SettingsView = dynamic(() => import('./settings-view').then(mod => mod.default), { loading: () => <SettingsRowSkeleton count={5} />, ssr: false });
const VideosView = dynamic(() => import('./videos-view').then(mod => mod.default), { loading: () => <LiveStreamGridSkeleton count={4} />, ssr: false });
const SavedView = dynamic(() => import('./saved-view').then(mod => mod.default), { loading: () => <FeedCardSkeleton />, ssr: false });
const ExploreView = dynamic(() => import('./explore-view').then(mod => mod.default), { loading: () => <LiveStreamGridSkeleton count={6} />, ssr: false });
const GroupsView = dynamic(() => import('./groups-view').then(mod => mod.default), { loading: () => <SettingsRowSkeleton count={4} />, ssr: false });
const SpacesView = dynamic(() => import('./spaces-view').then(mod => mod.default), { loading: () => <LiveStreamGridSkeleton count={4} />, ssr: false });
const NearbyView = dynamic(() => import('./nearby-view').then(mod => mod.default), { loading: () => <LiveStreamGridSkeleton count={4} />, ssr: false });
const CommentSheet = dynamic(() => import('./comment-sheet').then(mod => mod.default), { ssr: false });
const AdminDashboardView = dynamic(() => import('./admin-dashboard-view').then(mod => mod.default), { loading: () => <SettingsRowSkeleton count={5} />, ssr: false });
const FriendsView = dynamic(() => import('./friends-view').then(mod => mod.default), { loading: () => <SettingsRowSkeleton count={5} />, ssr: false });
const GroupDetailsView = dynamic(() => import('./group-details-view').then(mod => mod.default), { loading: () => <FeedCardSkeleton />, ssr: false });
const WalletView = dynamic(() => import('./wallet-view').then(mod => mod.default), { loading: () => <WalletBalanceSkeleton />, ssr: false });
const ProfileView = dynamic(() => import('./profile-view').then(mod => mod.default), { loading: () => <ProfileHeaderSkeleton />, ssr: false });
const SuggestionsPage = dynamic(() => import('@/app/suggestions/page').then(m => m.default), { loading: () => <SettingsRowSkeleton count={5} />, ssr: false });
const FriendRequestsPage = dynamic(() => import('@/app/friend-requests/page').then(m => m.default), { loading: () => <SettingsRowSkeleton count={4} />, ssr: false });
const LiveStreamView = dynamic(() => import('./live-stream-view'), { loading: () => <LiveStreamGridSkeleton count={4} />, ssr: false });
const CreatorMatchingView = dynamic(() => import('./creator-matching-view'), { loading: () => <LiveStreamGridSkeleton count={4} />, ssr: false });
const TopicHangoutsView = dynamic(() => import('./topic-hangouts-view'), { loading: () => <SettingsRowSkeleton count={4} />, ssr: false });

// Background & Hover/Touch Chunk Preloader Registry for Native-Speed Tab Switching
const VIEW_CHUNK_LOADERS: Partial<Record<View, () => Promise<unknown>>> = {
  explore: () => import('./explore-view'),
  messages: () => import('./messaging-view'),
  profile: () => import('./profile-view'),
  friends: () => import('./friends-view'),
  videos: () => import('./videos-view'),
  wallet: () => import('./wallet-view'),
  'personal-ai': () => import('./personal-ai-view'),
  settings: () => import('./settings-view'),
  groups: () => import('./groups-view'),
  saved: () => import('./saved-view'),
  live: () => import('./live-stream-view'),
  matching: () => import('./creator-matching-view'),
  hangouts: () => import('./topic-hangouts-view'),
  leaderboard: () => import('./leaderboard-view'),
  admin: () => import('./admin-dashboard-view'),
};
const preloadedViewChunks = new Set<View>();

function preloadViewChunk(view: View) {
  if (preloadedViewChunks.has(view)) return;
  const loader = VIEW_CHUNK_LOADERS[view];
  if (!loader) return;
  preloadedViewChunks.add(view);
  loader().catch(() => {
    preloadedViewChunks.delete(view);
  });
}

type SocialDashboardProps = {
  user: FirebaseUser;
  onSignOut: () => void;
};

type View = 'home' | 'explore' | 'groups' | 'friends' | 'suggestions' | 'friend-requests' | 'messages' | 'videos' | 'saved' | 'settings' | 'ai-command-center' | 'personal-ai' | 'story-writer' | 'spaces' | 'nearby' | 'group-details' | 'wallet' | 'profile' | 'leaderboard' | 'admin' | 'live' | 'matching' | 'hangouts';

export interface SuggestedUser {
    id: string;
    name: string;
    handle: string;
    uid: string;
    avatarUrl: string;
    isProfessional?: boolean;
}

export interface BlockedUser {
    uid: string;
    name: string;
    handle: string;
}

export interface MutedUser {
    uid: string;
}

interface SearchResultUser {
    uid: string;
    name: string;
    handle: string;
    avatarUrl: string;
}

export interface NotificationFromUser {
    uid: string;
    name: string;
    handle: string;
    avatarUrl: string;
}

export interface Notification {
    id: string;
    type: 'friend_request' | 'friend_request_accepted' | 'follow_request_accepted' | 'new_reaction' | 'new_comment' | 'new_message' | 'group_post' | 'group_invite' | 'group_call' | 'new_follower' | 'payout_approved' | 'payout_rejected' | 'scheduled_live_started' | 'creator_match' | 'creator_match_interest' | 'admin_broadcast';
    fromUser?: NotificationFromUser;
    title?: string;
    postId?: string;
    commentId?: string;
    reactionType?: ReactionType;
    commentText?: string;
    timestamp: any;
    read: boolean;
    postAuthorHandle?: string;
    conversationId?: string;
    messageSnippet?: string;
    groupId?: string;
    groupName?: string;
    // Scheduled live notification fields
    scheduleId?: string;
    streamId?: string;
    hostUid?: string;
    streamTitle?: string;
    message?: string;
    // Payout fields
    amount?: number;
    currency?: string;
    reason?: string;
}

export interface CurrentUser {
    name: string;
    avatarUrl: string;
    coverUrl?: string;
    handle: string;
    uid: string;
    email: string;
    isProfessional?: boolean;
    bio?: string;
    businessUrl?: string;
    balance?: number;
    coins?: number;
    diamonds?: number;
    hasMadeFirstPurchase?: boolean;
    followerPrivacy?: 'public' | 'private';
    hasCompletedTour?: boolean;
}

// Sub-Module: Clean Navigation Sidebar Button Binding Interface
interface NavigationItemProps {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    onClick: () => void;
    onPreload?: () => void;
    badgeCount?: number;
    badgeText?: string;
    badgeVariant?: 'default' | 'live';
    id?: string;
}
function NavigationItem({ label, icon: Icon, active, onClick, onPreload, badgeCount, badgeText, badgeVariant, id }: NavigationItemProps) {
    return (
        <Button
            id={id}
            variant="ghost"
            onClick={onClick}
            onPointerEnter={onPreload}
            onTouchStart={onPreload}
            className={cn(
                "w-full justify-start gap-3.5 h-10 px-3 rounded-xl font-medium text-sm transition-all duration-150 active:scale-[0.97] relative group",
                active 
                    ? "bg-indigo-600 hover:bg-indigo-600 text-white shadow-md shadow-indigo-600/10" 
                    : "text-muted-foreground hover:text-foreground hover:bg-accent border border-transparent hover:border-border/40"
            )}
        >
            <Icon className={cn("h-4 w-4 transition-transform group-hover:scale-105 duration-200", active ? "text-white" : "text-slate-400 group-hover:text-slate-200")} />
            <span className="truncate">{label}</span>
            {badgeVariant === 'live' && badgeText && (
                <span className="absolute right-3 top-2.5 bg-rose-600 text-white text-[10px] font-extrabold h-5 px-2 rounded-full flex items-center justify-center shadow-md animate-pulse">
                    <span className="h-1.5 w-1.5 rounded-full bg-white mr-1 animate-ping" />
                    {badgeText}
                </span>
            )}
            {badgeVariant !== 'live' && badgeCount !== undefined && badgeCount > 0 && (
                <span className="absolute right-3 top-2.5 bg-indigo-500 text-white text-[10px] font-bold h-5 px-1.5 rounded-full flex items-center justify-center min-w-[20px] shadow-sm">
                    {badgeCount}
                </span>
            )}
        </Button>
    );
}

// Sub-Module: Clean Isolation wrapper for popover layout components dropdown fields
function DropdownMenuWrapper({ currentUser, onSignOut, changeView }: { currentUser: CurrentUser | null; onSignOut: () => void; changeView: (view: View) => void }) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="relative h-9 w-9 rounded-xl p-0 overflow-hidden border border-slate-800 hover:border-slate-700 transition-all">
                    <Avatar className="h-full w-full rounded-none">
                        {/* ✅ Total strict fallback chaining to safely handle initial loading state values */}
                        <AvatarImage src={currentUser?.avatarUrl || undefined} alt={currentUser?.name || 'User'} />
                        <AvatarFallback className="bg-secondary text-secondary-foreground font-medium text-xs rounded-none">{currentUser?.name ? currentUser.name.charAt(0) : 'U'}</AvatarFallback>
                    </Avatar>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56 bg-popover border-border text-popover-foreground p-1.5 rounded-xl shadow-2xl z-50" align="end">
                <DropdownMenuLabel
                    onClick={() => changeView('profile')}
                    className="px-2.5 py-2 flex flex-col min-w-0 cursor-pointer hover:bg-slate-800/50 rounded-lg transition-colors"
                >
                    <span className="text-sm font-semibold text-slate-200 truncate">{currentUser?.name || 'Loading profile...'}</span>
                    <span className="text-xs text-indigo-400 truncate">@{currentUser?.handle || 'user'} • View Profile</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-slate-800/60" />
                <DropdownMenuItem onClick={() => changeView('profile')} className="gap-2 px-2.5 py-2 text-xs rounded-lg cursor-pointer text-slate-300 focus:bg-slate-800 focus:text-white transition-colors">
                    <User className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                    <div className="flex flex-col min-w-0">
                        <span className="font-medium">View My Profile</span>
                        <span className="text-[10px] text-slate-400 truncate">Posts, photo, cover &amp; bio</span>
                    </div>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => changeView('matching')} className="gap-2 px-2.5 py-2 text-xs rounded-lg cursor-pointer text-slate-300 focus:bg-slate-800 focus:text-white transition-colors">
                    <Swords className="h-3.5 w-3.5 text-fuchsia-400 shrink-0" />
                    <div className="flex flex-col min-w-0">
                        <span className="font-medium">Creator Matching</span>
                        <span className="text-[10px] text-slate-400 truncate">Find Live Co-Hosts &amp; PK partners</span>
                    </div>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="gap-2 px-2.5 py-2 text-xs rounded-lg cursor-pointer text-slate-300 focus:bg-slate-800 focus:text-white transition-colors">
                    <Link href="/marketplace">
                        <Store className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> Marketplace &amp; VIP
                    </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="gap-2 px-2.5 py-2 text-xs rounded-lg cursor-pointer text-slate-300 focus:bg-slate-800 focus:text-white transition-colors">
                    <Link href="/settings">
                        <Cog className="h-3.5 w-3.5 shrink-0" /> Settings, Wallet &amp; Saved
                    </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-slate-800/60" />
                <DropdownMenuItem onClick={onSignOut} className="gap-2 px-2.5 py-2 text-xs rounded-lg cursor-pointer text-rose-400 focus:bg-rose-950/40 focus:text-rose-300 transition-colors">
                    <LogOut className="h-3.5 w-3.5" /> Log Out Account
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function SocialDashboardInternal({ user, onSignOut }: SocialDashboardProps) {
  const searchParams = useSearchParams();
  const [currentView, setCurrentView] = useState<View>('home');
  const [isPendingView, startViewTransition] = useTransition();
  // Keep visited core tabs mounted in memory so switching Home / Explore / Messages / Friends / Profile is 0ms instant
  const [mountedCoreTabs, setMountedCoreTabs] = useState<Record<string, boolean>>({ home: true });
  const [initialConversationId, setInitialConversationId] = useState<string | undefined>(undefined);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const viewHistoryRef = React.useRef<Array<{ view: View; groupId: string | null }>>([]);
  const [selectedLiveHostUid, setSelectedLiveHostUid] = useState<string | null>(null);
  const [selectedScheduledStream, setSelectedScheduledStream] = useState<ScheduledStreamDoc | null>(null);
  const [activeLiveStreams, setActiveLiveStreams] = useState<any[]>([]);
  const [isAccountSecurityOpen, setIsAccountSecurityOpen] = useState(false);
  const [homeRefreshKey, setHomeRefreshKey] = useState(0);
  const [isRefreshingNotifs, setIsRefreshingNotifs] = useState(false);

  // Warm core navigation chunks during browser idle time right after Home Feed paints
  useEffect(() => {
    const warmCoreChunks = () => {
      preloadViewChunk('explore');
      preloadViewChunk('messages');
      preloadViewChunk('profile');
      preloadViewChunk('friends');
      preloadViewChunk('wallet');
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = (window as any).requestIdleCallback(warmCoreChunks, { timeout: 2500 });
      return () => (window as any).cancelIdleCallback?.(id);
    }
    const timer = setTimeout(warmCoreChunks, 1200);
    return () => clearTimeout(timer);
  }, []);

  // Ensure URL-driven views (e.g., ?view=explore) also mark the core tab mounted
  useEffect(() => {
    if (
      currentView === 'home' ||
      currentView === 'explore' ||
      currentView === 'messages' ||
      currentView === 'friends' ||
      currentView === 'profile'
    ) {
      setMountedCoreTabs((prev) => (prev[currentView] ? prev : { ...prev, [currentView]: true }));
    }
  }, [currentView]);

  // Real-time listener for active streams (capped at 20 and shared with HomeFeed to avoid duplicate reads)
  useEffect(() => {
    const streamsCol = collection(db, 'live_streams');
    const q = query(streamsCol, where('status', '==', 'active'), limit(20));
    const unsub = onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })).filter((s: any) => {
        if (s.status && s.status !== 'active') return false;
        const lastBeat =
          (s.updatedAt && typeof s.updatedAt.toDate === 'function' ? s.updatedAt.toDate().getTime() : 0) ||
          (s.startedAt && typeof s.startedAt.toDate === 'function' ? s.startedAt.toDate().getTime() : 0);
        // Hide abandoned/crashed streams whose host heartbeat stopped for > 2 minutes
        if (lastBeat > 0 && Date.now() - lastBeat > 2 * 60 * 1000) return false;
        return true;
      });
      setActiveLiveStreams(list);
    }, (err) => {
      console.warn("Dashboard active streams listener notice:", err);
    });
    return () => unsub();
  }, []);

  const activeLiveCount = activeLiveStreams.length;
  const [userReactions, setUserReactions] = useState<Map<string, ReactionType>>(new Map());
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(new Set());
  
  const [searchQuery, setSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<SearchResultUser[]>([]);
  const [postSearchResults, setPostSearchResults] = useState<SearchPostsOutput['posts']>([]);
  const [isSearchLoading, setIsSearchLoading] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>('unsupported');
  const [notifSoundMuted, setNotifSoundMuted] = useState(false);

  useEffect(() => {
    initNotificationAudioUnlock();
    setNotifSoundMuted(isNotificationSoundMuted());
    return subscribeNotificationSoundPref(setNotifSoundMuted);
  }, []);
  
  const [selectedPostForComments, setSelectedPostForComments] = useState<Post | null>(null);
  const [isLiveMinimized, setIsLiveMinimized] = useState(false);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const [topBannerAlert, setTopBannerAlert] = useState<{
    id: string;
    title: string;
    description: string;
    avatarUrl?: string;
    category: 'message' | 'comment' | 'follow' | 'reaction' | 'live' | 'general';
    notification?: Partial<Notification>;
    fcmData?: Record<string, string>;
  } | null>(null);
  const topBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sentFriendRequests, setSentFriendRequests] = useState<Set<string>>(new Set());

  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [mutedUsers, setMutedUsers] = useState<MutedUser[]>([]);
  const [exploreInitialSearchQuery, setExploreInitialSearchQuery] = useState('');

  const blockedUidsSet = React.useMemo(
    () => new Set(blockedUsers.map((b) => b.uid)),
    [blockedUsers]
  );
  const mutedUidsSet = React.useMemo(
    () => new Set(mutedUsers.map((m) => m.uid)),
    [mutedUsers]
  );
  const activeLiveUidsSet = React.useMemo(() => {
    const set = new Set<string>();
    activeLiveStreams.forEach((s) => {
      const uid = (s.hostUid || s.id || '').replace(/^live_/, '');
      if (uid) set.add(uid);
    });
    return set;
  }, [activeLiveStreams]);

  const [friendRequests, setFriendRequests] = useState<any[]>([]);
  const [friendSuggestions, setFriendSuggestions] = useState<any[]>([]);
  const [trendingHashtags, setTrendingHashtags] = useState<{tag: string, count: number}[]>([]);
  const [activeHashtag, setActiveHashtag] = useState<string | null>(null);
  const [myPosts, setMyPosts] = useState<Post[]>([]);

  useEffect(() => {
    if (!user?.uid || currentView !== 'profile') return;
    const postsQuery = query(collection(db, 'posts'), where('author.uid', '==', user.uid), limit(40));
    const unsub = onSnapshot(postsQuery, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Post));
      list.sort((a, b) => {
        const tA = a.timestamp?.toMillis ? a.timestamp.toMillis() : (a.timestamp?.seconds ? a.timestamp.seconds * 1000 : 0);
        const tB = b.timestamp?.toMillis ? b.timestamp.toMillis() : (b.timestamp?.seconds ? b.timestamp.seconds * 1000 : 0);
        return tB - tA;
      });
      setMyPosts(list);
    });
    return () => unsub();
  }, [user?.uid, currentView]);

  const searchContainerRef = useRef<HTMLDivElement>(null);

  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    setIsClient(true);
    const view = searchParams.get('view') as View;
    const conversationId = searchParams.get('conversationId');
    const groupId = searchParams.get('groupId');
    const tag = searchParams.get('hashtag') || searchParams.get('tag');
    const postParam = searchParams.get('post');
    const commentIdParam = searchParams.get('commentId');
    const liveHost = searchParams.get('live') || searchParams.get('host');
    const scheduleId = searchParams.get('scheduleId');

    if (scheduleId) {
      getDoc(doc(db, 'scheduled_streams', scheduleId))
        .then((snap) => {
          if (snap.exists()) {
            setSelectedScheduledStream({ id: snap.id, ...(snap.data() as Omit<ScheduledStreamDoc, 'id'>) });
          }
          setSelectedLiveHostUid(null);
          setCurrentView('live');
        })
        .catch(() => {
          setSelectedLiveHostUid(null);
          setCurrentView('live');
        });
      return;
    }

    if (liveHost) {
      setSelectedScheduledStream(null);
      setSelectedLiveHostUid(liveHost.replace(/^live_/, ''));
      setCurrentView('live');
      return;
    }

    if (tag) {
      setActiveHashtag(tag.startsWith('#') ? tag : `#${tag}`);
      setCurrentView('home');
    }
    if (view) {
      setCurrentView(view);
      // If mobile OS reloaded PWA while in a live room without ?live=, restore the saved hostUid
      if (view === 'live' && typeof window !== 'undefined') {
        try {
          const raw = window.sessionStorage.getItem('lonkind-live-resume');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (
              parsed &&
              parsed.hostUid &&
              Date.now() - Number(parsed.savedAt || 0) < 3 * 60 * 1000
            ) {
              setSelectedLiveHostUid(
                parsed.isHost ? null : String(parsed.hostUid).replace(/^live_/, '')
              );
            }
          }
        } catch {
          // Ignore storage errors
        }
      }
    }
    if (conversationId) {
      setInitialConversationId(conversationId);
    }
    if (groupId) {
      setActiveGroupId(groupId);
      setCurrentView('group-details');
    }
    if (postParam) {
      setHighlightedCommentId(commentIdParam || null);
      getDoc(doc(db, 'posts', postParam))
        .then((snap) => {
          if (snap.exists() && snap.data()?.isHidden !== true && snap.data()?.isDeleted !== true) {
            setSelectedPostForComments({ id: snap.id, ...snap.data() } as Post);
            setCurrentView('home');
          }
        })
        .catch(() => {});
    }

  }, [searchParams]);

  // Keep active live host synced in URL so mobile PWA tab resumes never kick users out of a live stream
  useEffect(() => {
    if (typeof window === 'undefined' || currentView !== 'live') return;
    const activeHost = (selectedLiveHostUid || user?.uid || '').replace(/^live_/, '');
    if (!activeHost) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('live') !== activeHost || url.searchParams.get('view') !== 'live') {
      url.searchParams.set('view', 'live');
      url.searchParams.set('live', activeHost);
      window.history.replaceState({}, '', url);
    }
  }, [currentView, selectedLiveHostUid, user?.uid]);

  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(() => {
    if (typeof window === 'undefined' || !user?.uid) return null;
    try {
      const raw =
        window.sessionStorage.getItem(`lonkind_user_shell_v1_${user.uid}`) ||
        window.localStorage.getItem(`lonkind_user_shell_v1_${user.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.uid === user.uid) return parsed as CurrentUser;
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });
  const [dayOneOnboardingDismissed, setDayOneOnboardingDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !user?.uid) return false;
    try {
      return window.localStorage.getItem(`lk-day1-v1:${user.uid}`) === '1';
    } catch {
      return false;
    }
  });
  const welcomeTriggeredRef = useRef(false);
  
    useEffect(() => {
        const userDocRef = doc(db, 'users', user.uid);
        const unsubscribe = onSnapshot(userDocRef, (docSnap) => {
            if (docSnap.exists()) {
                const userData = docSnap.data() as CurrentUser;
                setCurrentUser(userData);
                try {
                    if (typeof window !== 'undefined') {
                        const shellPayload = JSON.stringify({
                            uid: userData.uid || user.uid,
                            name: userData.name || user.displayName || 'User',
                            handle: userData.handle || 'user',
                            avatarUrl: userData.avatarUrl || '',
                            email: userData.email || user.email || '',
                            coins: userData.coins || 0,
                            diamonds: userData.diamonds || 0,
                            isProfessional: userData.isProfessional || false,
                            hasCompletedTour: userData.hasCompletedTour ?? true,
                            role: (userData as any).role,
                            isAdmin: (userData as any).isAdmin,
                            onboardingPersonalizationDone: (userData as any).onboardingPersonalizationDone,
                            interests: (userData as any).interests,
                        });
                        window.sessionStorage.setItem(`lonkind_user_shell_v1_${user.uid}`, shellPayload);
                        window.localStorage.setItem(`lonkind_user_shell_v1_${user.uid}`, shellPayload);
                    }
                } catch {
                    // Ignore storage quota errors
                }

                // Automatically trigger welcome pack once for non-admin new users
                const isSuperAdminAccount =
                    (userData as any)?.role === 'super_admin' || (userData as any)?.isAdmin === true;

                if (isSuperAdminAccount && !welcomeTriggeredRef.current) {
                    welcomeTriggeredRef.current = true;
                } else if (!(userData as any).welcomePackClaimed && !welcomeTriggeredRef.current) {
                    welcomeTriggeredRef.current = true;
                    user.getIdToken().then((token) => {
                        fetch('/api/onboarding/welcome-pack', {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${token}` },
                        }).catch(() => {});
                    }).catch(() => {});
                }
            } else {
                 setCurrentUser({
                    name: user.displayName || 'Anonymous',
                    avatarUrl: user.photoURL || `https://placehold.co/100x100.png?text=${(user.displayName || 'A').charAt(0)}`,
                    handle: user.email?.split('@')[0].toLowerCase() || 'user',
                    uid: user.uid,
                    email: user.email || '',
                    isProfessional: false,
                    bio: '',
                    businessUrl: '',
                    balance: 0,
                    coins: 0,
                    diamonds: 0,
                    hasCompletedTour: false,
                });
            }
        }, (error) => {
            console.error("onSnapshot Error:", error);
            toast({ variant: 'destructive', title: 'Database Error', description: error.message });
            // Fallback so it stops spinning
            setCurrentUser({
                name: user.displayName || 'Anonymous',
                avatarUrl: user.photoURL || `https://placehold.co/100x100.png?text=Err`,
                handle: 'error_user',
                uid: user.uid,
                email: user.email || '',
                isProfessional: false,
            });
        });
         return () => unsubscribe();
    }, [user.uid, user.displayName, user.photoURL, user.email]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
                setIsSearchFocused(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    const handleClearHashtag = useCallback(() => {
        setActiveHashtag(null);
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('hashtag');
            url.searchParams.delete('tag');
            window.history.pushState({}, '', url.toString());
        }
    }, []);

    // Listen for hashtag clicks from PostCard — wire them into feed & sync URL
    useEffect(() => {
        const handleHashtagSearch = (e: Event) => {
            const tag = (e as CustomEvent).detail as string; // e.g. "#lonkind"
            const clean = tag.replace(/^#/, '');
            if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.set('hashtag', clean);
                url.searchParams.delete('view');
                window.history.pushState({}, '', url.toString());
            }
            setActiveHashtag(tag.startsWith('#') ? tag : `#${tag}`);
            changeView('home');
        };
        window.addEventListener('lonkind:hashtag-search', handleHashtagSearch);
        return () => window.removeEventListener('lonkind:hashtag-search', handleHashtagSearch);
    }, []);
    
  const showTopPhoneBanner = useCallback(
    (payload: {
      id: string;
      title: string;
      description: string;
      avatarUrl?: string;
      category: 'message' | 'comment' | 'follow' | 'reaction' | 'live' | 'general';
      notification?: Partial<Notification>;
      fcmData?: Record<string, string>;
    }) => {
      if (topBannerTimerRef.current) {
        clearTimeout(topBannerTimerRef.current);
      }
      setTopBannerAlert(payload);
      topBannerTimerRef.current = setTimeout(() => {
        setTopBannerAlert((prev) => (prev?.id === payload.id ? null : prev));
      }, 6500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (topBannerTimerRef.current) clearTimeout(topBannerTimerRef.current);
    };
  }, []);

  const showTopBannerRef = useRef(showTopPhoneBanner);
  showTopBannerRef.current = showTopPhoneBanner;

    useEffect(() => {
        if (!currentUser?.uid) return;
        let cancelled = false;

        // Sync push permission state without triggering an unsolicited browser prompt on page load.
        // Only register FCM automatically if the user has already granted permission; otherwise wait
        // for an explicit user action (e.g. "Enable Push Alerts" in Notifications or "Remind Me" on Live).
        if (typeof window !== 'undefined' && 'Notification' in window) {
            setPushPermission(Notification.permission);
        } else {
            setPushPermission('unsupported');
        }

        let unsubForeground: (() => void) | null = null;
        const notifTimer = setTimeout(async () => {
            if (!cancelled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
                requestNotificationPermission(currentUser.uid);
                unsubForeground = await setupForegroundMessageListener((title, body, data) => {
                    const msgType = data?.type || '';
                    const category =
                        msgType === 'new_message'
                            ? 'message'
                            : msgType === 'new_comment'
                            ? 'comment'
                            : msgType === 'new_follower' || msgType === 'friend_request' || msgType === 'friend_request_accepted' || msgType === 'follow_request_accepted'
                            ? 'follow'
                            : msgType === 'new_reaction' || msgType === 'new_like'
                            ? 'reaction'
                            : msgType === 'scheduled_live_started'
                            ? 'live'
                            : 'general';
                    showTopBannerRef.current({
                        id: data?.notificationId || `fcm-${Date.now()}`,
                        title,
                        description: body,
                        category,
                        fcmData: data,
                    });
                });
            }
        }, 2000);

        // Keep only truly live-changing collections (notifications & friend requests) on real-time listeners.
        const notifsRef = collection(db, 'users', currentUser.uid, 'notifications');
        const q = query(notifsRef, orderBy('timestamp', 'desc'), limit(20));
        let isInitialNotifsSnapshot = true;
        const unsubNotifs = onSnapshot(q, (snapshot) => {
            const notifs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Notification));
            setNotifications(notifs);
            setUnreadNotifications(notifs.filter(n => !n.read).length);

            if (isInitialNotifsSnapshot) {
                isInitialNotifsSnapshot = false;
                return;
            }

            // Play Lonkind's custom notification chime & show a toast for newly arrived unread alerts
            const newlyAdded = snapshot
                .docChanges()
                .filter((change) => change.type === 'added')
                .map((change) => ({ id: change.doc.id, ...change.doc.data() } as Notification))
                .filter((n) => !n.read);

            if (newlyAdded.length > 0) {
                const latest = newlyAdded[0];
                const actor = latest.fromUser?.name || 'Lonkind';
                let title = 'New Notification';
                let description = latest.message || 'You have a new update on Lonkind.';
                let category: 'message' | 'comment' | 'follow' | 'reaction' | 'live' | 'general' = 'general';

                if (latest.type === 'new_reaction') {
                    title = 'New Reaction';
                    description = `${actor} reacted to your post.`;
                    category = 'reaction';
                } else if (latest.type === 'new_comment') {
                    title = `${actor} commented`;
                    description = latest.commentText ? `"${latest.commentText.slice(0, 70)}"` : 'Commented on your post.';
                    category = 'comment';
                } else if (latest.type === 'new_follower') {
                    title = 'New Follower';
                    description = `${actor} started following you.`;
                    category = 'follow';
                } else if (latest.type === 'friend_request') {
                    title = 'Follow Request';
                    description = `${actor} sent you a follow request.`;
                    category = 'follow';
                } else if (latest.type === 'friend_request_accepted' || latest.type === 'follow_request_accepted') {
                    title = 'Follow Request Accepted';
                    description = `${actor} accepted your follow request.`;
                    category = 'follow';
                } else if (latest.type === 'new_message') {
                    title = `New message from ${actor}`;
                    description = latest.messageSnippet ? `"${latest.messageSnippet.slice(0, 70)}"` : 'Sent you a message.';
                    category = 'message';
                } else if (latest.type === 'payout_approved') {
                    title = 'Payout Approved';
                    description = `Your payout of ${latest.currency || 'NGN'} ${latest.amount?.toLocaleString() || ''} has been processed.`;
                } else if (latest.type === 'payout_rejected') {
                    title = 'Payout Update';
                    description = latest.reason || 'Your payout request could not be processed.';
                } else if (latest.type === 'scheduled_live_started') {
                    title = `${actor} is LIVE now`;
                    description = latest.streamTitle || 'Tap to join the broadcast!';
                    category = 'live';
                } else if (latest.type === 'group_post') {
                    title = latest.groupName || 'Group Update';
                    description = `${actor} posted in ${latest.groupName || 'your group'}.`;
                } else if (latest.type === 'group_invite') {
                    title = `Group Invite: ${latest.groupName || 'Lonkind Group'}`;
                    description = latest.message || `${actor} invited you to join a group.`;
                } else if (latest.type === 'group_call') {
                    title = `${latest.groupName || 'Group'} Call Live`;
                    description = latest.message || `${actor} started a group call. Tap to join.`;
                    category = 'live';
                } else if (latest.type === 'admin_broadcast') {
                    title = latest.title || `Announcement from ${actor}`;
                    description = (latest.message || '').slice(0, 120) || 'Tap to view the message.';
                    category = 'message';
                }

                void playNotificationSound({ dedupeKey: latest.id });
                showTopBannerRef.current({
                    id: latest.id,
                    title,
                    description,
                    avatarUrl: latest.fromUser?.avatarUrl,
                    category,
                    notification: latest,
                });
            }
        });

        const friendRequestsRef = collection(db, 'users', currentUser.uid, 'friendRequests');
        const unsubRequests = onSnapshot(query(friendRequestsRef, limit(20)), (snapshot) => {
            const requests = snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() }));
            setFriendRequests(requests);
        });

        // Load slow-changing user sets via bounded one-shot getDocs (eliminates 4 permanent WebSocket listeners
        // including the expensive unbounded collectionGroup('reactions') listener; state updates optimistically on mutation).
        const loadBoundedUserState = async () => {
            try {
                const reactionsQuery = query(
                    collectionGroup(db, 'reactions'),
                    where('user.uid', '==', currentUser.uid),
                    limit(150)
                );
                const savedPostsQuery = query(collection(db, 'users', currentUser.uid, 'savedPosts'), limit(200));
                const blockedUsersQuery = query(collection(db, 'users', currentUser.uid, 'blockedUsers'), limit(200));
                const mutedUsersQuery = query(collection(db, 'users', currentUser.uid, 'mutedUsers'), limit(200));

                const [reactionsSnap, savedSnap, blockedSnap, mutedSnap] = await Promise.all([
                    getDocs(reactionsQuery).catch(() => null),
                    getDocs(savedPostsQuery).catch(() => null),
                    getDocs(blockedUsersQuery).catch(() => null),
                    getDocs(mutedUsersQuery).catch(() => null),
                ]);

                if (cancelled) return;

                if (reactionsSnap) {
                    const newReactions = new Map<string, ReactionType>();
                    reactionsSnap.forEach((d) => {
                        const parentPostId = d.ref.parent.parent?.id;
                        if (parentPostId) newReactions.set(parentPostId, d.data().type);
                    });
                    setUserReactions(newReactions);
                }
                if (savedSnap) {
                    setSavedPostIds(new Set(savedSnap.docs.map((d) => d.id)));
                }
                if (blockedSnap) {
                    setBlockedUsers(blockedSnap.docs.map((d) => ({ uid: d.id, ...d.data() } as BlockedUser)));
                }
                if (mutedSnap) {
                    setMutedUsers(mutedSnap.docs.map((d) => ({ uid: d.id, ...d.data() } as MutedUser)));
                }
            } catch {
                // Non-critical user preference prefetch
            }
        };

        const userStateTimer = setTimeout(loadBoundedUserState, 120);

        // Load slow-changing sidebar panels via deferred one-shot getDocs (cuts 2 always-on WebSocket listeners!)
        const loadSecondarySidebar = async () => {
            try {
                const usersRef = collection(db, 'users');
                const trendingRef = collection(db, 'trending_hashtags');
                const [usersSnap, trendingSnap] = await Promise.all([
                    getDocs(query(usersRef, limit(15))),
                    getDocs(query(trendingRef, orderBy('count', 'desc'), limit(5))),
                ]);
                if (cancelled) return;
                const suggestions = usersSnap.docs
                    .map(d => ({ uid: d.id, ...d.data() }))
                    .filter(u => u.uid !== currentUser.uid && !(u as any).isGroup && (u as any).type !== 'group' && (u as any).accountType !== 'group');
                setFriendSuggestions(suggestions.slice(0, 5));
                setTrendingHashtags(
                    trendingSnap.docs.map(d => ({ tag: d.id, count: d.data().count as number }))
                );
            } catch {
                // Non-critical sidebar data
            }
        };

        const sidebarTimer = setTimeout(loadSecondarySidebar, 300);

        return () => {
            cancelled = true;
            clearTimeout(notifTimer);
            clearTimeout(userStateTimer);
            clearTimeout(sidebarTimer);
            if (unsubForeground) unsubForeground();
            unsubNotifs();
            unsubRequests();
        };
    }, [currentUser?.uid]);
    
    useEffect(() => {
        const rawSearch = searchQuery.trim();
        if (rawSearch === '') {
            setUserSearchResults([]);
            setPostSearchResults([]);
            return;
        }

        const performSearch = async () => {
            setIsSearchLoading(true);
            const usersRef = collection(db, 'users');
            const cleanSearch = rawSearch.replace(/^@/, '').trim();
            const lowerSearch = cleanSearch.toLowerCase();
            const titleCaseWords = lowerSearch
                .split(/\s+/)
                .filter(Boolean)
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join(' ');

            const handleQuery = query(usersRef, where('handle', '>=', lowerSearch), where('handle', '<=', lowerSearch + '\uf8ff'), limit(5));
            const nameQuery = query(usersRef, where('name', '>=', cleanSearch), where('name', '<=', cleanSearch + '\uf8ff'), limit(5));
            const titleNameQuery =
                titleCaseWords && titleCaseWords !== cleanSearch
                    ? query(usersRef, where('name', '>=', titleCaseWords), where('name', '<=', titleCaseWords + '\uf8ff'), limit(5))
                    : null;

            try {
                const [handleSnapshot, nameSnapshot, titleNameSnapshot, peopleApiRes, postRes] = await Promise.all([
                    getDocs(handleQuery).catch(() => null),
                    getDocs(nameQuery).catch(() => null),
                    titleNameQuery ? getDocs(titleNameQuery).catch(() => null) : Promise.resolve(null),
                    fetch('/api/explore/search', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ query: rawSearch, scope: 'people', limit: 8 }),
                    })
                        .then((r) => (r.ok ? r.json() : null))
                        .catch(() => null),
                    postAuthedJson<SearchPostsOutput>('/api/posts/search', {
                        mode: 'keyword',
                        searchText: rawSearch,
                    }).catch(() => ({ ok: false, data: { posts: [] } })),
                ]);
                const postResults = postRes.data || { posts: [] };

                const usersMap = new Map<string, SearchResultUser>();
                const collectUser = (id: string, data: any) => {
                    if (!id || usersMap.has(id)) return;
                    if (data?.isGroup || data?.type === 'group' || data?.accountType === 'group' || data?.isBanned) return;
                    usersMap.set(id, { uid: id, ...data } as SearchResultUser);
                };

                handleSnapshot?.docs.forEach((d) => collectUser(d.id, d.data()));
                nameSnapshot?.docs.forEach((d) => collectUser(d.id, d.data()));
                titleNameSnapshot?.docs.forEach((d) => collectUser(d.id, d.data()));
                if (Array.isArray(peopleApiRes?.users)) {
                    peopleApiRes.users.forEach((u: any) => collectUser(u.uid, u));
                }

                setUserSearchResults(Array.from(usersMap.values()).slice(0, 8));
                setPostSearchResults(postResults.posts || []);

            } catch (error) {
                console.error("Error searching:", error);
            } finally {
                setIsSearchLoading(false);
            }
        };

        const debounceTimer = setTimeout(() => {
            performSearch();
        }, 250);

        return () => clearTimeout(debounceTimer);
    }, [searchQuery]);


    const handleReact = async (postId: string, reaction: ReactionType, authorUid: string) => {
        if (!currentUser) return;

        const postRef = doc(db, 'posts', postId);
        const reactionRef = doc(collection(postRef, 'reactions'), currentUser.uid);

        try {
            await runTransaction(db, async (transaction) => {
                const reactionDoc = await transaction.get(reactionRef);
                const postDoc = await transaction.get(postRef);

                if (!postDoc.exists()) {
                    throw "Post does not exist!";
                }

                const postData = postDoc.data() as Post;
                const existingReaction = reactionDoc.exists() ? reactionDoc.data().type : null;
                const newReactionsMap = new Map(userReactions);

                if (existingReaction === reaction) {
                    transaction.delete(reactionRef);
                    if (postData.reactions?.[reaction]) {
                        transaction.update(postRef, { [`reactions.${reaction}`]: increment(-1) });
                    }
                    newReactionsMap.delete(postId);
                } else { 
                    if (existingReaction) {
                         if (postData.reactions?.[existingReaction as ReactionType]) {
                            transaction.update(postRef, { [`reactions.${existingReaction}`]: increment(-1) });
                        }
                    }
                    transaction.set(reactionRef, {
                        type: reaction,
                        user: { name: currentUser.name, avatarUrl: currentUser.avatarUrl, handle: currentUser.handle, uid: currentUser.uid },
                        timestamp: serverTimestamp()
                    });
                    transaction.update(postRef, { [`reactions.${reaction}`]: increment(1) });
                    newReactionsMap.set(postId, reaction);
                    recommendationTracker.track(currentUser.uid, {
                        type: 'reaction',
                        post: { ...postData, id: postId },
                        postId,
                        authorUid,
                        reactionType: reaction,
                    });
                    
                    if (!existingReaction && authorUid !== currentUser.uid) {
                         const notificationRef = doc(collection(db, 'users', authorUid, 'notifications'));
                         transaction.set(notificationRef, {
                            type: 'new_reaction',
                            fromUser: { name: currentUser.name, handle: currentUser.handle, avatarUrl: currentUser.avatarUrl, uid: currentUser.uid },
                            postId: postId,
                            postAuthorHandle: postData.author.handle,
                            reactionType: reaction,
                            timestamp: serverTimestamp(),
                            read: false,
                        });
                        
                        // Push Notification
                        sendClientPushNotification(
                            authorUid,
                            'New Reaction!',
                            `${currentUser.name} reacted to your post.`,
                            { url: `/?view=home&post=${encodeURIComponent(postId)}`, type: 'new_reaction', postId }
                        ).catch(console.error);
                    }
                }
                
                // Optimistically update the UI state
                setUserReactions(newReactionsMap);
            });
        } catch (e) {
            console.error("Transaction failed: ", e);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not process reaction.' });
        }
    };
  
    const handleComment = async (
        postId: string,
        commentText: string,
        extra?: {
            audioUrl?: string;
            audioDurationSec?: number;
            replyTo?: { id: string; authorName: string; previewText: string };
        }
    ) => {
       if (!currentUser) return false;

       // Proactive Pre-Publish AI Content Safety Check for comments
       const safetyCheck = await runPrePublishSafetyCheck('comment', commentText, false);
       if (!safetyCheck.allowed) {
           toast({
               variant: 'destructive',
               title: 'Comment Blocked by Content Safety',
               description: safetyCheck.reason || 'This comment violates Lonkind Community Guidelines.',
           });
           return false;
       }

       const postDoc = await getDoc(doc(db, 'posts', postId));
       if(!postDoc.exists()) return false;
       const postData = postDoc.data() as Post;
       const authorUid = postData.author.uid;

        const postRef = doc(db, 'posts', postId);
        const commentsRef = collection(db, 'posts', postId, 'comments');
        
        try {
            const batch = writeBatch(db);

            const newCommentRef = doc(commentsRef);
            batch.set(newCommentRef, {
                text: commentText,
                ...(extra?.audioUrl ? { audioUrl: extra.audioUrl } : {}),
                ...(typeof extra?.audioDurationSec === 'number' ? { audioDurationSec: extra.audioDurationSec } : {}),
                ...(extra?.replyTo ? { replyTo: extra.replyTo } : {}),
                author: {
                    uid: currentUser.uid,
                    name: currentUser.name,
                    handle: currentUser.handle,
                    avatarUrl: currentUser.avatarUrl,
                    isProfessional: currentUser.isProfessional || false,
                },
                timestamp: serverTimestamp(),
            });

            batch.update(postRef, { comments: increment(1) });

            if (authorUid !== currentUser.uid) {
                const notificationRef = doc(collection(db, 'users', authorUid, 'notifications'));
                batch.set(notificationRef, {
                    type: 'new_comment',
                    fromUser: { name: currentUser.name, handle: currentUser.handle, avatarUrl: currentUser.avatarUrl, uid: currentUser.uid },
                    postId: postId,
                    commentId: newCommentRef.id,
                    postAuthorHandle: postData.author.handle,
                    commentText: commentText.substring(0, 100), // Store a snippet
                    timestamp: serverTimestamp(),
                    read: false,
                });
                
                // Push Notification
                sendClientPushNotification(
                    authorUid,
                    `${currentUser.name} commented on your post`,
                    commentText.length > 50 ? commentText.substring(0, 50) + '...' : commentText,
                    {
                        url: `/?view=home&post=${encodeURIComponent(postId)}&commentId=${encodeURIComponent(newCommentRef.id)}`,
                        type: 'new_comment',
                        postId,
                        commentId: newCommentRef.id,
                    }
                ).catch(console.error);
            }
            
            await batch.commit();
            recommendationTracker.track(currentUser.uid, {
                type: 'comment',
                post: { ...postData, id: postId },
                postId,
                authorUid,
            });
            return true;
        } catch(e) {
            console.error("Error adding comment: ", e);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not add comment.' });
            return false;
        }
    };

    const handleAddFriend = async (targetUser: SuggestedUser) => {
        if (!currentUser) return;
    
        const myId = currentUser.uid;
        const theirId = targetUser.uid;
        const myRequestRef = doc(db, 'users', theirId, 'friendRequests', myId);
    
        const batch = writeBatch(db);
    
        try {
            batch.set(myRequestRef, {
                from: { uid: myId, name: currentUser.name, handle: currentUser.handle, avatarUrl: currentUser.avatarUrl },
                timestamp: serverTimestamp(),
                status: 'pending'
            });

            await batch.commit();
    
            setSentFriendRequests(prev => new Set(prev).add(theirId));
            toast({ title: `Follow request sent to ${targetUser.name}` });

            // Send notification separately
            try {
                const notificationRef = doc(collection(db, 'users', theirId, 'notifications'));
                await setDoc(notificationRef, {
                    type: 'friend_request',
                    fromUser: { name: currentUser.name, handle: currentUser.handle, avatarUrl: currentUser.avatarUrl, uid: myId },
                    timestamp: serverTimestamp(),
                    read: false,
                });
                sendClientPushNotification(
                    theirId,
                    `Follow Request from ${currentUser.name}`,
                    `${currentUser.name} sent you a follow request.`,
                    { url: '/?view=friends', type: 'friend_request', senderHandle: currentUser.handle }
                ).catch(console.error);
            } catch (notifError) {
                console.warn("Could not send follow request notification:", notifError);
            }
        } catch (error) {
            console.error("Error sending follow request: ", error);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not send follow request.' });
        }
    };
    
    const handleAcceptFriendRequest = async (notif: Notification, e: React.MouseEvent) => {
        e.preventDefault(); // Prevent link navigation
        e.stopPropagation();
        if (!currentUser || !notif.fromUser) return;
        const senderId = notif.fromUser.uid;

        try {
            // Write to my own friends list and delete the request
            const batch = writeBatch(db);
            const myFriendRef = doc(db, 'users', currentUser.uid, 'friends', senderId);
            const requestRef = doc(db, 'users', currentUser.uid, 'friendRequests', senderId);
            
            batch.set(myFriendRef, { 
                uid: senderId,
                name: notif.fromUser.name,
                handle: notif.fromUser.handle,
                avatarUrl: notif.fromUser.avatarUrl,
                timestamp: serverTimestamp() 
            });
            batch.delete(requestRef);
            
            // Mark notification as read
            const notifRef = doc(db, 'users', currentUser.uid, 'notifications', notif.id);
            batch.update(notifRef, { read: true, type: 'friend_request_accepted' });

            await batch.commit();

            // Try to add to their friends list (may fail due to security rules)
            try {
                const theirFriendRef = doc(db, 'users', senderId, 'friends', currentUser.uid);
                await setDoc(theirFriendRef, {
                    uid: currentUser.uid,
                    name: currentUser.name,
                    handle: currentUser.handle,
                    avatarUrl: currentUser.avatarUrl,
                    timestamp: serverTimestamp()
                });
            } catch (err) {
                console.warn("Could not write to sender's friend list due to rules", err);
            }

            toast({ title: `You are now connected with ${notif.fromUser.name}!` });
        } catch (error) {
            console.error('Error accepting follow request:', error);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not accept follow request.' });
        }
    };
    
    const handleSavePost = async (postId: string) => {
        if (!currentUser) return;
        const savedPostRef = doc(db, 'users', currentUser.uid, 'savedPosts', postId);
        const wasSaved = savedPostIds.has(postId);

        // Optimistic UI update (since savedPosts uses bounded one-shot fetch)
        setSavedPostIds((prev) => {
            const next = new Set(prev);
            if (wasSaved) next.delete(postId);
            else next.add(postId);
            return next;
        });

        try {
            if (wasSaved) {
                await deleteDoc(savedPostRef);
                toast({ title: 'Post unsaved' });
            } else {
                await setDoc(savedPostRef, { timestamp: serverTimestamp() });
                toast({ title: 'Post saved!' });
            }
        } catch (error) {
            // Rollback optimistic update on failure
            setSavedPostIds((prev) => {
                const next = new Set(prev);
                if (wasSaved) next.add(postId);
                else next.delete(postId);
                return next;
            });
            console.error('Error saving post:', error);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not update saved post.' });
        }
    };

    const handleDeletePost = async (postId: string) => {
        if (!currentUser) return;
        
        const postRef = doc(db, 'posts', postId);

        try {
            const postSnap = await getDoc(postRef);
            if (!postSnap.exists() || postSnap.data().author.uid !== currentUser.uid) {
                toast({ variant: 'destructive', title: 'Error', description: 'You can only delete your own posts.' });
                return;
            }

            const batch = writeBatch(db);

            const commentsRef = collection(db, 'posts', postId, 'comments');
            const commentsQuery = query(commentsRef);
            const commentsSnapshot = await getDocs(commentsQuery);
            commentsSnapshot.forEach((doc) => batch.delete(doc.ref));

            const reactionsRef = collection(db, 'posts', postId, 'reactions');
            const reactionsQuery = query(reactionsRef);
            const reactionsSnapshot = await getDocs(reactionsQuery);
            reactionsSnapshot.forEach((doc) => batch.delete(doc.ref));

            batch.delete(postRef);

            await batch.commit();

            toast({ title: 'Post Deleted', description: 'Your post has been successfully removed.' });

        } catch (error) {
            console.error('Error deleting post:', error);
            toast({ variant: 'destructive', title: 'Deletion Failed', description: 'Could not delete the post.' });
        }
    };

    const handleUpdateProfile = async (data: ProfileData): Promise<boolean> => {
        const authUser = auth.currentUser;
        if (!authUser || !currentUser) return false;
        
        try {
            const updates: { [key: string]: any } = {};
            let newAvatarUrl = currentUser.avatarUrl;

            if (data.handle && data.handle !== currentUser.handle) {
                const newHandle = data.handle.toLowerCase();
                const usersRef = collection(db, 'users');
                const q = query(usersRef, where('handle', '==', newHandle));
                const snapshot = await getDocs(q);
                if (!snapshot.empty) {
                    toast({ variant: 'destructive', title: 'Handle already taken', description: 'Please choose a different handle.' });
                    return false;
                }
                updates.handle = newHandle;
            }
            
            if (data.name && data.name !== currentUser.name) {
                updates.name = data.name;
            }

            if (data.bio !== undefined && data.bio !== currentUser.bio) {
                updates.bio = data.bio;
            }

            if (data.businessUrl !== undefined && data.businessUrl !== currentUser.businessUrl) {
                updates.businessUrl = data.businessUrl;
            }

            if (data.followerPrivacy !== undefined) {
                updates.followerPrivacy = data.followerPrivacy;
            }

            if (data.lastSeenVisible !== undefined) {
                updates.lastSeenVisible = data.lastSeenVisible;
            }

            if (data.ghostMode !== undefined) {
                updates.ghostMode = data.ghostMode;
            }
            
            if (data.avatarFile) {
                const fileToUpload = await compressImage(data.avatarFile);
                const storageRef = ref(storage, `avatars/${authUser.uid}/${fileToUpload.name}`);
                const snapshot = await uploadBytes(storageRef, fileToUpload);
                newAvatarUrl = await getDownloadURL(snapshot.ref);
                updates.avatarUrl = newAvatarUrl;
            }

            if (data.coverFile) {
                const coverToUpload = await compressImage(data.coverFile);
                const coverStorageRef = ref(storage, `covers/${authUser.uid}/${Date.now()}_${coverToUpload.name}`);
                const coverSnap = await uploadBytes(coverStorageRef, coverToUpload);
                updates.coverUrl = await getDownloadURL(coverSnap.ref);
            }
            
            if (Object.keys(updates).length > 0) {
                 const userDocRef = doc(db, 'users', authUser.uid);
                 await updateDoc(userDocRef, updates);
            }
            
            if (updates.name || updates.avatarUrl) {
                await updateProfile(authUser, {
                    displayName: updates.name || currentUser.name,
                    photoURL: updates.avatarUrl || currentUser.avatarUrl,
                });
            }

            // Retroactively sync new avatarUrl, name, and handle across all historical posts,
            // comments, direct message conversations, friends lists, and notifications
            if (updates.avatarUrl || updates.name || updates.handle) {
                authUser.getIdToken().then((token) => {
                    fetch('/api/profile/sync-avatar', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${token}`,
                        },
                        body: JSON.stringify({
                            avatarUrl: updates.avatarUrl || currentUser.avatarUrl,
                            name: updates.name || currentUser.name,
                            handle: updates.handle || currentUser.handle,
                        }),
                    }).catch((err) => console.warn('Background avatar sync warning:', err));
                }).catch(() => {});
            }
    
            toast({ title: 'Profile Updated', description: 'Your profile and historical posts have been updated everywhere.' });
            return true;
        } catch (error) {
            console.error("Error updating profile:", error);
            toast({ variant: 'destructive', title: 'Update Failed', description: 'Could not update your profile.' });
            return false;
        }
    };
    
    const handlePasswordReset = async () => {
        if (!currentUser?.email && !auth.currentUser?.email) {
            toast({ variant: 'destructive', title: 'No Email Found', description: 'No email address is linked to this account.' });
            return;
        }
        setIsAccountSecurityOpen(true);
    };
    
    const handleDeleteAccount = async () => {
        const userInstance = auth.currentUser;
        if (!userInstance) return;
        
        try {
            const userDocRef = doc(db, 'users', userInstance.uid);
            await deleteDoc(userDocRef);
            await deleteUser(userInstance);
            toast({ title: 'Account Deleted', description: 'Your account has been permanently deleted.' });
        } catch (error: any) {
            console.error("Error deleting account:", error);
             toast({ variant: 'destructive', title: 'Deletion Failed', description: `Could not delete your account. You may need to sign in again to perform this action. (${error.code})` });
        }
    };

    const handleOpenComments = (post: Post) => {
        setHighlightedCommentId(null);
        setSelectedPostForComments(post);
    };

    const openNotificationTarget = useCallback(
        (notif?: Partial<Notification>, fcmData?: Record<string, string>) => {
            if (notif?.id && currentUser?.uid) {
                updateDoc(doc(db, 'users', currentUser.uid, 'notifications', notif.id), {
                    read: true,
                }).catch(() => {});
            }

            const nType = notif?.type || (fcmData?.type as Notification['type'] | undefined);
            const postId = notif?.postId || fcmData?.postId;
            const commentId = notif?.commentId || fcmData?.commentId;
            const conversationId = notif?.conversationId || fcmData?.conversationId;
            const fromUid = notif?.fromUser?.uid || fcmData?.senderUid;
            const fromHandle = notif?.fromUser?.handle || fcmData?.senderHandle;
            const groupId = notif?.groupId || fcmData?.groupId;
            const hostUid = notif?.hostUid || fcmData?.hostUid;

            if (nType === 'new_comment' && postId) {
                setHighlightedCommentId(commentId || null);
                getDoc(doc(db, 'posts', postId))
                    .then((snap) => {
                        if (snap.exists() && snap.data()?.isHidden !== true && snap.data()?.isDeleted !== true) {
                            setSelectedPostForComments({ id: snap.id, ...snap.data() } as Post);
                            changeView('home');
                        } else {
                            changeView('home');
                        }
                    })
                    .catch(() => changeView('home'));
                return;
            }

            if (nType === 'new_reaction' && postId) {
                setHighlightedCommentId(null);
                getDoc(doc(db, 'posts', postId))
                    .then((snap) => {
                        if (snap.exists() && snap.data()?.isHidden !== true && snap.data()?.isDeleted !== true) {
                            setSelectedPostForComments({ id: snap.id, ...snap.data() } as Post);
                            changeView('home');
                        } else {
                            changeView('home');
                        }
                    })
                    .catch(() => changeView('home'));
                return;
            }

            if (nType === 'new_comment' || nType === 'new_reaction') {
                changeView('home');
                return;
            }

            if (nType === 'new_message') {
                const resolvedConvo =
                    conversationId ||
                    (fromUid && currentUser?.uid
                        ? [currentUser.uid, fromUid].sort().join('_')
                        : undefined);
                if (resolvedConvo) setInitialConversationId(resolvedConvo);
                changeView('messages');
                return;
            }

            if (
                nType === 'new_follower' ||
                nType === 'friend_request_accepted' ||
                nType === 'follow_request_accepted'
            ) {
                if (fromHandle) {
                    window.location.href = `/profile/${encodeURIComponent(fromHandle)}`;
                } else {
                    changeView('friends');
                }
                return;
            }

            if (nType === 'friend_request') {
                changeView('friends');
                return;
            }

            if (nType === 'group_post' || nType === 'group_invite' || nType === 'group_call') {
                if (groupId) {
                    changeView('group-details', groupId);
                } else {
                    changeView('groups');
                }
                return;
            }

            if (nType === 'payout_approved' || nType === 'payout_rejected') {
                changeView('wallet');
                return;
            }

            if (nType === 'creator_match') {
                if (conversationId) {
                    setInitialConversationId(conversationId);
                    changeView('messages');
                } else {
                    changeView('matching');
                }
                return;
            }

            if (nType === 'creator_match_interest') {
                changeView('matching');
                return;
            }

            if (nType === 'admin_broadcast') {
                if (conversationId) {
                    setInitialConversationId(conversationId);
                    changeView('messages');
                } else {
                    changeView('home');
                }
                return;
            }

            if (nType === 'scheduled_live_started') {
                const targetHost = (hostUid || fromUid || '').replace(/^live_/, '');
                if (targetHost) {
                    setSelectedScheduledStream(null);
                    setSelectedLiveHostUid(targetHost);
                    changeView('live');
                    return;
                }
            }

            if (fromHandle) {
                window.location.href = `/profile/${encodeURIComponent(fromHandle)}`;
                return;
            }

            if (fcmData?.url && fcmData.url.startsWith('/') && !fcmData.url.startsWith('//')) {
                window.location.href = fcmData.url;
            }
        },
        [currentUser?.uid]
    );

    const applyViewState = useCallback((view: View, groupId: string | null = null) => {
        if (view !== 'personal-ai') {
            stopLonkindAiSpeech();
        }
        preloadViewChunk(view);
        startViewTransition(() => {
            setCurrentView(view);
            setActiveGroupId(groupId);
            if (
                view === 'home' ||
                view === 'explore' ||
                view === 'messages' ||
                view === 'friends' ||
                view === 'profile'
            ) {
                setMountedCoreTabs((prev) => (prev[view] ? prev : { ...prev, [view]: true }));
            }
        });
    }, []);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        if (!window.history.state?.lonkindView) {
            const url = new URL(window.location.href);
            const initialUrlView = (url.searchParams.get('view') as View) || 'home';
            const initialGroup = url.searchParams.get('groupId') || null;
            window.history.replaceState(
                { lonkindView: initialUrlView, lonkindGroupId: initialGroup },
                '',
                window.location.href
            );
        }
        const handlePopState = (event: PopStateEvent) => {
            const url = new URL(window.location.href);
            const nextView =
                (event.state?.lonkindView as View | undefined) ||
                ((url.searchParams.get('view') as View | null) || 'home');
            const nextGroupId =
                (event.state?.lonkindGroupId as string | null | undefined) ??
                (url.searchParams.get('groupId') || null);
            if (viewHistoryRef.current.length > 0) {
                viewHistoryRef.current.pop();
            }
            applyViewState(nextView, nextGroupId);
        };
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, [applyViewState]);

    const changeView = (view: View, groupId: string | null = null) => {
        if (view === 'home' && currentView === 'home' && !groupId) {
            if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
            setHomeRefreshKey((k) => k + 1);
            return;
        }
        if (view !== currentView || groupId !== activeGroupId) {
            viewHistoryRef.current.push({ view: currentView, groupId: activeGroupId });
            if (viewHistoryRef.current.length > 30) {
                viewHistoryRef.current.shift();
            }
        }
        applyViewState(view, groupId);
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.set('view', view);
            if (groupId) {
                url.searchParams.set('groupId', groupId);
            } else {
                url.searchParams.delete('groupId');
            }
            if (view !== 'messages') {
                url.searchParams.delete('conversationId');
            }
            if (view !== 'live') {
                url.searchParams.delete('live');
            }
            window.history.pushState(
                { lonkindView: view, lonkindGroupId: groupId },
                '',
                url
            );
        }
    };

    const handleGoBack = () => {
        if (
            currentView === 'messages' &&
            typeof document !== 'undefined' &&
            document.body.dataset.dmThreadOpen === '1'
        ) {
            if (typeof window !== 'undefined' && window.history.state?.dmThreadId) {
                window.history.back();
            } else if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('lonkind:dm-back-inbox'));
            }
            return;
        }
        if (
            typeof window !== 'undefined' &&
            window.history.state?.lonkindView === currentView &&
            viewHistoryRef.current.length > 0 &&
            window.history.length > 1
        ) {
            window.history.back();
            return;
        }
        while (viewHistoryRef.current.length > 0) {
            const prev = viewHistoryRef.current.pop()!;
            if (prev.view !== currentView || prev.groupId !== activeGroupId) {
                applyViewState(prev.view, prev.groupId);
                return;
            }
        }
        applyViewState('home', null);
    };
    
    const handleReportPost = async (postToReport: Post) => {
        if (!currentUser) return;
        const report = {
            reporter: {
                uid: currentUser.uid,
                name: currentUser.name,
                handle: currentUser.handle,
            },
            reportedPost: {
                id: postToReport.id,
                authorUid: postToReport.author.uid,
                content: postToReport.content,
            },
            timestamp: serverTimestamp(),
            status: 'pending',
        };

        try {
            const token = await user?.getIdToken().catch(() => '');
            if (token) {
                const res = await fetch('/api/moderation/submit-report', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                        reporterName: currentUser.name || 'Community Member',
                        reporterHandle: currentUser.handle || 'member',
                        targetType: 'post',
                        targetId: postToReport.id,
                        targetOwnerUid: postToReport.author.uid,
                        targetAuthorHandle: postToReport.author.handle || '',
                        reportReason: 'Post Violation Report',
                        targetContentSnippet: (postToReport.content || '').slice(0, 280),
                    }),
                });
                if (!res.ok && res.status !== 409) {
                    await addDoc(collection(db, 'reports'), report);
                }
            } else {
                await addDoc(collection(db, 'reports'), report);
            }
            toast({
                title: 'Post Reported',
                description: 'Thank you for your feedback. Our team will review this post.',
            });
        } catch (error) {
            console.error("Error reporting post:", error);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not submit report.' });
        }
    };

    const handleMuteUser = async (userToMute: Post['author']) => {
        if (!currentUser) return;
        const muteRef = doc(db, 'users', currentUser.uid, 'mutedUsers', userToMute.uid);
        try {
            await setDoc(muteRef, {
                name: userToMute.name,
                handle: userToMute.handle,
                timestamp: serverTimestamp(),
            });
            setMutedUsers((prev) => (prev.some((m) => m.uid === userToMute.uid) ? prev : [...prev, { uid: userToMute.uid }]));
            toast({
                title: 'User Muted',
                description: `You will no longer see posts from @${userToMute.handle} in your feeds.`,
            });
        } catch (error) {
            console.error("Error muting user:", error);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not mute user.' });
        }
    };
    
    const handleUnblockUser = async (uid: string) => {
        if (!currentUser) return;
        try {
            await Promise.all([
                deleteDoc(doc(db, 'users', currentUser.uid, 'blockedUsers', uid)),
                deleteDoc(doc(db, 'blocks', `${currentUser.uid}_${uid}`)).catch(() => {}),
            ]);
            setBlockedUsers((prev) => prev.filter((b) => b.uid !== uid));
        } catch (error) {
            console.error("Error unblocking user:", error);
            throw error;
        }
    };

    const { openChat } = useDockedChat();

    const handleJoyrideCallback = async (data: any) => {
        const { status } = data;
        const finishedStatuses: string[] = ['finished', 'skipped'];

        if (finishedStatuses.includes(status) && currentUser) {
            // Update Firestore to mark tour as complete
            try {
                const userDocRef = doc(db, 'users', currentUser.uid);
                await updateDoc(userDocRef, { hasCompletedTour: true });
            } catch (error) {
                console.error("Error updating tour status:", error);
            }
        }
    };

    if (!currentUser) {
        return <LonkindLoader variant="fullscreen" label="Preparing your feed..." />;
    }

    const isSuperAdminViewer =
        (currentUser as any)?.role === 'super_admin' ||
        (currentUser as any)?.isAdmin === true ||
        String(currentUser?.handle || '').toLowerCase() === 'mow';
    const shouldShowDayOneOnboarding =
        isClient &&
        !isSuperAdminViewer &&
        !dayOneOnboardingDismissed &&
        !(currentUser as any)?.onboardingPersonalizationDone &&
        (!Array.isArray((currentUser as any)?.interests) || (currentUser as any).interests.length === 0);

    const isMobileFullscreenFeature = !['home', 'explore', 'groups', 'live'].includes(currentView);
    const isMessagesView = currentView === 'messages';

    // Main Layout Skeleton Return
    return (
        <div
            className={cn(
                "bg-background text-foreground flex flex-col font-sans selection:bg-indigo-500/30 selection:text-indigo-200",
                isMessagesView ? "h-[100dvh] overflow-hidden" : "min-h-screen pb-20 md:pb-0"
            )}
        >
            {isClient && !currentUser.hasCompletedTour && currentView === 'home' && (
                <Joyride
                    steps={[
                        {
                            target: '#tour-wallet',
                            content: 'Buy coins here to support your favorite creators and unlock premium posts.',
                            disableBeacon: true,
                        },
                        {
                            target: '#tour-post',
                            content: 'Share your first thought with the world right here.',
                        }
                    ]}
                    continuous={true}
                    showSkipButton={true}
                    callback={handleJoyrideCallback}
                    styles={{
                        options: {
                            primaryColor: '#6366f1',
                        }
                    }}
                />
            )}
            <SuperGiftOverlay />
            <DeviceApprovalPrompt uid={currentUser?.uid} />
            {/* Mobile Fullscreen Header (Only shows when in a feature like Messages, Profile, Settings) */}
            {isMobileFullscreenFeature && (
                <div className="md:hidden sticky top-0 z-[70] isolate w-full bg-background border-b border-border/60 flex items-center h-14 px-4 shadow-sm">
                    <Button variant="ghost" size="icon" onClick={handleGoBack} className="mr-3 -ml-2 h-9 w-9 text-slate-400 hover:text-foreground">
                        <ArrowLeft className="h-5 w-5" />
                    </Button>
                    <span className="font-semibold text-base tracking-tight capitalize text-foreground">
                        {currentView === 'personal-ai'
                            ? 'Lonkind AI'
                            : currentView === 'ai-command-center' || currentView === 'story-writer'
                            ? 'AI Space'
                            : currentView.replace('-', ' ')}
                    </span>
                </div>
            )}

            {/* Navigation Header (Hidden on Mobile if Fullscreen Feature) */}
            <header className={cn(
                "sticky top-0 z-[70] isolate w-full border-b border-border/60 bg-background shadow-sm",
                isMobileFullscreenFeature ? "hidden md:block" : "block"
            )}>
                <div className="container max-w-7xl mx-auto h-14 sm:h-16 flex items-center justify-between px-3 sm:px-4 gap-2.5 sm:gap-4">
                    <div className="flex items-center gap-3 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                if (currentUser?.uid) {
                                    changeView('profile');
                                } else {
                                    window.location.href = '/';
                                }
                            }}
                            title="Open your Profile"
                            aria-label="Lonkind — Open your Profile"
                            className="flex items-center gap-2.5 group rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                        >
                            <Image
                                src="/logo.png"
                                alt="Lonkind Logo"
                                width={36}
                                height={36}
                                className="h-9 w-9 rounded-xl object-cover border border-cyan-400/40 shadow-lg shadow-blue-500/25 group-hover:scale-105 transition-transform duration-300"
                            />
                            <span className="hidden sm:inline-block font-bold text-xl tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white via-slate-200 to-slate-400">Lonkind</span>
                        </button>
                    </div>

                    {/* Global OmniSearch Bar */}
                    <div ref={searchContainerRef} className="flex relative flex-1 max-w-md mx-1.5 sm:mx-2 md:mx-6">
                        <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                        <Input
                            id="omni-search-input"
                            placeholder="Search Lonkind"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onFocus={() => setIsSearchFocused(true)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && searchQuery.trim()) {
                                    if (currentUser?.uid) {
                                        recommendationTracker.track(currentUser.uid, {
                                            type: 'search',
                                            searchQuery: searchQuery.trim(),
                                        });
                                    }
                                    setExploreInitialSearchQuery(searchQuery.trim());
                                    setIsSearchFocused(false);
                                    changeView('explore');
                                }
                            }}
                            className="w-full bg-secondary/60 border-border text-foreground placeholder:text-muted-foreground pl-9 pr-4 rounded-xl focus-visible:ring-1 focus-visible:ring-indigo-500 focus-visible:ring-offset-0 h-9 transition-all"
                        />
                        {isSearchFocused && (searchQuery.trim() !== '' || isSearchLoading) && (
                            <div className="absolute top-full left-0 right-0 mt-2 bg-popover border border-border rounded-xl shadow-2xl p-2 z-50 max-h-[400px] overflow-y-auto backdrop-blur-xl">
                                {isSearchLoading ? (
                                    <div className="flex items-center justify-center py-6 text-sm text-slate-400 gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin text-indigo-500" /> Searching...
                                    </div>
                                ) : (
                                    <>
                                        {userSearchResults.length === 0 && postSearchResults.length === 0 && (
                                            <div className="text-center py-6 text-sm text-slate-500">No results found for "{searchQuery}"</div>
                                        )}
                                        {userSearchResults.length > 0 && (
                                            <div className="mb-3">
                                                <div className="text-xs font-semibold text-slate-400 px-2 py-1 uppercase tracking-wider">Accounts &amp; Profiles</div>
                                                {userSearchResults.map(u => (
                                                    <div key={u.uid} onClick={() => { setIsSearchFocused(false); setSearchQuery(''); window.location.href = `/profile/${u.handle}`; }} className="flex items-center gap-3 p-2 hover:bg-slate-800/60 rounded-lg cursor-pointer transition-colors">
                                                        <Avatar className="h-8 w-8 border border-slate-700">
                                                            <AvatarImage src={u.avatarUrl} alt={u.name} />
                                                            <AvatarFallback className="bg-slate-800 text-slate-300 text-xs">{u.name ? u.name.charAt(0) : 'U'}</AvatarFallback>
                                                        </Avatar>
                                                        <div className="flex flex-col min-w-0">
                                                            <div className="flex items-center gap-1 min-w-0">
                                                                <span className="text-sm font-medium text-slate-200 truncate">{u.name}</span>
                                                                {isVerifiedAccount(u as any) && <VerifiedBadge size="xs" />}
                                                            </div>
                                                            <span className="text-xs text-slate-500 truncate">@{u.handle}</span>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        {postSearchResults.length > 0 && (
                                            <div>
                                                <div className="text-xs font-semibold text-slate-400 px-2 py-1 uppercase tracking-wider">Posts</div>
                                                {postSearchResults.map(p => (
                                                    <div key={p.id} onClick={() => { setIsSearchFocused(false); setSearchQuery(''); setSelectedPostForComments(p as any); changeView('home'); }} className="p-2 hover:bg-slate-800/60 rounded-lg cursor-pointer transition-colors border-b border-slate-800/40 last:border-0">
                                                        <div className="flex items-center gap-2 mb-1">
                                                            <span className="text-xs font-medium text-slate-300 truncate">{p.author?.name || 'Anonymous'}</span>
                                                            <span className="text-[10px] text-slate-500">@{p.author?.handle || 'user'}</span>
                                                        </div>
                                                        <p className="text-xs text-slate-400 line-clamp-2">{p.content}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const q = searchQuery.trim();
                                                if (q && currentUser?.uid) {
                                                    recommendationTracker.track(currentUser.uid, {
                                                        type: 'search',
                                                        searchQuery: q,
                                                    });
                                                }
                                                setExploreInitialSearchQuery(q);
                                                setIsSearchFocused(false);
                                                changeView('explore');
                                            }}
                                            className="w-full mt-2 pt-2 border-t border-slate-800/60 text-xs font-semibold text-indigo-400 hover:text-indigo-300 py-1.5 text-center transition-colors"
                                        >
                                            View all search results for &ldquo;{searchQuery}&rdquo; →
                                        </button>
                                    </>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Nav Actions */}
                    <div className="flex items-center gap-2">
                        {/* Lonkind AI Quick-Launch Button (visible on all screens) */}
                        <Button
                            variant="ghost"
                            size="icon"
                            title="Lonkind AI"
                            onClick={() => changeView('personal-ai')}
                            className={`h-9 w-9 rounded-xl transition-all border ${
                                currentView === 'personal-ai'
                                    ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-400'
                                    : 'border-transparent hover:bg-accent hover:border-border/60 text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            <BrainCircuit className="h-4 w-4" />
                        </Button>
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button variant="ghost" size="icon" className="relative h-9 w-9 rounded-xl hover:bg-accent border border-transparent hover:border-border/60 text-muted-foreground hover:text-foreground transition-all">
                                    <Bell className="h-4 w-4" />
                                    {unreadNotifications > 0 && (
                                        <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-indigo-500 animate-pulse" />
                                    )}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent
                                className="w-80 bg-popover border-border text-popover-foreground p-2 shadow-2xl rounded-xl z-50"
                                align="end"
                                onOpenAutoFocus={() => {
                                    // Mark all unread notifications as read when panel opens
                                    if (currentUser?.uid && unreadNotifications > 0) {
                                        notifications
                                            .filter(n => !n.read)
                                            .forEach(n => {
                                                updateDoc(doc(db, 'users', currentUser.uid, 'notifications', n.id), { read: true }).catch(() => {});
                                            });
                                    }
                                }}
                            >
                                <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/60 mb-1">
                                    <div className="flex items-center gap-2">
                                        <span className="font-semibold text-sm">Notifications</span>
                                        {unreadNotifications > 0 && <span className="text-xs text-indigo-400 font-medium">{unreadNotifications} new</span>}
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            disabled={isRefreshingNotifs}
                                            title="Refresh notifications"
                                            aria-label="Refresh notifications"
                                            onClick={async () => {
                                                if (!currentUser?.uid) return;
                                                setIsRefreshingNotifs(true);
                                                try {
                                                    const snap = await getDocs(
                                                        query(
                                                            collection(db, 'users', currentUser.uid, 'notifications'),
                                                            orderBy('timestamp', 'desc'),
                                                            limit(20)
                                                        )
                                                    );
                                                    const notifs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Notification));
                                                    setNotifications(notifs);
                                                    setUnreadNotifications(notifs.filter((n) => !n.read).length);
                                                } finally {
                                                    setIsRefreshingNotifs(false);
                                                }
                                            }}
                                            className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                                        >
                                            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingNotifs ? 'animate-spin text-indigo-400' : ''}`} />
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            title={notifSoundMuted ? 'Unmute notification sound' : 'Mute notification sound'}
                                            onClick={() => {
                                                const nextMuted = !notifSoundMuted;
                                                setNotificationSoundMuted(nextMuted);
                                                setNotifSoundMuted(nextMuted);
                                                if (!nextMuted) {
                                                    void playNotificationSound({ force: true });
                                                }
                                                toast({
                                                    title: nextMuted ? 'Notification Sound Muted' : 'Notification Sound On',
                                                    description: nextMuted
                                                        ? 'In-app alerts will arrive silently.'
                                                        : 'Lonkind chime will play for new notifications.',
                                                });
                                            }}
                                            className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                                        >
                                            {notifSoundMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-indigo-400" />}
                                        </Button>
                                    </div>
                                </div>
                                {pushPermission === 'default' && currentUser?.uid && (
                                    <div className="mx-1 mb-2 p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-between gap-2">
                                        <span className="text-[11px] text-slate-300 leading-snug">
                                            Get instant alerts for messages, replies &amp; live streams.
                                        </span>
                                        <Button
                                            size="sm"
                                            className="h-7 px-2.5 text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-md shrink-0"
                                            onClick={async () => {
                                                await requestNotificationPermission(currentUser.uid);
                                                if (typeof window !== 'undefined' && 'Notification' in window) {
                                                    setPushPermission(Notification.permission);
                                                    if (Notification.permission === 'granted') {
                                                        await setupForegroundMessageListener((title, body, data) => {
                                                            showTopPhoneBanner({
                                                                id: data?.notificationId || `fcm-${Date.now()}`,
                                                                title,
                                                                description: body,
                                                                category: data?.type === 'new_message' ? 'message' : data?.type === 'new_comment' ? 'comment' : 'general',
                                                                fcmData: data,
                                                            });
                                                        });
                                                        void playNotificationSound({ force: true });
                                                        toast({ title: 'Push alerts enabled', description: 'You will now receive Lonkind notifications with custom sound.' });
                                                    }
                                                }
                                            }}
                                        >
                                            Enable
                                        </Button>
                                    </div>
                                )}
                                <div className="max-h-[320px] overflow-y-auto space-y-1">
                                    {notifications.length === 0 ? (
                                        <div className="text-center py-8 text-sm text-slate-500">All quiet for now 🔕</div>
                                    ) : (
                                        notifications.map(n => {
                                            const handleNotifClick = () => {
                                                openNotificationTarget(n);
                                            };

                                            return (
                                                <div
                                                    key={n.id}
                                                    onClick={handleNotifClick}
                                                    className={cn(
                                                        "flex gap-3 p-2.5 rounded-lg text-xs transition-colors cursor-pointer",
                                                        !n.read ? "bg-indigo-950/30 border border-indigo-900/30 hover:bg-indigo-950/50" : "hover:bg-slate-800/40"
                                                    )}
                                                >
                                                    <Avatar className="h-7 w-7 border border-slate-800 shrink-0">
                                                        <AvatarImage src={n.fromUser?.avatarUrl} />
                                                        <AvatarFallback>
                                                            {n.type === 'payout_approved' ? '💸' :
                                                             n.type === 'payout_rejected' ? '⚠️' :
                                                             n.type === 'admin_broadcast' ? '📢' :
                                                             n.fromUser?.name ? n.fromUser.name.charAt(0) : '🔔'}
                                                        </AvatarFallback>
                                                    </Avatar>
                                                    <div className="flex-1 space-y-1 min-w-0">
                                                        <p className="text-slate-300 leading-normal">
                                                            {(n.type === 'payout_approved' || n.type === 'payout_rejected') ? (
                                                                <>
                                                                    <span className="font-semibold text-slate-100">
                                                                        {n.type === 'payout_approved' ? '✅ Payout Approved' : '⚠️ Payout Update'}
                                                                    </span>{' '}
                                                                    {n.type === 'payout_approved'
                                                                        ? `Your payout of ${n.currency || 'NGN'} ${n.amount?.toLocaleString() || ''} has been processed.`
                                                                        : (n.reason || 'Your payout request could not be processed.')}
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <span className="font-semibold text-slate-100">{n.fromUser?.name || 'Someone'}</span>{' '}
                                                                    {n.type === 'friend_request' && 'sent you a follow request.'}
                                                                    {n.type === 'friend_request_accepted' && 'accepted your follow request! 🎉'}
                                                                    {n.type === 'follow_request_accepted' && 'accepted your follow request! 🎉'}
                                                                    {n.type === 'new_reaction' && 'reacted to your post.'}
                                                                    {n.type === 'new_comment' && `commented: "${n.commentText?.slice(0, 60)}${(n.commentText?.length || 0) > 60 ? '…' : ''}"`}
                                                                    {n.type === 'new_follower' && 'started following you.'}
                                                                    {n.type === 'new_message' && `sent you a message: "${n.messageSnippet?.slice(0, 40) || ''}…"`}
                                                                    {n.type === 'group_post' && `posted in ${n.groupName || 'a group'}.`}
                                                                    {n.type === 'group_invite' && (
                                                                        <span className="text-primary font-semibold">
                                                                            invited you to join {n.groupName || 'a group'}. Tap to open.
                                                                        </span>
                                                                    )}
                                                                    {n.type === 'group_call' && (
                                                                        <span className="text-emerald-400 font-semibold">
                                                                            started a call in {n.groupName || 'your group'}. Tap to join.
                                                                        </span>
                                                                    )}
                                                                    {n.type === 'scheduled_live_started' && (
                                                                        <span className="text-rose-300 font-semibold">
                                                                            is LIVE now: {n.streamTitle || 'Tap to join the broadcast!'} 🔴
                                                                        </span>
                                                                    )}
                                                                    {n.type === 'creator_match' && (
                                                                        <span className="text-fuchsia-300 font-semibold">
                                                                            {n.message || 'matched with you for a Creator Collab / Live PK! Tap to message.'}
                                                                        </span>
                                                                    )}
                                                                    {n.type === 'creator_match_interest' && (
                                                                        <span className="text-indigo-300 font-semibold">
                                                                            {n.message || 'wants to co-host or collab with you! Tap to review.'}
                                                                        </span>
                                                                    )}
                                                                    {n.type === 'admin_broadcast' && (
                                                                        <span className="text-amber-300 font-semibold">
                                                                            {n.title ? `${n.title}: ` : ''}
                                                                            {(n.message || '').slice(0, 120)}
                                                                            {(n.message?.length || 0) > 120 ? '…' : ''}
                                                                        </span>
                                                                    )}
                                                                </>
                                                            )}
                                                        </p>
                                                        {n.type === 'friend_request' && (
                                                            <div className="flex gap-2 pt-1">
                                                                <Button size="sm" onClick={(e) => { e.stopPropagation(); handleAcceptFriendRequest(n, e); }} className="h-6 px-2.5 bg-indigo-600 hover:bg-indigo-500 text-[11px] font-medium rounded-md shadow-sm">Accept</Button>
                                                            </div>
                                                        )}
                                                        <span className="text-[10px] text-slate-500 block">
                                                            {n.timestamp ? formatDistanceToNow(n.timestamp.toDate(), { addSuffix: true }) : 'Just now'}
                                                        </span>
                                                    </div>
                                                    {!n.read && <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0 mt-1" />}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </PopoverContent>
                        </Popover>

                        <DropdownMenuWrapper currentUser={currentUser} onSignOut={onSignOut} changeView={changeView} />
                    </div>
                </div>
            </header>

            <NotificationPermission onPermissionChange={setPushPermission} />

            {/* Dashboard Core Body Space Layout wrapper (pb-24 on mobile so content never hides behind bottom bar; Messages locks full viewport cleanly) */}
            <div
                className={cn(
                    "flex-1 grid grid-cols-12",
                    isMessagesView
                        ? "min-h-0 overflow-hidden w-full px-0 pt-0 pb-0 md:container md:max-w-7xl md:mx-auto md:px-4 md:py-4 md:gap-6 items-stretch"
                        : "container max-w-7xl mx-auto px-4 pt-6 pb-24 md:pb-8 gap-6 items-start"
                )}
            >
                {/* Clean, Minimal Left Side Navigation Panel (Hidden on Mobile) */}
                <aside className="hidden md:block col-span-12 md:col-span-3 space-y-2.5 sticky top-24">
                    <NavigationItem label="Home Feed" icon={Home} active={currentView === 'home'} onClick={() => changeView('home')} />
                    <NavigationItem label="Explore" icon={Compass} active={currentView === 'explore'} onPreload={() => preloadViewChunk('explore')} onClick={() => changeView('explore')} />
                    <NavigationItem label="Following" icon={Users} active={currentView === 'friends' || currentView === 'suggestions' || currentView === 'friend-requests'} onPreload={() => preloadViewChunk('friends')} onClick={() => changeView('friends')} badgeCount={friendRequests.length} />
                    <NavigationItem label="Messages" icon={MessageSquare} active={currentView === 'messages'} onPreload={() => preloadViewChunk('messages')} onClick={() => changeView('messages')} badgeCount={0} />
                    <NavigationItem 
                        label="Go Live" 
                        icon={Radio} 
                        active={currentView === 'live'} 
                        badgeText={activeLiveCount > 0 ? `${activeLiveCount} LIVE` : undefined}
                        badgeVariant="live"
                        onPreload={() => preloadViewChunk('live')}
                        onClick={() => { setSelectedLiveHostUid(null); changeView('live'); }} 
                    />
                    <NavigationItem
                        label="Creator Match"
                        icon={Swords}
                        active={currentView === 'matching'}
                        onPreload={() => preloadViewChunk('matching')}
                        onClick={() => changeView('matching')}
                    />
                    <NavigationItem
                        label="Hangouts"
                        icon={Sparkles}
                        active={currentView === 'hangouts'}
                        onPreload={() => preloadViewChunk('hangouts')}
                        onClick={() => changeView('hangouts')}
                    />
                    <NavigationItem label="Lonkind AI" icon={BrainCircuit} active={currentView === 'personal-ai'} onPreload={() => preloadViewChunk('personal-ai')} onClick={() => changeView('personal-ai')} />
                    <NavigationItem label="Profile" icon={User} active={currentView === 'profile'} onPreload={() => preloadViewChunk('profile')} onClick={() => changeView('profile')} />

                    <div className="pt-3 mt-3 border-t border-border/50 space-y-1.5">
                        <Link href="/settings/pro" className="block">
                            <Button
                                variant="ghost"
                                className="w-full justify-start gap-3.5 h-10 px-3 rounded-xl font-semibold text-sm text-indigo-400 hover:text-indigo-300 hover:bg-indigo-500/10 border border-indigo-500/25 transition-all group"
                            >
                                <BadgeCheck className="h-4 w-4 text-indigo-400 shrink-0" />
                                <span className="truncate">Lonkind Pro</span>
                            </Button>
                        </Link>
                        <Link href="/marketplace" className="block">
                            <Button
                                variant="ghost"
                                className="w-full justify-start gap-3.5 h-10 px-3 rounded-xl font-semibold text-sm text-emerald-500 hover:text-emerald-400 hover:bg-emerald-500/10 border border-emerald-500/25 transition-all group"
                            >
                                <Store className="h-4 w-4 text-emerald-500 shrink-0" />
                                <span className="truncate">Marketplace &amp; VIP</span>
                            </Button>
                        </Link>
                        <Link href="/settings/promotions" className="block">
                            <Button
                                variant="ghost"
                                className="w-full justify-start gap-3.5 h-10 px-3 rounded-xl font-semibold text-sm text-amber-500 hover:text-amber-400 hover:bg-amber-500/10 border border-amber-500/25 transition-all group"
                            >
                                <Sparkles className="h-4 w-4 text-amber-500 shrink-0" />
                                <span className="truncate">Ads &amp; Promotions</span>
                            </Button>
                        </Link>
                        <Link href="/settings" className="block">
                            <Button
                                variant="ghost"
                                className={cn(
                                    "w-full justify-start gap-3.5 h-10 px-3 rounded-xl font-medium text-sm transition-all group",
                                    currentView === 'settings'
                                        ? "bg-indigo-600 hover:bg-indigo-600 text-white shadow-md shadow-indigo-600/10"
                                        : "text-muted-foreground hover:text-foreground hover:bg-accent border border-transparent hover:border-border/40"
                                )}
                            >
                                <Cog className="h-4 w-4 text-slate-400 group-hover:text-slate-200 transition-transform group-hover:scale-105" />
                                <span className="truncate">Settings</span>
                            </Button>
                        </Link>
                    </div>

                    {((currentUser as any)?.role === 'super_admin' || (currentUser as any)?.isAdmin === true) && (
                        <>
                            <div className="pt-4 pb-1 px-3 text-[11px] font-semibold text-rose-500 uppercase tracking-wider">Administration</div>
                            <Link href="/admin" className="block px-1 pt-0.5">
                                <Button size="sm" className="w-full justify-start gap-2 text-xs font-bold rounded-xl bg-gradient-to-r from-amber-500/20 to-rose-500/20 border border-amber-500/40 text-amber-400 hover:text-amber-300 hover:bg-amber-500/25">
                                    <ShieldAlert className="h-4 w-4 shrink-0" />
                                    Ads &amp; Admin Console (/admin)
                                </Button>
                            </Link>
                            <NavigationItem label="System Dashboard" icon={ShieldAlert} active={currentView === 'admin'} onClick={() => changeView('admin')} />
                        </>
                    )}
                </aside>

                {/* Center Rendered View Matrix Switchboard (Native Keep-Alive Core Tabs + Instant Transitions) */}
                <main
                    className={cn(
                        "relative",
                        isMessagesView
                            ? "col-span-12 md:col-span-9 h-full min-h-0 flex flex-col overflow-hidden"
                            : "col-span-12 md:col-span-9 lg:col-span-6 space-y-6"
                    )}
                >
                    {isPendingView && (
                        <div className="fixed top-0 left-0 right-0 z-[120] h-[2.5px] bg-gradient-to-r from-indigo-500 via-cyan-400 to-indigo-500 animate-pulse" />
                    )}
                    <Suspense fallback={<LoadingComponent />}>
                        {/* Core Tab 1: Home Feed (Kept alive once mounted for 0ms return & preserved scroll) */}
                        {isClient && mountedCoreTabs.home && (
                            <div className={currentView === 'home' ? 'lonkind-view-enter space-y-4' : 'hidden'} aria-hidden={currentView !== 'home'}>
                                {shouldShowDayOneOnboarding && (
                                    <DayOneOnboardingCard
                                        currentUser={currentUser}
                                        suggestions={friendSuggestions as SuggestedUser[]}
                                        sentRequests={sentFriendRequests}
                                        onAddFriend={handleAddFriend}
                                        onComplete={() => setDayOneOnboardingDismissed(true)}
                                    />
                                )}
                                <HomeFeed 
                                    currentUser={currentUser} 
                                    sharedActiveStreams={activeLiveStreams}
                                    externalRefreshKey={homeRefreshKey}
                                    onRefreshExtra={async () => {
                                        if (!currentUser?.uid) return;
                                        const [streamsSnap, reqSnap] = await Promise.all([
                                            getDocs(query(collection(db, 'live_streams'), where('status', '==', 'active'), limit(20))).catch(() => null),
                                            getDocs(collection(db, 'users', currentUser.uid, 'friendRequests')).catch(() => null),
                                        ]);
                                        if (streamsSnap) {
                                            setActiveLiveStreams(
                                                streamsSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((s: any) => !s.status || s.status === 'active')
                                            );
                                        }
                                        if (reqSnap) {
                                            setFriendRequests(reqSnap.docs.map((d) => ({ uid: d.id, ...d.data() })));
                                        }
                                    }}
                                    userReactions={userReactions}
                                    savedPostIds={savedPostIds}
                                    onReact={handleReact}
                                    onSavePost={handleSavePost}
                                    onComment={(post) => setSelectedPostForComments(post)}
                                    onDeletePost={handleDeletePost}
                                    onReportPost={handleReportPost}
                                    onMuteUser={handleMuteUser}
                                    mutedUids={mutedUidsSet}
                                    blockedUids={blockedUidsSet}
                                    activeHashtag={activeHashtag}
                                    onClearHashtag={handleClearHashtag}
                                    onWatchLive={(hostUid) => {
                                        setSelectedScheduledStream(null);
                                        setSelectedLiveHostUid(hostUid.replace(/^live_/, ''));
                                        changeView('live');
                                    }}
                                    onGoLive={() => {
                                        setSelectedScheduledStream(null);
                                        setSelectedLiveHostUid(null);
                                        changeView('live');
                                    }}
                                    onStartScheduledLive={(event) => {
                                        setSelectedScheduledStream(event);
                                        setSelectedLiveHostUid(null);
                                        changeView('live');
                                    }}
                                />
                            </div>
                        )}
                        {/* Core Tab 2: Explore (Kept alive once visited for 0ms switching) */}
                        {mountedCoreTabs.explore && (
                            <div className={currentView === 'explore' ? 'lonkind-view-enter' : 'hidden'} aria-hidden={currentView !== 'explore'}>
                                <ExploreView 
                                    currentUser={currentUser} 
                                    userReactions={userReactions}
                                    savedPostIds={savedPostIds}
                                    onReact={handleReact}
                                    onComment={(post) => setSelectedPostForComments(post)}
                                    onSavePost={handleSavePost}
                                    onDeletePost={handleDeletePost}
                                    onReportPost={handleReportPost}
                                    onMuteUser={handleMuteUser}
                                    mutedUids={mutedUidsSet}
                                    blockedUids={blockedUidsSet}
                                    activeLiveUids={activeLiveUidsSet}
                                    onWatchLive={(hostUid) => {
                                        setSelectedScheduledStream(null);
                                        setSelectedLiveHostUid(hostUid.replace(/^live_/, ''));
                                        changeView('live');
                                    }}
                                    onStartScheduledLive={(event) => {
                                        setSelectedScheduledStream(event);
                                        setSelectedLiveHostUid(null);
                                        changeView('live');
                                    }}
                                    onOpenVideos={() => changeView('videos')}
                                    initialSearchQuery={exploreInitialSearchQuery}
                                />
                            </div>
                        )}
                        {currentView === 'groups' && <div className="lonkind-view-enter"><GroupsView currentUser={currentUser} onGroupSelect={(id: string) => changeView('group-details', id)} /></div>}
                        {currentView === 'suggestions' && <div className="lonkind-view-enter"><SuggestionsPage /></div>}
                        {currentView === 'friend-requests' && <div className="lonkind-view-enter"><FriendRequestsPage /></div>}
                        {/* Core Tab 3: Friends (Kept alive once visited) */}
                        {mountedCoreTabs.friends && (
                            <div className={currentView === 'friends' ? 'lonkind-view-enter' : 'hidden'} aria-hidden={currentView !== 'friends'}>
                                <FriendsView currentUser={currentUser} friendRequests={friendRequests} friendSuggestions={friendSuggestions} onAcceptRequest={handleAcceptFriendRequest} onAddFriend={handleAddFriend} sentRequests={sentFriendRequests} />
                            </div>
                        )}
                        {currentView === 'group-details' && activeGroupId && (
                            <div className="lonkind-view-enter">
                                <GroupDetailsView 
                                    groupId={activeGroupId} 
                                    onBack={() => changeView('groups')} 
                                    currentUser={currentUser}
                                    userReactions={userReactions}
                                    savedPostIds={savedPostIds}
                                    onReact={handleReact}
                                    onComment={(post) => setSelectedPostForComments(post)}
                                    onSavePost={handleSavePost}
                                    onDeletePost={handleDeletePost}
                                />
                            </div>
                        )}
                        {/* Core Tab 4: Messages (Kept alive once visited for instant chat resume) */}
                        {mountedCoreTabs.messages && (
                            <div className={currentView === 'messages' ? 'lonkind-view-enter h-full min-h-0 flex flex-col flex-1' : 'hidden'} aria-hidden={currentView !== 'messages'}>
                                <MessagingView
                                    initialConversationId={initialConversationId}
                                    currentUser={currentUser}
                                    onOpenGroup={(groupId) => changeView('group-details', groupId)}
                                />
                            </div>
                        )}
                        {currentView === 'videos' && (
                            <div className="lonkind-view-enter">
                                <VideosView 
                                    currentUser={currentUser} 
                                    userReactions={userReactions}
                                    savedPostIds={savedPostIds}
                                    onReact={handleReact}
                                    onComment={(post) => setSelectedPostForComments(post)}
                                    onSavePost={handleSavePost}
                                    onDeletePost={handleDeletePost}
                                    blockedUids={blockedUidsSet}
                                    mutedUids={mutedUidsSet}
                                    onClose={handleGoBack}
                                />
                            </div>
                        )}
                        {currentView === 'saved' && (
                            <div className="lonkind-view-enter">
                                <SavedView 
                                    currentUser={currentUser} 
                                    userReactions={userReactions}
                                    savedPostIds={savedPostIds}
                                    onReact={handleReact}
                                    onSavePost={handleSavePost}
                                    onComment={(post) => setSelectedPostForComments(post)}
                                    onDeletePost={handleDeletePost}
                                />
                            </div>
                        )}
                        {currentView === 'personal-ai' && <div className="lonkind-view-enter"><PersonalAiView currentUser={currentUser as any} /></div>}
                        {(currentView === 'ai-command-center' || currentView === 'story-writer') && (
                            <div className="lonkind-view-enter">
                                <AICommandCenterView
                                    currentUser={currentUser}
                                    initialTab={currentView === 'story-writer' ? 'story' : 'assistant'}
                                />
                            </div>
                        )}
                        {currentView === 'spaces' && <div className="lonkind-view-enter"><SpacesView currentUser={currentUser} /></div>}
                        {currentView === 'hangouts' && <div className="lonkind-view-enter"><TopicHangoutsView currentUser={currentUser} /></div>}
                        {currentView === 'wallet' && <div className="lonkind-view-enter"><WalletView currentUser={currentUser} /></div>}
                        {currentView === 'leaderboard' && <div className="lonkind-view-enter"><LeaderboardView /></div>}
                        {currentView === 'matching' && (
                            <div className="lonkind-view-enter">
                                <CreatorMatchingView
                                    onOpenMessages={(convoId) => {
                                        setInitialConversationId(convoId);
                                        changeView('messages');
                                    }}
                                    onWatchLive={(hostUid) => {
                                        setSelectedScheduledStream(null);
                                        setSelectedLiveHostUid(hostUid.replace(/^live_/, ''));
                                        changeView('live');
                                    }}
                                    onGoLive={() => {
                                        setSelectedScheduledStream(null);
                                        setSelectedLiveHostUid(null);
                                        changeView('live');
                                    }}
                                />
                            </div>
                        )}
                        {/* Core Tab 5: Profile (Kept alive once visited for 0ms return) */}
                        {mountedCoreTabs.profile && currentUser && (
                            <div className={currentView === 'profile' ? 'lonkind-view-enter' : 'hidden'} aria-hidden={currentView !== 'profile'}>
                                <PullToRefresh
                                    onRefresh={async () => {
                                        if (!user?.uid) return;
                                        const [userSnap, postsSnap] = await Promise.all([
                                            getDoc(doc(db, 'users', user.uid)).catch(() => null),
                                            getDocs(query(collection(db, 'posts'), where('author.uid', '==', user.uid), limit(40))).catch(() => null),
                                        ]);
                                        if (userSnap?.exists()) setCurrentUser(userSnap.data() as CurrentUser);
                                        if (postsSnap) {
                                            const list = postsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Post));
                                            list.sort((a, b) => (b.timestamp?.seconds || 0) - (a.timestamp?.seconds || 0));
                                            setMyPosts(list);
                                        }
                                        toast({ title: 'Profile refreshed' });
                                    }}
                                >
                                <ProfileView
                                    user={currentUser as any}
                                    posts={myPosts}
                                    currentUser={currentUser}
                                    isCurrentUser={true}
                                    friendStatus="friends"
                                    onFriendAction={() => {}}
                                    onMessage={() => changeView('messages')}
                                    onReact={handleReact}
                                    onComment={(post) => setSelectedPostForComments(post)}
                                    onSavePost={handleSavePost}
                                    onDeletePost={handleDeletePost}
                                    userReactions={userReactions}
                                    savedPostIds={savedPostIds}
                                    onStartCall={() => {}}
                                    onUpdateProfile={handleUpdateProfile}
                                    onOpenSettings={() => {
                                        if (typeof window !== 'undefined') window.location.href = '/settings';
                                    }}
                                    onWatchLive={(hostUid) => {
                                        setSelectedScheduledStream(null);
                                        setSelectedLiveHostUid(hostUid.replace(/^live_/, ''));
                                        changeView('live');
                                    }}
                                    onStartScheduledLive={(event) => {
                                        setSelectedScheduledStream(event);
                                        setSelectedLiveHostUid(null);
                                        changeView('live');
                                    }}
                                />
                                </PullToRefresh>
                            </div>
                        )}
                        {currentView === 'settings' && (
                            <SettingsView 
                                user={currentUser!} 
                                onSignOut={onSignOut}
                                onUpdateProfile={handleUpdateProfile} 
                                onPasswordReset={handlePasswordReset}
                                onDeleteAccount={handleDeleteAccount}
                                blockedUsers={blockedUsers}
                                onUnblockUser={handleUnblockUser}
                                onGoToWallet={() => changeView('wallet')}
                                onViewProfile={() => changeView('profile')}
                            />
                        )}
                        {currentView === 'admin' && ((currentUser as any)?.role === 'super_admin' || (currentUser as any)?.isAdmin === true) && <AdminDashboardView />}
                        {(currentView === 'live' || isLiveMinimized) && (
                            <LiveStreamView
                                hostUid={(selectedLiveHostUid || currentUser?.uid || '').replace(/^live_/, '')}
                                userId={currentUser?.uid || ''}
                                userName={currentUser?.name || 'User'}
                                userHandle={currentUser?.handle || ''}
                                userAvatar={currentUser?.avatarUrl || ''}
                                isHost={!selectedLiveHostUid || selectedLiveHostUid.replace(/^live_/, '') === currentUser?.uid}
                                scheduledStream={selectedScheduledStream}
                                onMinimizeChange={(minimized) => {
                                    setIsLiveMinimized(minimized);
                                    if (minimized && currentView === 'live') {
                                        changeView('home');
                                    } else if (!minimized) {
                                        changeView('live');
                                    }
                                }}
                                onLeave={() => {
                                    setIsLiveMinimized(false);
                                    setSelectedLiveHostUid(null);
                                    setSelectedScheduledStream(null);
                                    changeView('home');
                                }}
                                userCoins={currentUser?.coins || 0}
                                onGoToWallet={() => changeView('wallet')}
                            />
                        )}
                    </Suspense>
                </main>

                {/* Right Side Social Graph Panel (hidden on wide Messages chat workspace) */}
                {!isMessagesView && (
                <aside className="hidden lg:block lg:col-span-3 space-y-6 sticky top-24">
                    
                    {/* Trending Hashtags Section */}
                    {trendingHashtags.length > 0 && (
                        <div>
                            <div className="flex items-center justify-between px-2 text-slate-500 border-b border-border/40 pb-2">
                                <h3 className="font-semibold text-sm flex items-center gap-1.5"><Sparkles className="h-4 w-4 text-indigo-500" /> Trending Topics</h3>
                            </div>
                            <div className="space-y-2 mt-4">
                                {trendingHashtags.map((item, i) => (
                                    <div key={i} className="flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-800/30 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer transition-colors border border-transparent hover:border-slate-200 dark:hover:border-slate-700" onClick={() => {
                                        const clean = item.tag.replace(/^#/, '');
                                        if (typeof window !== 'undefined') {
                                            const url = new URL(window.location.href);
                                            url.searchParams.set('hashtag', clean);
                                            url.searchParams.delete('view');
                                            window.history.pushState({}, '', url.toString());
                                        }
                                        setActiveHashtag(item.tag.startsWith('#') ? item.tag : `#${item.tag}`);
                                        changeView('home');
                                    }}>
                                        <div className="flex flex-col">
                                            <span className="font-semibold text-sm text-slate-700 dark:text-slate-300">{item.tag}</span>
                                            <span className="text-xs text-muted-foreground">{item.count} {item.count === 1 ? 'post' : 'posts'}</span>
                                        </div>
                                        <div className="text-xs font-medium text-slate-400">#{i + 1}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Follow Requests Section */}
                    {friendRequests.length > 0 && (
                        <div>
                            <div className="flex items-center justify-between px-2 text-slate-500 border-b border-border/40 pb-2">
                                <h3 className="font-semibold text-sm">Follow Requests</h3>
                                <Badge className="bg-indigo-500">{friendRequests.length}</Badge>
                            </div>
                            <div className="space-y-3 mt-4">
                                {friendRequests.map((req, i) => (
                                    <div key={i} className="flex flex-col gap-2 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-border/50">
                                        <div className="flex items-center gap-3">
                                            <Avatar className="h-10 w-10 border border-border/50">
                                                <AvatarImage src={req.from?.avatarUrl} alt={req.from?.name} />
                                                <AvatarFallback>{req.from?.name?.charAt(0) || 'U'}</AvatarFallback>
                                            </Avatar>
                                            <div className="flex flex-col overflow-hidden">
                                                <Link href={`/profile/${req.from?.handle}`} className="text-sm font-semibold text-slate-700 dark:text-slate-300 hover:text-indigo-500 transition-colors truncate">
                                                    {req.from?.name}
                                                </Link>
                                                <span className="text-xs text-muted-foreground truncate">@{req.from?.handle}</span>
                                            </div>
                                        </div>
                                        <div className="flex gap-2 w-full mt-1">
                                            <Button size="sm" className="w-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm" onClick={(e) => handleAcceptFriendRequest({ id: req.uid, type: 'friend_request', fromUser: req.from, timestamp: req.timestamp, read: false }, e as any)}>
                                                Accept
                                            </Button>
                                            <Button size="sm" variant="outline" className="w-full" onClick={() => {
                                                // Optional: add decline handler
                                                toast({ title: 'Request declined' })
                                                deleteDoc(doc(db, 'users', currentUser.uid, 'friendRequests', req.uid));
                                            }}>
                                                Decline
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Suggested to Follow Section */}
                    <div>
                        <div className="flex items-center justify-between px-2 text-slate-500 border-b border-border/40 pb-2">
                            <h3 className="font-semibold text-sm">Suggested to Follow</h3>
                        </div>
                        <div className="space-y-3 mt-4">
                            {friendSuggestions.length === 0 && (
                                <div className="text-xs text-muted-foreground px-2">Loading suggestions...</div>
                            )}
                            {friendSuggestions.map((suggestion, i) => {
                                const requestSent = sentFriendRequests.has(suggestion.uid);
                                return (
                                    <div key={i} className="flex items-center justify-between gap-3 p-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg transition-colors group">
                                        <Link href={`/profile/${suggestion.handle}`} className="flex items-center gap-3 overflow-hidden flex-1">
                                            <Avatar className="h-9 w-9 border border-border/50">
                                                <AvatarImage src={suggestion.avatarUrl} alt={suggestion.name} />
                                                <AvatarFallback>{suggestion.name?.charAt(0) || 'U'}</AvatarFallback>
                                            </Avatar>
                                            <div className="flex flex-col overflow-hidden">
                                                <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 group-hover:text-indigo-500 transition-colors truncate">{suggestion.name}</span>
                                                <span className="text-xs text-muted-foreground truncate">@{suggestion.handle}</span>
                                            </div>
                                        </Link>
                                        <Button 
                                            size="icon" 
                                            variant={requestSent ? "secondary" : "outline"} 
                                            className={cn("h-8 w-8 shrink-0 rounded-full transition-all", requestSent ? "bg-indigo-100 text-indigo-700" : "hover:bg-indigo-50 hover:text-indigo-600 hover:border-indigo-200")}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (!requestSent) handleAddFriend(suggestion as any);
                                            }}
                                            disabled={requestSent}
                                        >
                                            {requestSent ? <Check className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                                        </Button>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="pt-3">
                            <Button variant="outline" className="w-full text-xs font-semibold text-indigo-600 border-indigo-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 flex items-center justify-center gap-2" onClick={() => changeView('friends')}>
                                <Users className="h-4 w-4" /> View All Following & Requests
                            </Button>
                        </div>
                    </div>
                </aside>
                )}
            </div>

            {/* Minimalist 5-Item Mobile Bottom Navigation Bar (Spacious, Balanced, Uncluttered) */}
            {!isMobileFullscreenFeature && (
                <nav
                    aria-label="Primary mobile navigation"
                    className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-background/95 backdrop-blur-xl border-t border-border/60 shadow-[0_-8px_30px_rgba(0,0,0,0.25)] pb-[env(safe-area-inset-bottom)]"
                >
                    <div className="grid grid-cols-5 items-center max-w-md mx-auto px-1 h-16">
                        <MobileNavItem
                            icon={Home}
                            label="Home"
                            active={currentView === 'home'}
                            onClick={() => changeView('home')}
                        />
                        <MobileNavItem
                            icon={Compass}
                            label="Explore"
                            active={currentView === 'explore'}
                            onPreload={() => preloadViewChunk('explore')}
                            onClick={() => changeView('explore')}
                        />
                        <MobileNavItem
                            icon={MessageSquare}
                            label="Messages"
                            active={currentView === 'messages'}
                            onPreload={() => preloadViewChunk('messages')}
                            onClick={() => changeView('messages')}
                        />
                        <MobileNavItem
                            icon={Store}
                            label="Market"
                            active={false}
                            href="/marketplace"
                        />
                        <MobileNavItem
                            icon={Cog}
                            label="Settings"
                            active={currentView === 'settings'}
                            href="/settings"
                            badge={
                                friendRequests.length > 0 ? (
                                    <span className="absolute -top-0.5 -right-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-background" />
                                ) : undefined
                            }
                        />
                    </div>
                </nav>
            )}

            {/* Micro-Overlay Global Drawer Shell for Post Discussions Comments sheet thread views */}
            <AccountSecurityDialog
                open={isAccountSecurityOpen}
                onOpenChange={setIsAccountSecurityOpen}
            />
            {selectedPostForComments && (
                <CommentSheet
                    post={selectedPostForComments}
                    highlightedCommentId={highlightedCommentId}
                    onOpenChange={(open) => {
                        if (!open) {
                            setSelectedPostForComments(null);
                            setHighlightedCommentId(null);
                        }
                    }}
                    onCommentSubmit={handleComment}
                    currentUser={currentUser}
                    blockedUids={blockedUidsSet}
                />
            )}
            {isClient &&
                topBannerAlert &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        role="status"
                        aria-live="assertive"
                        className="fixed top-2.5 left-1/2 -translate-x-1/2 z-[120] w-[calc(100%-1rem)] max-w-md pt-[env(safe-area-inset-top)] pointer-events-none animate-in slide-in-from-top-4 fade-in duration-200"
                    >
                        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-indigo-500/45 bg-slate-950/95 text-slate-100 p-3 shadow-2xl shadow-black/60 backdrop-blur-xl ring-1 ring-white/10">
                            <button
                                type="button"
                                onClick={() => {
                                    const targetNotif = topBannerAlert.notification;
                                    const targetFcm = topBannerAlert.fcmData;
                                    setTopBannerAlert(null);
                                    openNotificationTarget(targetNotif, targetFcm);
                                }}
                                className="flex-1 min-w-0 flex items-center gap-3 text-left"
                            >
                                <Avatar className="h-10 w-10 border border-indigo-500/40 shrink-0">
                                    <AvatarImage src={topBannerAlert.avatarUrl} />
                                    <AvatarFallback className="bg-indigo-600 text-white text-xs font-bold">
                                        {topBannerAlert.category === 'message'
                                            ? '💬'
                                            : topBannerAlert.category === 'comment'
                                            ? '💭'
                                            : topBannerAlert.category === 'follow'
                                            ? '👤'
                                            : topBannerAlert.category === 'live'
                                            ? '🔴'
                                            : '🔔'}
                                    </AvatarFallback>
                                </Avatar>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs sm:text-sm font-extrabold text-white truncate">
                                            {topBannerAlert.title}
                                        </span>
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 shrink-0">
                                            View
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-300 line-clamp-2 leading-snug mt-0.5">
                                        {topBannerAlert.description}
                                    </p>
                                </div>
                            </button>
                            <button
                                type="button"
                                aria-label="Dismiss notification"
                                onClick={() => setTopBannerAlert(null)}
                                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
}



// Root Wrapper to Safely Mount useSearchParams Hook Constraints
export default function SocialDashboard(props: SocialDashboardProps) {
    return (
        <Suspense fallback={<div className="min-h-screen bg-background p-4 max-w-2xl mx-auto pt-20 space-y-4"><FeedCardSkeleton /><FeedCardSkeleton withMedia={false} /></div>}>
            <DockedChatProvider>
                <SocialDashboardInternal {...props} />
                <DockedChatContainer />
            </DockedChatProvider>
        </Suspense>
    );
}