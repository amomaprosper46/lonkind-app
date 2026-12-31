'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getLiveRoomId } from '@/lib/zego';
import { db, auth } from '@/lib/firebase';
import { collection, addDoc, serverTimestamp, query, orderBy, onSnapshot, limit, doc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, increment } from 'firebase/firestore';
import { Send, MessageSquare, Gift, X, Sparkles, Eye, Power, Loader2, Heart, Video, VideoOff, Mic, MicOff, Radio, Flame, Music, Gamepad2, Check, Layers, Trophy, Target, Pin, PinOff, Crown, RefreshCw, Volume2, VolumeX, Share2, BarChart3, Users, UserPlus, UserMinus, Scissors, ShieldCheck, ShieldAlert, Store, Swords, Minimize2, Maximize2, Sliders, Wifi, Clock, MoreHorizontal, Flag, HelpCircle, ArrowUp, ArrowDown, Square, RectangleHorizontal, PictureInPicture2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import UnifiedReportDialog from './unified-report-dialog';
import {
  buildEntranceBannerData,
  evaluateChatSendGuard,
  getLiveNetworkHealth,
  getStudioVideoFilterStyle,
  type LiveEntranceBannerData,
  type SlowModeSeconds,
} from '@/lib/live-upgrades';
import { LiveStudioControlsModal } from './live-studio-controls-modal';
import dynamic from 'next/dynamic';
import confetti from 'canvas-confetti';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { buildCanonicalShareUrl } from '@/lib/share-url';
import { requestLonkindPermission } from '@/lib/lonkind-permissions';
import KingLionGift from './gifts/KingLionGift';
import GoldenLionSvgGift, { GoldenLionSvgPreview } from './gifts/GoldenLionSvgGift';
import RoyalCrownSvgGift, { RoyalCrownSvgPreview } from './gifts/RoyalCrownSvgGift';
import UniverseGift from './gifts/UniverseGift';
import Phoenix3DGift from './gifts/Phoenix3DGift';
import PreLiveStudio, { type PreLiveStudioConfig } from './pre-live-studio';
import type { ScheduledStreamDoc } from './upcoming-lives-banner';
import {
  CreateLivePollModal,
  LivePollOverlay,
  FloatingHeartsController,
  LiveQaOverlay,
} from './live-interactive-overlays';
import {
  ComboGiftBannerOverlay,
  ComboGiftDrawer,
  LiveStreamGoalBar,
  EditStreamGoalModal,
} from './live-monetization-overlays';
import {
  useMultiGuestSystem,
  MultiGuestSplitGridOverlay,
  HostGuestManagementDrawer,
} from './multi-guest-stage';
import {
  LivePinnedProductCard,
  HostPinShopDrawer,
  InLiveShareModal,
  PostLiveRecapModal,
  type LiveBroadcastRecapStats,
} from './live-shopping-and-recap';
import {
  useRollingLiveClipBuffer,
  PublishClipModal,
  type CapturedClipPayload,
} from './live-clip-recorder';
import {
  useLiveModerationSystem,
  ModShieldBadge,
  ChatMessageModerationModal,
  type ModTargetMessage,
} from './live-moderation-system';
import GiftTakeoverEngine, { GiftTakeoverEvent } from './gifts/GiftTakeoverEngine';
import CinematicGiftStage, { type CinematicGiftStageEvent } from './gifts/CinematicGiftStage';
import MicroGiftBurstOverlay, { type MicroGiftBurstItem } from './gifts/MicroGiftBurstOverlay';
import { playMicroGiftChime } from '@/lib/gift-cinema-audio';
import InLiveCoinRechargeModal from './in-live-coin-recharge-modal';
import { useGiftPlaybackPreferences } from '@/lib/gift-quality-profile';
import SvgaLottieVectorCard from './gifts/SvgaLottieVectorCard';
import { useGiftQueueManager } from '@/lib/gift-queue-manager';
import { useGiftTapBatcherAndOutbox } from '@/lib/gift-batch-outbox';
import { stopLonkindAiSpeech } from '@/lib/lonkind-ai-voice';
import { flipActiveCameraTrack } from '@/lib/camera-flip';
import {
  startGameLiveCaptureStream,
  minimizeAppForGame,
  launchGameOrMinimize,
  buildAndroidGameIntentUri,
  applyGameWebRtcEncoding,
  syncAndroidLivePipState,
  enterAndroidLivePip,
  getGameCaptureSupport,
  type GameCaptureSession,
} from '@/lib/android-game-capture';
import {
  resolveGameCaptureConfig,
  GAME_PERFORMANCE_TIER_META,
  type GamePerformanceTier,
} from '@/lib/game-streaming-profiles';
import {
  computePkHost1BarPercent,
  formatPkClock,
  getPkRemainingSeconds,
  isPkDoublePointsActive,
  type PkBattleState,
  type PkSide,
} from '@/lib/pk-battle';

const LivePkLauncherModal = dynamic(() => import('./live-pk-launcher-modal'), { ssr: false });

// Feature flag: Live Marketplace / Live Shopping (in-live modal experience with zero stream reload)
const LIVE_MARKETPLACE_ENABLED = true;

const FREE_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

interface LiveMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  type?: 'text' | 'gift' | 'vip_entrance';
  giftIcon?: string;
  giftName?: string;
  vipLevel?: number;
  vipBadge?: string;
  deleted?: boolean;
  createdAtMs?: number;
  timestamp: any;
}

export function getVipTier(coins: number) {
  if (coins >= 100000) {
    return {
      level: 10,
      title: 'ROYAL EMPEROR',
      badge: '👑 VIP 10',
      vehicle: 'Golden Lion',
      videoUrl: '',
      color: 'from-amber-400 via-red-500 to-yellow-500',
    };
  }
  if (coins >= 20000) {
    return {
      level: 8,
      title: 'ROYAL DUKE',
      badge: '👑 VIP 8',
      vehicle: 'Royal Crown',
      videoUrl: '',
      color: 'from-purple-500 via-indigo-500 to-pink-500',
    };
  }
  if (coins >= 5000) {
    return {
      level: 5,
      title: 'STAR COMMANDER',
      badge: '✨ VIP 5',
      vehicle: 'Starlight',
      videoUrl: '',
      color: 'from-cyan-400 to-blue-600',
    };
  }
  if (coins >= 1000) {
    return {
      level: 3,
      title: 'DIAMOND NOBLE',
      badge: '💎 VIP 3',
      vehicle: 'Diamond Radiance',
      videoUrl: '',
      color: 'from-indigo-400 to-purple-600',
    };
  }
  return {
    level: 0,
    title: '',
    badge: '',
    vehicle: '',
    videoUrl: '',
    color: '',
  };
}

export const PK_PENALTIES = [
  '💪 Do 10 Pushups Live on Camera!',
  '🎤 Sing a 30-Second Song Acapella!',
  '💃 Freestyle Dance for 30 Seconds!',
  '👑 Give a Royal Shoutout to Top 3 Gifters!',
  '🤪 Hold a Funny Face for 20 Seconds!',
  '💧 Chug a Full Glass of Water in 10 Seconds!',
];

interface FloatingGift {
  id: string;
  icon: string;
  name: string;
  senderName: string;
  xPercent: number;
}

interface FloatingLike {
  id: string;
  xPercent: number;
  emoji: string;
}

export const GIFT_CATALOG: Array<{
  id: string;
  name: string;
  icon: string;
  price: number;
  color: string;
  isSuper?: boolean;
  image3d?: string;
  previewGifUrl?: string;
  videoUrl: string;
  webmUrl?: string;
  lottieUrl?: string;
  badgeTag?: string;
}> = [
  {
    id: 'rose',
    name: 'Rose',
    icon: '🌹',
    price: 10,
    color: 'from-rose-500 to-pink-600',
    isSuper: false,
    image3d: '/gifts/cgi/rose.jpg',
    videoUrl: '',
  },
  {
    id: 'heart',
    name: 'Finger Heart',
    icon: '🫰',
    price: 25,
    color: 'from-pink-500 to-rose-500',
    isSuper: false,
    image3d: '/gifts/cgi/heart.jpg',
    videoUrl: '',
  },
  {
    id: 'perfume',
    name: 'Luxury Perfume',
    icon: '🌸',
    price: 100,
    color: 'from-fuchsia-500 to-purple-600',
    isSuper: false,
    image3d: '/gifts/cgi/perfume.jpg',
    videoUrl: '',
  },
  {
    id: 'ring',
    name: 'Gold Ring',
    icon: '💍',
    price: 500,
    color: 'from-amber-400 to-yellow-600',
    isSuper: false,
    image3d: '/gifts/cgi/ring.jpg',
    videoUrl: '',
  },
  {
    id: 'diamond',
    name: 'Diamond Radiance',
    icon: '💎',
    price: 1000,
    color: 'from-cyan-400 to-blue-600',
    isSuper: true,
    image3d: '/gifts/cgi/diamond.jpg',
    videoUrl: '',
    badgeTag: 'PRISM 3D',
  },
  {
    id: 'crown',
    name: 'Royal Crown',
    icon: '👑',
    price: 2500,
    color: 'from-yellow-400 via-amber-500 to-orange-500',
    isSuper: true,
    image3d: '/gifts/cgi/crown.jpg',
    videoUrl: '',
    badgeTag: 'ROYAL',
  },
  {
    id: 'car',
    name: 'Neon Supercar',
    icon: '🏎️',
    price: 5000,
    color: 'from-indigo-500 via-purple-600 to-pink-500',
    isSuper: true,
    image3d: '/gifts/cgi/car.jpg',
    videoUrl: '',
    badgeTag: 'NITRO 3D',
  },
  {
    id: 'rocket',
    name: 'Space Rocket',
    icon: '🚀',
    price: 10000,
    color: 'from-blue-500 via-indigo-600 to-violet-600',
    isSuper: true,
    image3d: '/gifts/cgi/rocket.jpg',
    videoUrl: '',
    badgeTag: 'ORBITAL',
  },
  {
    id: 'yacht',
    name: 'Luxury Yacht',
    icon: '🛥️',
    price: 30000,
    color: 'from-cyan-400 via-blue-500 to-indigo-600',
    isSuper: true,
    image3d: '/gifts/cgi/yacht.jpg',
    videoUrl: '',
    badgeTag: 'VIP YACHT',
  },
  {
    id: 'phoenix',
    name: 'Fire Phoenix',
    icon: '🦅',
    price: 40000,
    color: 'from-orange-500 via-red-600 to-amber-400',
    isSuper: true,
    image3d: '/gifts/cgi/phoenix.jpg',
    videoUrl: '',
    badgeTag: 'MYTHIC',
  },
];

interface LiveStreamViewProps {
  hostUid: string;
  userId: string;
  userName: string;
  userHandle?: string;
  userAvatar?: string;
  isHost: boolean;
  onLeave: () => void;
  userCoins?: number;
  onGoToWallet?: () => void;
  isGuest?: boolean;
  onRequireAuth?: () => void;
  scheduledStream?: ScheduledStreamDoc | null;
  onMinimizeChange?: (minimized: boolean) => void;
}

export function playLonkindSoundEffect(type: 'applause' | 'cheer' | 'airhorn' | 'fanfare' | 'bell' | 'dragon_roar') {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    if (type === 'dragon_roar') {
      // Ferocious, multi-layer resonant dragon roar audio synthesis
      const oscLow = ctx.createOscillator();
      const oscMid = ctx.createOscillator();
      const noise = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      // Deep sub-bass sweep
      oscLow.type = 'sawtooth';
      oscLow.frequency.setValueAtTime(65, ctx.currentTime);
      oscLow.frequency.exponentialRampToValueAtTime(140, ctx.currentTime + 0.3);
      oscLow.frequency.exponentialRampToValueAtTime(45, ctx.currentTime + 1.8);

      // Guttural mid-frequency roar
      oscMid.type = 'triangle';
      oscMid.frequency.setValueAtTime(160, ctx.currentTime);
      oscMid.frequency.exponentialRampToValueAtTime(260, ctx.currentTime + 0.4);
      oscMid.frequency.exponentialRampToValueAtTime(70, ctx.currentTime + 1.8);

      // Fire throat turbulent breath noise
      const bufferSize = ctx.sampleRate * 1.8;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      noise.buffer = buffer;

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(400, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.4);
      filter.frequency.exponentialRampToValueAtTime(250, ctx.currentTime + 1.8);

      gain.gain.setValueAtTime(0.01, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + 0.3);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.9);

      oscLow.connect(gain);
      oscMid.connect(gain);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      oscLow.start();
      oscMid.start();
      noise.start();

      oscLow.stop(ctx.currentTime + 1.9);
      oscMid.stop(ctx.currentTime + 1.9);
      noise.stop(ctx.currentTime + 1.9);
      return;
    }

    if (type === 'airhorn') {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc1.type = 'sawtooth';
      osc2.type = 'square';
      osc1.frequency.setValueAtTime(466, ctx.currentTime);
      osc2.frequency.setValueAtTime(470, ctx.currentTime);
      osc1.frequency.exponentialRampToValueAtTime(370, ctx.currentTime + 0.4);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc1.start();
      osc2.start();
      osc1.stop(ctx.currentTime + 0.5);
      osc2.stop(ctx.currentTime + 0.5);
    } else if (type === 'bell' || type === 'fanfare') {
      const freqs = type === 'bell' ? [523.25, 659.25, 783.99] : [440, 554.37, 659.25, 880];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = f;
        gain.gain.setValueAtTime(0.2, ctx.currentTime + idx * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.1 + 0.6);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.1);
        osc.stop(ctx.currentTime + idx * 0.1 + 0.6);
      });
    } else {
      const bufferSize = ctx.sampleRate * 1.5;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1000;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 1.5);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start();
      noise.stop(ctx.currentTime + 1.5);
    }
  } catch (e) {
    console.warn('Audio synth error:', e);
  }
}

export default function LiveStreamView(props: LiveStreamViewProps) {
  useEffect(() => {
    // Ensure Lonkind AI voice replies stop immediately when entering any live stream
    stopLonkindAiSpeech();
  }, []);
  return <LiveStreamViewInner {...props} />;
}

function LiveStreamViewInner({
  hostUid,
  userId,
  userName,
  userHandle,
  userAvatar,
  isHost,
  onLeave,
  userCoins: initialCoins = 0,
  onGoToWallet,
  isGuest = false,
  onRequireAuth,
  scheduledStream = null,
  onMinimizeChange,
}: LiveStreamViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const roomId = getLiveRoomId(hostUid || userId || 'default_host');
  const [fallbackGuestId] = useState(() => `guest_${Math.floor(100000 + Math.random() * 900000)}`);
  const validUserId = userId || fallbackGuestId;
  const validUserName = userName || 'Guest Viewer';
  const cleanHostUid = String(hostUid || '').replace(/^live_/, '');
  const isSelfHost = Boolean(isHost || (userId && cleanHostUid && userId === cleanHostUid));

  const shareGraceUntilRef = useRef<number>(0);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);

  const persistLiveResumeToken = () => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(
        'lonkind-live-resume',
        JSON.stringify({
          roomId,
          hostUid: cleanHostUid || validUserId,
          isHost,
          savedAt: Date.now(),
        })
      );
    } catch {
      // Ignore storage errors
    }
  };

  const clearLiveResumeToken = () => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.removeItem('lonkind-live-resume');
    } catch {
      // Ignore storage errors
    }
  };

  const armExternalShareProtection = () => {
    // Keep broadcast alive for 90s while host/viewer briefly switches to WhatsApp or native share sheet
    shareGraceUntilRef.current = Date.now() + 90_000;
    persistLiveResumeToken();
  };

  const handleShareLiveStream = () => {
    setIsShareModalOpen(true);
  };

  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isGiftModalOpen, setIsGiftModalOpen] = useState(false);
  const [isQaModalOpen, setIsQaModalOpen] = useState(false);
  const [openQaCount, setOpenQaCount] = useState(0);
  const [selectedGiftQty, setSelectedGiftQty] = useState<number>(1);
  const [rechargeModalGift, setRechargeModalGift] = useState<typeof GIFT_CATALOG[0] | null>(null);
  const [isInLiveRechargeOpen, setIsInLiveRechargeOpen] = useState(false);
  const [inLiveRechargeRequiredCoins, setInLiveRechargeRequiredCoins] = useState<number | undefined>(undefined);
  const [floatingGifts, setFloatingGifts] = useState<FloatingGift[]>([]);
  const [microGiftBursts, setMicroGiftBursts] = useState<MicroGiftBurstItem[]>([]);
  const [floatingLikes, setFloatingLikes] = useState<FloatingLike[]>([]);
  const [viewerCount, setViewerCount] = useState(0);
  const [userCoins, setUserCoins] = useState(initialCoins);
  const [entranceBanner, setEntranceBanner] = useState<{ name: string; avatarUrl?: string } | null>(null);
  const [isCoHostRequested, setIsCoHostRequested] = useState(false);
  const [isCoHostAccepted, setIsCoHostAccepted] = useState(false);
  const [coHostRequests, setCoHostRequests] = useState<Array<{ id: string; uid: string; name: string; avatarUrl?: string; status: string }>>([]);
  const [isHostRequestsModalOpen, setIsHostRequestsModalOpen] = useState(false);

  // User Choice Pre-Live Studio State (auto-resumes if mobile OS reloaded PWA right after WhatsApp share)
  const [hasStartedLive, setHasStartedLive] = useState(() => {
    if (!isHost) return true;
    if (typeof window === 'undefined') return false;
    try {
      const raw = window.sessionStorage.getItem('lonkind-live-resume');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          parsed.isHost === true &&
          parsed.roomId === roomId &&
          Date.now() - Number(parsed.savedAt || 0) < 3 * 60 * 1000
        ) {
          return true;
        }
      }
    } catch {
      // Ignore parse errors
    }
    return false;
  });
  const [streamTitle, setStreamTitle] = useState(`${validUserName}'s Live Stream ✨`);
  const [streamCategory, setStreamCategory] = useState<'chat' | 'music' | 'gaming' | 'creative' | 'lifestyle'>('chat');
  const [streamMode, setStreamMode] = useState<'video' | 'audio'>('video');
  const [videoSourceMode, setVideoSourceMode] = useState<'camera' | 'game_screen'>('camera');
  const [selectedGameId, setSelectedGameId] = useState<string>('codm');
  const [customGameName, setCustomGameName] = useState<string>('');
  const [gameQualityTier, setGameQualityTier] = useState<GamePerformanceTier>('zero_lag');
  const [includeGameAudio, setIncludeGameAudio] = useState<boolean>(true);
  const gameCaptureSessionRef = useRef<GameCaptureSession | null>(null);
  const resolvedGameConfig = resolveGameCaptureConfig({
    gameId: selectedGameId,
    customGameName,
    tier: gameQualityTier,
  });
  const videoSourceModeRef = useRef<'camera' | 'game_screen'>(videoSourceMode);
  const resolvedGameConfigRef = useRef(resolvedGameConfig);
  videoSourceModeRef.current = videoSourceMode;
  resolvedGameConfigRef.current = resolvedGameConfig;
  const [isCameraEnabled, setIsCameraEnabled] = useState(true);
  const [isMicEnabled, setIsMicEnabled] = useState(true);
  const [streamVisibility, setStreamVisibility] = useState<'public' | 'followers'>('public');
  const [allowChat, setAllowChat] = useState(true);
  const [allowGifts, setAllowGifts] = useState(true);
  const [allowCoHostRequests, setAllowCoHostRequests] = useState(true);
  const [streamThumbnailUrl, setStreamThumbnailUrl] = useState<string>('');
  const [isCreatePollModalOpen, setIsCreatePollModalOpen] = useState(false);
  const [isComboGiftDrawerOpen, setIsComboGiftDrawerOpen] = useState(false);
  const [isEditGoalModalOpen, setIsEditGoalModalOpen] = useState(false);
  const [isMultiGuestDrawerOpen, setIsMultiGuestDrawerOpen] = useState(false);
  const [isPinShopDrawerOpen, setIsPinShopDrawerOpen] = useState(false);
  const [isStudioToolsOpen, setIsStudioToolsOpen] = useState(false);
  const [isLiveToolsSheetOpen, setIsLiveToolsSheetOpen] = useState(false);
  const [isGameLaunchHelperOpen, setIsGameLaunchHelperOpen] = useState(false);
  const [isReportLiveOpen, setIsReportLiveOpen] = useState(false);
  const [isMiniPlayer, setIsMiniPlayer] = useState(false);
  const [miniPlayerPosition, setMiniPlayerPosition] = useState<'top' | 'bottom'>('bottom');
  const [miniPlayerShape, setMiniPlayerShape] = useState<'square' | 'rect'>('rect');
  const toggleMiniPlayer = (next: boolean) => {
    setIsMiniPlayer(next);
    onMinimizeChange?.(next);
  };
  useEffect(() => {
    const liveActive = hasStartedLive || !isHost;
    void syncAndroidLivePipState(liveActive, miniPlayerShape);
    return () => {
      void syncAndroidLivePipState(false, miniPlayerShape);
    };
  }, [hasStartedLive, isHost, miniPlayerShape]);
  const [ringLightLevel, setRingLightLevel] = useState<0 | 1 | 2 | 3>(0);
  const [mirrorFrontCamera, setMirrorFrontCamera] = useState(true);
  const [slowModeSeconds, setSlowModeSeconds] = useState<SlowModeSeconds>(0);
  const [followersOnlyChat, setFollowersOnlyChat] = useState(false);
  const [isFollowingHost, setIsFollowingHost] = useState(false);
  const [lastChatSentAtMs, setLastChatSentAtMs] = useState(0);
  const [mvpEntranceBanner, setMvpEntranceBanner] = useState<LiveEntranceBannerData | null>(null);
  const [networkHealth, setNetworkHealth] = useState(() =>
    getLiveNetworkHealth({ online: typeof navigator !== 'undefined' ? navigator.onLine : true })
  );
  const [postLiveRecapStats, setPostLiveRecapStats] = useState<LiveBroadcastRecapStats | null>(null);
  const [streamEndedByHost, setStreamEndedByHost] = useState(false);
  const [endedCountdown, setEndedCountdown] = useState(4);
  const hostHasEndedRef = useRef<boolean>(false);
  const latestIdTokenRef = useRef<string | null>(null);
  const peakViewersRef = useRef<number>(0);
  const liveHypeTapsRef = useRef<number>(0);
  const streamStartedAtMsRef = useRef<number>(Date.now());
  const liveGiftsCountRef = useRef<number>(0);
  const liveDiamondsEarnedRef = useRef<number>(0);

  useEffect(() => {
    if (hasStartedLive) {
      hostHasEndedRef.current = false;
      streamStartedAtMsRef.current = Date.now();
      persistLiveResumeToken();
      if (isHost && auth.currentUser) {
        auth.currentUser.getIdToken().then((t) => {
          latestIdTokenRef.current = t;
        }).catch(() => {});
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasStartedLive, roomId]);

  // Multi-Guest / Co-Host Live Boxes System (Up to 3 Active Co-Hosts + Host = 4-Way Dynamic Grid)
  const multiGuest = useMultiGuestSystem({
    streamId: roomId,
    hostUid: hostUid.replace(/^live_/, ''),
    currentUserId: validUserId,
    currentUsername: validUserName,
    currentAvatar: userAvatar,
    isHost,
    isGuestViewer: isGuest,
    allowCoHostRequests,
  });

  // Restrict both the live stream host AND any active co-host on stage from gifting themselves
  const isActiveCoHost = Boolean(multiGuest.isMeActiveOnStage || isCoHostAccepted);
  const isGiftSelfRestricted = Boolean(isSelfHost || isActiveCoHost);

  // High-Impact Gifting Moments State
  const [giftCombo, setGiftCombo] = useState<{ giftId: string; count: number }>({ giftId: '', count: 1 });
  const comboTimerRef = useRef<any>(null);
  const [vipBanner, setVipBanner] = useState<{
    senderName: string;
    senderAvatar?: string;
    giftName: string;
    giftIcon: string;
    combo: number;
    price: number;
  } | null>(null);
  const [activeCenterGift, setActiveCenterGift] = useState<{
    gift: typeof GIFT_CATALOG[0];
    senderName: string;
    combo: number;
  } | null>(null);
  const [activeKingLionGift, setActiveKingLionGift] = useState<{
    senderName: string;
    senderAvatar?: string;
    combo: number;
  } | null>(null);
  const [activeUniverseGift, setActiveUniverseGift] = useState<{
    senderName: string;
    senderAvatar?: string;
    combo: number;
  } | null>(null);
  const [customTakeoverEvent, setCustomTakeoverEvent] = useState<GiftTakeoverEvent | null>(null);
  const [previewGiftEvent, setPreviewGiftEvent] = useState<CinematicGiftStageEvent | null>(null);
  const [showCustomAssetPanel, setShowCustomAssetPanel] = useState(false);
  const [customWebmUrl, setCustomWebmUrl] = useState('');
  const [customLottieUrl, setCustomLottieUrl] = useState('');
  const [isScreenShaking, setIsScreenShaking] = useState(false);
  const sessionStartedAtMsRef = useRef<number>(Date.now());
  const {
    preferences: giftPlaybackPrefs,
    effectiveMode: giftEffectiveMode,
    qualityProfile: giftQualityProfile,
    updatePreferences: updateGiftPlaybackPrefs,
  } = useGiftPlaybackPreferences();

  // TikTok-Scale Frontend Gift Queue, Combo Coalescer & Kafka Broker Telemetry
  const {
    activeGift: queuedActiveGift,
    queuedGifts,
    sideComboSlots,
    brokerStats,
    enqueueGift,
    completeActiveGift,
    resetGiftQueue,
    simulateSimultaneousBurst,
  } = useGiftQueueManager(roomId);

  // Top Gifters & Contributor Leaderboard State (Powered by Redis Sorted Sets: ZINCRBY / ZREVRANGE)
  const [contributors, setContributors] = useState<Array<{
    rank?: number;
    uid: string;
    name: string;
    avatarUrl?: string;
    totalCoins: number;
    lastGiftName?: string;
    lastGiftIcon?: string;
    lastGiftAt?: any;
  }>>([]);
  const [redisTelemetry, setRedisTelemetry] = useState<{
    redisKey: string;
    lastWriteCommand: string;
    top3ReadCommand: string;
    roomZincrbyOps: number;
    roomZrevrangeOps: number;
    primaryDbQueries: number;
    readLatencyMs: number;
    recentCommands: Array<{ id: string; command: string; latencyMs: number; timestampMs: number }>;
  }>({
    redisKey: `stream:leaderboard:${roomId}`,
    lastWriteCommand: `ZINCRBY stream:leaderboard:${roomId} 100 "Alice"`,
    top3ReadCommand: `ZREVRANGE stream:leaderboard:${roomId} 0 2 WITHSCORES`,
    roomZincrbyOps: 0,
    roomZrevrangeOps: 0,
    primaryDbQueries: 0,
    readLatencyMs: 0.02,
    recentCommands: [],
  });
  const [isContributorsModalOpen, setIsContributorsModalOpen] = useState(false);
  const [leaderboardBanner, setLeaderboardBanner] = useState<{ name: string; avatarUrl?: string; coins: number } | null>(null);
  const prevLeaderUidRef = useRef<string | null>(null);

  // Creator Stream Goal State
  const [goalEnabled, setGoalEnabled] = useState(false);
  const [goalTitle, setGoalTitle] = useState('Community Goal 🎯');
  const [goalTarget, setGoalTarget] = useState(1000);
  const [streamGoal, setStreamGoal] = useState<{
    enabled: boolean;
    title: string;
    targetCoins: number;
    currentCoins: number;
    achieved?: boolean;
  } | null>(null);
  const [hasCelebratedGoal, setHasCelebratedGoal] = useState(false);

  // Pinned Notice / Announcement State
  const [pinnedComment, setPinnedComment] = useState<{
    text: string;
    senderName: string;
    pinnedAt?: any;
  } | null>(null);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pinInputText, setPinInputText] = useState('');
  const [isEndConfirmModalOpen, setIsEndConfirmModalOpen] = useState(false);

  // Native WebRTC Live Streaming State & Refs ($0/month, Zero Third-Party Expiration)
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const hasJoinedRoomRef = useRef(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const coHostVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const coHostLocalStreamRef = useRef<MediaStream | null>(null);
  const hostPeersRef = useRef<Map<string, { pc: RTCPeerConnection; offerId: string; addedCandCount: number }>>(new Map());
  const viewerPeerRef = useRef<RTCPeerConnection | null>(null);
  const [cameraFacingMode, setCameraFacingMode] = useState<'user' | 'environment'>('user');

  // Mobile background/WhatsApp return recovery: re-play video & recover ended camera/mic tracks automatically
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityResume = async () => {
      if (document.visibilityState !== 'visible') return;
      if (!hasStartedLive) return;

      if (!isHost) {
        if (remoteVideoRef.current) {
          remoteVideoRef.current.play().catch(() => {});
        }
        return;
      }

      if (videoSourceMode === 'game_screen') {
        if (localVideoRef.current) {
          localVideoRef.current.play().catch(() => {});
        }
        return;
      }

      const existing = localStreamRef.current;
      const tracks = existing ? existing.getTracks() : [];
      const needsRecovery =
        !existing || tracks.length === 0 || tracks.some((t) => t.readyState === 'ended');

      if (!needsRecovery) {
        if (localVideoRef.current) {
          localVideoRef.current.play().catch(() => {});
        }
        return;
      }

      try {
        const recoverPerm = await requestLonkindPermission(
          streamMode === 'video' ? 'camera_microphone' : 'microphone',
          { contextLabel: 'Live Broadcast', bypassIfPreApproved: true }
        );
        if (!recoverPerm.allowed) return;

        const freshStream =
          streamMode === 'video'
            ? await navigator.mediaDevices.getUserMedia({
                video: { facingMode: cameraFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: true,
              })
            : await navigator.mediaDevices.getUserMedia({ video: false, audio: true });

        freshStream.getAudioTracks().forEach((t) => {
          t.enabled = isMicEnabled;
        });
        freshStream.getVideoTracks().forEach((t) => {
          t.enabled = isCameraEnabled;
        });

        localStreamRef.current = freshStream;
        setActiveBroadcastStream(freshStream);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = freshStream;
          localVideoRef.current.play().catch(() => {});
        }

        const freshVideo = freshStream.getVideoTracks()[0];
        const freshAudio = freshStream.getAudioTracks()[0];
        hostPeersRef.current.forEach(({ pc }) => {
          pc.getSenders().forEach((sender) => {
            if (sender.track?.kind === 'video' && freshVideo) {
              sender.replaceTrack(freshVideo).catch(() => {});
            } else if (sender.track?.kind === 'audio' && freshAudio) {
              sender.replaceTrack(freshAudio).catch(() => {});
            }
          });
        });
      } catch {
        // Ignore if user denied permissions
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityResume);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityResume);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasStartedLive, isHost, streamMode, cameraFacingMode, isMicEnabled, isCameraEnabled]);
  const [hasRemoteStream, setHasRemoteStream] = useState<boolean>(false);
  const [hasCoHostStream, setHasCoHostStream] = useState<boolean>(false);
  const [isRemoteAudioMuted, setIsRemoteAudioMuted] = useState<boolean>(false);

  // Rolling 30-Second Live Highlight Clip Buffer (Host local stream or Viewer incoming stream)
  const [activeBroadcastStream, setActiveBroadcastStream] = useState<MediaStream | null>(null);
  const [capturedClip, setCapturedClip] = useState<CapturedClipPayload | null>(null);
  const {
    isBuffering: isClipBuffering,
    bufferedSeconds: clipBufferedSeconds,
    isCapturing: isCapturingClip,
    captureLast30Seconds,
    clearBuffer: clearClipBuffer,
  } = useRollingLiveClipBuffer(
    activeBroadcastStream,
    Boolean(activeBroadcastStream) && (!isHost || hasStartedLive)
  );

  const handleTapClipThat = async () => {
    if (isGuest) {
      toast({
        title: '✂️ Sign Up to Clip Highlights',
        description: 'Sign in to capture and post 30-second live highlights on Lonkind!',
      });
      onRequireAuth?.();
      return;
    }
    const result = await captureLast30Seconds();
    if (result) {
      if (capturedClip?.url) URL.revokeObjectURL(capturedClip.url);
      setCapturedClip(result);
    }
  };

  // Trusted Moderator Role, Restricted Users (Mute/Ban) & Blocked Words Auto-Filter
  const [selectedModMessage, setSelectedModMessage] = useState<ModTargetMessage | null>(null);
  const [privateFilterNotice, setPrivateFilterNotice] = useState<string | null>(null);
  const {
    moderatorsMap,
    restrictedUsers,
    isCurrentUserMod,
    canModerate,
    myRestriction,
    toggleModerator,
    deleteChatMessage,
    muteUser10Mins,
    banUserFromStream,
    unrestrictUser,
    checkMessageBlockedWord,
  } = useLiveModerationSystem({
    roomId,
    hostUid: (hostUid || validUserId).replace(/^live_/, ''),
    currentUserId: validUserId,
    currentUserName: validUserName,
    isHost,
    isGuest,
  });

  // Lonkind Real-Time Synced 1v1 PK Battle State + 2X Final Minute Booster + Penalty Spin Wheel
  const [syncedPkBattle, setSyncedPkBattle] = useState<PkBattleState | null>(null);
  const [pkGiftTeam, setPkGiftTeam] = useState<PkSide>('host1');
  const [isPkLauncherOpen, setIsPkLauncherOpen] = useState<boolean>(false);
  const [pkWinnerBanner, setPkWinnerBanner] = useState<{ winnerName: string; scoreText: string } | null>(null);
  const [pkBattleScore, setPkBattleScore] = useState<{ host1Score: number; host2Score: number; active: boolean }>({
    host1Score: 0,
    host2Score: 0,
    active: false,
  });
  const [pkTimeLeft, setPkTimeLeft] = useState<number>(180); // 3:00 PK Battle round
  const [isPkModalOpen, setIsPkModalOpen] = useState<boolean>(false);
  const [pkWheelSpinning, setPkWheelSpinning] = useState<boolean>(false);
  const [selectedPenalty, setSelectedPenalty] = useState<string | null>(null);
  const endingPkBattleIdRef = useRef<string>('');
  const isPkBoosterActive = syncedPkBattle
    ? isPkDoublePointsActive(syncedPkBattle)
    : pkBattleScore.active && pkTimeLeft > 0 && pkTimeLeft <= 60;

  // Real-time Firestore listener on `streams/{roomId}.pkBattle` so Host & ALL Viewers stay 100% synced
  useEffect(() => {
    if (!roomId) return;
    const streamDocId = roomId.startsWith('live_') ? roomId : `live_${roomId}`;
    let lastCompletedBattleId = '';
    const unsubPk = onSnapshot(
      doc(db, 'streams', streamDocId),
      (snap) => {
        if (!snap.exists()) return;
        const pk = snap.data()?.pkBattle as PkBattleState | undefined;
        if (!pk) return;
        setSyncedPkBattle(pk);
        setPkBattleScore({
          active: Boolean(pk.active),
          host1Score: Number(pk.host1Score || 0),
          host2Score: Number(pk.host2Score || 0),
        });
        setPkTimeLeft(getPkRemainingSeconds(pk));
        if (pk.penaltyText) {
          setSelectedPenalty(pk.penaltyText);
        } else if (pk.active && !pk.penaltyText) {
          setSelectedPenalty(null);
        }

        if (!pk.active && pk.winnerSide && pk.battleId && pk.battleId !== lastCompletedBattleId) {
          lastCompletedBattleId = pk.battleId;
          const winnerName =
            pk.winnerSide === 'draw'
              ? 'Epic Tie Match!'
              : pk.winnerSide === 'host1'
              ? `${pk.host1Name} Wins!`
              : `${pk.host2Name} Wins!`;
          setPkWinnerBanner({
            winnerName,
            scoreText: `${pk.host1Score.toLocaleString()} vs ${pk.host2Score.toLocaleString()}`,
          });
          setTimeout(() => setPkWinnerBanner(null), 6500);
        }
      },
      () => {}
    );
    return () => unsubPk();
  }, [roomId]);

  // Network Health Meter (#3), Shared Chat Rules (#4), & Follower Status Sync
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const refreshNet = () => {
      const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
      setNetworkHealth(
        getLiveNetworkHealth({
          online: navigator.onLine,
          effectiveType: conn?.effectiveType,
          downlinkMbps: typeof conn?.downlink === 'number' ? conn.downlink : undefined,
          rttMs: typeof conn?.rtt === 'number' ? conn.rtt : undefined,
        })
      );
    };
    refreshNet();
    window.addEventListener('online', refreshNet);
    window.addEventListener('offline', refreshNet);
    const conn = (navigator as any).connection;
    conn?.addEventListener?.('change', refreshNet);
    return () => {
      window.removeEventListener('online', refreshNet);
      window.removeEventListener('offline', refreshNet);
      conn?.removeEventListener?.('change', refreshNet);
    };
  }, []);

  useEffect(() => {
    if (!roomId) return;
    const unsubRules = onSnapshot(
      doc(db, 'streams', roomId),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() || {};
        if (typeof d.slowModeSeconds === 'number') {
          setSlowModeSeconds(([0, 5, 15, 30].includes(d.slowModeSeconds) ? d.slowModeSeconds : 0) as SlowModeSeconds);
        }
        if (typeof d.followersOnlyChat === 'boolean') {
          setFollowersOnlyChat(d.followersOnlyChat);
        }
        if (!isHost && (d.streamMode === 'video' || d.streamMode === 'audio')) {
          setStreamMode(d.streamMode);
        }
        if (!isHost) {
          if (d.videoSourceMode === 'game_screen' || d.videoSourceMode === 'camera') {
            setVideoSourceMode(d.videoSourceMode);
          }
          if (typeof d.gameId === 'string' && d.gameId) {
            setSelectedGameId(d.gameId);
          }
          if (typeof d.gameName === 'string' && d.gameName) {
            setCustomGameName(d.gameName);
          }
          if (
            d.gameQualityTier === 'zero_lag' ||
            d.gameQualityTier === 'balanced' ||
            d.gameQualityTier === 'hd'
          ) {
            setGameQualityTier(d.gameQualityTier);
          }
        }
      },
      () => {}
    );
    return () => unsubRules();
  }, [roomId, isHost]);

  useEffect(() => {
    const cleanHost = (hostUid || '').replace(/^live_/, '');
    if (isHost || isGuest || !validUserId || !cleanHost || validUserId === cleanHost) return;
    const unsubFollow = onSnapshot(
      doc(db, 'users', cleanHost, 'followers', validUserId),
      (snap) => setIsFollowingHost(snap.exists()),
      () => {}
    );
    return () => unsubFollow();
  }, [hostUid, validUserId, isHost, isGuest]);

  // VIP Gifter Level & Luxury Entrance HD Video State
  const userVipTier = getVipTier(userCoins);
  const [vipEntranceBanner, setVipEntranceBanner] = useState<{
    name: string;
    avatarUrl?: string;
    badge: string;
    title: string;
    vehicle: string;
    videoUrl: string;
    color: string;
  } | null>(null);

  // Announce VIP / #1 MVP Entrance Banner once per room session when qualifying viewer joins
  useEffect(() => {
    if (!roomId || !hasStartedLive || isHost || isGuest || !validUserId) return;
    const isTopMvp = contributors[0]?.uid === validUserId;
    const entrance = buildEntranceBannerData({
      senderName: validUserName,
      senderAvatar: userAvatar,
      isTopGifter: isTopMvp,
      vipLevel: userVipTier.level,
      vipBadge: userVipTier.badge,
    });
    if (!entrance) return;
    const key = `lonkind_entrance_${roomId}_${validUserId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {}

    const chatRef = collection(db, 'live_streams', roomId, 'chat');
    const docRef = doc(chatRef);
    void setDoc(docRef, {
      senderId: validUserId,
      senderName: validUserName,
      senderAvatar: userAvatar || '',
      text: entrance.headline,
      type: 'vip_entrance',
      vipLevel: userVipTier.level,
      vipBadge: entrance.badgeText,
      isTopGifter: isTopMvp,
      deleted: false,
      createdAtMs: Date.now(),
      timestamp: serverTimestamp(),
    }).catch(() => {});
  }, [roomId, hasStartedLive, isHost, isGuest, validUserId, validUserName, userAvatar, userVipTier.level, userVipTier.badge, contributors]);

  // Live Stream Treasure Chest ("Lucky Coin Drop") State
  const [treasureChest, setTreasureChest] = useState<{
    id: string;
    senderName: string;
    unlockAtMs: number;
    expiresAtMs: number;
    rewardPool: number;
  } | null>(null);
  const [treasureCountdown, setTreasureCountdown] = useState<number>(0);
  const [claimedChestId, setClaimedChestId] = useState<string | null>(null);

  // Lonkind Video AR Filter & Sound Effects State
  const [activeFilter, setActiveFilter] = useState<'normal' | 'sparkles' | 'warm' | 'neon' | 'vintage' | 'golden'>('normal');
  const [streamHostInfo, setStreamHostInfo] = useState<{ name: string; avatar?: string; uid: string } | null>(null);

  // Admin Platform Event & Free Event Gift + AI 3D Gift Video Overrides
  const [activePlatformEvent, setActivePlatformEvent] = useState<{
    eventActive: boolean;
    eventTitle: string;
    eventBannerText: string;
    freeGiftId: string | null;
    freeGiftDailyLimit: number;
  } | null>(null);
  const [freeEventGiftSentCount, setFreeEventGiftSentCount] = useState<number>(0);
  const [giftOverrides, setGiftOverrides] = useState<Record<string, { videoUrl?: string; previewGifUrl?: string }>>({});

  useEffect(() => {
    const unsubEvents = onSnapshot(
      doc(db, 'platform_settings', 'events'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setActivePlatformEvent({
            eventActive: Boolean(d.eventActive),
            eventTitle: d.eventTitle || 'Special Event',
            eventBannerText: d.eventBannerText || '',
            freeGiftId: d.freeGiftId || null,
            freeGiftDailyLimit: Number(d.freeGiftDailyLimit) || 3,
          });
        }
      },
      () => {}
    );
    const unsubOverrides = onSnapshot(
      doc(db, 'platform_settings', 'gift_overrides'),
      (snap) => {
        if (snap.exists()) {
          setGiftOverrides(snap.data() || {});
        }
      },
      () => {}
    );
    return () => {
      unsubEvents();
      unsubOverrides();
    };
  }, []);

  // Synced PK Battle 1-Second Countdown Timer & Treasure Chest Countdown Timer
  useEffect(() => {
    const timer = setInterval(() => {
      if (syncedPkBattle?.active) {
        const rem = getPkRemainingSeconds(syncedPkBattle);
        setPkTimeLeft(rem);
        if (
          rem <= 0 &&
          isHost &&
          syncedPkBattle.battleId &&
          endingPkBattleIdRef.current !== syncedPkBattle.battleId
        ) {
          endingPkBattleIdRef.current = syncedPkBattle.battleId;
          auth.currentUser
            ?.getIdToken()
            .then((token) =>
              fetch('/api/live/pk-battle', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ streamId: roomId, action: 'end' }),
              })
            )
            .catch(() => {
              endingPkBattleIdRef.current = '';
            });
        }
      } else {
        setPkTimeLeft((prev) => {
          if (!pkBattleScore.active) return prev;
          return Math.max(0, prev - 1);
        });
      }

      if (treasureChest) {
        const now = Date.now();
        if (now >= treasureChest.expiresAtMs) {
          setTreasureChest(null);
        } else {
          const secsToUnlock = Math.max(0, Math.ceil((treasureChest.unlockAtMs - now) / 1000));
          setTreasureCountdown(secsToUnlock);
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [pkBattleScore.active, syncedPkBattle, isHost, roomId, treasureChest]);

  const handleSpinPenaltyWheel = () => {
    if (pkWheelSpinning) return;
    setPkWheelSpinning(true);
    setSelectedPenalty(null);
    playLonkindSoundEffect('cheer');
      setTimeout(() => {
      const winnerPenalty = PK_PENALTIES[Math.floor(Math.random() * PK_PENALTIES.length)];
      setSelectedPenalty(winnerPenalty);
      setPkWheelSpinning(false);
      playLonkindSoundEffect('fanfare');
      try {
        confetti({
          particleCount: 100,
          spread: 90,
          origin: { y: 0.5 },
        });
      } catch (_) {}
      if (isHost && syncedPkBattle?.battleId && roomId) {
        auth.currentUser
          ?.getIdToken()
          .then((token) =>
            token
              ? fetch('/api/live/pk-battle', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({
                    streamId: roomId,
                    action: 'set_penalty',
                    penaltyText: winnerPenalty,
                  }),
                })
              : null
          )
          .catch(() => {});
      }
    }, 2200);
  };

  const handleClaimTreasureChest = async () => {
    if (isGuest) {
      toast({
        title: '🎁 Sign Up to Claim Lucky Chest',
        description: 'Create an account to claim rewards and send gifts!',
      });
      onRequireAuth?.();
      return;
    }
    if (!treasureChest || claimedChestId === treasureChest.id || treasureCountdown > 0) return;
    setClaimedChestId(treasureChest.id);

    playLonkindSoundEffect('fanfare');
    try {
      confetti({
        particleCount: 110,
        spread: 100,
        origin: { y: 0.6 },
        colors: ['#fbbf24', '#f59e0b', '#fef08a', '#10b981'],
      });
    } catch (_) {}

    toast({
      title: `🎁 Lucky Chest Celebrated!`,
      description: `You celebrated @${treasureChest.senderName}'s Super Gift drop!`,
    });
  };

  // Listen to live stream document for real-time host info, stream goal, pinned comment, and treasure chest
  useEffect(() => {
    if (!roomId) return;
    const roomRef = doc(db, 'live_streams', roomId);
    const unsub = onSnapshot(roomRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (typeof data.sessionStartedAtMs === 'number') {
          sessionStartedAtMsRef.current = data.sessionStartedAtMs;
        }
        if (data.hostName) {
          setStreamHostInfo({
            name: data.hostName,
            avatar: data.hostAvatar,
            uid: data.hostUid,
          });
        }
        if (data.streamGoal) {
          setStreamGoal(data.streamGoal);
          // Check if goal was newly achieved
          if (data.streamGoal.enabled && data.streamGoal.currentCoins >= data.streamGoal.targetCoins && !hasCelebratedGoal) {
            setHasCelebratedGoal(true);
            playLonkindSoundEffect('fanfare');
            try {
              confetti({
                particleCount: 140,
                spread: 100,
                origin: { y: 0.45 },
                colors: ['#f59e0b', '#10b981', '#6366f1', '#ec4899', '#ffffff'],
              });
            } catch (_) {}
          }
        } else {
          setStreamGoal(null);
        }
        if (data.pinnedComment !== undefined) {
          setPinnedComment(data.pinnedComment);
        }
        if (data.treasureChest && data.treasureChest.expiresAtMs > Date.now()) {
          setTreasureChest(data.treasureChest);
        }
      }
    }, () => {});
    return () => unsub();
  }, [roomId, hasCelebratedGoal]);

  // 1. REAL REAL-TIME FIRESTORE VIEWER TRACKING & STREAM REGISTRATION
  useEffect(() => {
    if (!roomId || !validUserId) return;
    if (isHost && !hasStartedLive) return;

    const viewerRef = doc(db, 'live_streams', roomId, 'viewers', validUserId);
    const roomRef = doc(db, 'live_streams', roomId);
    const actualHostUid = (hostUid || validUserId).replace(/^live_/, '');
    const currentVip = getVipTier(userCoins);

    // Register active viewer entry in Firestore ONLY for non-host viewers.
    // Hosts broadcasting a live stream must NEVER be counted as viewers/views.
    if (!isSelfHost) {
      setDoc(viewerRef, {
        uid: validUserId,
        name: validUserName,
        avatarUrl: userAvatar || '',
        vipLevel: currentVip.level,
        vipBadge: currentVip.badge,
        vipTitle: currentVip.title,
        vipVehicle: currentVip.vehicle,
        vipVideoUrl: currentVip.videoUrl,
        vipColor: currentVip.color,
        joinedAt: serverTimestamp(),
      }, { merge: true }).catch(console.error);

      // Trigger Luxury VIP Entrance Banner for VIP viewers upon joining
      if (currentVip.level >= 3) {
        setVipEntranceBanner({
          name: validUserName,
          avatarUrl: userAvatar,
          badge: currentVip.badge,
          title: currentVip.title,
          vehicle: currentVip.vehicle,
          videoUrl: currentVip.videoUrl,
          color: currentVip.color,
        });
        playLonkindSoundEffect('fanfare');
        setTimeout(() => setVipEntranceBanner(null), 5000);
      }
    } else {
      // Ensure any stale host doc in viewers subcollection is removed
      deleteDoc(viewerRef).catch(() => {});
    }

    // Update stream status to active if host & wipe old chat/gift messages from any previous live session
    if (isHost) {
      const freshSessionMs = Date.now();
      sessionStartedAtMsRef.current = freshSessionMs;
      resetGiftQueue();
      setMessages([]);
      setVipBanner(null);

      // Server-side batch wipe of any leftover chat/gift messages via Admin SDK
      auth.currentUser?.getIdToken().then((token) => {
        if (!token) return;
        fetch('/api/live/clean-room', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ roomId }),
        }).catch(() => {});
      }).catch(() => {});

      const chatCol = collection(db, 'live_streams', roomId, 'chat');
      getDocs(chatCol)
        .then((snap) => {
          snap.docs.forEach((d) => {
            deleteDoc(d.ref).catch(() => {});
          });
        })
        .catch(() => {});

      setDoc(roomRef, {
        id: roomId,
        status: 'active',
        hostUid: actualHostUid,
        hostName: validUserName,
        hostAvatar: userAvatar || '',
        title: streamTitle || `${validUserName}'s Live Stream`,
        streamTitle: streamTitle || `${validUserName}'s Live Stream`,
        category: streamCategory,
        streamMode: streamMode,
        videoSourceMode,
        gameId: videoSourceMode === 'game_screen' ? resolvedGameConfig.gameId : null,
        gameName: videoSourceMode === 'game_screen' ? resolvedGameConfig.gameName : null,
        gameQualityTier: videoSourceMode === 'game_screen' ? resolvedGameConfig.tier : null,
        visibility: streamVisibility,
        allowChat,
        allowGifts,
        allowCoHostRequests,
        thumbnailUrl: streamThumbnailUrl || userAvatar || '',
        viewerCount: 0,
        sessionStartedAtMs: freshSessionMs,
        pinnedComment: null,
        treasureChest: null,
        streamGoal: goalEnabled ? {
          enabled: true,
          title: goalTitle || 'Community Goal 🎯',
          targetCoins: Number(goalTarget) || 1000,
          currentCoins: 0,
          achieved: false,
        } : null,
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }, { merge: true }).catch(console.error);

      // Mark host user profile as live for entire app
      updateDoc(doc(db, 'users', validUserId), {
        isLive: true,
        liveRoomId: roomId,
        liveStartedAt: serverTimestamp(),
      }).catch(() => {});
    }

    // Keep active stream heartbeat alive every 20s (stops immediately once host ends live)
    let heartbeatTimer: any = null;
    if (isHost) {
      heartbeatTimer = setInterval(() => {
        if (hostHasEndedRef.current) return;
        updateDoc(roomRef, { updatedAt: serverTimestamp() }).catch(() => {});
      }, 20000);
    }

    // Clean up when user closes browser/tab — skip ending broadcast during temporary WhatsApp/app share grace
    const handleBeforeUnload = () => {
      const inShareGrace = Date.now() < shareGraceUntilRef.current;
      if (inShareGrace) return;
      if (!isSelfHost) {
        deleteDoc(viewerRef).catch(() => {});
      }
      if (isHost && hasStartedLive && !hostHasEndedRef.current) {
        hostHasEndedRef.current = true;
        setDoc(roomRef, { status: 'ended', endedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
        setDoc(doc(db, 'streams', roomId), { status: 'ended', endedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
        updateDoc(doc(db, 'users', validUserId), { isLive: false, liveRoomId: null }).catch(() => {});
        if (latestIdTokenRef.current && typeof fetch === 'function') {
          try {
            fetch('/api/live/clean-room', {
              method: 'POST',
              keepalive: true,
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${latestIdTokenRef.current}`,
              },
              body: JSON.stringify({ roomId, endStream: true }),
            }).catch(() => {});
          } catch {}
        }
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      const inShareGrace = Date.now() < shareGraceUntilRef.current;
      if (inShareGrace) return;
      if (!isSelfHost) {
        deleteDoc(viewerRef).catch(console.error);
      }
      if (isHost && hasStartedLive && !hostHasEndedRef.current) {
        hostHasEndedRef.current = true;
        setDoc(roomRef, { status: 'ended', endedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
        setDoc(doc(db, 'streams', roomId), { status: 'ended', endedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
        updateDoc(doc(db, 'users', validUserId), { isLive: false, liveRoomId: null }).catch(() => {});
      }
    };
  }, [roomId, validUserId, validUserName, userAvatar, isHost, isSelfHost, hostUid, hasStartedLive, streamTitle, streamCategory, streamMode, goalEnabled, goalTitle, goalTarget]);

  // 2. REAL-TIME VIEWERS COUNT & VIP / STANDARD ENTRANCE BANNER LISTENER
  // Strictly excludes the stream host from the viewer count.
  useEffect(() => {
    if (!roomId) return;
    const viewersCol = collection(db, 'live_streams', roomId, 'viewers');

    const unsubscribe = onSnapshot(viewersCol, (snapshot) => {
      const realViewerDocs = snapshot.docs.filter((docSnap) => {
        const d = docSnap.data();
        if (cleanHostUid && (docSnap.id === cleanHostUid || d?.uid === cleanHostUid)) {
          return false;
        }
        if (isSelfHost && docSnap.id === validUserId) {
          return false;
        }
        return true;
      });

      const realCount = realViewerDocs.length;
      setViewerCount(realCount);
      if (realCount > peakViewersRef.current) {
        peakViewersRef.current = realCount;
      }

      if (isHost && hasStartedLive) {
        updateDoc(doc(db, 'live_streams', roomId), {
          viewerCount: realCount,
        }).catch(() => {});
      }

      snapshot.docChanges().forEach((change) => {
        if (
          change.type === 'added' &&
          change.doc.id !== validUserId &&
          (!cleanHostUid || change.doc.id !== cleanHostUid)
        ) {
          const data = change.doc.data();
          if (data.name) {
            if (data.vipLevel && data.vipLevel >= 3 && data.vipVideoUrl) {
              setVipEntranceBanner({
                name: data.name,
                avatarUrl: data.avatarUrl,
                badge: data.vipBadge || '👑 VIP',
                title: data.vipTitle || 'ROYAL VIP',
                vehicle: data.vipVehicle || 'Luxury Supercar',
                videoUrl: data.vipVideoUrl,
                color: data.vipColor || 'from-amber-400 via-red-500 to-yellow-500',
              });
              playLonkindSoundEffect('fanfare');
              setTimeout(() => setVipEntranceBanner(null), 5000);
            } else {
              setEntranceBanner({ name: data.name, avatarUrl: data.avatarUrl });
              setTimeout(() => setEntranceBanner(null), 3500);
            }
          }
        }
      });
    }, () => {});

    return () => unsubscribe();
  }, [roomId, validUserId, cleanHostUid, isSelfHost, isHost, hasStartedLive]);

  // 3. REAL-TIME CO-HOST REQUESTS & ACCEPTANCE LISTENER
  useEffect(() => {
    if (!roomId || !validUserId || isGuest) return;
    const reqsCol = collection(db, 'live_streams', roomId, 'cohost_requests');

    const unsubscribe = onSnapshot(reqsCol, (snapshot) => {
      const reqList: any[] = [];
      let myDocStatus: string | null = null;
      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        reqList.push({ id: docSnap.id, ...data });

        // Track viewer's own co-host status (accepted vs removed/declined)
        if (!isHost && docSnap.id === validUserId) {
          myDocStatus = data.status || null;
          if (data.status === 'accepted' && !isCoHostAccepted) {
            setIsCoHostAccepted(true);
            toast({
              title: '🎉 Co-Host Request Accepted!',
              description: 'The host approved your request! You are now live on split-screen.',
            });
          }
        }
      });

      if (!isHost && isCoHostAccepted && myDocStatus !== 'accepted') {
        setIsCoHostAccepted(false);
        setIsCoHostRequested(false);
        setHasCoHostStream(false);
        toast({
          title: 'Removed from Co-Host Stage',
          description: 'The host ended your co-host session.',
        });
      }

      setCoHostRequests(reqList);
    }, () => {});

    return () => unsubscribe();
  }, [roomId, validUserId, isHost, isCoHostAccepted, isGuest]);

  const handleToggleCoHostRequest = async () => {
    if (isGuest) {
      toast({
        title: '🎙️ Sign Up to Join as Co-Host',
        description: 'Create an account to join the live split-screen!',
      });
      onRequireAuth?.();
      return;
    }
    if (!roomId || !validUserId) return;
    const reqRef = doc(db, 'live_streams', roomId, 'cohost_requests', validUserId);

    if (isCoHostRequested) {
      await deleteDoc(reqRef).catch(console.error);
      setIsCoHostRequested(false);
      toast({
        title: 'Co-Host Request Canceled',
        description: 'Your guest seat request was removed.',
      });
    } else {
      await setDoc(reqRef, {
        uid: validUserId,
        name: validUserName,
        avatarUrl: userAvatar || '',
        status: 'pending',
        requestedAt: serverTimestamp(),
      });
      setIsCoHostRequested(true);
      toast({
        title: '✨ Co-Host Request Sent!',
        description: 'The host will review your request to bring you on live split-screen.',
      });
    }
  };

  const handleAcceptCoHostRequest = async (reqUid: string, reqName: string) => {
    if (!roomId) return;
    const reqRef = doc(db, 'live_streams', roomId, 'cohost_requests', reqUid);
    await updateDoc(reqRef, { status: 'accepted' });
    toast({
      title: `Approved @${reqName}! 🎉`,
      description: `Viewer @${reqName} is now joining live split-screen!`,
    });
  };

  const handleDeclineCoHostRequest = async (reqUid: string) => {
    if (!roomId) return;
    const reqRef = doc(db, 'live_streams', roomId, 'cohost_requests', reqUid);
    await updateDoc(reqRef, { status: 'declined' });
    toast({
      title: 'Request Declined',
      description: 'Co-Host seat request was declined.',
    });
  };

  const handleRemoveCoHost = async (reqUid: string, reqName?: string) => {
    if (!isHost || !roomId || !reqUid) return;
    try {
      await deleteDoc(doc(db, 'live_streams', roomId, 'cohost_requests', reqUid)).catch(() => {});
      await multiGuest.handleHostRemoveGuest(reqUid, reqName);
      const existingPeer = hostPeersRef.current.get(reqUid);
      if (existingPeer) {
        try {
          existingPeer.pc.close();
        } catch {}
        hostPeersRef.current.delete(reqUid);
      }
      if (coHostVideoRef.current) {
        coHostVideoRef.current.srcObject = null;
      }
      setHasCoHostStream(false);
    } catch {
      toast({
        variant: 'destructive',
        title: 'Removal Failed',
        description: 'Could not remove co-host right now. Please try again.',
      });
    }
  };

  // 4. REDIS SORTED SET (`ZINCRBY` / `ZREVRANGE`) LIVE LEADERBOARD ENGINE
  // Zero strain on primary SQL/Firestore DB: fetches Top 3 gifters via `ZREVRANGE stream:leaderboard:<roomId> 0 2 WITHSCORES`
  const applyRedisLeaderboardResponse = (data: any) => {
    if (!data) return;
    const rawList: any[] = data.topContributors || data.leaderboard?.topContributors || [];
    const mapped = rawList.map((entry: any, idx: number) => ({
      rank: entry.rank || idx + 1,
      uid: entry.uid || entry.member || `user_${idx}`,
      name: entry.name || entry.member || 'Anonymous',
      avatarUrl: entry.avatarUrl,
      totalCoins: Number(entry.score ?? entry.totalCoins ?? 0),
      lastGiftName: entry.lastGiftName,
      lastGiftIcon: entry.lastGiftIcon,
      lastGiftAt: entry.updatedAtMs,
    }));

    // Detect if #1 top contributor changed hands (Crown Takeover!)
    if (mapped.length > 0 && mapped[0].totalCoins > 0) {
      const topLeaderKey = mapped[0].name;
      if (prevLeaderUidRef.current && topLeaderKey !== prevLeaderUidRef.current) {
        setLeaderboardBanner({
          name: mapped[0].name,
          avatarUrl: mapped[0].avatarUrl,
          coins: mapped[0].totalCoins,
        });
        playLonkindSoundEffect('fanfare');
        setTimeout(() => setLeaderboardBanner(null), 4500);
      }
      prevLeaderUidRef.current = topLeaderKey;
    }

    setContributors(mapped);

    const tel = data.telemetry;
    const resObj = data.result || data.leaderboard;
    if (tel || resObj) {
      setRedisTelemetry((prev) => ({
        redisKey: tel?.redisKey || resObj?.key || prev.redisKey,
        lastWriteCommand:
          resObj?.command || tel?.recentCommands?.[0]?.command || prev.lastWriteCommand,
        top3ReadCommand:
          data.top3Command || resObj?.readCommand || `ZREVRANGE stream:leaderboard:${roomId} 0 2 WITHSCORES`,
        roomZincrbyOps: tel?.roomZincrbyOps ?? prev.roomZincrbyOps + (resObj ? 1 : 0),
        roomZrevrangeOps: tel?.roomZrevrangeOps ?? prev.roomZrevrangeOps + 1,
        primaryDbQueries: 0,
        readLatencyMs: tel?.readLatencyMs ?? resObj?.latencyMs ?? 0.02,
        recentCommands: tel?.recentCommands || prev.recentCommands,
      }));
    }
  };

  const executeRedisZincrby = async (
    memberName: string,
    coins: number,
    meta?: {
      uid?: string;
      avatarUrl?: string;
      giftName?: string;
      giftIcon?: string;
      batchEntries?: Array<{
        member: string;
        coins: number;
        uid?: string;
        avatarUrl?: string;
        giftName?: string;
        giftIcon?: string;
      }>;
    }
  ) => {
    try {
      const idToken = await auth?.currentUser?.getIdToken().catch(() => '');
      if (!idToken) return null;
      const res = await fetch('/api/stream-leaderboard', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          roomId,
          member: memberName,
          coins,
          uid: meta?.uid,
          avatarUrl: meta?.avatarUrl,
          giftName: meta?.giftName,
          giftIcon: meta?.giftIcon,
          batchEntries: meta?.batchEntries,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        applyRedisLeaderboardResponse(data);
        return data;
      }
    } catch (e) {
      console.warn('Redis ZINCRBY fetch error:', e);
    }
    return null;
  };

  useEffect(() => {
    if (!roomId) return;
    let isMounted = true;

    const fetchLeaderboard = async () => {
      try {
        const res = await fetch(
          `/api/stream-leaderboard?roomId=${encodeURIComponent(roomId)}&member=${encodeURIComponent(validUserName)}&top=25`
        );
        if (res.ok && isMounted) {
          const data = await res.json();
          applyRedisLeaderboardResponse(data);
        }
      } catch (_) {}
    };

    fetchLeaderboard();
    const interval = setInterval(fetchLeaderboard, 4000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [roomId, validUserName]);

  // 5. CLIENT-SIDE 500ms TAP BATCHER ("Combo x10") & IDEMPOTENT NETWORK RETRY OUTBOX
  const targetHostUidForOutbox = (hostUid || validUserId).replace(/^live_/, '');
  const {
    pendingBatch: pendingTapBatch,
    outboxItems,
    simulateNetworkDrop,
    setSimulateNetworkDrop,
    registerGiftTap,
    flushPendingBatchNow,
    retryAllPendingOutbox,
    verifyIdempotentReplayProtection,
    telemetry: batchOutboxTelemetry,
  } = useGiftTapBatcherAndOutbox({
    roomId,
    toUserId: targetHostUidForOutbox,
    senderId: validUserId,
    senderName: validUserName,
    senderAvatar: userAvatar,
    pkTeam: pkBattleScore.active ? pkGiftTeam : undefined,
    getIdToken: async () => auth.currentUser?.getIdToken(),
    onBatchCommitted: async (item, serverData) => {
      if (serverData?.leaderboard || serverData?.topContributors) {
        applyRedisLeaderboardResponse(serverData);
      }

      if (item.idempotentReplayConfirmed) {
        return;
      }

      // Write 1 single coalesced chat message for the entire Combo xN batch
      try {
        const chatRef = collection(db, 'live_streams', roomId, 'chat');
        await addDoc(chatRef, {
          senderId: validUserId,
          senderName: validUserName,
          senderAvatar: userAvatar || '',
          text:
            item.comboCount > 1
              ? `sent ${item.giftName} ${item.giftEmoji} x${item.comboCount}!`
              : `sent ${item.giftName} ${item.giftEmoji}!`,
          type: 'gift',
          giftIcon: item.giftEmoji,
          giftName: item.giftName,
          giftCombo: item.comboCount,
          vipLevel: userVipTier.level,
          vipBadge: userVipTier.badge,
          createdAtMs: Date.now(),
          timestamp: serverTimestamp(),
        });
      } catch (_) {}

      if (streamGoal?.enabled) {
        const roomRef = doc(db, 'live_streams', roomId);
        updateDoc(roomRef, {
          'streamGoal.currentCoins': increment(item.totalCoins),
        }).catch(() => {});
      }

      const matchedGift = GIFT_CATALOG.find((g) => g.id === item.giftId);
      if (matchedGift?.isSuper) {
        const now = Date.now();
        const chestData = {
          id: `chest_${now}`,
          senderName: validUserName,
          unlockAtMs: now + 12000,
          expiresAtMs: now + 45000,
          rewardPool: Math.min(2500, Math.round(item.totalCoins * 0.05)),
        };
        setTreasureChest(chestData);
        setTreasureCountdown(12);
        updateDoc(doc(db, 'live_streams', roomId), {
          treasureChest: chestData,
        }).catch(() => {});
      }

      if (serverData?.pkBattle) {
        const nextPk = serverData.pkBattle as PkBattleState;
        setSyncedPkBattle(nextPk);
        setPkBattleScore({
          active: Boolean(nextPk.active),
          host1Score: Number(nextPk.host1Score || 0),
          host2Score: Number(nextPk.host2Score || 0),
        });
      } else if (syncedPkBattle?.active || pkBattleScore.active) {
        const pkPointsEarned = isPkBoosterActive ? item.totalCoins * 2 : item.totalCoins;
        setPkBattleScore((prev) => ({
          ...prev,
          host1Score: pkGiftTeam === 'host1' ? prev.host1Score + pkPointsEarned : prev.host1Score,
          host2Score: pkGiftTeam === 'host2' ? prev.host2Score + pkPointsEarned : prev.host2Score,
        }));
      }

      toast({
        title:
          item.comboCount > 1
            ? `Sent ${item.giftName} ${item.giftEmoji} x${item.comboCount}! 🎁`
            : `Sent ${item.giftName} ${item.giftEmoji}! 🎁`,
        description: `${item.totalCoins.toLocaleString()} Coins sent to ${isHost ? validUserName : (streamHostInfo?.name || 'the host')}`,
      });
    },
    onBatchError: (item, errMsg) => {
      toast({
        variant: 'destructive',
        title: 'Gift Batch Rejected',
        description: errMsg,
      });
    },
  });

  const handlePinChatMessage = async (msg: LiveMessage) => {
    if (!roomId || !isHost) return;
    const pinnedObj = {
      id: msg.id,
      text: msg.text,
      senderName: msg.senderName || 'Viewer',
      senderAvatar: msg.senderAvatar || '',
      senderId: msg.senderId || '',
      pinnedAt: serverTimestamp(),
    };
    await Promise.all([
      setDoc(doc(db, 'streams', roomId), { pinnedMessage: pinnedObj, updatedAt: serverTimestamp() }, { merge: true }).catch(console.error),
      updateDoc(doc(db, 'live_streams', roomId), { pinnedComment: pinnedObj }).catch(console.error),
    ]);
    toast({
      title: '📌 Comment Pinned to Q&A!',
      description: `Pinned ${msg.senderName}'s message for all viewers.`,
    });
  };

  const handleSavePinnedNotice = async () => {
    if (!roomId || !isHost) return;
    const text = pinInputText.trim();
    if (!text) return;
    const pinnedObj = {
      text,
      senderName: validUserName,
      senderAvatar: userAvatar || '',
      pinnedAt: serverTimestamp(),
    };
    await Promise.all([
      setDoc(doc(db, 'streams', roomId), { pinnedMessage: pinnedObj, updatedAt: serverTimestamp() }, { merge: true }).catch(console.error),
      updateDoc(doc(db, 'live_streams', roomId), { pinnedComment: pinnedObj }).catch(console.error),
    ]);
    setIsPinModalOpen(false);
    setPinInputText('');
    toast({
      title: '📌 Notice Pinned!',
      description: 'Your announcement is now pinned at the top of the chat for all viewers.',
    });
  };

  const handleUnpinNotice = async () => {
    if (!roomId || !isHost) return;
    await Promise.all([
      setDoc(doc(db, 'streams', roomId), { pinnedMessage: null, updatedAt: serverTimestamp() }, { merge: true }).catch(console.error),
      updateDoc(doc(db, 'live_streams', roomId), { pinnedComment: null }).catch(console.error),
    ]);
    toast({
      title: 'Comment Unpinned',
      description: 'The pinned message was removed.',
    });
  };

  // Subscribe to real-time user coin balance updates (signed-in users only)
  useEffect(() => {
    if (!validUserId || isGuest || validUserId.startsWith('guest_')) return;
    const userRef = doc(db, 'users', validUserId);
    const unsubscribe = onSnapshot(
      userRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          if (typeof data.coins === 'number') {
            setUserCoins(data.coins);
          }
        }
      },
      () => {}
    );
    return () => unsubscribe();
  }, [validUserId, isGuest]);

  // Immediately tear down remote media and force viewers out cleanly when host ends live
  const triggerViewerStreamEnded = () => {
    if (isHost) return;
    clearLiveResumeToken();
    try {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.pause();
        remoteVideoRef.current.srcObject = null;
      }
      if (coHostVideoRef.current) {
        coHostVideoRef.current.pause();
        coHostVideoRef.current.srcObject = null;
      }
      if (coHostLocalStreamRef.current) {
        coHostLocalStreamRef.current.getTracks().forEach((t) => t.stop());
        coHostLocalStreamRef.current = null;
      }
      if (viewerPeerRef.current) {
        viewerPeerRef.current.close();
        viewerPeerRef.current = null;
      }
    } catch {}
    setHasRemoteStream(false);
    setHasCoHostStream(false);
    setActiveBroadcastStream(null);
    resetGiftQueue();
    setStreamEndedByHost(false);
    const closedByName = streamHostInfo?.name || validUserName || 'Creator';
    toast({
      title: `${closedByName}'s live has ended`,
      description: 'Returning you to Lonkind.',
    });
    onLeave();
  };

  // Listen for stream end status from BOTH `live_streams/{roomId}` and `streams/{roomId}` + stale heartbeat guard
  useEffect(() => {
    if (!roomId || isHost) return;
    let lastHeartbeatMs = Date.now();
    let seenActiveDoc = false;

    const handleDocUpdate = (data: any) => {
      if (!data) return;
      const status = String(data.status || '').toLowerCase();
      if (data.isHidden === true || status === 'ended' || status === 'offline') {
        triggerViewerStreamEnded();
        return;
      }
      if (status === 'active' || status === 'live') {
        seenActiveDoc = true;
      }
      const beatTs =
        (data.updatedAt && typeof data.updatedAt.toMillis === 'function' ? data.updatedAt.toMillis() : 0) ||
        (data.startedAt && typeof data.startedAt.toMillis === 'function' ? data.startedAt.toMillis() : 0);
      if (beatTs > 0) {
        lastHeartbeatMs = beatTs;
        // If viewer landed on an already-dead ghost stream whose host hasn't pinged in > 2 minutes
        if (Date.now() - beatTs > 2 * 60 * 1000 && !hasRemoteStream) {
          triggerViewerStreamEnded();
        }
      }
    };

    const unsubLive = onSnapshot(
      doc(db, 'live_streams', roomId),
      (docSnap) => {
        if (!docSnap.exists()) {
          if (seenActiveDoc) triggerViewerStreamEnded();
          return;
        }
        handleDocUpdate(docSnap.data());
      },
      () => {}
    );

    const unsubStream = onSnapshot(
      doc(db, 'streams', roomId),
      (docSnap) => {
        if (
          docSnap.exists() &&
          (docSnap.data()?.isHidden === true || String(docSnap.data()?.status || '').toLowerCase() === 'ended')
        ) {
          triggerViewerStreamEnded();
        }
      },
      () => {}
    );

    // Periodic stale-heartbeat watchdog: if host phone crashed/died without pressing End, exit cleanly after 95s
    const watchdog = window.setInterval(async () => {
      if (Date.now() - lastHeartbeatMs < 95_000) return;
      try {
        const fresh = await getDoc(doc(db, 'live_streams', roomId));
        if (!fresh.exists() || String(fresh.data()?.status || '').toLowerCase() === 'ended') {
          triggerViewerStreamEnded();
          return;
        }
        const beatTs = fresh.data()?.updatedAt?.toMillis ? fresh.data()!.updatedAt.toMillis() : 0;
        if (beatTs > 0 && Date.now() - beatTs > 95_000) {
          triggerViewerStreamEnded();
        }
      } catch {}
    }, 20_000);

    return () => {
      unsubLive();
      unsubStream();
      window.clearInterval(watchdog);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isHost]);

  // Live Hardware Controls (Mic Toggle, Camera Toggle, Front/Back Camera Flip)
  const handleToggleLiveMic = () => {
    const nextMic = !isMicEnabled;
    setIsMicEnabled(nextMic);
    const activeStream = localStreamRef.current || coHostLocalStreamRef.current;
    if (activeStream) {
      activeStream.getAudioTracks().forEach((track) => {
        track.enabled = nextMic;
      });
    }
  };

  const handleToggleLiveCamera = () => {
    const nextCam = !isCameraEnabled;
    setIsCameraEnabled(nextCam);
    const activeStream = localStreamRef.current || coHostLocalStreamRef.current;
    if (activeStream) {
      activeStream.getVideoTracks().forEach((track) => {
        track.enabled = nextCam;
      });
    }
  };

  const isFlippingCameraRef = useRef(false);

  const handleFlipCamera = async () => {
    if (isFlippingCameraRef.current) return;
    isFlippingCameraRef.current = true;
    try {
      const camPerm = await requestLonkindPermission('camera', {
        contextLabel: 'Flip Camera',
        bypassIfPreApproved: true,
      });
      if (!camPerm.allowed) return;

      const currentStream = localStreamRef.current || coHostLocalStreamRef.current;
      const peerList: RTCPeerConnection[] = [];
      hostPeersRef.current.forEach(({ pc }) => peerList.push(pc));
      if (viewerPeerRef.current) peerList.push(viewerPeerRef.current);

      const res = await flipActiveCameraTrack({
        currentFacing: cameraFacingMode,
        currentStream,
        videoElement: localVideoRef.current,
        peerConnections: peerList,
        trackEnabled: isCameraEnabled,
        idealWidth: 1280,
        idealHeight: 720,
      });

      if (res.switched) {
        setCameraFacingMode(res.facingMode);
        if (isHost && res.stream) {
          localStreamRef.current = res.stream;
          setActiveBroadcastStream(res.stream);
        } else if (!isHost && res.stream) {
          coHostLocalStreamRef.current = res.stream;
        }
      } else {
        toast({
          title: 'Camera switch unavailable',
          description:
            res.reason === 'no-other-camera'
              ? 'Only one physical camera was detected on this device.'
              : 'Could not switch between front and back cameras right now.',
        });
      }
    } catch (err) {
      console.warn('Camera flip not supported on this device:', err);
    } finally {
      isFlippingCameraRef.current = false;
    }
  };

  const handleUnmuteRemoteAudio = () => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = false;
      remoteVideoRef.current.play().catch(() => {});
      setIsRemoteAudioMuted(false);
    }
  };

  const isSwitchingSourceRef = useRef(false);

  const switchVideoSourceMode = async (nextMode: 'camera' | 'game_screen') => {
    if (!isHost || isSwitchingSourceRef.current || nextMode === videoSourceModeRef.current) return;
    isSwitchingSourceRef.current = true;
    try {
      let nextStream: MediaStream;
      let nextGameSession: GameCaptureSession | null = null;

      if (nextMode === 'game_screen') {
        if (isMicEnabled) {
          await requestLonkindPermission('microphone', {
            contextLabel: 'Gaming Live Microphone',
            bypassIfPreApproved: true,
          }).catch(() => {});
        }
        const cfg = resolvedGameConfigRef.current;
        nextGameSession = await startGameLiveCaptureStream({
          includeMic: isMicEnabled,
          includeGameAudio,
          maxLongEdge: cfg.maxLongEdge,
          targetFps: cfg.targetFps,
          jpegQuality: cfg.jpegQuality,
          gameName: cfg.shortName,
          onEnded: () => {
            toast({
              title: 'Game screen share paused',
              description: 'Screen capture ended. You can switch to camera or end live.',
            });
          },
        });
        nextStream = nextGameSession.stream;
      } else {
        const perm = await requestLonkindPermission('camera_microphone', {
          contextLabel: 'Switch to Camera',
          bypassIfPreApproved: true,
        });
        if (!perm.allowed) {
          return;
        }
        nextStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: cameraFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
      }

      // Stop old capture/camera only AFTER the replacement stream is ready
      const prevGameSession = gameCaptureSessionRef.current;
      const prevStream = localStreamRef.current;
      gameCaptureSessionRef.current = nextGameSession;

      nextStream.getAudioTracks().forEach((t) => {
        t.enabled = isMicEnabled;
      });
      nextStream.getVideoTracks().forEach((t) => {
        t.enabled = isCameraEnabled;
      });

      localStreamRef.current = nextStream;
      setActiveBroadcastStream(nextStream);
      setVideoSourceMode(nextMode);
      videoSourceModeRef.current = nextMode;

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = nextStream;
        localVideoRef.current.play().catch(() => {});
      }

      const nextVideo = nextStream.getVideoTracks()[0];
      const nextAudio = nextStream.getAudioTracks()[0];
      const cfg = resolvedGameConfigRef.current;

      hostPeersRef.current.forEach(({ pc }) => {
        pc.getSenders().forEach((sender) => {
          if (sender.track?.kind === 'video' && nextVideo) {
            sender.replaceTrack(nextVideo).catch(() => {});
          } else if (sender.track?.kind === 'audio' && nextAudio) {
            sender.replaceTrack(nextAudio).catch(() => {});
          }
        });
        if (nextMode === 'game_screen') {
          void applyGameWebRtcEncoding(pc, {
            maxVideoBitrateBps: cfg.maxVideoBitrateBps,
            maxFramerate: cfg.targetFps,
            degradationPreference: 'maintain-framerate',
          });
        }
      });

      prevStream?.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      if (prevGameSession && prevGameSession !== nextGameSession) {
        prevGameSession.stop().catch(() => {});
      }

      if (roomId) {
        const updatePayload = {
          videoSourceMode: nextMode,
          gameId: nextMode === 'game_screen' ? cfg.gameId : null,
          gameName: nextMode === 'game_screen' ? cfg.gameName : null,
          gameQualityTier: nextMode === 'game_screen' ? cfg.tier : null,
          updatedAt: serverTimestamp(),
        };
        setDoc(doc(db, 'streams', roomId), updatePayload, { merge: true }).catch(() => {});
        setDoc(doc(db, 'live_streams', roomId), updatePayload, { merge: true }).catch(() => {});
      }

      toast({
        title: nextMode === 'game_screen' ? `🎮 ${cfg.shortName} Screen Live Active` : '🎥 Switched to Camera',
        description:
          nextMode === 'game_screen'
            ? `Zero-drop switch active. Tap "Open ${cfg.shortName}" to jump straight into your game.`
            : 'Live viewers switched seamlessly to your camera without disconnecting.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: nextMode === 'game_screen' ? 'Screen Share Unavailable' : 'Camera Switch Failed',
        description: err?.message || 'Could not switch broadcast source right now.',
      });
    } finally {
      isSwitchingSourceRef.current = false;
    }
  };

  // Native WebRTC Live Stream Engine (Host Broadcaster + Viewer/Co-Host Receiver via Firestore Signaling)
  useEffect(() => {
    if (!roomId || !validUserId) return;
    if (isHost && !hasStartedLive) return;

    let isCancelled = false;
    let unsubSignaling: (() => void) | null = null;

    const startHostBroadcast = async () => {
      setIsConnecting(true);
      setConnectionError(null);

      let stream: MediaStream | null = null;
      try {
        if (streamMode === 'video' && videoSourceModeRef.current === 'game_screen') {
          if (isMicEnabled) {
            await requestLonkindPermission('microphone', {
              contextLabel: 'Gaming Live Microphone',
              bypassIfPreApproved: true,
            }).catch(() => {});
          }
          const cfg = resolvedGameConfigRef.current;
          const gameSession = await startGameLiveCaptureStream({
            includeMic: isMicEnabled,
            includeGameAudio,
            maxLongEdge: cfg.maxLongEdge,
            targetFps: cfg.targetFps,
            jpegQuality: cfg.jpegQuality,
            gameName: cfg.shortName,
            onEnded: () => {
              toast({
                title: 'Game screen share paused',
                description: 'Screen capture ended. You can switch to camera or end live.',
              });
            },
          });
          gameCaptureSessionRef.current = gameSession;
          stream = gameSession.stream;
          toast({
            title: `🎮 ${cfg.shortName} Live Active`,
            description: `Tap "Open ${cfg.shortName}" or press Home to jump into your game while live.`,
          });
        } else {
          const livePerm = await requestLonkindPermission(
            streamMode === 'video' ? 'camera_microphone' : 'microphone',
            { contextLabel: 'Go Live', bypassIfPreApproved: true }
          );
          if (!livePerm.allowed) {
            if (!isCancelled) {
              setConnectionError('Please allow Lonkind to use your camera and microphone when ready to go live.');
              setIsConnecting(false);
            }
            return;
          }
          if (streamMode === 'video') {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: cameraFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: true,
              });
            } catch (_) {
              // Fallback to audio-only if camera is unavailable
              stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
            }
          } else {
            stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
          }
        }
      } catch (err: any) {
        console.warn('Could not access camera/microphone/game capture:', err);
        if (!isCancelled) {
          setConnectionError(
            videoSourceMode === 'game_screen'
              ? err?.message || 'Screen recording permission was cancelled or unavailable.'
              : 'Please allow camera and microphone permissions in your browser to go live.'
          );
          setIsConnecting(false);
        }
        return;
      }

      if (isCancelled || !stream) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      // Apply initial mic & camera toggle states
      stream.getAudioTracks().forEach((t) => {
        t.enabled = isMicEnabled;
      });
      stream.getVideoTracks().forEach((t) => {
        t.enabled = isCameraEnabled;
      });

      localStreamRef.current = stream;
      setActiveBroadcastStream(stream);
      hasJoinedRoomRef.current = true;
      setIsConnecting(false);

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }

      // Listen for Viewer WebRTC Offers inside live_streams/{roomId}/viewers
      const viewersCol = collection(db, 'live_streams', roomId, 'viewers');
      unsubSignaling = onSnapshot(viewersCol, (snapshot) => {
        snapshot.docChanges().forEach(async (change) => {
          const viewerId = change.doc.id;
          if (viewerId === validUserId) return;

          if (change.type === 'removed') {
            const existing = hostPeersRef.current.get(viewerId);
            if (existing) {
              try {
                existing.pc.close();
              } catch (_) {}
              hostPeersRef.current.delete(viewerId);
            }
            return;
          }

          const data = change.doc.data();
          const offer = data.rtcOffer;
          if (!offer || !offer.sdp || !offer.offerId) return;

          const existingPeer = hostPeersRef.current.get(viewerId);

          // If this is a brand new offer from this viewer, create a fresh RTCPeerConnection
          if (!existingPeer || existingPeer.offerId !== offer.offerId) {
            if (existingPeer) {
              try {
                existingPeer.pc.close();
              } catch (_) {}
            }

            const pc = new RTCPeerConnection(FREE_RTC_CONFIG);
            const peerRecord = { pc, offerId: offer.offerId, addedCandCount: 0 };
            hostPeersRef.current.set(viewerId, peerRecord);

            // Add Host camera & audio tracks to send to Viewer
            if (localStreamRef.current) {
              localStreamRef.current.getTracks().forEach((track) => {
                pc.addTrack(track, localStreamRef.current!);
              });
              if (videoSourceModeRef.current === 'game_screen') {
                const cfg = resolvedGameConfigRef.current;
                void applyGameWebRtcEncoding(pc, {
                  maxVideoBitrateBps: cfg.maxVideoBitrateBps,
                  maxFramerate: cfg.targetFps,
                  degradationPreference: 'maintain-framerate',
                });
              }
            }

            // If this viewer is an accepted Co-Host sending video/audio back, display it in Co-Host PiP
            pc.ontrack = (event) => {
              const incomingStream = event.streams?.[0] || new MediaStream([event.track]);
              if (coHostVideoRef.current) {
                coHostVideoRef.current.srcObject = incomingStream;
                coHostVideoRef.current.play().catch(() => {});
              }
              setHasCoHostStream(true);
            };

            const hostCands: any[] = [];
            const viewerDocRef = doc(db, 'live_streams', roomId, 'viewers', viewerId);

            pc.onicecandidate = (event) => {
              if (event.candidate) {
                hostCands.push(event.candidate.toJSON());
                setDoc(viewerDocRef, { hostCandidates: hostCands }, { merge: true }).catch(() => {});
              }
            };

            try {
              await pc.setRemoteDescription(new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }));

              // Add any viewer ICE candidates already present
              const viewerCands = Array.isArray(data.viewerCandidates) ? data.viewerCandidates : [];
              for (let i = 0; i < viewerCands.length; i++) {
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(viewerCands[i]));
                } catch (_) {}
              }
              peerRecord.addedCandCount = viewerCands.length;

              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);

              await setDoc(
                viewerDocRef,
                {
                  rtcAnswer: {
                    type: answer.type,
                    sdp: answer.sdp,
                    offerId: offer.offerId,
                  },
                },
                { merge: true }
              );
            } catch (err) {
              console.warn('Error answering viewer WebRTC offer:', err);
            }
          } else {
            // Same offerId: add any newly arrived viewer ICE candidates
            const viewerCands = Array.isArray(data.viewerCandidates) ? data.viewerCandidates : [];
            if (viewerCands.length > existingPeer.addedCandCount && existingPeer.pc.remoteDescription) {
              for (let i = existingPeer.addedCandCount; i < viewerCands.length; i++) {
                try {
                  await existingPeer.pc.addIceCandidate(new RTCIceCandidate(viewerCands[i]));
                } catch (_) {}
              }
              existingPeer.addedCandCount = viewerCands.length;
            }
          }
        });
      });
    };

    const startViewerOrCoHostConnection = async () => {
      setIsConnecting(true);
      setConnectionError(null);

      const pc = new RTCPeerConnection(FREE_RTC_CONFIG);
      viewerPeerRef.current = pc;

      // If Viewer was accepted as a Co-Host, capture their camera & mic and stream back to Host
      if (isCoHostAccepted) {
        try {
          const coPerm = await requestLonkindPermission(
            streamMode === 'video' ? 'camera_microphone' : 'microphone',
            { contextLabel: 'Join Stage as Co-Host' }
          );
          if (!coPerm.allowed) {
            throw new Error('Permission deferred by user');
          }
          const coStream = await navigator.mediaDevices.getUserMedia({
            video: streamMode === 'video' ? { facingMode: cameraFacingMode, width: { ideal: 640 }, height: { ideal: 480 } } : false,
            audio: true,
          });
          coHostLocalStreamRef.current = coStream;
          if (coHostVideoRef.current) {
            coHostVideoRef.current.srcObject = coStream;
            coHostVideoRef.current.play().catch(() => {});
          }
          setHasCoHostStream(true);
          coStream.getTracks().forEach((track) => {
            pc.addTrack(track, coStream);
          });
        } catch (err) {
          console.warn('Co-Host camera/mic unavailable, joining receive-only:', err);
          pc.addTransceiver('video', { direction: 'recvonly' });
          pc.addTransceiver('audio', { direction: 'recvonly' });
        }
      } else {
        pc.addTransceiver('video', { direction: 'recvonly' });
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      const incomingStream = new MediaStream();

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach((t) => incomingStream.addTrack(t));
        } else if (event.track) {
          incomingStream.addTrack(event.track);
        }

        setHasRemoteStream(true);
        setActiveBroadcastStream(incomingStream);
        setIsConnecting(false);
        hasJoinedRoomRef.current = true;

        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = incomingStream;
          remoteVideoRef.current.play().catch(() => {
            // Browser blocked unmuted autoplay: play muted and show 1-tap unmute button
            if (remoteVideoRef.current) {
              remoteVideoRef.current.muted = true;
              setIsRemoteAudioMuted(true);
              remoteVideoRef.current.play().catch(() => {});
            }
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed'
        ) {
          getDoc(doc(db, 'live_streams', roomId))
            .then((snap) => {
              const d = snap.exists() ? snap.data() : null;
              const beatTs = d?.updatedAt?.toMillis ? d.updatedAt.toMillis() : 0;
              if (
                !snap.exists() ||
                String(d?.status || '').toLowerCase() === 'ended' ||
                (beatTs > 0 && Date.now() - beatTs > 60_000)
              ) {
                triggerViewerStreamEnded();
              }
            })
            .catch(() => {});
        }
      };

      const viewerDocRef = doc(db, 'live_streams', roomId, 'viewers', validUserId);
      const viewerCands: any[] = [];
      const offerId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          viewerCands.push(event.candidate.toJSON());
          setDoc(viewerDocRef, { viewerCandidates: viewerCands }, { merge: true }).catch(() => {});
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await setDoc(
          viewerDocRef,
          {
            uid: validUserId,
            name: validUserName,
            rtcOffer: {
              type: offer.type,
              sdp: offer.sdp,
              offerId,
            },
            rtcAnswer: null,
            viewerCandidates: [],
            hostCandidates: [],
          },
          { merge: true }
        );
      } catch (err) {
        console.warn('Failed to create viewer WebRTC offer:', err);
      }

      let addedHostCandCount = 0;
      unsubSignaling = onSnapshot(viewerDocRef, async (docSnap) => {
        if (!docSnap.exists() || isCancelled) return;
        const data = docSnap.data();

        if (
          data.rtcAnswer &&
          data.rtcAnswer.offerId === offerId &&
          data.rtcAnswer.sdp &&
          !pc.currentRemoteDescription
        ) {
          try {
            await pc.setRemoteDescription(
              new RTCSessionDescription({ type: data.rtcAnswer.type, sdp: data.rtcAnswer.sdp })
            );
            setIsConnecting(false);
            hasJoinedRoomRef.current = true;
          } catch (err) {
            console.warn('Failed to set remote answer on viewer:', err);
          }
        }

        const hostCands = Array.isArray(data.hostCandidates) ? data.hostCandidates : [];
        if (hostCands.length > addedHostCandCount && pc.remoteDescription) {
          for (let i = addedHostCandCount; i < hostCands.length; i++) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(hostCands[i]));
            } catch (_) {}
          }
          addedHostCandCount = hostCands.length;
        }
      }, () => {});
    };

    if (isHost) {
      startHostBroadcast();
    } else {
      startViewerOrCoHostConnection();
    }

    return () => {
      isCancelled = true;
      if (unsubSignaling) unsubSignaling();
      clearClipBuffer();
      setActiveBroadcastStream(null);

      if (gameCaptureSessionRef.current) {
        gameCaptureSessionRef.current.stop().catch(() => {});
        gameCaptureSessionRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (coHostLocalStreamRef.current) {
        coHostLocalStreamRef.current.getTracks().forEach((t) => t.stop());
        coHostLocalStreamRef.current = null;
      }
      hostPeersRef.current.forEach(({ pc }) => {
        try {
          pc.close();
        } catch (_) {}
      });
      hostPeersRef.current.clear();

      if (viewerPeerRef.current) {
        try {
          viewerPeerRef.current.close();
        } catch (_) {}
        viewerPeerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isHost, isCoHostAccepted, hasStartedLive, streamMode]);

  // Firestore real-time live chat & gift listener (filtered strictly to current live session)
  useEffect(() => {
    if (!roomId) return;
    const chatRef = collection(db, 'live_streams', roomId, 'chat');
    const q = query(chatRef, orderBy('timestamp', 'asc'), limit(100));
    let isInitialLoad = true;

    const isFromCurrentSession = (data: LiveMessage) => {
      const cutoffMs = sessionStartedAtMsRef.current - 5000;
      if (typeof data.createdAtMs === 'number') {
        return data.createdAtMs >= cutoffMs;
      }
      if (data.timestamp && typeof data.timestamp.toMillis === 'function') {
        return data.timestamp.toMillis() >= cutoffMs;
      }
      // Pending serverTimestamp() write from local client is always current
      return true;
    };

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs: LiveMessage[] = [];
      if (!isInitialLoad) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const data = change.doc.data() as LiveMessage;
            if (!isFromCurrentSession(data)) return;
            if (data.type === 'vip_entrance') {
              const entrance = buildEntranceBannerData({
                senderName: data.senderName,
                senderAvatar: data.senderAvatar,
                isTopGifter: Boolean((data as any).isTopGifter),
                vipLevel: data.vipLevel,
                vipBadge: data.vipBadge,
                isPro: Boolean((data as any).isPro),
              });
              if (entrance) {
                setMvpEntranceBanner(entrance);
                window.setTimeout(() => setMvpEntranceBanner((prev) => (prev?.senderName === entrance.senderName ? null : prev)), 4200);
              }
            } else if (data.type === 'gift' && data.giftIcon) {
              if (data.senderId !== validUserId) {
                const matchedGift = GIFT_CATALOG.find(
                  (g) => g.name === data.giftName || g.icon === data.giftIcon
                );
                if (matchedGift) {
                  const remoteQty = Math.max(1, Number((data as any).giftCombo || 1));
                  triggerGiftingMoment(matchedGift, data.senderName, data.senderAvatar, remoteQty, true);
                }
              }
            }
          }
        });
      }
      isInitialLoad = false;

      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data() as LiveMessage;
        if (data.deleted) return;
        if (isFromCurrentSession(data)) {
          msgs.push({ ...data, id: docSnap.id });
        }
      });
      setMessages(msgs);
    }, () => {});

    return () => unsubscribe();
  }, [roomId]);

  // Auto-scroll to bottom when new message arrives
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // TikTok-Style Screen Tap Floating Heart Spawner
  const handleScreenTap = () => {
    const emojis = ['❤️', '💖', '🔥', '💜', '✨'];
    const randomEmoji = emojis[Math.floor(Math.random() * emojis.length)];
    const likeId = Math.random().toString();
    const randomX = Math.floor(Math.random() * 25) + 70; // Float up near bottom-right (70% - 95% width)

    const newLike: FloatingLike = { id: likeId, xPercent: randomX, emoji: randomEmoji };
    setFloatingLikes((prev) => [...prev, newLike]);

    setTimeout(() => {
      setFloatingLikes((prev) => prev.filter((l) => l.id !== likeId));
    }, 2000);
  };

  const triggerGiftingMoment = (
    gift: typeof GIFT_CATALOG[0],
    senderName: string,
    senderAvatar?: string,
    quantity = 1,
    skipRedisZincrby = false
  ) => {
    // 1. Enqueue & Coalesce in the Frontend Gift Queue + Kafka Partition Broker (applying Admin AI Studio video overrides if present)
    const effectiveGift = giftOverrides[gift.id]?.videoUrl
      ? {
          ...gift,
          videoUrl: giftOverrides[gift.id].videoUrl!,
          previewGifUrl: giftOverrides[gift.id].previewGifUrl || gift.previewGifUrl,
          isSuper: true,
        }
      : gift;

    const stackedItem = enqueueGift({
      roomId,
      gift: effectiveGift,
      senderId: validUserId,
      senderName,
      senderAvatar,
      quantity,
    });

    // Update Redis Sorted Set (`ZINCRBY stream:leaderboard:<roomId> <coins> "<senderName>"`)
    if (!skipRedisZincrby) {
      executeRedisZincrby(senderName, gift.price * quantity, {
        uid: validUserId,
        avatarUrl: senderAvatar,
        giftName: gift.name,
        giftIcon: gift.icon,
      });
    }

    // Small combo gifts (Rose, Finger Heart, Luxury Perfume, Gold Ring) play tactile floating 3D CGI bursts + pitch-climbing chimes
    if (!gift.isSuper) {
      if (giftEffectiveMode !== 'disabled') {
        const burstId = `micro_${gift.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const burstItem: MicroGiftBurstItem = {
          id: burstId,
          giftId: gift.id,
          giftName: gift.name,
          giftIcon: gift.icon,
          image3d: gift.image3d,
          senderName,
          combo: quantity,
          xPercent: Math.floor(66 + Math.random() * 24),
        };
        setMicroGiftBursts((prev) => [...prev.slice(-7), burstItem]);
        window.setTimeout(() => {
          setMicroGiftBursts((prev) => prev.filter((b) => b.id !== burstId));
        }, 2300);
        playMicroGiftChime({
          giftId: gift.id,
          combo: quantity,
          enabled: giftPlaybackPrefs.soundEnabled,
        });
      }
      return;
    }

    const currentCombo = stackedItem.combo;

    // 2. Update VIP Banner state for Top-Tier gifts
    setVipBanner({
      senderName: stackedItem.displaySenderLabel,
      senderAvatar,
      giftName: gift.name,
      giftIcon: gift.icon,
      combo: currentCombo,
      price: gift.price,
    });

    if ((triggerGiftingMoment as any).vipTimeout) {
      clearTimeout((triggerGiftingMoment as any).vipTimeout);
    }
    (triggerGiftingMoment as any).vipTimeout = setTimeout(() => {
      setVipBanner(null);
    }, 4200);
  };

  const handleSendMessage = async () => {
    if (isGuest) {
      toast({
        title: '💬 Sign Up to Chat Live',
        description: 'Join Lonkind to chat live with the creator and community!',
      });
      onRequireAuth?.();
      return;
    }
    if (!inputText.trim() || isSending) return;

    // 1. Check active Mute / Ban restriction for this viewer
    if (myRestriction) {
      const desc =
        myRestriction.type === 'BAN'
          ? 'You have been banned from chatting in this live stream.'
          : `You are muted in this chat (${Math.floor(myRestriction.remainingSec / 60)}m ${
              myRestriction.remainingSec % 60
            }s remaining).`;
      setPrivateFilterNotice(desc);
      toast({ variant: 'destructive', title: 'Chat Restricted', description: desc });
      return;
    }

    // 1B. Enforce Host Slow Mode & Followers-Only Chat Rules (#4)
    const chatGuard = evaluateChatSendGuard({
      slowModeSeconds,
      lastSentAtMs: lastChatSentAtMs,
      nowMs: Date.now(),
      followersOnlyChat,
      isHost,
      isMod: isCurrentUserMod,
      isFollower: isFollowingHost,
    });
    if (!chatGuard.allowed) {
      const msg = chatGuard.reason || 'Chat message temporarily limited.';
      setPrivateFilterNotice(msg);
      toast({ variant: 'destructive', title: 'Chat Rule Active', description: msg });
      return;
    }

    const messageContent = inputText.trim();

    // 2. Check Creator's Blocked Words list BEFORE writing to Firestore
    const matchedBlockedWord = checkMessageBlockedWord(messageContent);
    if (matchedBlockedWord) {
      setInputText('');
      const notice = 'Your message contains a word restricted by the host and was not posted.';
      setPrivateFilterNotice(notice);
      window.setTimeout(() => {
        setPrivateFilterNotice((prev) => (prev === notice ? null : prev));
      }, 6000);
      return;
    }

    setPrivateFilterNotice(null);
    setIsSending(true);
    setInputText('');

    try {
      const chatRef = collection(db, 'live_streams', roomId, 'chat');
      const newChatDocRef = doc(chatRef);
      const messagePayload = {
        senderId: validUserId,
        senderName: validUserName,
        senderAvatar: userAvatar || '',
        text: messageContent,
        type: 'text',
        deleted: false,
        vipLevel: userVipTier.level,
        vipBadge: userVipTier.badge,
        createdAtMs: Date.now(),
        timestamp: serverTimestamp(),
      };
      await Promise.all([
        setDoc(newChatDocRef, messagePayload),
        setDoc(doc(db, 'streams', roomId, 'messages', newChatDocRef.id), messagePayload).catch(() => {}),
      ]);
      setLastChatSentAtMs(Date.now());
    } catch (err: any) {
      console.error('Failed to send live message:', err);
      toast({
        variant: 'destructive',
        title: 'Message not sent',
        description: 'You may be temporarily restricted from chatting in this stream.',
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleSendGift = async (gift: typeof GIFT_CATALOG[0], qtyOverride?: number) => {
    const qty = Math.min(50, Math.max(1, Math.floor(qtyOverride ?? selectedGiftQty ?? 1)));
    if (isGiftSelfRestricted) {
      setIsGiftModalOpen(false);
      toast({
        variant: 'destructive',
        title: 'Self-Gifting Restricted',
        description: isActiveCoHost
          ? 'Live stream co-hosts are not allowed to send gifts to themselves while on stage.'
          : 'Live stream hosts are not allowed to send gifts or tip themselves.',
      });
      return;
    }
    if (isGuest) {
      setIsGiftModalOpen(false);
      toast({
        title: '🎁 Sign Up to Send Gifts',
        description: 'Create your account now to support creators with virtual gifts!',
      });
      onRequireAuth?.();
      return;
    }

    // Check if this gift is currently an active Admin Free Event Gift
    const isFreeEventGift =
      activePlatformEvent?.eventActive &&
      activePlatformEvent.freeGiftId === gift.id &&
      freeEventGiftSentCount < (activePlatformEvent.freeGiftDailyLimit || 3);

    if (isFreeEventGift) {
      setIsGiftModalOpen(false);
      const nextCount = freeEventGiftSentCount + 1;
      setFreeEventGiftSentCount(nextCount);
      triggerGiftingMoment(gift, validUserName, userAvatar, 1, true);
      toast({
        title: `🎉 Free Event Gift Sent!`,
        description: `Sent ${gift.name} ${gift.icon} for FREE (${(activePlatformEvent?.freeGiftDailyLimit || 3) - nextCount} free left in ${activePlatformEvent?.eventTitle})!`,
      });
      try {
        const chatRef = collection(db, 'live_streams', roomId, 'chat');
        await addDoc(chatRef, {
          senderId: validUserId,
          senderName: validUserName,
          senderAvatar: userAvatar || '',
          text: `sent Free Event Gift ${gift.name} ${gift.icon}! 🎉`,
          type: 'gift',
          giftName: gift.name,
          giftIcon: gift.icon,
          giftPrice: 0,
          createdAtMs: Date.now(),
          timestamp: serverTimestamp(),
        });
      } catch (_) {}
      return;
    }

    const reservedInPendingBatch =
      pendingTapBatch && pendingTapBatch.giftId === gift.id ? pendingTapBatch.totalCoins : 0;
    const totalTapCost = gift.price * qty;

    // Keep modal open during paid rapid combo tapping (up to x50+) so users can build combos effortlessly
    if (userCoins - reservedInPendingBatch >= totalTapCost) {
      registerGiftTap(gift, qty);
      triggerGiftingMoment(gift, validUserName, userAvatar, qty, true);
      return;
    }

    // Lock down 0-coin gift loophole: prompt user to recharge coins if balance is insufficient
    setIsGiftModalOpen(false);
    setRechargeModalGift({ ...gift, price: totalTapCost });
  };

  /**
   * Simulates a user rapidly tapping a gift 10 times (80ms apart, well within the 500ms window).
   * Proves that 10 rapid taps do NOT hit the database 10 times — instead, after 500ms of inactivity,
   * the client flushes a single `"Combo x10"` request with 1 unique idempotencyKey!
   */
  const simulateRapidTapCombo10 = (gift: typeof GIFT_CATALOG[0]) => {
    for (let i = 0; i < 10; i++) {
      setTimeout(() => {
        registerGiftTap(gift, 1);
        triggerGiftingMoment(gift, validUserName, userAvatar, 1, true);
      }, i * 65);
    }
  };

  const handleEndStream = async () => {
    hostHasEndedRef.current = true;
    shareGraceUntilRef.current = 0;
    clearLiveResumeToken();

    // 1. IMMEDIATELY cut local camera/mic and close EVERY viewer WebRTC peer connection
    //    so video/audio NEVER keeps running on viewers' screens while host views the Post-Live Recap!
    try {
      if (gameCaptureSessionRef.current) {
        await gameCaptureSessionRef.current.stop().catch(() => {});
        gameCaptureSessionRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (coHostLocalStreamRef.current) {
        coHostLocalStreamRef.current.getTracks().forEach((t) => t.stop());
        coHostLocalStreamRef.current = null;
      }
      if (localVideoRef.current) {
        localVideoRef.current.pause();
        localVideoRef.current.srcObject = null;
      }
      if (remoteVideoRef.current) {
        remoteVideoRef.current.pause();
        remoteVideoRef.current.srcObject = null;
      }
      hostPeersRef.current.forEach(({ pc }) => {
        try {
          pc.close();
        } catch {}
      });
      hostPeersRef.current.clear();
      if (viewerPeerRef.current) {
        try {
          viewerPeerRef.current.close();
        } catch {}
        viewerPeerRef.current = null;
      }
    } catch {}

    try {
      clearClipBuffer();
      setActiveBroadcastStream(null);
      if (capturedClip?.url) {
        URL.revokeObjectURL(capturedClip.url);
        setCapturedClip(null);
      }
      resetGiftQueue();
      setMessages([]);
      setVipBanner(null);

      if (validUserId && roomId) {
        // Delete viewer tracking document
        const viewerRef = doc(db, 'live_streams', roomId, 'viewers', validUserId);
        deleteDoc(viewerRef).catch(() => {});

        // Immediately broadcast `status: 'ended'` to BOTH Firestore docs + Server Admin SDK
        // (removed broken `hasJoinedRoomRef` gate so ending live ALWAYS terminates the room!)
        if (isHost) {
          const streamRef = doc(db, 'live_streams', roomId);
          await Promise.all([
            setDoc(
              streamRef,
              {
                status: 'ended',
                pinnedComment: null,
                treasureChest: null,
                viewerCount: 0,
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {}),
            setDoc(
              doc(db, 'streams', roomId),
              {
                status: 'ended',
                pinnedProduct: null,
                activeGuests: [],
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {}),
            updateDoc(doc(db, 'users', validUserId), {
              isLive: false,
              liveRoomId: null,
            }).catch(() => {}),
            (async () => {
              try {
                const idToken = (await auth.currentUser?.getIdToken()) || latestIdTokenRef.current;
                if (idToken) {
                  await fetch('/api/live/clean-room', {
                    method: 'POST',
                    keepalive: true,
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${idToken}`,
                    },
                    body: JSON.stringify({ roomId, endStream: true }),
                  });
                }
              } catch {}
            })(),
          ]);

          if (scheduledStream?.id) {
            setDoc(
              doc(db, 'scheduled_streams', scheduledStream.id),
              {
                status: 'ENDED',
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {});
          }
        }
      }
    } catch (err) {
      console.error('Error ending stream:', err);
    } finally {
      if (isHost && hasStartedLive) {
        const leaderboardDiamonds = contributors.reduce((sum, c) => sum + Number(c.totalCoins || 0), 0);
        setPostLiveRecapStats({
          title: streamTitle || `${validUserName}'s Live Broadcast`,
          hostName: validUserName,
          hostHandle: userHandle,
          durationSeconds: Math.max(1, Math.round((Date.now() - streamStartedAtMsRef.current) / 1000)),
          peakViewers: Math.max(peakViewersRef.current, viewerCount),
          totalHypeTaps: liveHypeTapsRef.current,
          totalGiftsCount: Math.max(liveGiftsCountRef.current, contributors.length),
          diamondsEarned: Math.max(liveDiamondsEarnedRef.current, leaderboardDiamonds),
        });
      } else {
        onLeave();
      }
    }
  };

  const hostDisplayName = isHost ? validUserName : (streamHostInfo?.name || validUserName);
  const hostDisplayAvatar = isHost ? userAvatar : (streamHostInfo?.avatar || userAvatar);

  // Pre-Live Creator Studio (Sleek Dark-Mode Split-Screen Studio with Live Preview, Audio Visualizer & 3-2-1 Countdown)
  if (isHost && !hasStartedLive) {
    return (
      <PreLiveStudio
        roomId={roomId}
        hostUid={validUserId}
        hostName={validUserName}
        hostHandle={userHandle}
        hostAvatar={userAvatar}
        initialTitle={scheduledStream?.title || streamTitle}
        initialCategory={(scheduledStream?.category as any) || streamCategory}
        initialMode={streamMode}
        initialCameraEnabled={isCameraEnabled}
        initialMicEnabled={isMicEnabled}
        initialGoalEnabled={goalEnabled}
        initialGoalTitle={goalTitle}
        initialGoalTarget={goalTarget}
        activeScheduledStream={scheduledStream}
        onCancel={onLeave}
        onGoLiveReady={(config: PreLiveStudioConfig) => {
          setStreamTitle(config.streamTitle);
          setStreamCategory(config.streamCategory);
          setStreamMode(config.streamMode);
          const nextSource = config.videoSourceMode || 'camera';
          setVideoSourceMode(nextSource);
          videoSourceModeRef.current = nextSource;
          if (config.gameId) setSelectedGameId(config.gameId);
          if (config.gameName) setCustomGameName(config.gameName);
          if (config.gameQualityTier) setGameQualityTier(config.gameQualityTier);
          setIncludeGameAudio(config.includeGameAudio ?? true);
          setIsCameraEnabled(config.isCameraEnabled);
          setIsMicEnabled(config.isMicEnabled);
          setStreamVisibility(config.visibility);
          setAllowChat(config.allowChat);
          setAllowGifts(config.allowGifts);
          setAllowCoHostRequests(config.allowCoHostRequests);
          if (config.thumbnailUrl) setStreamThumbnailUrl(config.thumbnailUrl);
          setGoalEnabled(config.goalEnabled);
          setGoalTitle(config.goalTitle);
          setGoalTarget(config.goalTarget);
          setHasStartedLive(true);
          toast({
            title: '🔴 You Are Live on Lonkind!',
            description: `Broadcasting "${config.streamTitle}" (${config.visibility === 'public' ? 'Public' : 'Followers Only'})`,
          });
        }}
      />
    );
  }

  const studioVideoFilterCss = getStudioVideoFilterStyle({
    ringLightLevel,
    activeFilter,
  });

  const liveStageElement = (
    <div
      className={
        isMiniPlayer
          ? `fixed right-3 ${
              miniPlayerPosition === 'top'
                ? 'top-[max(4.5rem,env(safe-area-inset-top))]'
                : 'bottom-[max(4.5rem,env(safe-area-inset-bottom))]'
            } z-[9992] ${
              miniPlayerShape === 'square'
                ? 'w-40 h-40 sm:w-44 sm:h-44'
                : 'w-60 h-36 sm:w-72 sm:h-44'
            } rounded-2xl border-2 border-indigo-500/85 bg-black overflow-hidden flex flex-col select-none shadow-[0_12px_40px_rgba(0,0,0,0.85)] transition-all duration-200`
          : `fixed inset-0 w-screen h-[100dvh] z-[9990] bg-black overflow-hidden flex flex-col select-none ${isScreenShaking ? 'animate-screen-shake' : ''}`
      }
    >
      {/* Floating Mini-Player Compact Overlay Bar (Top/Bottom & Square/Rectangle Live Box) */}
      {isMiniPlayer && (
        <div className="absolute inset-0 z-40 flex flex-col justify-between p-2 bg-gradient-to-b from-black/80 via-transparent to-black/85 pointer-events-auto">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1 min-w-0">
              <Badge className="bg-rose-600 text-white text-[9px] font-black px-1.5 py-0 rounded-full flex items-center gap-1 border-none shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                LIVE
              </Badge>
              {videoSourceMode === 'game_screen' && (
                <Badge className="bg-emerald-600/85 text-white text-[9px] font-black px-1.5 py-0 rounded-full border-none truncate max-w-[52px]">
                  {resolvedGameConfig.shortName}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setMiniPlayerPosition((p) => (p === 'bottom' ? 'top' : 'bottom'))}
                title={miniPlayerPosition === 'bottom' ? 'Move mini-screen to top' : 'Move mini-screen to bottom'}
                aria-label={miniPlayerPosition === 'bottom' ? 'Move mini-screen to top' : 'Move mini-screen to bottom'}
                className="h-6 w-6 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center border border-white/20"
              >
                {miniPlayerPosition === 'bottom' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => setMiniPlayerShape((s) => (s === 'rect' ? 'square' : 'rect'))}
                title={miniPlayerShape === 'rect' ? 'Switch to square box' : 'Switch to rectangle box'}
                aria-label={miniPlayerShape === 'rect' ? 'Switch to square box' : 'Switch to rectangle box'}
                className="h-6 w-6 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center border border-white/20"
              >
                {miniPlayerShape === 'rect' ? <Square className="h-3 w-3" /> : <RectangleHorizontal className="h-3 w-3" />}
              </button>
              {getGameCaptureSupport().nativeAndroid && (
                <button
                  type="button"
                  onClick={() => void enterAndroidLivePip(miniPlayerShape)}
                  title="Pop out over phone apps (Android PiP)"
                  aria-label="Pop out floating window"
                  className="h-6 w-6 rounded-full bg-black/65 hover:bg-black/85 text-emerald-300 flex items-center justify-center border border-white/20"
                >
                  <PictureInPicture2 className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => toggleMiniPlayer(false)}
                title="Expand Full Live Screen"
                aria-label="Expand full live screen"
                className="h-6 w-6 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shadow"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isHost) {
                    toggleMiniPlayer(false);
                    setIsEndConfirmModalOpen(true);
                  } else {
                    handleEndStream();
                  }
                }}
                title={isHost ? 'End Stream' : 'Leave Live'}
                aria-label={isHost ? 'End Stream' : 'Leave Live'}
                className="h-6 w-6 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-bold text-white truncate">{hostDisplayName}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {!isHost ? (
                <button
                  type="button"
                  onClick={() => (isRemoteAudioMuted ? handleUnmuteRemoteAudio() : setIsRemoteAudioMuted(true))}
                  title={isRemoteAudioMuted ? 'Unmute' : 'Mute'}
                  aria-label={isRemoteAudioMuted ? 'Unmute' : 'Mute'}
                  className="h-6 w-6 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center border border-white/20"
                >
                  {isRemoteAudioMuted ? <VolumeX className="h-3 w-3 text-amber-400" /> : <Volume2 className="h-3 w-3" />}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleToggleLiveMic}
                  title={isMicEnabled ? 'Mute mic' : 'Unmute mic'}
                  aria-label={isMicEnabled ? 'Mute mic' : 'Unmute mic'}
                  className="h-6 w-6 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center border border-white/20"
                >
                  {isMicEnabled ? <Mic className="h-3 w-3 text-emerald-400" /> : <MicOff className="h-3 w-3 text-rose-400" />}
                </button>
              )}
              <span className="text-[10px] font-bold text-slate-200 flex items-center gap-0.5">
                <Eye className="h-3 w-3 text-indigo-400" />
                {viewerCount}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Native WebRTC Video Stage (Host Local Camera + Viewer Remote WebRTC Stream + Co-Host PiP) */}
      <div
        ref={containerRef}
        onClick={isMiniPlayer ? () => toggleMiniPlayer(false) : handleScreenTap}
        style={studioVideoFilterCss ? { filter: studioVideoFilterCss } : undefined}
        className={`w-full h-full absolute inset-0 bg-slate-950 flex items-center justify-center transition-all duration-300 ${
          streamMode === 'audio' ? 'opacity-0 pointer-events-none' : ''
        }`}
      >
        {/* Subtle Ring-Light Soft Vignette Glow (#3) */}
        {isHost && ringLightLevel > 0 && streamMode === 'video' && (
          <div
            className="absolute inset-0 pointer-events-none z-10"
            style={{
              boxShadow: `inset 0 0 ${ringLightLevel * 45}px rgba(255, 244, 214, ${ringLightLevel * 0.14})`,
            }}
          />
        )}
        {isHost ? (
          <>
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full ${
                videoSourceMode === 'game_screen' ? 'object-contain bg-black' : 'object-cover'
              } ${
                videoSourceMode === 'camera' && cameraFacingMode === 'user' && mirrorFrontCamera
                  ? '-scale-x-100'
                  : ''
              } ${!isCameraEnabled ? 'opacity-0' : 'opacity-100'} transition-opacity duration-300`}
            />
            {(!isCameraEnabled || isConnecting || connectionError) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-slate-900 via-slate-950 to-black p-6 text-center">
                <Avatar className="h-24 w-24 border-4 border-indigo-500/50 shadow-2xl mb-3">
                  <AvatarImage src={hostDisplayAvatar} alt={hostDisplayName} />
                  <AvatarFallback className="bg-indigo-600 text-white text-3xl font-bold">
                    {hostDisplayName.charAt(0)}
                  </AvatarFallback>
                </Avatar>
                {isConnecting ? (
                  <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Starting camera &amp; WebRTC broadcast...</span>
                  </div>
                ) : connectionError ? (
                  <p className="text-xs font-semibold text-rose-400 max-w-xs">{connectionError}</p>
                ) : (
                  <span className="text-xs font-semibold text-slate-400">Camera Paused</span>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full ${
                videoSourceMode === 'game_screen' ? 'object-contain bg-black' : 'object-cover'
              } ${hasRemoteStream ? 'opacity-100' : 'opacity-0'} transition-opacity duration-300`}
            />
            {!hasRemoteStream && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-slate-900 via-slate-950 to-black p-6 pb-56 sm:pb-44 md:pb-24 text-center">
                <div className="relative flex items-center justify-center mb-4">
                  <div className="absolute h-32 w-32 rounded-full bg-indigo-500/15 animate-ping" />
                  <Avatar className="h-24 w-24 border-4 border-indigo-500/50 shadow-2xl">
                    <AvatarImage src={hostDisplayAvatar} alt={hostDisplayName} />
                    <AvatarFallback className="bg-indigo-600 text-white text-3xl font-bold">
                      {hostDisplayName.charAt(0)}
                    </AvatarFallback>
                  </Avatar>
                </div>
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Connecting to {hostDisplayName}&apos;s live stream...</span>
                </div>
              </div>
            )}
            {isRemoteAudioMuted && hasRemoteStream && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleUnmuteRemoteAudio();
                }}
                className="absolute top-16 left-1/2 -translate-x-1/2 z-40 bg-amber-500 hover:bg-amber-400 text-black font-black text-xs px-4 py-2 rounded-full shadow-2xl flex items-center gap-2 animate-bounce pointer-events-auto"
              >
                <VolumeX className="h-4 w-4" />
                <span>Tap to Unmute Live Audio 🔊</span>
              </button>
            )}
          </>
        )}

        {/* Co-Host Split-Screen / Picture-in-Picture Window */}
        {(hasCoHostStream || isCoHostAccepted) && (
          <div className="absolute top-20 right-3 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl overflow-hidden border-2 border-emerald-400 shadow-2xl bg-slate-900 z-20">
            <video
              ref={coHostVideoRef}
              autoPlay
              playsInline
              muted={isCoHostAccepted}
              className="w-full h-full object-cover"
            />
            {isHost && (
              <button
                type="button"
                onClick={() => {
                  const accepted = coHostRequests.find((r) => r.status === 'accepted');
                  if (accepted) {
                    void handleRemoveCoHost(accepted.uid || accepted.id, accepted.name);
                  } else {
                    if (coHostVideoRef.current) coHostVideoRef.current.srcObject = null;
                    setHasCoHostStream(false);
                  }
                }}
                title="Remove Co-Host"
                className="absolute top-1.5 right-1.5 z-30 h-6 px-2 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white text-[9px] font-black flex items-center gap-1 shadow-md pointer-events-auto"
              >
                <UserMinus className="h-3 w-3" />
                <span>Remove</span>
              </button>
            )}
            <span className="absolute bottom-1.5 left-1.5 bg-emerald-600/90 text-white text-[9px] font-black px-2 py-0.5 rounded-full">
              Co-Host 🎙️
            </span>
          </div>
        )}
      </div>

      {/* Audio Voice Room Center Stage when in audio mode */}
      {streamMode === 'audio' && (
        <div 
          onClick={handleScreenTap}
          className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 bg-gradient-to-b from-indigo-950/40 via-slate-950/80 to-black cursor-pointer"
        >
          {/* Radial pulsing waves */}
          <div className="relative flex items-center justify-center mb-6">
            <div className="absolute h-48 w-48 rounded-full bg-indigo-500/10 animate-ping" />
            <div className="absolute h-36 w-36 rounded-full bg-purple-500/20 animate-pulse" />
            <Avatar className="h-28 w-28 border-4 border-indigo-400 shadow-[0_0_40px_rgba(99,102,241,0.5)]">
              <AvatarImage src={hostDisplayAvatar} alt={hostDisplayName} />
              <AvatarFallback className="bg-indigo-600 text-white text-3xl font-bold">
                {hostDisplayName.charAt(0)}
              </AvatarFallback>
            </Avatar>
            <div className="absolute -bottom-2 bg-gradient-to-r from-indigo-500 to-purple-600 text-white text-[11px] font-black px-3 py-0.5 rounded-full shadow-lg flex items-center gap-1 border border-white/20">
              <Radio className="h-3 w-3 animate-pulse text-rose-300" />
              <span>ON AIR</span>
            </div>
          </div>

          {/* Room Title & Host Info */}
          <h2 className="text-xl md:text-2xl font-black text-white text-center max-w-md drop-shadow mb-2">
            {streamTitle || `${hostDisplayName}'s Voice Room`}
          </h2>
          <div className="flex items-center gap-2 text-xs text-indigo-300 font-semibold mb-6">
            <Badge className="bg-indigo-600/30 text-indigo-200 border border-indigo-500/40 capitalize">
              {streamCategory}
            </Badge>
            <span>•</span>
            <span>🎙️ Audio Voice Room</span>
          </div>

          {/* Animated Audio Equalizer Bars */}
          <div className="flex items-end gap-1.5 h-8">
            <div className="w-1.5 bg-indigo-400 rounded-full animate-bounce [animation-delay:-0.3s] h-6" />
            <div className="w-1.5 bg-purple-400 rounded-full animate-bounce [animation-delay:-0.1s] h-8" />
            <div className="w-1.5 bg-pink-400 rounded-full animate-bounce [animation-delay:-0.4s] h-4" />
            <div className="w-1.5 bg-indigo-400 rounded-full animate-bounce [animation-delay:-0.2s] h-7" />
            <div className="w-1.5 bg-cyan-400 rounded-full animate-bounce [animation-delay:-0.5s] h-5" />
          </div>
        </div>
      )}

      {/* AR Video Filter Overlay Layer */}
      {activeFilter !== 'normal' && (
        <div className={`absolute inset-0 pointer-events-none z-10 transition-all duration-300 ${
          activeFilter === 'sparkles' ? 'bg-gradient-to-tr from-yellow-500/10 via-pink-500/10 to-indigo-500/10 mix-blend-screen animate-pulse' :
          activeFilter === 'warm' ? 'bg-amber-500/15 mix-blend-color-burn' :
          activeFilter === 'neon' ? 'bg-gradient-to-r from-cyan-500/20 to-fuchsia-500/20 mix-blend-overlay' :
          activeFilter === 'vintage' ? 'bg-amber-900/20 mix-blend-color' :
          activeFilter === 'golden' ? 'bg-gradient-to-b from-yellow-400/20 to-amber-600/20 mix-blend-color' : ''
        }`} />
      )}

      {/* Top Header Overlay - Hidden while in Compact Mini-Player */}
      {!isMiniPlayer && (
      <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] left-2.5 right-2.5 sm:top-4 sm:left-4 sm:right-4 z-30 flex items-center justify-between pointer-events-auto gap-1.5 sm:gap-2">
        {/* Left Side: Host Info & LIVE Badge */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 bg-slate-950/80 backdrop-blur-md border border-white/15 rounded-full px-2 py-1 sm:px-3 sm:py-1.5 shadow-xl shrink min-w-0">
          <Avatar className="h-7 w-7 sm:h-8 sm:w-8 border border-white/20 shrink-0">
            <AvatarImage src={hostDisplayAvatar} alt={hostDisplayName} />
            <AvatarFallback className="bg-indigo-600 text-white text-[10px] sm:text-xs font-bold">
              {hostDisplayName.charAt(0)}
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-col min-w-0 pr-0.5 sm:pr-1">
            <span className="text-[11px] sm:text-xs font-bold text-white truncate max-w-[65px] xs:max-w-[85px] sm:max-w-[140px]">
              {hostDisplayName}
            </span>
            <span className="hidden sm:inline text-[10px] text-indigo-300 font-medium truncate max-w-[120px]">
              {streamTitle || (isHost ? 'Host (You)' : 'Live Host')}
            </span>
          </div>
          <Badge className="bg-rose-600 text-white font-extrabold text-[9px] sm:text-[10px] px-1.5 py-0 sm:px-2 sm:py-0.5 rounded-full flex items-center gap-1 shadow-md border-none shrink-0">
            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
            LIVE
          </Badge>
          {videoSourceMode === 'game_screen' ? (
            <Badge className="inline-flex bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 text-[9px] font-extrabold px-1.5 py-0 rounded-full shrink-0">
              {resolvedGameConfig.badgeEmoji} {resolvedGameConfig.shortName}
            </Badge>
          ) : (
            streamCategory && (
              <Badge className="hidden md:inline-flex bg-white/15 text-white text-[9px] font-semibold px-1.5 py-0 rounded-full capitalize">
                {streamCategory}
              </Badge>
            )
          )}
        </div>

        {/* Right Side: Responsive Controls & Phone-Adjusted End Button */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Co-Host Button */}
          {!isHost ? (
            <Button
              size="sm"
              onClick={handleToggleCoHostRequest}
              className={`h-8 px-2 sm:h-9 sm:px-3 text-[10px] sm:text-xs font-bold rounded-full shadow-xl transition-all border border-emerald-400/30 shrink-0 ${
                isCoHostAccepted
                  ? 'bg-emerald-500 text-white animate-pulse'
                  : isCoHostRequested
                  ? 'bg-emerald-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {isCoHostAccepted ? 'Co-Host 🎙️' : isCoHostRequested ? 'Requested ✓' : 'Co-Host'}
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => setIsHostRequestsModalOpen(true)}
              className="h-8 px-2 sm:h-9 sm:px-3 text-[10px] sm:text-xs font-bold rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl flex items-center gap-1 border border-emerald-400/30 shrink-0"
            >
              <span className="hidden sm:inline">Co-Host Seats</span>
              <span className="sm:hidden">Guests</span>
              <Badge className="bg-white text-emerald-800 font-extrabold text-[9px] sm:text-[10px] px-1.5 py-0 rounded-full">
                {coHostRequests.filter(r => r.status === 'pending').length}
              </Badge>
            </Button>
          )}

          {/* 🏆 Top Gifters Podium Button */}
          <button
            type="button"
            onClick={() => setIsContributorsModalOpen(true)}
            title="Top Contributors & Leaderboard"
            className="flex items-center gap-1 bg-slate-950/80 hover:bg-slate-900 backdrop-blur-md border border-amber-500/40 text-white text-[10px] sm:text-xs font-bold px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-full shadow-xl transition-all transform hover:scale-105 active:scale-95 shrink-0"
          >
            <Trophy className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-amber-400 shrink-0" />
            {contributors.length === 0 ? (
              <span className="text-amber-300 text-[10px] sm:text-[11px] font-semibold hidden sm:inline">Top Gifters</span>
            ) : (
              <div className="flex items-center -space-x-1.5">
                {contributors.slice(0, 3).map((c, idx) => (
                  <div key={c.uid} className="relative">
                    <Avatar className={`h-5 w-5 sm:h-6 sm:w-6 border-2 ${
                      idx === 0 ? 'border-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.6)]' : idx === 1 ? 'border-slate-300' : 'border-amber-700'
                    } shadow shrink-0`}>
                      <AvatarImage src={c.avatarUrl} alt={c.name} />
                      <AvatarFallback className="bg-indigo-600 text-[7px] sm:text-[8px] font-bold text-white">
                        {c.name ? c.name.charAt(0) : 'U'}
                      </AvatarFallback>
                    </Avatar>
                    <span className="absolute -bottom-1 -right-1 text-[7px] sm:text-[8px] leading-none pointer-events-none">
                      {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </button>

          {/* Real-Time Viewer Count */}
          <div className="flex items-center gap-1 bg-slate-950/80 backdrop-blur-md border border-white/15 text-slate-100 text-[10px] sm:text-xs font-bold px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-full shadow-xl shrink-0">
            <Eye className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-indigo-400" />
            <span>{viewerCount}</span>
            <span className="hidden sm:inline">{viewerCount === 1 ? 'viewer' : 'viewers'}</span>
          </div>

          {/* Real-Time Network Health Pill (desktop only to keep mobile top bar clean) */}
          <div
            title={networkHealth.detail}
            className={`hidden md:flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full border backdrop-blur-md shrink-0 ${
              networkHealth.grade === 'hd'
                ? 'bg-emerald-950/75 border-emerald-400/40 text-emerald-300'
                : networkHealth.grade === 'fair'
                ? 'bg-amber-950/75 border-amber-400/40 text-amber-300'
                : 'bg-rose-950/75 border-rose-400/40 text-rose-300'
            }`}
          >
            <Wifi className="h-3 w-3" />
            <span>{networkHealth.label}</span>
          </div>

          {/* Direct 1-Tap Minimize into Floating Square/Rectangle Mini-Screen */}
          <button
            type="button"
            onClick={() => toggleMiniPlayer(true)}
            aria-label="Minimize live stream"
            title="Minimize to floating mini-screen"
            className="flex items-center justify-center h-8 w-8 sm:h-9 sm:w-9 bg-slate-950/80 hover:bg-slate-900 backdrop-blur-md border border-white/15 text-slate-100 rounded-full shadow-xl transition-all active:scale-95 shrink-0"
          >
            <Minimize2 className="h-4 w-4" />
          </button>

          {/* Consolidated Stream Actions Menu (Clip, Share, Mini-Player, Report) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Live stream options"
                title="Stream options"
                className="flex items-center justify-center h-8 w-8 sm:h-9 sm:w-9 bg-slate-950/80 hover:bg-slate-900 backdrop-blur-md border border-white/15 text-slate-100 rounded-full shadow-xl transition-all active:scale-95 shrink-0"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-xl z-[10020]">
              <DropdownMenuItem
                disabled={isCapturingClip || (!isClipBuffering && !isGuest)}
                onClick={handleTapClipThat}
                className="cursor-pointer font-semibold"
              >
                <Scissors className="mr-2 h-4 w-4 text-fuchsia-400" />
                {isCapturingClip ? 'Clipping...' : `Clip Last ${Math.max(1, clipBufferedSeconds || 30)}s`}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleShareLiveStream} className="cursor-pointer font-semibold">
                <Share2 className="mr-2 h-4 w-4 text-indigo-400" />
                Share Live Link
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => toggleMiniPlayer(true)} className="cursor-pointer">
                <Minimize2 className="mr-2 h-4 w-4" />
                Mini-Player
              </DropdownMenuItem>
              {!isHost && (
                <DropdownMenuItem
                  onClick={() => setIsReportLiveOpen(true)}
                  className="text-destructive cursor-pointer font-semibold"
                >
                  <Flag className="mr-2 h-4 w-4" />
                  Report Stream
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>


          {/* 🔴 Phone-Adjusted End Live / Leave Button */}
          <Button
            size="sm"
            onClick={() => {
              if (isHost) {
                setIsEndConfirmModalOpen(true);
              } else {
                handleEndStream();
              }
            }}
            className={`h-8 px-2.5 sm:h-9 sm:px-3.5 text-[11px] sm:text-xs font-black rounded-full shadow-2xl transition-all flex items-center gap-1 border shrink-0 z-10 active:scale-95 ${
              isHost
                ? 'bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white border-rose-400/50 shadow-rose-600/30'
                : 'bg-slate-800/95 hover:bg-slate-700 text-slate-100 border-white/20'
            }`}
          >
            <Power className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
            <span>{isHost ? 'End' : 'Leave'}</span>
            <span className="hidden sm:inline">{isHost ? ' Stream' : ''}</span>
          </Button>
        </div>
      </div>
      )}

      {/* ✨ #2 VIP & Top-Gifter Room Entrance Banner */}
      {!isMiniPlayer && (
      <>
      {mvpEntranceBanner && (
        <div className="absolute top-16 left-4 right-4 z-40 pointer-events-none flex justify-center">
          <div
            className={`px-4 py-2 rounded-full shadow-2xl border flex items-center gap-2 text-xs font-extrabold max-w-md truncate ${
              mvpEntranceBanner.tier === 'top_mvp'
                ? 'bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 text-black border-white'
                : 'bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 text-white border-white/40'
            }`}
          >
            <span>{mvpEntranceBanner.badgeText}</span>
            <span className="truncate">{mvpEntranceBanner.headline}</span>
          </div>
        </div>
      )}

      {/* 👑 #1 Top Gifter Crown Takeover Banner */}
      {leaderboardBanner && (
        <div className="absolute top-16 left-4 right-4 z-40 pointer-events-none flex justify-center animate-crown-takeover">
          <div className="bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 text-black font-black text-xs md:text-sm px-5 py-2.5 rounded-full shadow-[0_0_35px_rgba(245,158,11,0.9)] border-2 border-white flex items-center gap-2 max-w-md truncate">
            <Crown className="h-5 w-5 fill-black text-black shrink-0 animate-bounce" />
            <span className="truncate">
              NEW #1 GIFTER! <strong>@{leaderboardBanner.name}</strong> claimed the Crown with {leaderboardBanner.coins.toLocaleString()} L!
            </span>
            <span className="shrink-0 text-base">👑</span>
          </div>
        </div>
      )}

      {/* 🏆 PK Battle Winner Trophy Celebration Banner */}
      {pkWinnerBanner && (
        <div className="absolute top-16 left-4 right-4 z-40 flex justify-center pointer-events-none">
          <div className="px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-500 via-yellow-500 to-orange-500 text-slate-950 font-black shadow-2xl border-2 border-white/60 flex items-center gap-3 animate-bounce">
            <Trophy className="h-6 w-6 shrink-0" />
            <div className="text-left">
              <p className="text-sm leading-tight">🏆 {pkWinnerBanner.winnerName}</p>
              <p className="text-[11px] font-extrabold opacity-80">Final PK Score: {pkWinnerBanner.scoreText}</p>
            </div>
          </div>
        </div>
      )}

      {/* ⚔️ Lonkind Real-Time Synced 1v1 PK Battle Top Progress Bar Widget + Timer + 2X Booster + Penalty Wheel */}
      {pkBattleScore.active && (
        <div className="absolute top-16 left-4 right-4 z-30 flex flex-col items-center pointer-events-auto max-w-md mx-auto">
          <div className={`w-full bg-slate-950/90 backdrop-blur-md border ${isPkBoosterActive ? 'border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.5)]' : 'border-white/20'} rounded-2xl p-2.5 shadow-2xl transition-all`}>
            <div className="flex items-center justify-between text-xs font-black mb-1.5 px-1 gap-1">
              <button
                type="button"
                onClick={() => setPkGiftTeam('host1')}
                className={`flex items-center gap-1.5 text-blue-400 min-w-0 rounded-full px-1.5 py-0.5 transition-all ${
                  pkGiftTeam === 'host1' ? 'bg-blue-500/20 ring-1 ring-blue-400/60' : 'opacity-80 hover:opacity-100'
                }`}
                title="Direct your gifts to Host's PK team"
              >
                <Avatar className="h-5 w-5 border border-blue-400 shrink-0">
                  <AvatarImage src={syncedPkBattle?.host1Avatar || streamHostInfo?.avatar || userAvatar} alt={syncedPkBattle?.host1Name || streamHostInfo?.name || validUserName} />
                  <AvatarFallback className="bg-blue-600 text-white text-[9px]">{(syncedPkBattle?.host1Name || streamHostInfo?.name || validUserName).charAt(0)}</AvatarFallback>
                </Avatar>
                <span className="truncate max-w-[68px] sm:max-w-[90px]">{syncedPkBattle?.host1Name || streamHostInfo?.name || validUserName}</span>
                <Badge className="bg-blue-600/80 text-white font-black text-[10px] px-1.5 py-0 shrink-0">{pkBattleScore.host1Score.toLocaleString()}</Badge>
              </button>

              <button
                type="button"
                onClick={() => (isHost ? setIsPkLauncherOpen(true) : setIsPkModalOpen(true))}
                title="Open PK Battle Controls & Penalty Wheel"
                className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-white font-black text-[10px] tracking-wider shadow-md shrink-0 transition-transform hover:scale-105 ${
                  isPkBoosterActive
                    ? 'bg-gradient-to-r from-amber-500 via-orange-600 to-red-600 animate-pulse'
                    : 'bg-gradient-to-r from-blue-600 via-purple-600 to-rose-600'
                }`}
              >
                <span>{isPkBoosterActive ? '🔥 2X PK' : '⚔️ PK'}</span>
                <span className="font-mono bg-black/40 px-1.5 rounded text-amber-300">
                  {formatPkClock(pkTimeLeft)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPkGiftTeam('host2')}
                className={`flex items-center gap-1.5 text-rose-400 min-w-0 rounded-full px-1.5 py-0.5 transition-all ${
                  pkGiftTeam === 'host2' ? 'bg-rose-500/20 ring-1 ring-rose-400/60' : 'opacity-80 hover:opacity-100'
                }`}
                title="Direct your gifts to Challenger's PK team"
              >
                <Badge className="bg-rose-600/80 text-white font-black text-[10px] px-1.5 py-0 shrink-0">{pkBattleScore.host2Score.toLocaleString()}</Badge>
                <span className="truncate max-w-[68px] sm:max-w-[90px]">{syncedPkBattle?.host2Name || 'Challenger'}</span>
                <Avatar className="h-5 w-5 border border-rose-400 shrink-0">
                  <AvatarImage src={syncedPkBattle?.host2Avatar} alt={syncedPkBattle?.host2Name || 'Challenger'} />
                  <AvatarFallback className="bg-rose-600 text-white text-[9px]">{(syncedPkBattle?.host2Name || 'CH').slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
              </button>
            </div>

            {/* Dual Synced PK Tug-of-War Progress Bar */}
            <div className="relative w-full h-3 bg-slate-800 rounded-full overflow-hidden flex border border-white/10 shadow-inner">
              <div
                style={{ width: `${computePkHost1BarPercent(pkBattleScore.host1Score, pkBattleScore.host2Score)}%` }}
                className="h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-500 relative"
              >
                <div className="absolute right-0 top-0 bottom-0 w-2 bg-white/40 animate-pulse" />
              </div>
              <div
                style={{ width: `${100 - computePkHost1BarPercent(pkBattleScore.host1Score, pkBattleScore.host2Score)}%` }}
                className="h-full bg-gradient-to-r from-pink-500 to-rose-600 transition-all duration-500"
              />
            </div>

            {/* PK Sub-Bar Quick Actions */}
            <div className="flex items-center justify-between text-[10px] text-slate-300 mt-1 px-1">
              <span className="text-amber-400 font-bold flex items-center gap-1">
                <Flame className="h-3 w-3 text-amber-400" />
                <span>
                  {isPkBoosterActive
                    ? '🔥 2X Points Active!'
                    : `Backing: ${pkGiftTeam === 'host1' ? (syncedPkBattle?.host1Name || 'Host') : (syncedPkBattle?.host2Name || 'Challenger')}`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setIsPkModalOpen(true)}
                className="text-indigo-300 hover:text-white font-bold hover:underline"
              >
                MVP &amp; Penalty Wheel 🎡
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🎯 Creator Stream Goal Progress Meter */}
      {streamGoal?.enabled && (
        <div className={`absolute ${pkBattleScore.active ? 'top-36' : 'top-16'} left-4 right-4 z-20 flex justify-center pointer-events-auto`}>
          <div className="bg-slate-950/85 backdrop-blur-md border border-white/20 rounded-2xl px-3.5 py-2.5 shadow-2xl max-w-sm w-full">
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <div className="flex items-center gap-1.5 text-white truncate max-w-[190px]">
                <Target className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                <span className="truncate">{streamGoal.title}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0 text-[11px]">
                {streamGoal.currentCoins >= streamGoal.targetCoins ? (
                  <Badge className="bg-gradient-to-r from-emerald-500 to-green-600 text-white font-extrabold text-[10px] px-2 py-0 animate-pulse border-none shadow-md">
                    🎉 ACHIEVED!
                  </Badge>
                ) : (
                  <span className="font-mono text-amber-400 font-extrabold">
                    {streamGoal.currentCoins.toLocaleString()} / {streamGoal.targetCoins.toLocaleString()} L
                  </span>
                )}
              </div>
            </div>

            {/* Progress Bar Track */}
            <div className="relative w-full h-2.5 bg-slate-800 rounded-full overflow-hidden border border-white/10 shadow-inner">
              <div
                style={{
                  width: `${Math.min(100, Math.round(((streamGoal.currentCoins || 0) / (streamGoal.targetCoins || 1)) * 100))}%`,
                }}
                className={`h-full transition-all duration-500 ${
                  streamGoal.currentCoins >= streamGoal.targetCoins
                    ? 'bg-gradient-to-r from-emerald-400 to-green-500'
                    : 'bg-gradient-to-r from-rose-500 via-amber-500 to-yellow-400'
                }`}
              />
            </div>

            <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1.5">
              <span>{Math.min(100, Math.round(((streamGoal.currentCoins || 0) / (streamGoal.targetCoins || 1)) * 100))}% complete</span>
              {!isGiftSelfRestricted && (
                <button
                  type="button"
                  onClick={() => setIsGiftModalOpen(true)}
                  className="text-amber-400 hover:text-amber-300 font-bold hover:underline"
                >
                  Contribute Gift 🎁
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 🎁 Floating Live Stream Treasure Chest ("Lucky Coin Drop") Widget */}
      {treasureChest && (
        <div className="absolute top-40 right-4 z-40 pointer-events-auto animate-in zoom-in-95 duration-300">
          <button
            type="button"
            disabled={treasureCountdown > 0 || claimedChestId === treasureChest.id}
            onClick={handleClaimTreasureChest}
            className={`flex flex-col items-center p-3 rounded-2xl border-2 shadow-2xl transition-all ${
              claimedChestId === treasureChest.id
                ? 'bg-slate-900/90 border-emerald-500/50 opacity-80'
                : treasureCountdown === 0
                ? 'bg-gradient-to-b from-amber-500 via-yellow-500 to-amber-600 border-white text-black animate-bounce shadow-[0_0_35px_rgba(245,158,11,0.95)] cursor-pointer'
                : 'bg-slate-950/90 border-amber-400/70 text-white shadow-[0_0_25px_rgba(245,158,11,0.4)]'
            }`}
          >
            <span className="text-3xl mb-1">{claimedChestId === treasureChest.id ? '✅' : '🎁'}</span>
            <span className="text-[10px] font-black uppercase tracking-wider">
              {claimedChestId === treasureChest.id
                ? 'Claimed!'
                : treasureCountdown > 0
                ? `Opens ${treasureCountdown}s`
                : 'TAP TO CLAIM!'}
            </span>
            <span className={`text-[9px] font-bold truncate max-w-[90px] ${treasureCountdown === 0 && claimedChestId !== treasureChest.id ? 'text-black/80' : 'text-amber-300'}`}>
              By @{treasureChest.senderName}
            </span>
          </button>
        </div>
      )}

      {/* 👑 Luxury VIP Entrance Real HD .MP4 Video Banner (When a VIP 3–10 Joins the Stream) */}
      {vipEntranceBanner && (
        <div className="absolute top-24 left-4 right-4 z-40 pointer-events-none flex justify-center animate-in slide-in-from-left duration-500">
          <div className={`bg-gradient-to-r ${vipEntranceBanner.color} p-0.5 rounded-3xl shadow-[0_0_45px_rgba(245,158,11,0.85)] max-w-md w-full`}>
            <div className="bg-slate-950/95 backdrop-blur-md rounded-[22px] p-2.5 flex items-center gap-3">
              <div className="relative w-16 h-14 rounded-2xl overflow-hidden border-2 border-amber-400 shrink-0 bg-black">
                <video
                  src={vipEntranceBanner.videoUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-[9px] font-black px-2 py-0.5 rounded-full uppercase">
                    {vipEntranceBanner.badge}
                  </span>
                  <span className="text-[10px] font-extrabold text-amber-300 uppercase tracking-wider truncate">
                    {vipEntranceBanner.title}
                  </span>
                </div>
                <span className="text-xs sm:text-sm font-black text-white truncate mt-0.5">
                  @{vipEntranceBanner.name} has arrived!
                </span>
                <span className="text-[10px] text-slate-300 font-semibold truncate">
                  Riding in on a <strong>{vipEntranceBanner.vehicle}</strong> ✨
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide-In Standard Viewer Entrance Banner */}
      {entranceBanner && !vipEntranceBanner && (
        <div className="absolute top-20 left-4 z-40 bg-emerald-600/95 text-white font-extrabold text-xs backdrop-blur-md shadow-2xl rounded-full px-4 py-2 flex items-center gap-2 border border-emerald-400/40 animate-in slide-in-from-left duration-300">
          <span className="text-base">✨</span>
          <span><strong>@{entranceBanner.name}</strong> joined the live!</span>
        </div>
      )}

      {/* TikTok-Style Dual Stacked Combo Slots + Priority Gift Queue HUD */}
      {sideComboSlots.length > 0 && (
        <div className="absolute top-28 left-4 z-40 pointer-events-none flex flex-col gap-2">
          {sideComboSlots.map((slot) => (
            <div
              key={slot.queueId}
              className="bg-gradient-to-r from-amber-500/95 via-purple-600/90 to-pink-600/90 backdrop-blur-md border border-white/30 rounded-full pl-1.5 pr-4 py-1.5 shadow-[0_0_25px_rgba(236,72,153,0.5)] flex items-center gap-2.5 animate-in slide-in-from-left duration-200"
            >
              <Avatar className="h-9 w-9 border-2 border-white/60 shadow shrink-0">
                <AvatarImage src={slot.senderAvatar} alt={slot.senderName} />
                <AvatarFallback className="bg-indigo-600 text-white text-xs font-bold">
                  {slot.senderName.charAt(0)}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-extrabold text-white truncate max-w-[165px]">
                  {slot.displaySenderLabel}
                </span>
                <span className="text-[10px] text-amber-200 font-semibold truncate">
                  sent <strong>{slot.giftName}</strong> {slot.giftIcon}
                </span>
              </div>
              <div className="flex items-center gap-0.5 bg-amber-400 text-black font-black text-sm px-2.5 py-0.5 rounded-full shadow-lg">
                <Flame className="h-3.5 w-3.5 fill-rose-600 text-rose-600" />
                <span>x{slot.combo}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 🦁👑 SINGLE-STAGE QUEUED FULLSCREEN GIFT RENDERER (Unified Lonkind Cinema Stage — Never overlaps heavy animations) */}
      <div data-live-gift-stage="active" className="hidden" aria-hidden="true" />
      {queuedActiveGift && (
        <CinematicGiftStage
          key={queuedActiveGift.queueId}
          event={{
            id: queuedActiveGift.queueId,
            giftId: queuedActiveGift.giftId,
            giftName: queuedActiveGift.giftName,
            giftIcon: queuedActiveGift.giftIcon,
            price: queuedActiveGift.price,
            senderName: queuedActiveGift.displaySenderLabel,
            senderAvatar: queuedActiveGift.senderAvatar,
            combo: queuedActiveGift.combo,
            webmAlphaUrl: queuedActiveGift.webmUrl,
            videoUrl: queuedActiveGift.videoUrl,
            lottieUrl: queuedActiveGift.lottieUrl,
          }}
          onComplete={completeActiveGift}
        />
      )}

      {/* Tactile 3D CGI Micro-Gift Bursts for small combo gifts (Rose, Heart, Perfume, Ring) */}
      <MicroGiftBurstOverlay
        bursts={microGiftBursts}
        reducedMotion={giftEffectiveMode === 'reduced'}
      />

      {/* Sequential Gift Queue Indicator when multiple gifts are queued to play one after the other */}
      {queuedGifts.length > 0 && (
        <div className="pointer-events-none fixed top-[92px] right-3 sm:right-4 z-[46] px-2.5 py-1 rounded-full bg-slate-950/85 backdrop-blur-md border border-amber-400/45 text-[10px] font-black text-amber-300 shadow-lg flex items-center gap-1.5">
          <Sparkles className="h-3 w-3 text-amber-400" />
          <span>Up Next: {queuedGifts.length} gift{queuedGifts.length === 1 ? '' : 's'} queued</span>
        </div>
      )}

      {/* Zero-Coin Safe Local Preview from Gift Drawer (never charges Coins or overlaps active stage) */}
      {previewGiftEvent && !queuedActiveGift && (
        <CinematicGiftStage
          key={previewGiftEvent.id}
          event={previewGiftEvent}
          onComplete={() => setPreviewGiftEvent(null)}
        />
      )}

      {/* Direct Manual Override Overlays (from Custom Asset Injector) */}
      {activeKingLionGift && !queuedActiveGift && !previewGiftEvent && (
        <CinematicGiftStage
          key={`manual_lion_${activeKingLionGift.senderName}_${activeKingLionGift.combo}`}
          event={{
            id: `manual_lion_${activeKingLionGift.senderName}_${activeKingLionGift.combo}`,
            giftId: 'lion',
            giftName: 'Golden Lion',
            giftIcon: '🦁',
            senderName: activeKingLionGift.senderName,
            senderAvatar: activeKingLionGift.senderAvatar,
            combo: activeKingLionGift.combo,
          }}
          onComplete={() => setActiveKingLionGift(null)}
        />
      )}

      {activeUniverseGift && !queuedActiveGift && !previewGiftEvent && (
        <CinematicGiftStage
          key={`manual_univ_${activeUniverseGift.senderName}_${activeUniverseGift.combo}`}
          event={{
            id: `manual_univ_${activeUniverseGift.senderName}_${activeUniverseGift.combo}`,
            giftId: 'universe',
            giftName: 'Universe',
            giftIcon: '🌌',
            senderName: activeUniverseGift.senderName,
            senderAvatar: activeUniverseGift.senderAvatar,
            combo: activeUniverseGift.combo,
          }}
          onComplete={() => setActiveUniverseGift(null)}
        />
      )}

      {customTakeoverEvent && !queuedActiveGift && !previewGiftEvent && (
        <CinematicGiftStage
          key={customTakeoverEvent.id || `custom_${customTakeoverEvent.giftId}`}
          event={{
            id: customTakeoverEvent.id || `custom_${customTakeoverEvent.giftId}`,
            giftId: customTakeoverEvent.giftId,
            giftName: customTakeoverEvent.giftName,
            price: customTakeoverEvent.price,
            senderName: customTakeoverEvent.senderName,
            senderAvatar: customTakeoverEvent.senderAvatar,
            combo: customTakeoverEvent.combo,
            webmAlphaUrl: customTakeoverEvent.webmUrl,
            videoUrl: customTakeoverEvent.videoUrl,
            lottieUrl: customTakeoverEvent.lottieUrl,
            lottieData: customTakeoverEvent.lottieData,
          }}
          onComplete={() => setCustomTakeoverEvent(null)}
        />
      )}

      {/* Dynamic Multi-Guest Split-Screen Grid (1 Fullscreen, 2 50/50 Split, 3-4 2x2 Grid) */}
      <MultiGuestSplitGridOverlay
        activeGuests={multiGuest.activeGuests}
        currentUserId={validUserId}
        hostName={hostDisplayName}
        hostAvatar={hostDisplayAvatar}
        myGuestStream={multiGuest.myGuestStream}
        remoteGuestStreams={multiGuest.remoteGuestStreams}
        isHost={isHost}
        isMeActiveOnStage={multiGuest.isMeActiveOnStage}
        isMutedByHost={multiGuest.isMutedByHost}
        guestMicOn={multiGuest.guestMicOn}
        setGuestMicOn={multiGuest.setGuestMicOn}
        guestCamOn={multiGuest.guestCamOn}
        setGuestCamOn={multiGuest.setGuestCamOn}
        isSpeakingLocal={multiGuest.isSpeakingLocal}
        onLeaveStage={multiGuest.leaveStageCleanly}
        onToggleMuteGuest={multiGuest.handleHostToggleMuteGuest}
        onRemoveGuest={multiGuest.handleHostRemoveGuest}
      />

      {/* Host Multi-Guest Management Drawer */}
      {isHost && (
        <HostGuestManagementDrawer
          isOpen={isMultiGuestDrawerOpen}
          onClose={() => setIsMultiGuestDrawerOpen(false)}
          activeGuests={multiGuest.activeGuests}
          pendingRequests={multiGuest.pendingRequests}
          onAccept={multiGuest.handleHostAcceptGuest}
          onDecline={multiGuest.handleHostDeclineGuest}
          onToggleMute={multiGuest.handleHostToggleMuteGuest}
          onRemove={multiGuest.handleHostRemoveGuest}
        />
      )}

      {/* Floating Real-Time Live Stream Goal Progress Bar (Top Corner) */}
      <LiveStreamGoalBar
        streamId={roomId}
        isHost={isHost}
        onEditGoalClick={() => setIsEditGoalModalOpen(true)}
      />

      {/* Floating Real-Time Animated Combo Gift Banner Overlay */}
      <ComboGiftBannerOverlay
        streamId={roomId}
        onHighValueGiftReceived={(g) => {
          const eventQty = Math.max(1, Number((g as any).quantity || g.comboCount || 1));
          liveGiftsCountRef.current += eventQty;
          liveDiamondsEarnedRef.current += Number((g as any).totalCoins || g.price || 0);
          const matched = GIFT_CATALOG.find((c) => c.id === g.giftId || c.name === g.giftName);
          if (matched?.isSuper) {
            triggerGiftingMoment(matched, g.senderName, g.senderAvatar, eventQty, true);
          }
        }}
      />

      {/* 🛍️ Live Shopping (In-Live Product Pin & Modal) */}
      {LIVE_MARKETPLACE_ENABLED && (
        <LivePinnedProductCard
          streamId={roomId}
          isHost={isHost}
          userCoins={userCoins}
          isGuest={isGuest}
          onOpenHostShopDrawer={isHost ? () => setIsPinShopDrawerOpen(true) : undefined}
          onRequireAuth={onRequireAuth}
          onOpenRecharge={(reqCoins) => {
            setInLiveRechargeRequiredCoins(reqCoins);
            setIsInLiveRechargeOpen(true);
          }}
          onBalanceUpdated={(newCoins) => setUserCoins(newCoins)}
        />
      )}

      {/* Host Live Shopping Pin Drawer */}
      {LIVE_MARKETPLACE_ENABLED && isHost && (
        <HostPinShopDrawer
          isOpen={isPinShopDrawerOpen}
          onClose={() => setIsPinShopDrawerOpen(false)}
          streamId={roomId}
          hostUid={validUserId}
          hostHandle={userHandle}
        />
      )}

      {/* 🔗 Mobile-Safe In-Live Share Sheet (WhatsApp & Copy Link without leaving Live) */}
      <InLiveShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        shareUrl={buildCanonicalShareUrl(`/live/${(hostUid || validUserId).replace(/^live_/, '')}`)}
        shareTitle={`🔴 LIVE: ${streamTitle || (isHost ? validUserName : (streamHostInfo?.name || 'Live Stream'))} on Lonkind!`}
        onBeforeExternalShare={armExternalShareProtection}
      />

      {!isHost && (
        <UnifiedReportDialog
          isOpen={isReportLiveOpen}
          onClose={() => setIsReportLiveOpen(false)}
          reporterUid={validUserId}
          reporterName={validUserName || 'Community Member'}
          reporterHandle={userHandle || 'member'}
          targetType="livestream"
          targetId={roomId}
          targetOwnerUid={cleanHostUid || 'unknown'}
          targetAuthorHandle={hostDisplayName}
          targetContentSnippet={streamTitle || `${hostDisplayName}'s live stream`}
        />
      )}

      {/* 🏆 Branded Shareable Post-Live Recap Modal for Hosts */}
      <PostLiveRecapModal
        stats={postLiveRecapStats}
        onDone={() => {
          setPostLiveRecapStats(null);
          onLeave();
        }}
      />

      {/* Dark-Mode Glassmorphic Combo Virtual Gifts Drawer */}
      <ComboGiftDrawer
        isOpen={isComboGiftDrawerOpen}
        onClose={() => setIsComboGiftDrawerOpen(false)}
        streamId={roomId}
        hostUid={hostUid}
        userCoins={userCoins}
        isGuest={isGuest}
        isCoHost={isActiveCoHost}
        onRequireAuth={onRequireAuth}
        onOpenRecharge={(reqCoins) => {
          setInLiveRechargeRequiredCoins(reqCoins);
          setIsInLiveRechargeOpen(true);
        }}
        onBalanceUpdated={(newCoins) => setUserCoins(newCoins)}
      />

      {/* Host Edit / Create Live Stream Goal Modal */}
      {isHost && (
        <EditStreamGoalModal
          isOpen={isEditGoalModalOpen}
          onClose={() => setIsEditGoalModalOpen(false)}
          streamId={roomId}
          hostUid={validUserId}
        />
      )}

      {/* Floating Real-Time 30s Live Poll Overlay (Visible to All Viewers & Host) */}
      <LivePollOverlay
        streamId={roomId}
        currentUserId={validUserId}
        isHost={isHost}
        isGuest={isGuest}
        onRequireAuth={onRequireAuth}
      />

      {/* Floating Hearts & Free Hype Streak Meter + Throttled Firestore likesCount */}
      <FloatingHeartsController
        streamId={roomId}
        currentUserId={validUserId}
        isGuest={isGuest}
        onLikesUpdate={(count) => {
          liveHypeTapsRef.current = Math.max(liveHypeTapsRef.current, count);
        }}
      />

      {/* Live Q&A Queue Overlay & Pinned Question Banner */}
      <LiveQaOverlay
        streamId={roomId}
        isOpen={isQaModalOpen}
        onClose={() => setIsQaModalOpen(false)}
        currentUserId={validUserId}
        currentUserName={validUserName}
        isHost={isSelfHost}
        isModerator={Boolean(moderatorsMap[validUserId])}
        isGuest={isGuest}
        onRequireAuth={onRequireAuth}
        onOpenCountChange={setOpenQaCount}
      />

      {/* Host Create 30-Second Poll Modal */}
      {isHost && (
        <CreateLivePollModal
          isOpen={isCreatePollModalOpen}
          onClose={() => setIsCreatePollModalOpen(false)}
          streamId={roomId}
          hostUid={validUserId}
        />
      )}

      {/* TikTok-Style Screen Tap Floating Hearts Overlay */}
      <div className="absolute inset-0 pointer-events-none z-30 overflow-hidden">
        {floatingLikes.map((like) => (
          <div
            key={like.id}
            style={{ left: `${like.xPercent}%`, bottom: '15%' }}
            className="absolute text-4xl animate-float-up filter drop-shadow-[0_5px_10px_rgba(0,0,0,0.4)]"
          >
            {like.emoji}
          </div>
        ))}
      </div>

      </>
      )}

      {/* Floating Semi-Transparent Live Chat Overlay & Bottom Controls — hidden while in compact Mini-Player */}
      {!isMiniPlayer && (
      <>
      <div className="absolute bottom-[76px] left-3 right-3 sm:left-4 sm:right-auto sm:w-80 md:left-auto md:right-6 md:bottom-20 md:w-80 max-h-[min(320px,calc(100dvh-160px))] md:max-h-[340px] z-20 flex flex-col bg-slate-950/75 backdrop-blur-md border border-white/15 rounded-2xl shadow-2xl p-2.5 sm:p-3 pointer-events-auto">
        {/* Chat Header */}
        <div className="flex items-center gap-2 px-2 pb-2 border-b border-white/10 mb-2 shrink-0">
          <MessageSquare className="h-4 w-4 text-indigo-400" />
          <span className="text-xs font-bold text-white tracking-wide uppercase">Live Chat</span>
          
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setIsQaModalOpen((prev) => !prev)}
              title="Open Live Q&A Queue"
              className="h-7 px-2 text-[11px] font-bold text-indigo-200 hover:text-white bg-indigo-500/15 hover:bg-indigo-500/30 rounded-full border border-indigo-400/30 flex items-center gap-1"
            >
              <HelpCircle className="h-3 w-3" />
              <span>Q&amp;A</span>
              {openQaCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0 rounded-full bg-indigo-500 text-white text-[9px] font-black leading-4">
                  {openQaCount}
                </span>
              )}
            </Button>

            {isHost && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setIsPinModalOpen(true)}
                title={pinnedComment ? 'Edit Pinned Notice' : 'Pin Host Notice'}
                className="h-7 px-2 text-[11px] font-bold text-amber-300 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 rounded-full border border-amber-500/30 flex items-center gap-1"
              >
                <Pin className="h-3 w-3" />
                <span>{pinnedComment ? 'Notice' : 'Pin'}</span>
              </Button>
            )}

            {!isGiftSelfRestricted && (
              <Button
                size="sm"
                onClick={() => {
                  if (isGuest) {
                    toast({
                      title: '🎁 Sign Up to Send Gifts',
                      description: 'Create your account to send virtual gifts!',
                    });
                    onRequireAuth?.();
                    return;
                  }
                  setIsGiftModalOpen(true);
                }}
                className="h-7 px-2.5 bg-gradient-to-r from-indigo-500 via-purple-600 to-pink-500 hover:from-indigo-600 hover:to-pink-600 text-white font-bold text-[11px] rounded-full shadow-md flex items-center gap-1.5 border border-white/20 transform hover:scale-105 transition-all"
              >
                <Gift className="h-3.5 w-3.5" />
                Send Gift
              </Button>
            )}
          </div>
        </div>

        {/* Guest Viewer 1-Tap Sign-Up Banner */}
        {isGuest && (
          <div className="mb-2 p-2.5 rounded-xl bg-gradient-to-r from-indigo-600/30 via-purple-600/30 to-pink-600/30 border border-indigo-400/50 text-xs text-white shrink-0 shadow-lg flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-extrabold text-[11px] text-amber-300 leading-tight">
                ✨ Join the Live Conversation!
              </p>
              <p className="text-[10px] text-slate-200 leading-tight mt-0.5">
                Sign up to chat live &amp; support the creator
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => onRequireAuth?.()}
              className="h-7 px-3 bg-amber-400 hover:bg-amber-300 text-black font-black text-[10px] rounded-full shrink-0 shadow"
            >
              Sign Up
            </Button>
          </div>
        )}

        {/* 📌 Glassmorphic Pinned Comment / Q&A Overlay Banner */}
        {pinnedComment && (
          <div className="mb-2 p-2.5 rounded-xl bg-gradient-to-r from-amber-500/20 via-indigo-500/20 to-purple-500/20 backdrop-blur-md border border-amber-400/45 text-xs text-white shrink-0 shadow-lg">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-1.5 text-[10px] font-black text-amber-300 uppercase tracking-wider min-w-0">
                <Pin className="h-3 w-3 text-amber-400 shrink-0" />
                <span className="truncate">
                  Pinned Q&amp;A • {pinnedComment.senderName || 'Host'}
                </span>
              </div>
              {isHost && (
                <button
                  type="button"
                  onClick={handleUnpinNotice}
                  title="Unpin Comment"
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-300 hover:text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 px-2 py-0.5 rounded-full border border-rose-400/30 transition-colors shrink-0"
                >
                  <PinOff className="h-2.5 w-2.5" />
                  Unpin
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-100 leading-snug break-words font-medium">
              {pinnedComment.text}
            </p>
          </div>
        )}

        {/* Message Scroll Area */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1 no-scrollbar min-h-[44px]">
          {messages.length === 0 ? (
            <div className="text-center text-xs text-slate-400 py-6">
              Welcome to the live stream! Say hello 👋
            </div>
          ) : (
            messages.map((msg) => {
              const isVipMsg = (msg.vipLevel || 0) >= 3;
              const cleanHost = (hostUid || validUserId).replace(/^live_/, '');
              const isMsgFromHost = msg.senderId === cleanHost;
              const isMsgFromMod = Boolean(moderatorsMap[msg.senderId]);
              const canTapToModerate = canModerate && msg.type !== 'gift' && msg.type !== 'vip_entrance' && (!isMsgFromHost || isHost);

              return (
                <div
                  key={msg.id}
                  onClick={() => {
                    if (canTapToModerate) {
                      setSelectedModMessage({
                        id: msg.id,
                        senderId: msg.senderId,
                        senderName: msg.senderName,
                        senderAvatar: msg.senderAvatar,
                        text: msg.text,
                        type: msg.type === 'gift' ? 'gift' : 'text',
                      });
                    }
                  }}
                  className={`group flex items-start justify-between gap-2 text-xs ${
                    canTapToModerate ? 'cursor-pointer' : ''
                  } ${
                    isVipMsg
                      ? 'bg-gradient-to-r from-amber-500/20 via-yellow-500/10 to-purple-500/20 border border-amber-400/50 rounded-xl p-2 shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                      : 'hover:bg-white/5 rounded-lg px-1 py-0.5 transition-colors'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <Avatar className={`h-6 w-6 shrink-0 mt-0.5 ${isVipMsg ? 'border-2 border-amber-400' : isMsgFromMod ? 'border-2 border-emerald-400' : 'border border-white/10'}`}>
                      <AvatarImage src={msg.senderAvatar} alt={msg.senderName} />
                      <AvatarFallback className="bg-indigo-600 text-white text-[10px]">
                        {msg.senderName ? msg.senderName.charAt(0) : 'U'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {isMsgFromHost && (
                          <span className="bg-rose-600 text-white text-[8px] font-black px-1.5 py-[1px] rounded-full uppercase shadow">
                            HOST
                          </span>
                        )}
                        {isMsgFromMod && <ModShieldBadge compact />}
                        {msg.vipBadge && (
                          <span className="bg-gradient-to-r from-amber-400 to-yellow-500 text-black text-[9px] font-black px-1.5 py-0.2 rounded-full uppercase shadow">
                            {msg.vipBadge}
                          </span>
                        )}
                        <span className={`font-bold truncate text-[11px] ${isMsgFromMod ? 'text-emerald-300' : isVipMsg ? 'text-amber-300' : 'text-indigo-300'}`}>
                          {msg.senderName}
                        </span>
                      </div>
                      {msg.type === 'gift' ? (
                        <span className="inline-flex items-center gap-1 text-amber-200 font-bold bg-amber-500/20 px-2 py-0.5 rounded-lg border border-amber-400/40 text-[11px] mt-0.5">
                          <Sparkles className="h-3 w-3 text-amber-400" />
                          {msg.text}
                        </span>
                      ) : msg.type === 'vip_entrance' ? (
                        <span className="inline-flex items-center gap-1 text-indigo-100 font-bold bg-indigo-500/25 px-2 py-0.5 rounded-lg border border-indigo-400/40 text-[11px] mt-0.5">
                          <Crown className="h-3 w-3 text-amber-300" />
                          {msg.text}
                        </span>
                      ) : (
                        <span className={`${isVipMsg ? 'text-amber-50 font-semibold' : 'text-slate-100'} break-words leading-relaxed`}>
                          {msg.text}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0 mt-0.5">
                    {canTapToModerate && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedModMessage({
                            id: msg.id,
                            senderId: msg.senderId,
                            senderName: msg.senderName,
                            senderAvatar: msg.senderAvatar,
                            text: msg.text,
                            type: msg.type === 'gift' ? 'gift' : 'text',
                          });
                        }}
                        title="Moderation actions (Delete / Mute / Ban / Make Mod)"
                        className="opacity-70 group-hover:opacity-100 text-emerald-300/80 hover:text-emerald-300 hover:bg-emerald-500/20 p-1 rounded-lg transition-all"
                      >
                        <ShieldCheck className="h-3 w-3" />
                      </button>
                    )}
                    {isHost && msg.type !== 'gift' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePinChatMessage(msg);
                        }}
                        title="Pin this message to Q&A"
                        className="opacity-70 group-hover:opacity-100 text-amber-300/80 hover:text-amber-300 hover:bg-amber-500/20 p-1 rounded-lg transition-all"
                      >
                        <Pin className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Private Sender-Only Blocked Word Notice or Active Mute/Ban Banner */}
        {(privateFilterNotice || myRestriction) && (
          <div className="mt-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] font-semibold text-amber-200 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="truncate">
                {myRestriction
                  ? myRestriction.type === 'BAN'
                    ? 'You are banned from chatting in this stream.'
                    : `Muted in chat • ${Math.floor(myRestriction.remainingSec / 60)}m ${
                        myRestriction.remainingSec % 60
                      }s left`
                  : privateFilterNotice}
              </span>
            </div>
            {!myRestriction && privateFilterNotice && (
              <button
                type="button"
                onClick={() => setPrivateFilterNotice(null)}
                className="text-amber-300/80 hover:text-white shrink-0"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {/* Active Slow Mode / Followers-Only Chat Rule Indicator (#4) */}
        {(slowModeSeconds > 0 || followersOnlyChat) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold shrink-0">
            {slowModeSeconds > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/35">
                <Clock className="h-2.5 w-2.5" />
                Slow Mode: {slowModeSeconds}s
              </span>
            )}
            {followersOnlyChat && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/35">
                <Users className="h-2.5 w-2.5" />
                Followers-Only Chat
              </span>
            )}
          </div>
        )}

        {/* Active MOD Indicator Pill for Appointed Moderators */}
        {isCurrentUserMod && !isHost && (
          <div className="mt-1 flex items-center gap-1.5 text-[10px] text-emerald-300 font-semibold shrink-0">
            <ModShieldBadge compact />
            <span>You are moderating this chat — tap any message to moderate</span>
          </div>
        )}

        {/* Message Input Box + Viewer Combo Gift Button */}
        <div className="flex items-center gap-1.5 pt-2 border-t border-white/10 shrink-0 mt-2">
          <Input
            value={inputText}
            disabled={Boolean(myRestriction)}
            onChange={(e) => setInputText(e.target.value)}
            onFocus={() => {
              if (isGuest) {
                toast({
                  title: '💬 Sign Up to Chat Live',
                  description: 'Create your account to chat live on the stream!',
                });
                onRequireAuth?.();
              }
            }}
            onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
            placeholder={
              myRestriction
                ? myRestriction.type === 'BAN'
                  ? 'Chat disabled (banned from stream)'
                  : 'You are temporarily muted...'
                : isGuest
                ? 'Tap to join free & chat live...'
                : 'Type a message...'
            }
            className="h-9 text-xs bg-white/10 border-white/10 text-white placeholder:text-slate-400 rounded-xl focus-visible:ring-indigo-500 disabled:opacity-50"
          />
          {!isGiftSelfRestricted && (
            <Button
              type="button"
              size="icon"
              title="Send Combo Virtual Gift"
              onClick={() => {
                if (isGuest) {
                  toast({
                    title: '🎁 Sign Up to Send Gifts',
                    description: 'Create your account to send virtual gifts!',
                  });
                  onRequireAuth?.();
                  return;
                }
                setIsComboGiftDrawerOpen(true);
              }}
              className="h-9 w-9 shrink-0 bg-gradient-to-tr from-amber-500 to-pink-600 hover:opacity-90 text-white rounded-xl shadow-md"
            >
              <Gift className="h-4 w-4" />
            </Button>
          )}
          <Button
            size="icon"
            onClick={handleSendMessage}
            disabled={(!inputText.trim() && !isGuest) || isSending}
            className="h-9 w-9 shrink-0 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl shadow-md"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Clean Bottom Live Control Dock (Max 4-5 core controls; secondary tools live in Live Tools Sheet) */}
      <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 right-3 z-30 flex items-center justify-center pointer-events-auto">
        <div className="bg-slate-950/88 backdrop-blur-md border border-white/15 rounded-full px-2.5 py-1.5 shadow-2xl flex items-center justify-center gap-1.5 sm:gap-2 max-w-full">
          {(isHost || isCoHostAccepted) && (
            <>
              <button
                type="button"
                onClick={handleToggleLiveMic}
                aria-label={isMicEnabled ? 'Mute microphone' : 'Unmute microphone'}
                className={`h-9 px-3 rounded-full text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 ${
                  isMicEnabled
                    ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40'
                    : 'bg-rose-600/30 text-rose-300 border border-rose-500/40'
                }`}
              >
                {isMicEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                <span className="hidden sm:inline">{isMicEnabled ? 'Mic' : 'Muted'}</span>
              </button>

              {streamMode === 'video' && videoSourceMode === 'camera' && (
                <>
                  <button
                    type="button"
                    onClick={handleToggleLiveCamera}
                    aria-label={isCameraEnabled ? 'Turn camera off' : 'Turn camera on'}
                    className={`h-9 px-3 rounded-full text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 ${
                      isCameraEnabled
                        ? 'bg-indigo-600/30 text-indigo-300 border border-indigo-500/40'
                        : 'bg-rose-600/30 text-rose-300 border border-rose-500/40'
                    }`}
                  >
                    {isCameraEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                    <span className="hidden sm:inline">{isCameraEnabled ? 'Cam' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleFlipCamera}
                    title="Flip Front/Back Camera"
                    aria-label="Flip camera"
                    className="h-9 w-9 sm:w-auto sm:px-3 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 shrink-0"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span className="hidden sm:inline">Flip</span>
                  </button>

                  {isHost && (
                    <button
                      type="button"
                      onClick={() => void switchVideoSourceMode('game_screen')}
                      title={`Share ${resolvedGameConfig.shortName} Screen Live`}
                      className="h-9 px-2.5 sm:px-3 rounded-full bg-emerald-600/25 hover:bg-emerald-600/45 text-emerald-200 border border-emerald-400/40 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                    >
                      <Gamepad2 className="h-4 w-4" />
                      <span className="hidden sm:inline">Game</span>
                    </button>
                  )}
                </>
              )}

              {streamMode === 'video' && videoSourceMode === 'game_screen' && isHost && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await launchGameOrMinimize(resolvedGameConfig.androidPackages);
                      if (res.launched) {
                        toast({
                          title: `Opening ${resolvedGameConfig.shortName}`,
                          description: `${resolvedGameConfig.gameName} is launching while your live stream stays active.`,
                        });
                        return;
                      }
                      if (res.minimized) {
                        toast({
                          title: `Minimized — Open ${resolvedGameConfig.shortName}`,
                          description: `Tap ${resolvedGameConfig.gameName} on your Home screen — Lonkind stays live in the background.`,
                        });
                        return;
                      }
                      setIsGameLaunchHelperOpen(true);
                      toast({
                        title: `Open ${resolvedGameConfig.shortName}`,
                        description: `Your stream is active. Tap Launch ${resolvedGameConfig.shortName} or press Home to switch to your game.`,
                      });
                    }}
                    title={`Open ${resolvedGameConfig.gameName} while streaming live`}
                    className="h-9 px-3 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-400/55 text-xs font-extrabold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 shadow-md"
                  >
                    <Gamepad2 className="h-4 w-4" />
                    <span>Open {resolvedGameConfig.shortName}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void switchVideoSourceMode('camera')}
                    title="Switch from Game Screen back to Camera without dropping viewers"
                    className="h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 text-emerald-200 border border-emerald-400/45 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                  >
                    <Video className="h-4 w-4" />
                    <span className="hidden sm:inline">Camera</span>
                  </button>
                </>
              )}

              {isHost && (
                <button
                  type="button"
                  onClick={() => setIsLiveToolsSheetOpen(true)}
                  title="Open Live Tools (PK, Poll, Goal, Guests, Shop, Studio)"
                  className="relative h-9 px-3 rounded-full bg-violet-600/35 hover:bg-violet-600/55 text-violet-100 border border-violet-400/45 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                >
                  <Sliders className="h-4 w-4 text-violet-300" />
                  <span>Tools</span>
                  {(multiGuest.pendingRequests.length > 0 || pkBattleScore.active) && (
                    <span className="px-1.5 py-0 rounded-full bg-rose-500 text-white text-[10px] font-black shadow animate-pulse">
                      {multiGuest.pendingRequests.length > 0 ? multiGuest.pendingRequests.length : 'PK'}
                    </span>
                  )}
                </button>
              )}
            </>
          )}

          {/* Viewer "Join Stage" or "Voice Seat (Audio-Only)" Co-Host Buttons */}
          {!isHost && multiGuest.isStreamAllowingGuests && !multiGuest.isMeActiveOnStage && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (isGuest) {
                    toast({
                      title: '🙋 Sign Up to Join Stage',
                      description: 'Create your Lonkind account to co-host live!',
                    });
                    onRequireAuth?.();
                    return;
                  }
                  multiGuest.handleViewerRequestJoin('video');
                }}
                className={`h-9 px-3 rounded-full text-xs font-bold flex items-center gap-1.5 border transition-all active:scale-95 shrink-0 ${
                  multiGuest.myRequestStatus === 'PENDING'
                    ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                    : 'bg-emerald-600/30 hover:bg-emerald-600/50 border-emerald-400/40 text-emerald-200'
                }`}
              >
                <UserPlus className="h-4 w-4" />
                <span>{multiGuest.myRequestStatus === 'PENDING' ? 'Requested' : 'Join'}</span>
              </button>

              {multiGuest.myRequestStatus !== 'PENDING' && (
                <button
                  type="button"
                  onClick={() => {
                    if (isGuest) {
                      toast({
                        title: '🎙️ Sign Up for Voice Seat',
                        description: 'Create your Lonkind account to speak on stage!',
                      });
                      onRequireAuth?.();
                      return;
                    }
                    multiGuest.handleViewerRequestJoin('audio');
                  }}
                  title="Join Audio-Only Voice Seat (Low Data)"
                  className="h-9 px-3 rounded-full text-xs font-bold flex items-center gap-1.5 border bg-indigo-600/30 hover:bg-indigo-600/50 border-indigo-400/40 text-indigo-200 transition-all active:scale-95 shrink-0"
                >
                  <Mic className="h-4 w-4" />
                  <span className="hidden sm:inline">Voice Seat</span>
                </button>
              )}
            </>
          )}

          {!isGiftSelfRestricted && (
            <button
              type="button"
              onClick={() => {
                if (isGuest) {
                  toast({
                    title: '🎁 Sign Up to Send Gifts',
                    description: 'Create your account to send virtual gifts!',
                  });
                  onRequireAuth?.();
                  return;
                }
                setIsGiftModalOpen(true);
              }}
              className="h-9 px-4 rounded-full bg-gradient-to-r from-amber-500 via-pink-500 to-purple-600 hover:opacity-95 text-white font-extrabold text-xs shadow-lg flex items-center gap-1.5 border border-white/20 active:scale-95 transition-all"
            >
              <Gift className="h-4 w-4" />
              <span>Gifts</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleScreenTap}
            title="Send Heart"
            className="h-9 w-9 rounded-full bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/40 text-rose-300 flex items-center justify-center active:scale-90 transition-all"
          >
            <Heart className="h-4 w-4 fill-rose-500 text-rose-500" />
          </button>
        </div>
      </div>
      </>
      )}

      {/* Visible In-Stream Game Launcher Overlay (for mobile browsers / PWA / fallback APK) */}
      {isHost && isGameLaunchHelperOpen && (
        <div
          onClick={() => setIsGameLaunchHelperOpen(false)}
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-slate-950 border border-emerald-500/40 rounded-3xl p-5 shadow-2xl space-y-4 text-white"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gamepad2 className="h-5 w-5 text-emerald-400" />
                <h3 className="font-bold text-base">Open {resolvedGameConfig.gameName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsGameLaunchHelperOpen(false)}
                aria-label="Close game launcher"
                className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Your gaming screen share is live! If your browser blocks auto-switching, tap below on Android to open{' '}
              <strong>{resolvedGameConfig.shortName}</strong> directly, or press your phone <strong>Home</strong> button and launch the game — Lonkind stays live in the background.
            </p>
            {typeof navigator !== 'undefined' &&
              /Android/i.test(navigator.userAgent) &&
              resolvedGameConfig.androidPackages.length > 0 && (
                <div className="space-y-2">
                  <a
                    href={buildAndroidGameIntentUri(resolvedGameConfig.androidPackages[0])}
                    className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-lg"
                  >
                    <Gamepad2 className="h-4 w-4" />
                    <span>Launch {resolvedGameConfig.shortName} App</span>
                  </a>
                </div>
              )}
            <div className="flex items-center gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setIsGameLaunchHelperOpen(false);
                  toggleMiniPlayer(true);
                }}
                className="flex-1 text-xs font-bold"
              >
                Minimize Stream
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsGameLaunchHelperOpen(false)}
                className="flex-1 text-xs font-bold border-white/20 text-white hover:bg-white/10"
              >
                Got It
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Host Live Tools Consolidated Bottom Sheet (PK, Poll, Goal, Guests, Shop, Studio) */}
      {isHost && isLiveToolsSheetOpen && (
        <div
          onClick={() => setIsLiveToolsSheetOpen(false)}
          className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-slate-950 border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl animate-in slide-in-from-bottom-5 duration-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2">
                <Sliders className="h-5 w-5 text-violet-400" />
                <h3 className="font-bold text-white text-base">Live Tools</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsLiveToolsSheetOpen(false)}
                aria-label="Close Live Tools"
                className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsLiveToolsSheetOpen(false);
                  setIsPkLauncherOpen(true);
                }}
                className={`flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl border text-xs font-bold transition-all active:scale-95 ${
                  pkBattleScore.active
                    ? 'bg-gradient-to-br from-fuchsia-600/40 to-rose-600/40 border-fuchsia-400/60 text-white'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-fuchsia-200'
                }`}
              >
                <Swords className="h-5 w-5 text-fuchsia-300" />
                <span>{pkBattleScore.active ? 'PK Live' : 'PK Battle'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsLiveToolsSheetOpen(false);
                  setIsCreatePollModalOpen(true);
                }}
                className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl border bg-white/5 hover:bg-white/10 border-white/10 text-indigo-200 text-xs font-bold transition-all active:scale-95"
              >
                <BarChart3 className="h-5 w-5 text-indigo-300" />
                <span>Live Poll</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsLiveToolsSheetOpen(false);
                  setIsEditGoalModalOpen(true);
                }}
                className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl border bg-white/5 hover:bg-white/10 border-white/10 text-amber-200 text-xs font-bold transition-all active:scale-95"
              >
                <Target className="h-5 w-5 text-amber-300" />
                <span>Goal</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsLiveToolsSheetOpen(false);
                  setIsMultiGuestDrawerOpen(true);
                }}
                className="relative flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl border bg-white/5 hover:bg-white/10 border-white/10 text-emerald-200 text-xs font-bold transition-all active:scale-95"
              >
                <Users className="h-5 w-5 text-emerald-300" />
                <span>Guests</span>
                {multiGuest.pendingRequests.length > 0 && (
                  <span className="absolute top-2 right-2 px-1.5 py-0 rounded-full bg-rose-500 text-white text-[10px] font-black">
                    {multiGuest.pendingRequests.length}
                  </span>
                )}
              </button>

              {LIVE_MARKETPLACE_ENABLED && (
                <button
                  type="button"
                  onClick={() => {
                    setIsLiveToolsSheetOpen(false);
                    setIsPinShopDrawerOpen(true);
                  }}
                  className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl border bg-white/5 hover:bg-white/10 border-white/10 text-emerald-200 text-xs font-bold transition-all active:scale-95"
                >
                  <Store className="h-5 w-5 text-emerald-300" />
                  <span>Shop Pin</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsLiveToolsSheetOpen(false);
                  setIsStudioToolsOpen(true);
                }}
                className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl border bg-white/5 hover:bg-white/10 border-white/10 text-violet-200 text-xs font-bold transition-all active:scale-95"
              >
                <Sliders className="h-5 w-5 text-violet-300" />
                <span>Studio</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send Virtual Gift Modal / Bottom Drawer */}
      {isGiftModalOpen && (
        <div className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-lg bg-slate-950 border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl animate-in slide-in-from-bottom-5 duration-200 max-h-[85vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4 shrink-0">
              <div className="flex items-center gap-2">
                <Gift className="h-5 w-5 text-indigo-400" />
                <h3 className="font-bold text-white text-base">Send Gift</h3>
              </div>
              
              {/* Lonkind Coin Balance Badge */}
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 bg-indigo-500/10 border border-indigo-500/30 px-3 py-1 rounded-full text-xs font-bold text-indigo-300">
                  <span className="h-4 w-4 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px] font-black">L</span>
                  <span>{userCoins.toLocaleString()} Coins</span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setIsGiftModalOpen(false);
                    setInLiveRechargeRequiredCoins(undefined);
                    setIsInLiveRechargeOpen(true);
                  }}
                  className="h-7 px-2.5 text-[11px] font-bold text-amber-300 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 rounded-full border border-amber-500/30"
                  title="Buy coins without leaving live stream"
                >
                  Buy Coins
                </Button>
              </div>

              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsGiftModalOpen(false)}
                className="h-8 w-8 text-slate-400 hover:text-white hover:bg-white/10 rounded-full"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Active PK Battle Team Selector inside Gift Drawer */}
            {pkBattleScore.active && (
              <div className="mb-3 p-2 rounded-2xl bg-slate-900/90 border border-fuchsia-500/35 flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-bold text-fuchsia-200 pl-1 shrink-0">
                  ⚔️ Backing:
                </span>
                <div className="grid grid-cols-2 gap-1.5 flex-1">
                  <button
                    type="button"
                    onClick={() => setPkGiftTeam('host1')}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold truncate border transition-all ${
                      pkGiftTeam === 'host1'
                        ? 'bg-blue-600/35 border-blue-400 text-white shadow'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {syncedPkBattle?.host1Name || streamHostInfo?.name || 'Host'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPkGiftTeam('host2')}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold truncate border transition-all ${
                      pkGiftTeam === 'host2'
                        ? 'bg-rose-600/35 border-rose-400 text-white shadow'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {syncedPkBattle?.host2Name || 'Challenger'}
                  </button>
                </div>
              </div>
            )}

            {/* Active Admin Special Event Banner inside Gift Drawer */}
            {activePlatformEvent?.eventActive && (
              <div className="mb-3 p-3 rounded-2xl bg-gradient-to-r from-pink-600/20 via-purple-600/20 to-amber-500/20 border border-pink-500/40 flex items-center justify-between gap-2 shrink-0">
                <div>
                  <div className="text-xs font-extrabold text-pink-300 flex items-center gap-1.5">
                    <span>🎉 {activePlatformEvent.eventTitle}</span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    {activePlatformEvent.eventBannerText || 'Special live event active now!'}
                  </p>
                </div>
                {activePlatformEvent.freeGiftId && (
                  <Badge className="bg-emerald-500 text-black font-black text-[10px] shrink-0">
                    {Math.max(0, (activePlatformEvent.freeGiftDailyLimit || 3) - freeEventGiftSentCount)} FREE LEFT
                  </Badge>
                )}
              </div>
            )}

            {/* Gift Animation Accessibility & Quality Controls inside Gift Drawer */}
            <div className="mb-3 px-2.5 py-2 rounded-xl bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
              <div className="flex items-center gap-1.5 text-slate-300">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                <span className="font-semibold">Animations:</span>
                {(['full', 'reduced', 'disabled'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateGiftPlaybackPrefs({ animationsMode: m })}
                    className={`px-2 py-0.5 rounded-full font-bold capitalize transition ${
                      giftEffectiveMode === m
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-white/10 text-slate-300 hover:bg-white/20'
                    }`}
                  >
                    {m === 'full' ? 'Cinema' : m === 'reduced' ? 'Reduced' : 'Off'}
                  </button>
                ))}
              </div>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                Quality: {giftQualityProfile.tier} ({giftPlaybackPrefs.qualityPreference})
              </span>
            </div>

            {/* X-Combo Quantity Selector (Send x1, x5, x10, x25, or x50 — plays sequentially one after the other) */}
            <div className="mb-3 px-2.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/30 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-amber-200">
                <Flame className="h-3.5 w-3.5 text-amber-400" />
                <span>Send Combo:</span>
              </div>
              <div className="flex items-center gap-1">
                {[1, 5, 10, 25, 50].map((qty) => (
                  <button
                    key={qty}
                    type="button"
                    onClick={() => setSelectedGiftQty(qty)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-black transition-all ${
                      selectedGiftQty === qty
                        ? 'bg-amber-400 text-slate-950 shadow-md scale-105'
                        : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    x{qty}
                  </button>
                ))}
              </div>
            </div>

            {/* Gift Cards Grid */}
            {GIFT_CATALOG.length === 0 ? (
              <div className="py-10 text-center flex flex-col items-center justify-center">
                <div className="h-14 w-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 mb-3">
                  <Gift className="h-7 w-7" />
                </div>
                <p className="text-sm font-bold text-white mb-1">No Gifts Available Yet</p>
                <p className="text-xs text-slate-400">
                  All previous gifts have been wiped. New gifts will appear here soon!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 overflow-y-auto pr-1 no-scrollbar p-1 mb-3">
                {GIFT_CATALOG.map((gift) => {
                  const activeTapCombo =
                    pendingTapBatch && pendingTapBatch.giftId === gift.id
                      ? pendingTapBatch.comboCount
                      : 0;
                  const isFreeEventGift =
                    activePlatformEvent?.eventActive &&
                    activePlatformEvent.freeGiftId === gift.id &&
                    freeEventGiftSentCount < (activePlatformEvent.freeGiftDailyLimit || 3);
                  return (
                    <button
                      key={gift.id}
                      disabled={isSending}
                      onClick={() => handleSendGift(gift)}
                      className={`flex flex-col items-center p-3 rounded-2xl bg-white/5 hover:bg-white/10 border ${
                        isFreeEventGift
                          ? 'border-emerald-400 bg-emerald-500/15 shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                          : activeTapCombo > 0
                          ? 'border-emerald-400 bg-emerald-500/15 shadow-[0_0_20px_rgba(16,185,129,0.4)] scale-105'
                          : gift.isSuper
                          ? 'border-amber-400/50 shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                          : 'border-white/10 hover:border-cyan-400/50'
                      } transition-all group text-center transform hover:scale-105 active:scale-95 disabled:opacity-50 relative`}
                    >
                      {isFreeEventGift && (
                        <span className="absolute -top-1.5 -left-1 z-10 bg-emerald-500 text-black text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase shadow tracking-wider">
                          FREE EVENT
                        </span>
                      )}
                      {activeTapCombo > 0 && (
                        <span className="absolute -top-1.5 -right-1 z-10 bg-gradient-to-r from-cyan-400 to-amber-400 text-black text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase shadow tracking-wider">
                          x{activeTapCombo}
                        </span>
                      )}
                      {gift.badgeTag && activeTapCombo === 0 && (
                        <span className="absolute -top-1.5 -right-1 z-10 bg-gradient-to-r from-amber-400 to-orange-500 text-black text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase shadow tracking-wider">
                          {gift.badgeTag}
                        </span>
                      )}
                      <div className="w-16 h-16 mb-1.5 flex items-center justify-center rounded-xl overflow-hidden bg-black border border-amber-400/50 shadow-md group-hover:scale-110 transition-transform relative">
                        {gift.previewGifUrl || gift.image3d ? (
                          <img
                            src={gift.previewGifUrl || gift.image3d}
                            alt={gift.name}
                            onError={(e) => {
                              const target = e.currentTarget;
                              if (gift.image3d && target.src !== gift.image3d) {
                                target.src = gift.image3d;
                              }
                            }}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-3xl select-none drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]">
                            {gift.icon}
                          </span>
                        )}
                      </div>
                      <span className="font-bold text-white text-xs mb-1 truncate w-full">{gift.name}</span>
                      <div className="flex items-center justify-center gap-1.5">
                        {isFreeEventGift ? (
                          <Badge className="bg-emerald-500 text-black font-black text-[10px] px-2 py-0.5 rounded-full border-none shadow-sm">
                            FREE 🎁
                          </Badge>
                        ) : (
                          <Badge className={`bg-gradient-to-r ${gift.color} text-white font-extrabold text-[10px] px-2 py-0.5 rounded-full border-none shadow-sm flex items-center gap-1`}>
                            <span className="font-black">L</span> {gift.price.toLocaleString()}
                          </Badge>
                        )}
                        {(gift.isSuper || gift.price >= 1000) && (
                          <span
                            role="button"
                            tabIndex={0}
                            title="Preview animation (no Coins spent)"
                            aria-label={`Preview ${gift.name} animation`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsGiftModalOpen(false);
                              setPreviewGiftEvent({
                                id: `preview_${gift.id}_${Date.now()}`,
                                giftId: gift.id,
                                giftName: `${gift.name} (Preview)`,
                                giftIcon: gift.icon,
                                price: gift.price,
                                senderName: userName || 'Preview',
                                senderAvatar: userAvatar,
                                combo: 1,
                                webmAlphaUrl: gift.webmUrl,
                                videoUrl: gift.videoUrl || undefined,
                                lottieUrl: gift.lottieUrl,
                              });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                e.stopPropagation();
                                setIsGiftModalOpen(false);
                                setPreviewGiftEvent({
                                  id: `preview_${gift.id}_${Date.now()}`,
                                  giftId: gift.id,
                                  giftName: `${gift.name} (Preview)`,
                                  giftIcon: gift.icon,
                                  price: gift.price,
                                  senderName: userName || 'Preview',
                                  senderAvatar: userAvatar,
                                  combo: 1,
                                  webmAlphaUrl: gift.webmUrl,
                                  videoUrl: gift.videoUrl || undefined,
                                  lottieUrl: gift.lottieUrl,
                                });
                              }
                            }}
                            className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-white/15 hover:bg-amber-400 hover:text-black text-slate-200 transition-colors"
                          >
                            <Eye className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Insufficient Lonkind Coins / Recharge Prompt Modal */}
      {rechargeModalGift && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-950 border border-white/15 rounded-3xl p-6 shadow-2xl animate-in zoom-in-95 duration-200 text-center">
            <div className="h-14 w-14 rounded-full bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mx-auto mb-4">
              <span className="text-2xl font-black text-indigo-400">L</span>
            </div>

            <h3 className="font-extrabold text-white text-lg mb-2">Insufficient Lonkind Coins</h3>
            <p className="text-slate-300 text-xs leading-relaxed mb-4">
              You need <strong className="text-indigo-400">{rechargeModalGift.price.toLocaleString()} Lonkind Coins (L)</strong> to send <span className="text-white font-bold">{rechargeModalGift.name} {rechargeModalGift.icon}</span>, but you currently have <strong className="text-white">{userCoins.toLocaleString()} Coins</strong>.
            </p>

            {/* First Purchase Promotional Banner */}
            <div className="mb-4 p-3 rounded-2xl bg-gradient-to-r from-amber-500/15 via-rose-500/10 to-indigo-500/15 border border-amber-500/30 text-left">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm">🎁</span>
                <span className="text-xs font-black text-amber-300 uppercase tracking-wide">First Purchase Special</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug">
                Get up to <strong className="text-amber-400 font-extrabold">+20% Bonus Coins</strong> on your first coin purchase!
              </p>
            </div>

            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => setRechargeModalGift(null)}
                className="w-1/2 border-white/15 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl text-xs font-bold h-11"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  const needed = rechargeModalGift?.price;
                  setRechargeModalGift(null);
                  setIsGiftModalOpen(false);
                  setInLiveRechargeRequiredCoins(needed);
                  setIsInLiveRechargeOpen(true);
                }}
                className="w-1/2 bg-gradient-to-r from-amber-500 via-rose-500 to-indigo-600 hover:opacity-95 text-white font-extrabold rounded-xl text-xs h-11 shadow-lg shadow-indigo-500/20 flex items-center justify-center gap-1.5"
              >
                <span>Buy Coins</span>
                <span className="bg-white/20 text-[9px] font-black px-1.5 py-0.5 rounded-full">+20%</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Host Co-Host Seat Management Modal */}
      {isHostRequestsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-950 border border-white/15 rounded-3xl p-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <h3 className="font-extrabold text-white text-base flex items-center gap-2">
                <span>✨ Co-Host Guest Requests</span>
                <Badge className="bg-emerald-600 text-white font-black text-xs px-2 py-0.5">
                  {coHostRequests.filter(r => r.status === 'pending').length} pending
                </Badge>
              </h3>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsHostRequestsModalOpen(false)}
                className="h-8 w-8 text-slate-400 hover:text-white rounded-full"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1 no-scrollbar">
              {/* Active Accepted Co-Hosts with Direct Host Removal */}
              {coHostRequests.filter((r) => r.status === 'accepted').length > 0 && (
                <div className="space-y-2 pb-2 border-b border-white/10">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400">
                    Active Co-Hosts ({coHostRequests.filter((r) => r.status === 'accepted').length})
                  </p>
                  {coHostRequests
                    .filter((r) => r.status === 'accepted')
                    .map((activeReq) => (
                      <div
                        key={`active-${activeReq.id}`}
                        className="flex items-center justify-between bg-emerald-950/30 border border-emerald-500/35 p-3 rounded-2xl"
                      >
                        <div className="flex items-center gap-2.5">
                          <Avatar className="h-9 w-9 border border-emerald-400/60">
                            <AvatarImage src={activeReq.avatarUrl} alt={activeReq.name} />
                            <AvatarFallback className="bg-emerald-600 text-white text-xs">
                              {activeReq.name ? activeReq.name.charAt(0) : 'U'}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex flex-col">
                            <span className="text-xs font-bold text-white">@{activeReq.name}</span>
                            <span className="text-[10px] text-emerald-300 font-medium">
                              Live on split-screen
                            </span>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleRemoveCoHost(activeReq.uid || activeReq.id, activeReq.name)}
                          className="h-8 px-2.5 text-xs border-rose-500/50 text-rose-300 hover:bg-rose-500/20 rounded-xl font-bold gap-1"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </Button>
                      </div>
                    ))}
                </div>
              )}

              {coHostRequests.filter(r => r.status === 'pending').length === 0 ? (
                <p className="text-slate-400 text-xs text-center py-6">
                  No pending guest requests right now. Viewers on phone or PC can tap "Request Co-Host" to join your live!
                </p>
              ) : (
                coHostRequests.filter(r => r.status === 'pending').map((req) => (
                  <div key={req.id} className="flex items-center justify-between bg-white/5 border border-white/10 p-3 rounded-2xl">
                    <div className="flex items-center gap-2.5">
                      <Avatar className="h-9 w-9 border border-emerald-400/40">
                        <AvatarImage src={req.avatarUrl} alt={req.name} />
                        <AvatarFallback className="bg-emerald-600 text-white text-xs">{req.name ? req.name.charAt(0) : 'U'}</AvatarFallback>
                      </Avatar>
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-white">@{req.name}</span>
                        <span className="text-[10px] text-emerald-400 font-medium">Wants to join split-screen</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => handleDeclineCoHostRequest(req.uid)}
                        variant="ghost"
                        className="h-8 px-2.5 text-xs text-rose-400 hover:bg-rose-500/20 rounded-xl font-bold"
                      >
                        Decline
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleAcceptCoHostRequest(req.uid, req.name)}
                        className="h-8 px-3 text-xs bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold shadow-md"
                      >
                        Accept ✓
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 🏆 Top Contributors Modal */}
      {isContributorsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-950 border border-white/15 rounded-3xl p-5 shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[88vh]">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-md">
                  <Trophy className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-white text-base">Top Contributors</h3>
                  <p className="text-[11px] text-slate-400">
                    Top gifters supporting this live stream
                  </p>
                </div>
              </div>

              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsContributorsModalOpen(false)}
                className="h-8 w-8 text-slate-400 hover:text-white hover:bg-white/10 rounded-full"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {contributors.length === 0 ? (
              <div className="py-8 text-center flex flex-col items-center">
                <div className="h-14 w-14 rounded-3xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-2xl mb-3 shadow-inner">
                  👑
                </div>
                <h4 className="text-sm font-bold text-white mb-1">No Gifters Yet</h4>
                <p className="text-xs text-slate-400 max-w-xs mb-4">
                  Be the first to send a gift and claim the #1 Crown on the podium!
                </p>
                {!isGiftSelfRestricted && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setIsContributorsModalOpen(false);
                      setIsGiftModalOpen(true);
                    }}
                    className="bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 text-black font-extrabold text-xs rounded-xl shadow-lg h-10 px-5"
                  >
                    Send First Gift 🎁
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 pr-1">
                {/* 🥇 🥈 🥉 3D-Style Podium Stage (Fetched via ZREVRANGE 0 2 WITHSCORES) */}
                <div className="pt-4 pb-2 px-1 flex items-end justify-center gap-2 sm:gap-3 border-b border-white/10">
                  {/* 2nd Place (Silver) */}
                  <div className="flex flex-col items-center flex-1 max-w-[105px]">
                    {contributors[1] ? (
                      <>
                        <div className="relative mb-2">
                          <Avatar className="h-12 w-12 border-2 border-slate-300 shadow-md">
                            <AvatarImage src={contributors[1].avatarUrl} alt={contributors[1].name} />
                            <AvatarFallback className="bg-slate-700 text-white font-bold text-xs">
                              {contributors[1].name.charAt(0)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="absolute -bottom-1 -right-1 bg-slate-300 text-slate-900 text-[10px] font-black h-5 w-5 rounded-full flex items-center justify-center shadow">
                            2
                          </span>
                        </div>
                        <span className="text-xs font-bold text-white truncate max-w-full text-center">
                          {contributors[1].name}
                        </span>
                        <span className="text-[10px] font-mono font-extrabold text-slate-300">
                          {contributors[1].totalCoins.toLocaleString()} L
                        </span>
                        <div className="w-full h-14 bg-gradient-to-t from-slate-800 to-slate-700/60 rounded-t-xl mt-2 flex items-center justify-center font-black text-slate-300 text-xs border-t border-slate-400/40">
                          🥈 2nd
                        </div>
                      </>
                    ) : (
                      <div className="w-full h-24 flex flex-col items-center justify-end opacity-40">
                        <span className="text-[10px] text-slate-500 mb-1">Open</span>
                        <div className="w-full h-14 bg-slate-900 rounded-t-xl border-t border-white/5 flex items-center justify-center text-[11px] text-slate-600">
                          🥈
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 1st Place (Center, tallest, Gold) */}
                  <div className="flex flex-col items-center flex-1 max-w-[115px]">
                    {contributors[0] ? (
                      <>
                        <div className="relative mb-2">
                          <div className="absolute -top-3 left-1/2 transform -translate-x-1/2 text-base animate-bounce">
                            👑
                          </div>
                          <Avatar className="h-14 w-14 border-2 border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.5)]">
                            <AvatarImage src={contributors[0].avatarUrl} alt={contributors[0].name} />
                            <AvatarFallback className="bg-amber-600 text-white font-black text-sm">
                              {contributors[0].name.charAt(0)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="absolute -bottom-1 -right-1 bg-amber-400 text-black text-[11px] font-black h-5 w-5 rounded-full flex items-center justify-center shadow">
                            1
                          </span>
                        </div>
                        <span className="text-xs font-black text-amber-300 truncate max-w-full text-center">
                          {contributors[0].name}
                        </span>
                        <span className="text-[11px] font-mono font-black text-amber-400">
                          {contributors[0].totalCoins.toLocaleString()} L
                        </span>
                        <div className="w-full h-20 bg-gradient-to-t from-amber-600/40 to-amber-500/20 rounded-t-xl mt-2 flex items-center justify-center font-black text-amber-300 text-xs border-t-2 border-amber-400 shadow-lg">
                          🥇 1st
                        </div>
                      </>
                    ) : null}
                  </div>

                  {/* 3rd Place (Bronze) */}
                  <div className="flex flex-col items-center flex-1 max-w-[105px]">
                    {contributors[2] ? (
                      <>
                        <div className="relative mb-2">
                          <Avatar className="h-12 w-12 border-2 border-amber-700 shadow-md">
                            <AvatarImage src={contributors[2].avatarUrl} alt={contributors[2].name} />
                            <AvatarFallback className="bg-amber-900 text-white font-bold text-xs">
                              {contributors[2].name.charAt(0)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="absolute -bottom-1 -right-1 bg-amber-700 text-white text-[10px] font-black h-5 w-5 rounded-full flex items-center justify-center shadow">
                            3
                          </span>
                        </div>
                        <span className="text-xs font-bold text-white truncate max-w-full text-center">
                          {contributors[2].name}
                        </span>
                        <span className="text-[10px] font-mono font-extrabold text-amber-500">
                          {contributors[2].totalCoins.toLocaleString()} L
                        </span>
                        <div className="w-full h-10 bg-gradient-to-t from-amber-950/60 to-amber-900/40 rounded-t-xl mt-2 flex items-center justify-center font-black text-amber-600 text-xs border-t border-amber-700/40">
                          🥉 3rd
                        </div>
                      </>
                    ) : (
                      <div className="w-full h-20 flex flex-col items-center justify-end opacity-40">
                        <span className="text-[10px] text-slate-500 mb-1">Open</span>
                        <div className="w-full h-10 bg-slate-900 rounded-t-xl border-t border-white/5 flex items-center justify-center text-[11px] text-slate-600">
                          🥉
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Ranks 4+ List */}
                <div className="space-y-1.5 pt-1">
                  {contributors.slice(3).map((c, idx) => (
                    <div
                      key={c.uid}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-white/5 border border-white/5 hover:border-white/10 transition-all text-xs"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-slate-400 w-5 text-center">
                          #{idx + 4}
                        </span>
                        <Avatar className="h-7 w-7 border border-white/10">
                          <AvatarImage src={c.avatarUrl} alt={c.name} />
                          <AvatarFallback className="bg-indigo-600 text-white text-[10px]">
                            {c.name.charAt(0)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="font-bold text-white truncate max-w-[160px]">
                          {c.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 font-mono font-extrabold text-amber-400">
                        <span>{c.totalCoins.toLocaleString()}</span>
                        <span className="text-[10px] text-slate-400">L</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Footer */}
            {!isGiftSelfRestricted && (
              <div className="pt-3 border-t border-white/10 shrink-0 flex items-center justify-end">
                <Button
                  size="sm"
                  onClick={() => {
                    setIsContributorsModalOpen(false);
                    setIsGiftModalOpen(true);
                  }}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl h-8 px-3"
                >
                  Send Gift 🎁
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 📌 Host Pin Announcement Modal */}
      {isPinModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-950 border border-white/15 rounded-3xl p-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-md">
                  <Pin className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-white text-base">Pin Stream Announcement</h3>
                  <p className="text-[11px] text-slate-400">Stays pinned at the top of the chat</p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsPinModalOpen(false)}
                className="h-8 w-8 text-slate-400 hover:text-white hover:bg-white/10 rounded-full"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="space-y-3.5 mb-5">
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1.5">Notice Text</label>
                <Input
                  type="text"
                  value={pinInputText}
                  onChange={(e) => setPinInputText(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Welcome everyone! Drop your song requests below 🎸"
                  className="bg-slate-900 border-white/15 text-white placeholder:text-slate-500 rounded-xl h-11 text-xs focus:border-amber-500"
                />
              </div>

              <div>
                <span className="text-[11px] text-slate-400 font-medium block mb-1.5">Quick Presets</span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Welcome everyone! Say hi in chat 👋',
                    'Subathon in progress! Goal reward at 5k coins 🎁',
                    'Q&A Session: Drop your questions below 👇',
                    'Follow my profile for daily live alerts! ✨',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPinInputText(preset)}
                      className="text-[10px] font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white px-2.5 py-1 rounded-full text-left transition-all"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              {pinnedComment && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    await handleUnpinNotice();
                    setIsPinModalOpen(false);
                  }}
                  className="border-rose-500/30 text-rose-400 hover:bg-rose-500/10 text-xs font-bold rounded-xl h-10 px-4"
                >
                  Unpin Current
                </Button>
              )}
              <Button
                type="button"
                disabled={!pinInputText.trim()}
                onClick={handleSavePinnedNotice}
                className="bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 text-black font-extrabold text-xs rounded-xl h-10 px-5 shadow-lg"
              >
                Pin Notice 📌
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 🔴 Host End Stream Confirmation Modal */}
      {isEndConfirmModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-950 border border-white/15 rounded-3xl p-5 sm:p-6 shadow-2xl animate-in zoom-in-95 duration-200 text-center">
            <div className="h-14 w-14 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 mx-auto mb-3 shadow-inner">
              <Power className="h-7 w-7 animate-pulse" />
            </div>
            <h3 className="font-black text-white text-base sm:text-lg mb-1.5">End Live Stream?</h3>
            <p className="text-xs text-slate-300 mb-5 leading-relaxed">
              Are you sure you want to end your broadcast? This will disconnect all active viewers and conclude your stream across Lonkind.
            </p>
            <div className="flex items-center gap-2.5">
              <Button
                variant="outline"
                onClick={() => setIsEndConfirmModalOpen(false)}
                className="w-1/2 border-white/15 text-slate-300 hover:text-white hover:bg-white/10 text-xs font-bold rounded-xl h-11"
              >
                Continue Live
              </Button>
              <Button
                onClick={() => {
                  setIsEndConfirmModalOpen(false);
                  handleEndStream();
                }}
                className="w-1/2 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs rounded-xl h-11 shadow-lg shadow-rose-600/30 active:scale-95 transition-all"
              >
                End Now 🔴
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ⚔️ Host 1v1 Live PK Battle Launcher (Connected to Co-Hosts & Creator Matches) */}
      {isHost && (
        <LivePkLauncherModal
          open={isPkLauncherOpen}
          onClose={() => setIsPkLauncherOpen(false)}
          streamId={roomId}
          hostName={validUserName}
          hostAvatar={userAvatar}
          activeBattle={syncedPkBattle}
          coHosts={multiGuest.activeGuests.map((g) => ({
            uid: g.userId,
            name: g.username,
            avatarUrl: g.avatarUrl,
          }))}
          onBattleUpdated={(battle) => {
            setSyncedPkBattle(battle);
            if (battle) {
              setPkBattleScore({
                active: Boolean(battle.active),
                host1Score: Number(battle.host1Score || 0),
                host2Score: Number(battle.host2Score || 0),
              });
              setPkTimeLeft(getPkRemainingSeconds(battle));
            }
          }}
        />
      )}

      {/* ⚔️ PK Battle MVP Gifter Spotlight & Loser Penalty Spin Wheel Modal */}
      {isPkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-950 border border-amber-500/40 rounded-3xl p-5 shadow-[0_0_50px_rgba(245,158,11,0.35)] animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2">
                <span className="text-xl">⚔️</span>
                <div>
                  <h3 className="font-black text-white text-base">PK Battle Arena &amp; Penalty Wheel</h3>
                  <p className="text-[11px] text-amber-300 font-semibold">
                    {pkBattleScore.host1Score >= pkBattleScore.host2Score
                      ? `🏆 ${syncedPkBattle?.host1Name || streamHostInfo?.name || 'Host'} is Leading (${pkBattleScore.host1Score.toLocaleString()} vs ${pkBattleScore.host2Score.toLocaleString()})`
                      : `🔥 ${syncedPkBattle?.host2Name || 'Challenger'} is Leading (${pkBattleScore.host2Score.toLocaleString()} vs ${pkBattleScore.host1Score.toLocaleString()})`}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsPkModalOpen(false)}
                className="h-8 w-8 text-slate-400 hover:text-white rounded-full"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* #1 MVP Gifter Spotlight Card */}
            <div className="mb-4 p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-yellow-500/10 to-purple-600/20 border border-amber-400/50 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Avatar className="h-12 w-12 border-2 border-amber-400 shadow-lg">
                    <AvatarImage src={contributors[0]?.avatarUrl} alt={contributors[0]?.name || 'MVP'} />
                    <AvatarFallback className="bg-amber-600 text-black font-black text-sm">
                      {contributors[0]?.name ? contributors[0].name.charAt(0) : '👑'}
                    </AvatarFallback>
                  </Avatar>
                  <span className="absolute -top-2 -right-1 text-base">👑</span>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-300 block">
                    PK BATTLE #1 MVP PROTECTOR
                  </span>
                  <span className="text-sm font-black text-white">
                    {contributors[0] ? `@${contributors[0].name}` : 'No MVP Yet — Send a Gift!'}
                  </span>
                  {contributors[0] && (
                    <span className="block text-[11px] font-mono font-bold text-amber-400">
                      {contributors[0].totalCoins.toLocaleString()} L Contributed
                    </span>
                  )}
                </div>
              </div>
              {!isGiftSelfRestricted && (
                <Button
                  size="sm"
                  onClick={() => {
                    setIsPkModalOpen(false);
                    setIsGiftModalOpen(true);
                  }}
                  className="bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-xs rounded-xl h-9 px-3 shadow-md"
                >
                  Boost PK 🔥
                </Button>
              )}
            </div>

            {/* Loser Penalty Spin Wheel Section */}
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-white/10 text-center space-y-3">
              <div className="flex items-center justify-center gap-1.5 text-xs font-black text-rose-400 uppercase tracking-wider">
                <span>🎡 Loser Penalty Spin Wheel</span>
              </div>

              <div
                className={`mx-auto w-24 h-24 rounded-full border-4 border-amber-400 bg-gradient-to-tr from-rose-600 via-purple-600 to-amber-500 flex items-center justify-center text-4xl shadow-[0_0_30px_rgba(244,63,94,0.5)] ${
                  pkWheelSpinning ? 'animate-spin' : ''
                }`}
              >
                🎯
              </div>

              {(selectedPenalty || syncedPkBattle?.penaltyText) ? (
                <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/50 text-white font-black text-xs sm:text-sm animate-in zoom-in-95 duration-200">
                  {selectedPenalty || syncedPkBattle?.penaltyText}
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Spin the wheel to pick the losing host&apos;s live stream dare!
                </p>
              )}

              <Button
                onClick={handleSpinPenaltyWheel}
                disabled={pkWheelSpinning}
                className="w-full bg-gradient-to-r from-rose-600 via-purple-600 to-indigo-600 hover:opacity-95 text-white font-black text-xs rounded-xl h-10 shadow-lg"
              >
                {pkWheelSpinning ? 'Spinning Wheel... 🎡' : 'Spin Penalty Wheel Now 🎡'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* In-Live Quick Coin Recharge Modal (Popup Checkout — Keeps Viewer Live Without Reload!) */}
      <InLiveCoinRechargeModal
        isOpen={isInLiveRechargeOpen}
        onClose={() => setIsInLiveRechargeOpen(false)}
        userCoins={userCoins}
        requiredCoins={inLiveRechargeRequiredCoins}
        hostUid={hostUid}
      />

      {/* 🛡️ Trusted Moderator & Chat Safety Action Modal */}
      <ChatMessageModerationModal
        targetMessage={selectedModMessage}
        onClose={() => setSelectedModMessage(null)}
        isHost={isHost}
        hostUid={(hostUid || validUserId).replace(/^live_/, '')}
        isTargetMod={Boolean(selectedModMessage && moderatorsMap[selectedModMessage.senderId])}
        targetRestriction={
          selectedModMessage ? restrictedUsers[selectedModMessage.senderId] || null : null
        }
        onToggleMod={async () => {
          if (!selectedModMessage) return;
          await toggleModerator({
            userId: selectedModMessage.senderId,
            username: selectedModMessage.senderName,
            avatarUrl: selectedModMessage.senderAvatar,
          });
        }}
        onDeleteMessage={async () => {
          if (!selectedModMessage) return;
          await deleteChatMessage(selectedModMessage.id);
        }}
        onMute10Mins={async () => {
          if (!selectedModMessage) return;
          await muteUser10Mins({
            userId: selectedModMessage.senderId,
            username: selectedModMessage.senderName,
            avatarUrl: selectedModMessage.senderAvatar,
          });
        }}
        onBanFromStream={async () => {
          if (!selectedModMessage) return;
          await banUserFromStream({
            userId: selectedModMessage.senderId,
            username: selectedModMessage.senderName,
            avatarUrl: selectedModMessage.senderAvatar,
          });
        }}
        onUnrestrict={async () => {
          if (!selectedModMessage) return;
          await unrestrictUser(selectedModMessage.senderId, selectedModMessage.senderName);
        }}
      />

      {/* 🎛️ Studio Lighting, Visual Filters, Audio Mode & Chat Slow-Mode Controls (#3 & #4) */}
      {isHost && (
        <LiveStudioControlsModal
          isOpen={isStudioToolsOpen}
          onClose={() => setIsStudioToolsOpen(false)}
          ringLightLevel={ringLightLevel}
          onChangeRingLight={setRingLightLevel}
          mirrorCamera={mirrorFrontCamera}
          onToggleMirrorCamera={setMirrorFrontCamera}
          streamMode={streamMode}
          onChangeStreamMode={(mode) => {
            setStreamMode(mode);
            const nextCam = mode === 'video';
            setIsCameraEnabled(nextCam);
            localStreamRef.current?.getVideoTracks().forEach((t) => {
              t.enabled = nextCam;
            });
            void setDoc(
              doc(db, 'streams', roomId),
              { streamMode: mode, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
          }}
          activeFilter={activeFilter}
          onChangeFilter={setActiveFilter}
          slowModeSeconds={slowModeSeconds}
          onChangeSlowMode={(secs) => {
            setSlowModeSeconds(secs);
            void setDoc(
              doc(db, 'streams', roomId),
              { slowModeSeconds: secs, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
            toast({
              title: secs === 0 ? 'Slow Mode Turned Off' : `Slow Mode: ${secs}s`,
              description:
                secs === 0
                  ? 'Viewers can chat freely.'
                  : `Viewers wait ${secs} seconds between chat messages.`,
            });
          }}
          followersOnlyChat={followersOnlyChat}
          onToggleFollowersOnlyChat={(enabled) => {
            setFollowersOnlyChat(enabled);
            void setDoc(
              doc(db, 'streams', roomId),
              { followersOnlyChat: enabled, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
            toast({
              title: enabled ? 'Followers-Only Chat On' : 'Open Chat Restored',
              description: enabled
                ? 'Only your followers can send live messages.'
                : 'All signed-in viewers can chat.',
            });
          }}
        />
      )}

      {/* ✂️ Non-Blocking "Publish Highlight Clip" Quick Preview Modal */}
      <PublishClipModal
        clip={capturedClip}
        onClose={() => setCapturedClip(null)}
        sourceStreamId={roomId}
        streamTitle={streamTitle}
        hostId={(hostUid || validUserId).replace(/^live_/, '')}
        hostName={hostDisplayName}
        hostHandle={isHost ? userHandle : undefined}
        hostAvatar={hostDisplayAvatar}
        clippedByUid={validUserId}
        clippedByName={validUserName}
      />

    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(liveStageElement, document.body)
    : liveStageElement;
}
