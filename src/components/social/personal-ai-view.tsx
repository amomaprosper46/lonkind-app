'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import {
  AlertCircle,
  BrainCircuit,
  Check,
  CheckCheck,
  Download,
  ExternalLink,
  History,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  WifiOff,
  X,
} from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { format, isToday, isYesterday } from 'date-fns';
import { useAuthState } from 'react-firebase-hooks/auth';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { auth } from '@/lib/firebase';
import { cn } from '@/lib/utils';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import {
  loadNetworkSettingsSafe,
  NETWORK_SETTINGS_STORAGE_KEY,
} from '@/lib/network-settings';
import {
  AI_CONTEXT_WINDOW,
  clearLonkindAiHistory,
  createLonkiSessionId,
  deleteLonkiSession,
  fetchLonkindAiMessagesPage,
  fetchLonkiSessionMessagesPage,
  fetchLonkiSessions,
  LONKI_MAX_UPLOAD_BYTES,
  requestLonkindAiImage,
  requestLonkindAiReply,
  uploadLonkindAiPhoto,
  type LonkiChatSession,
  type LonkindAiMessage,
  type LonkindAiRateLimitInfo,
} from '@/lib/lonkind-ai-chats';
import {
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  loadVoiceModePreference,
  LONKIND_STOP_AI_SPEECH_EVENT,
  pauseLonkindAiSpeech,
  resumeLonkindAiSpeech,
  saveVoiceModePreference,
  speakLonkindAiText,
  stopLonkindAiSpeech,
  type SpeechRecognitionLike,
} from '@/lib/lonkind-ai-voice';

interface PersonalAiViewProps {
  currentUser?: {
    uid?: string;
    name?: string;
    handle?: string;
    avatarUrl?: string;
    role?: string;
    isAdmin?: boolean;
  } | null;
}

const QUICK_REPLY_CHIPS = [
  'How do I go live & start a PK Battle?',
  'Explain black holes simply',
  'Generate an image of a futuristic live studio',
  'How do payouts & coins work?',
];

/**
 * Detects natural-language requests asking Lonki to generate/draw an image
 * (e.g. "generate an image of...", "draw me a...", "create a photo of...").
 */
function extractNaturalImagePrompt(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(
    /^(?:please\s+)?(?:can you\s+)?(?:generate|create|draw|paint|make|design)\s+(?:me\s+)?(?:an?\s+)?(?:image|photo|picture|illustration|artwork|drawing|poster|wallpaper|logo)\s+(?:of|showing|with|about|for)\s+(.+)$/i
  );
  if (match && match[1]?.trim().length >= 3) {
    return match[1].trim();
  }
  return null;
}

function toDateSafe(ts: any): Date {
  if (!ts) return new Date();
  if (typeof ts.toDate === 'function') {
    const d = ts.toDate();
    if (d instanceof Date && !Number.isNaN(d.getTime())) return d;
  }
  if (ts instanceof Date && !Number.isNaN(ts.getTime())) return ts;
  if (typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  return new Date();
}

function formatMessageTime(ts: any): string {
  try {
    return format(toDateSafe(ts), 'h:mm a');
  } catch {
    return '';
  }
}

function getDateDividerKey(ts: any): string {
  const d = toDateSafe(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function getDateDividerLabel(ts: any): string {
  const d = toDateSafe(ts);
  if (isToday(d)) return 'Today';
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'MMM d, yyyy');
}

function formatRecordingTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export default function PersonalAiView({ currentUser }: PersonalAiViewProps) {
  const [fbUser] = useAuthState(auth);
  const activeUid = currentUser?.uid || fbUser?.uid || '';
  const isSuperAdmin = Boolean(
    currentUser?.role === 'super_admin' ||
      currentUser?.isAdmin === true ||
      currentUser?.handle?.toLowerCase() === 'mow'
  );

  // Persistent multi-session state (`lonki_sessions/{sessionId}/messages`)
  const [sessions, setSessions] = useState<LonkiChatSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [isLegacySession, setIsLegacySession] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  // Active session message state
  const [messages, setMessages] = useState<LonkindAiMessage[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const oldestDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  // Clear history confirmation state
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  // Composer & AI request state
  const [question, setQuestion] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [imageGenMode, setImageGenMode] = useState(false);
  const [attachedPhoto, setAttachedPhoto] = useState<{ file: File; previewUrl: string } | null>(null);
  const [loadedDataSaverImages, setLoadedDataSaverImages] = useState<Record<string, boolean>>({});
  const [rateLimit, setRateLimit] = useState<LonkindAiRateLimitInfo | null>(
    isSuperAdmin ? { limit: 20, remaining: -1, isUnlimited: true } : null
  );

  // Seamless Voice Chat state (STT + TTS)
  const [voiceRepliesEnabled, setVoiceRepliesEnabled] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceFallbackNotice, setVoiceFallbackNotice] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isSpeechPaused, setIsSpeechPaused] = useState(false);
  const [sttSupported, setSttSupported] = useState(true);
  const [ttsSupported, setTtsSupported] = useState(true);

  // Data Saver Mode (pauses heavy animations)
  const [dataSaverActive, setDataSaverActive] = useState(false);

  // Scroll & lifecycle refs
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const attachedPhotoUrlRef = useRef<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef<string>('');
  const liveTranscriptRef = useRef<string>('');
  const cancelledRecordingRef = useRef<boolean>(false);
  const micHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const micPointerDownAtRef = useRef<number>(0);
  const isHoldModeRef = useRef<boolean>(false);
  const voiceRepliesRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const shouldScrollBottomRef = useRef<boolean>(true);
  const pendingScrollHeightDiffRef = useRef<number | null>(null);

  useEffect(() => {
    voiceRepliesRef.current = voiceRepliesEnabled;
  }, [voiceRepliesEnabled]);

  useEffect(() => {
    if (isSuperAdmin) {
      setRateLimit({ limit: 20, remaining: -1, isUnlimited: true });
    }
  }, [isSuperAdmin]);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  // Browser capabilities, Data Saver Mode, and guaranteed zero-overlap speech cleanup
  useEffect(() => {
    mountedRef.current = true;
    setSttSupported(isSpeechRecognitionSupported());
    setTtsSupported(isSpeechSynthesisSupported());
    setVoiceRepliesEnabled(loadVoiceModePreference());

    const syncDataSaver = () => {
      const net = loadNetworkSettingsSafe();
      const browserSaveData = Boolean((navigator as any)?.connection?.saveData);
      setDataSaverActive(Boolean(net.dataSaverMode || browserSaveData));
    };
    syncDataSaver();

    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // Ignore
      }
    }

    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === NETWORK_SETTINGS_STORAGE_KEY) {
        syncDataSaver();
      }
    };
    const onStopSpeechEvent = () => {
      setSpeakingMessageId(null);
      setIsSpeechPaused(false);
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLonkindAiSpeech();
      }
    };
    const onPageHide = () => {
      stopLonkindAiSpeech();
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener(LONKIND_STOP_AI_SPEECH_EVENT, onStopSpeechEvent);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(LONKIND_STOP_AI_SPEECH_EVENT, onStopSpeechEvent);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);

      if (micHoldTimerRef.current) {
        clearTimeout(micHoldTimerRef.current);
      }

      // Immediately cancel any active TTS or voice recording when leaving the chat
      stopLonkindAiSpeech();
      if (attachedPhotoUrlRef.current) {
        URL.revokeObjectURL(attachedPhotoUrlRef.current);
        attachedPhotoUrlRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const refreshSessionsList = useCallback(async () => {
    if (!activeUid) return;
    try {
      const list = await fetchLonkiSessions(activeUid);
      if (mountedRef.current) {
        setSessions(list);
      }
    } catch (err) {
      console.error('[LonkindAI] Failed to refresh sessions:', err);
    }
  }, [activeUid]);

  // Load past sessions from `lonki_sessions` and open the latest session (or a clean new session)
  useEffect(() => {
    if (!activeUid) {
      setLoadingInitial(false);
      return;
    }

    let cancelled = false;
    setLoadingInitial(true);
    setLoadingSessions(true);
    shouldScrollBottomRef.current = true;

    fetchLonkiSessions(activeUid)
      .then(async (sessionList) => {
        if (cancelled || !mountedRef.current) return;
        setSessions(sessionList);

        if (sessionList.length > 0) {
          const latest = sessionList[0];
          setActiveSessionId(latest.id);
          setIsLegacySession(false);
          const page = await fetchLonkiSessionMessagesPage(latest.id);
          if (cancelled || !mountedRef.current) return;
          setMessages(page.messages);
          oldestDocRef.current = page.oldestDoc;
          setHasMoreOlder(page.hasMore);
        } else {
          // Graceful fallback: check if the user has pre-session legacy messages
          const legacyPage = await fetchLonkindAiMessagesPage(activeUid).catch(() => ({
            messages: [],
            oldestDoc: null,
            hasMore: false,
          }));
          if (cancelled || !mountedRef.current) return;
          const freshSessionId = createLonkiSessionId(activeUid);
          setActiveSessionId(freshSessionId);
          setIsLegacySession(legacyPage.messages.length > 0);
          setMessages(legacyPage.messages);
          oldestDocRef.current = legacyPage.oldestDoc;
          setHasMoreOlder(legacyPage.hasMore);
        }
      })
      .catch((err) => {
        console.error('[LonkindAI] Failed to load Lonki sessions:', err);
        if (!cancelled && mountedRef.current) {
          setActiveSessionId(createLonkiSessionId(activeUid));
          setMessages([]);
        }
      })
      .finally(() => {
        if (!cancelled && mountedRef.current) {
          setLoadingInitial(false);
          setLoadingSessions(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeUid]);

  // Preserve exact scroll position when prepending older messages, or auto-scroll to latest
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    if (pendingScrollHeightDiffRef.current !== null) {
      const prevHeight = pendingScrollHeightDiffRef.current;
      el.scrollTop = Math.max(0, el.scrollHeight - prevHeight);
      pendingScrollHeightDiffRef.current = null;
      return;
    }

    if (shouldScrollBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isSending, loadingInitial]);

  // Load older messages (`startAfter`) when scrolling near the top
  const handleLoadOlderMessages = useCallback(async () => {
    if (!activeUid || !oldestDocRef.current || loadingOlder || !hasMoreOlder) return;
    const el = scrollRef.current;
    const prevScrollHeight = el ? el.scrollHeight : 0;

    setLoadingOlder(true);
    shouldScrollBottomRef.current = false;

    try {
      const page =
        isLegacySession || !activeSessionId
          ? await fetchLonkindAiMessagesPage(activeUid, oldestDocRef.current)
          : await fetchLonkiSessionMessagesPage(activeSessionId, oldestDocRef.current);
      if (!mountedRef.current) return;

      oldestDocRef.current = page.oldestDoc;
      setHasMoreOlder(page.hasMore);

      if (page.messages.length > 0) {
        pendingScrollHeightDiffRef.current = prevScrollHeight;
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const uniqueOlder = page.messages.filter((m) => !existingIds.has(m.id));
          return [...uniqueOlder, ...prev];
        });
      }
    } catch (err) {
      console.error('[LonkindAI] Failed to load older messages:', err);
      toast({
        variant: 'destructive',
        title: 'Could not load earlier messages',
        description: 'Please check your connection and try scrolling up again.',
      });
    } finally {
      if (mountedRef.current) setLoadingOlder(false);
    }
  }, [activeSessionId, activeUid, hasMoreOlder, isLegacySession, loadingOlder]);

  const handleChatScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    shouldScrollBottomRef.current = nearBottom;

    if (el.scrollTop <= 72 && hasMoreOlder && !loadingOlder && !loadingInitial) {
      handleLoadOlderMessages();
    }
  };

  const handleStartNewChat = useCallback(() => {
    if (!activeUid || isSending) return;
    stopLonkindAiSpeech();
    setSpeakingMessageId(null);
    setIsSpeechPaused(false);
    const freshId = createLonkiSessionId(activeUid);
    setActiveSessionId(freshId);
    setIsLegacySession(false);
    setMessages([]);
    oldestDocRef.current = null;
    setHasMoreOlder(false);
    setImageGenMode(false);
    setHistoryDrawerOpen(false);
    textareaRef.current?.focus();
  }, [activeUid, isSending]);

  const handleSelectSession = useCallback(
    async (session: LonkiChatSession) => {
      if (!activeUid || isSending) return;
      stopLonkindAiSpeech();
      setSpeakingMessageId(null);
      setIsSpeechPaused(false);
      setHistoryDrawerOpen(false);

      if (session.id === activeSessionId && !isLegacySession) return;

      setActiveSessionId(session.id);
      setIsLegacySession(false);
      setLoadingInitial(true);
      shouldScrollBottomRef.current = true;
      oldestDocRef.current = null;
      setHasMoreOlder(false);

      try {
        const page = await fetchLonkiSessionMessagesPage(session.id);
        if (!mountedRef.current) return;
        setMessages(page.messages);
        oldestDocRef.current = page.oldestDoc;
        setHasMoreOlder(page.hasMore);
      } catch (err) {
        console.error('[LonkindAI] Failed to load session messages:', err);
        toast({
          variant: 'destructive',
          title: 'Could not open chat session',
          description: safeErrorMessage(err, 'Please try again in a moment.'),
        });
      } finally {
        if (mountedRef.current) setLoadingInitial(false);
      }
    },
    [activeSessionId, activeUid, isLegacySession, isSending]
  );

  const handleDeleteSession = useCallback(
    async (e: React.MouseEvent, sessionIdToDelete: string) => {
      e.stopPropagation();
      if (!activeUid || deletingSessionId) return;
      setDeletingSessionId(sessionIdToDelete);
      try {
        await deleteLonkiSession(sessionIdToDelete);
        if (!mountedRef.current) return;
        setSessions((prev) => prev.filter((s) => s.id !== sessionIdToDelete));
        if (sessionIdToDelete === activeSessionId) {
          const freshId = createLonkiSessionId(activeUid);
          setActiveSessionId(freshId);
          setIsLegacySession(false);
          setMessages([]);
          oldestDocRef.current = null;
          setHasMoreOlder(false);
        }
        toast({
          title: 'Chat session deleted',
          description: 'That conversation has been removed.',
        });
      } catch (err) {
        toast({
          variant: 'destructive',
          title: 'Could not delete chat',
          description: safeErrorMessage(err, 'Please try again in a moment.'),
        });
      } finally {
        if (mountedRef.current) setDeletingSessionId(null);
      }
    },
    [activeSessionId, activeUid, deletingSessionId]
  );

  const handleClearHistory = async () => {
    if (!activeUid || isClearing) return;
    setIsClearing(true);
    stopLonkindAiSpeech();
    try {
      await clearLonkindAiHistory(activeUid, isLegacySession ? undefined : activeSessionId);
      if (!mountedRef.current) return;
      if (!isLegacySession && activeSessionId) {
        setSessions((prev) => prev.filter((s) => s.id !== activeSessionId));
      }
      setActiveSessionId(createLonkiSessionId(activeUid));
      setIsLegacySession(false);
      setMessages([]);
      oldestDocRef.current = null;
      setHasMoreOlder(false);
      setClearDialogOpen(false);
      toast({
        title: 'Chat history cleared',
        description: 'Your Lonkind AI conversation is fresh and ready.',
      });
    } catch (err) {
      console.error('[LonkindAI] Failed to clear chat history:', err);
      toast({
        variant: 'destructive',
        title: 'Could not clear history',
        description: safeErrorMessage(err, 'Please try again in a moment.'),
      });
    } finally {
      if (mountedRef.current) setIsClearing(false);
    }
  };

  const handleToggleVoiceReplies = () => {
    if (!ttsSupported) {
      toast({
        variant: 'destructive',
        title: 'Voice replies unavailable',
        description: 'Your browser does not support Web Speech voice playback.',
      });
      return;
    }
    const next = !voiceRepliesEnabled;
    setVoiceRepliesEnabled(next);
    saveVoiceModePreference(next);
    if (!next) {
      stopLonkindAiSpeech();
      setSpeakingMessageId(null);
      setIsSpeechPaused(false);
    } else {
      toast({
        title: 'Voice Replies: On',
        description: 'Lonkind AI will automatically speak replies aloud.',
      });
    }
  };

  const handlePlayPauseMessage = useCallback(
    (msgId: string, content: string) => {
      if (!ttsSupported) {
        toast({
          variant: 'destructive',
          title: 'Voice output unavailable',
          description: 'Speech playback is not supported in this browser.',
        });
        return;
      }

      if (speakingMessageId === msgId) {
        if (isSpeechPaused) {
          const resumed = resumeLonkindAiSpeech();
          if (resumed) {
            setIsSpeechPaused(false);
            return;
          }
          // Fallback for browsers where resume isn't supported: replay cleanly
        } else {
          const paused = pauseLonkindAiSpeech();
          if (paused) {
            setIsSpeechPaused(true);
            return;
          }
          // Fallback for mobile WebViews that do not support pause: stop playback
          stopLonkindAiSpeech();
          setSpeakingMessageId(null);
          setIsSpeechPaused(false);
          return;
        }
      }

      setIsSpeechPaused(false);
      speakLonkindAiText(content, {
        onStart: () => {
          if (mountedRef.current) {
            setSpeakingMessageId(msgId);
            setIsSpeechPaused(false);
          }
        },
        onEnd: () => {
          if (mountedRef.current) {
            setSpeakingMessageId((curr) => (curr === msgId ? null : curr));
            setIsSpeechPaused(false);
          }
        },
        onError: (reason) => {
          if (mountedRef.current) {
            setSpeakingMessageId(null);
            setIsSpeechPaused(false);
            toast({ variant: 'destructive', title: 'Audio Notice', description: reason });
          }
        },
      });
    },
    [isSpeechPaused, speakingMessageId, ttsSupported]
  );

  const handleRemoveAttachedPhoto = useCallback(() => {
    setAttachedPhoto((prev) => {
      if (prev?.previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      attachedPhotoUrlRef.current = null;
      return null;
    });
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  }, []);

  const handlePhotoSelected = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      toast({
        variant: 'destructive',
        title: 'Unsupported file',
        description: 'Please choose an image file (JPG, PNG, WebP, or GIF).',
      });
      e.target.value = '';
      return;
    }
    if (file.size >= LONKI_MAX_UPLOAD_BYTES) {
      toast({
        variant: 'destructive',
        title: 'Photo too large',
        description: 'Please choose an image smaller than 5 MB.',
      });
      e.target.value = '';
      return;
    }

    if (attachedPhotoUrlRef.current) {
      URL.revokeObjectURL(attachedPhotoUrlRef.current);
    }
    const previewUrl = URL.createObjectURL(file);
    attachedPhotoUrlRef.current = previewUrl;
    setImageGenMode(false);
    setAttachedPhoto({ file, previewUrl });
    e.target.value = '';
    textareaRef.current?.focus();
  }, []);

  const handleToggleImageGenMode = useCallback(() => {
    setImageGenMode((prev) => {
      const next = !prev;
      if (next) {
        handleRemoveAttachedPhoto();
      }
      return next;
    });
    textareaRef.current?.focus();
  }, [handleRemoveAttachedPhoto]);

  const handleDownloadGeneratedImage = useCallback(async (url: string, msgId: string) => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png';
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `lonki-ai-${msgId.slice(-6)}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }, []);

  const upsertLocalSessionPreview = useCallback(
    (sessionId: string, titleCandidate: string, lastPreview: string) => {
      const now = new Date();
      const trimmedTitle =
        titleCandidate.replace(/\s+/g, ' ').trim().slice(0, 54) || 'Lonki Conversation';
      const trimmedPreview = lastPreview.replace(/\s+/g, ' ').trim().slice(0, 90);
      setSessions((prev) => {
        const existing = prev.find((s) => s.id === sessionId);
        const updatedSession: LonkiChatSession = existing
          ? {
              ...existing,
              lastMessagePreview: trimmedPreview,
              messageCount: (existing.messageCount || 0) + 2,
              updatedAt: now,
            }
          : {
              id: sessionId,
              userId: activeUid,
              title: trimmedTitle,
              lastMessagePreview: trimmedPreview,
              messageCount: 2,
              createdAt: now,
              updatedAt: now,
            };
        return [updatedSession, ...prev.filter((s) => s.id !== sessionId)];
      });
    },
    [activeUid]
  );

  const sendPrompt = useCallback(
    async (rawText: string, options?: { forceChatMode?: boolean }) => {
      const text = rawText.trim();
      const pendingPhoto = options?.forceChatMode ? null : attachedPhoto;
      const naturalImagePrompt =
        !options?.forceChatMode && !pendingPhoto ? extractNaturalImagePrompt(text) : null;
      const shouldGenerateImage =
        !options?.forceChatMode && !pendingPhoto && (imageGenMode || Boolean(naturalImagePrompt));
      const effectiveImagePrompt = naturalImagePrompt || text;

      if (isSending) return;
      if (shouldGenerateImage && !effectiveImagePrompt) {
        toast({
          title: 'Describe your image',
          description: 'Type what you want Lonki to create, then press send.',
        });
        return;
      }
      if (!text && !pendingPhoto) return;

      if (!activeUid) {
        toast({
          variant: 'destructive',
          title: 'Sign in required',
          description: 'Please sign in to chat with Lonkind AI.',
        });
        return;
      }

      const targetSessionId = activeSessionId || createLonkiSessionId(activeUid);
      if (targetSessionId !== activeSessionId) {
        setActiveSessionId(targetSessionId);
      }
      if (isLegacySession) {
        setIsLegacySession(false);
      }

      stopLonkindAiSpeech();
      shouldScrollBottomRef.current = true;

      const priorMessages = messages;
      const optimisticId = `temp-user-${Date.now()}`;
      const displayUserText = shouldGenerateImage
        ? naturalImagePrompt
          ? text
          : `Create image: ${text}`
        : text || 'Analyze this photo';

      const optimisticMsg: LonkindAiMessage = {
        id: optimisticId,
        role: 'user',
        content: displayUserText,
        imageUrl: pendingPhoto?.previewUrl || null,
        createdAt: new Date(),
        pending: true,
      };

      setMessages((prev) => [...prev, optimisticMsg]);
      if (pendingPhoto?.previewUrl) {
        setLoadedDataSaverImages((prev) => ({ ...prev, [optimisticId]: true }));
      }
      setQuestion('');
      setInterimTranscript('');
      setIsSending(true);
      if (shouldGenerateImage) {
        setIsGeneratingImage(true);
        setImageGenMode(false);
      }
      if (pendingPhoto) {
        // Clear composer chip right away while keeping previewUrl alive until upload completes
        setAttachedPhoto(null);
      }
      if (textareaRef.current) {
        textareaRef.current.style.height = '42px';
      }

      try {
        if (shouldGenerateImage) {
          // Backend `lonkindAiGenerateImage` generates via Imagen + saves both turns to `lonki_sessions/{sessionId}/messages`
          const generated = await requestLonkindAiImage(effectiveImagePrompt, targetSessionId);
          const aiMsgId = `ai-img-${Date.now()}`;

          if (mountedRef.current) {
            shouldScrollBottomRef.current = true;
            setLoadedDataSaverImages((prev) => ({ ...prev, [aiMsgId]: true }));
            setMessages((prev) => [
              ...prev.map((m) => (m.id === optimisticId ? { ...m, pending: false } : m)),
              {
                id: aiMsgId,
                role: 'model',
                content: generated.caption,
                imageUrl: generated.imageUrl,
                isGeneratedImage: true,
                createdAt: new Date(),
              },
            ]);
            upsertLocalSessionPreview(
              targetSessionId,
              `Image: ${effectiveImagePrompt}`,
              generated.caption
            );
            refreshSessionsList();
          }
          return;
        }

        // Standard chat OR Multimodal Photo Vision analysis
        let uploadedImageUrl: string | null = null;
        let uploadedContentType: string | null = null;

        if (pendingPhoto) {
          setIsUploadingPhoto(true);
          try {
            const uploaded = await uploadLonkindAiPhoto(activeUid, pendingPhoto.file);
            uploadedImageUrl = uploaded.imageUrl;
            uploadedContentType = uploaded.contentType;
          } finally {
            if (mountedRef.current) setIsUploadingPhoto(false);
            URL.revokeObjectURL(pendingPhoto.previewUrl);
            if (attachedPhotoUrlRef.current === pendingPhoto.previewUrl) {
              attachedPhotoUrlRef.current = null;
            }
          }
        }

        if (mountedRef.current && uploadedImageUrl) {
          setMessages((prev) =>
            prev.map((m) => (m.id === optimisticId ? { ...m, imageUrl: uploadedImageUrl } : m))
          );
        }

        // Backend `lonkindAiChat` (`lonkiChatWithMemoryFlow`) reads last 12 turns from
        // `lonki_sessions/{sessionId}/messages`, generates reply, and saves both turns atomically
        const reply = await requestLonkindAiReply({
          question: text || 'Please examine this photo and describe what you see in a helpful way.',
          sessionId: targetSessionId,
          history: priorMessages.slice(-AI_CONTEXT_WINDOW).map((m) => ({
            role: m.role,
            content: m.content,
          })),
          imageUrl: uploadedImageUrl,
          imageContentType: uploadedContentType,
        });

        if (reply.rateLimit && mountedRef.current) {
          setRateLimit(reply.rateLimit);
        }

        const aiMsgId = `ai-${Date.now()}`;
        if (mountedRef.current) {
          shouldScrollBottomRef.current = true;
          setMessages((prev) => [
            ...prev.map((m) =>
              m.id === optimisticId
                ? { ...m, imageUrl: uploadedImageUrl || m.imageUrl, pending: false }
                : m
            ),
            {
              id: aiMsgId,
              role: 'model',
              content: reply.answer,
              createdAt: new Date(),
            },
          ]);
          upsertLocalSessionPreview(targetSessionId, displayUserText, reply.answer);
          refreshSessionsList();

          // Auto-speak reply if Voice Replies toggle is On
          if (voiceRepliesRef.current && isSpeechSynthesisSupported()) {
            speakLonkindAiText(reply.answer, {
              onStart: () => {
                if (mountedRef.current) {
                  setSpeakingMessageId(aiMsgId);
                  setIsSpeechPaused(false);
                }
              },
              onEnd: () => {
                if (mountedRef.current) {
                  setSpeakingMessageId((curr) => (curr === aiMsgId ? null : curr));
                  setIsSpeechPaused(false);
                }
              },
              onError: () => {
                if (mountedRef.current) {
                  setSpeakingMessageId(null);
                  setIsSpeechPaused(false);
                }
              },
            });
          }
        }
      } catch (error: any) {
        console.error('[LonkindAI] Request failed:', error);
        if (mountedRef.current) {
          setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
          toast({
            variant: 'destructive',
            title: 'Lonkind AI Notice',
            description: safeErrorMessage(error, 'Could not reach Lonki right now. Please try again.'),
          });
        }
      } finally {
        if (mountedRef.current) {
          setIsSending(false);
          setIsUploadingPhoto(false);
          setIsGeneratingImage(false);
        }
      }
    },
    [
      activeSessionId,
      activeUid,
      attachedPhoto,
      imageGenMode,
      isLegacySession,
      isSending,
      messages,
      refreshSessionsList,
      upsertLocalSessionPreview,
    ]
  );

  const sendPromptRef = useRef(sendPrompt);
  useEffect(() => {
    sendPromptRef.current = sendPrompt;
  }, [sendPrompt]);

  // Start Web Speech Recognition (WhatsApp walkie-talkie & hands-free voice)
  const startVoiceRecording = useCallback(() => {
    if (isRecording || isSending) return;

    // Stop AI voice playback immediately so recording never picks up TTS audio
    stopLonkindAiSpeech();
    setSpeakingMessageId(null);
    setIsSpeechPaused(false);
    setVoiceFallbackNotice(null);

    const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionCtor) {
      const msg =
        'Voice recording is not supported in this browser. Try Chrome, Edge, or Safari, or type your message below.';
      setVoiceFallbackNotice(msg);
      toast({ variant: 'destructive', title: 'Voice input unavailable', description: msg });
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang =
        typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';
      recognition.maxAlternatives = 1;

      finalTranscriptRef.current = '';
      liveTranscriptRef.current = '';
      cancelledRecordingRef.current = false;

      recognition.onstart = () => {
        if (!mountedRef.current) return;
        setIsRecording(true);
        setInterimTranscript('');
      };

      recognition.onresult = (event) => {
        if (!mountedRef.current) return;
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const phrase = res?.[0]?.transcript || '';
          if (res.isFinal) {
            finalText += `${phrase} `;
          } else {
            interimText += phrase;
          }
        }
        finalTranscriptRef.current = finalText.trim();
        const combined = [finalText.trim(), interimText.trim()].filter(Boolean).join(' ');
        liveTranscriptRef.current = combined;
        setInterimTranscript(combined);
      };

      recognition.onerror = (event) => {
        if (!mountedRef.current) return;
        setIsRecording(false);
        setInterimTranscript('');
        recognitionRef.current = null;

        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          const msg =
            'Microphone access was denied. Allow microphone permission in your browser settings to talk with Lonkind AI, or type your message.';
          setVoiceFallbackNotice(msg);
          toast({ variant: 'destructive', title: 'Microphone Permission Needed', description: msg });
        } else if (event.error === 'audio-capture') {
          const msg = 'No microphone detected on this device. You can still type to Lonkind AI.';
          setVoiceFallbackNotice(msg);
          toast({ variant: 'destructive', title: 'Microphone Not Found', description: msg });
        } else if (event.error === 'no-speech') {
          toast({
            title: 'No speech detected',
            description: 'Tap or hold the microphone button and speak clearly.',
          });
        } else if (event.error !== 'aborted') {
          setVoiceFallbackNotice('Voice recording stopped unexpectedly. Please try again or type below.');
        }
      };

      recognition.onend = () => {
        if (!mountedRef.current) return;
        setIsRecording(false);
        setInterimTranscript('');
        recognitionRef.current = null;

        if (cancelledRecordingRef.current) {
          cancelledRecordingRef.current = false;
          finalTranscriptRef.current = '';
          liveTranscriptRef.current = '';
          return;
        }

        const spokenText = (finalTranscriptRef.current || liveTranscriptRef.current).trim();
        finalTranscriptRef.current = '';
        liveTranscriptRef.current = '';

        if (spokenText) {
          // Send hands-free right away (WhatsApp voice-to-message feel)
          sendPromptRef.current(spokenText);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsRecording(false);
      const msg = 'Could not start voice recording. Please check microphone permissions or type below.';
      setVoiceFallbackNotice(msg);
      toast({ variant: 'destructive', title: 'Voice Recording Error', description: msg });
    }
  }, [isRecording, isSending]);

  const finishAndSendVoiceRecording = useCallback(() => {
    cancelledRecordingRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        setIsRecording(false);
      }
    } else {
      setIsRecording(false);
    }
  }, []);

  const cancelVoiceRecording = useCallback(() => {
    cancelledRecordingRef.current = true;
    finalTranscriptRef.current = '';
    liveTranscriptRef.current = '';
    setInterimTranscript('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    setIsRecording(false);
  }, []);

  // Supports both Hold (Walkie-Talkie) and Tap on the bottom mic button.
  // Uses a window pointerup listener so releasing after holding still triggers send
  // even after the Mic button swaps into the Recording Waveform Bar.
  const handleMicPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isSending || isRecording) return;
    e.preventDefault();
    micPointerDownAtRef.current = Date.now();
    isHoldModeRef.current = false;
    startVoiceRecording();

    if (micHoldTimerRef.current) clearTimeout(micHoldTimerRef.current);
    micHoldTimerRef.current = setTimeout(() => {
      isHoldModeRef.current = true;
    }, 350);

    const onGlobalPointerRelease = () => {
      window.removeEventListener('pointerup', onGlobalPointerRelease);
      window.removeEventListener('pointercancel', onGlobalPointerRelease);
      if (micHoldTimerRef.current) {
        clearTimeout(micHoldTimerRef.current);
        micHoldTimerRef.current = null;
      }
      const heldMs = Date.now() - micPointerDownAtRef.current;
      // Walkie-Talkie mode: user held >= 350ms -> releasing sends immediately
      if ((isHoldModeRef.current || heldMs >= 350) && recognitionRef.current) {
        isHoldModeRef.current = false;
        finishAndSendVoiceRecording();
      }
    };

    window.addEventListener('pointerup', onGlobalPointerRelease, { once: true });
    window.addEventListener('pointercancel', onGlobalPointerRelease, { once: true });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPrompt(question);
    }
  };

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setQuestion(e.target.value);
    e.target.style.height = '42px';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 132)}px`;
  };

  const hasTypedText = question.trim().length > 0;
  const canSend = hasTypedText || Boolean(attachedPhoto);

  return (
    <Card className="relative flex flex-col h-[calc(100vh-132px)] md:h-[calc(100vh-115px)] lg:h-[740px] border-none shadow-none md:border-solid md:shadow-xl overflow-hidden bg-background md:bg-card rounded-none md:rounded-2xl">
      {/* Slide-Over Past Chat Sessions History Drawer */}
      <AnimatePresence>
        {historyDrawerOpen && (
          <>
            <motion.div
              initial={dataSaverActive ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={dataSaverActive ? undefined : { opacity: 0 }}
              transition={{ duration: dataSaverActive ? 0 : 0.16 }}
              onClick={() => setHistoryDrawerOpen(false)}
              className="absolute inset-0 z-30 bg-black/45 backdrop-blur-[1px]"
              aria-hidden="true"
            />
            <motion.aside
              initial={dataSaverActive ? false : { x: '-100%' }}
              animate={{ x: 0 }}
              exit={dataSaverActive ? undefined : { x: '-100%' }}
              transition={{ duration: dataSaverActive ? 0 : 0.2, ease: 'easeOut' }}
              className="absolute inset-y-0 left-0 z-40 w-[84%] max-w-[300px] bg-background dark:bg-zinc-950 border-r border-border/70 shadow-2xl flex flex-col"
              aria-label="Lonki chat sessions"
            >
              <div className="px-3.5 py-3 border-b border-border/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <History className="h-4 w-4 text-indigo-500 shrink-0" />
                  <h3 className="text-sm font-bold text-foreground truncate">Chat History</h3>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setHistoryDrawerOpen(false)}
                  className="h-7 w-7 rounded-full text-muted-foreground hover:text-foreground"
                  aria-label="Close chat history"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="p-2.5 border-b border-border/50">
                <Button
                  type="button"
                  onClick={handleStartNewChat}
                  disabled={isSending}
                  className="w-full h-9 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold gap-1.5 shadow-sm"
                >
                  <Plus className="h-4 w-4" />
                  <span>New Chat</span>
                </Button>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {loadingSessions ? (
                  <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
                    <Loader2 className={cn('h-3.5 w-3.5', !dataSaverActive && 'animate-spin')} />
                    <span>Loading chats...</span>
                  </div>
                ) : sessions.length === 0 ? (
                  <div className="px-3 py-8 text-center">
                    <MessageSquare className="h-7 w-7 text-muted-foreground/50 mx-auto mb-2" />
                    <p className="text-xs font-medium text-foreground">No saved sessions yet</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Start chatting with Lonki and your conversations will appear here.
                    </p>
                  </div>
                ) : (
                  sessions.map((session) => {
                    const isActive = session.id === activeSessionId && !isLegacySession;
                    return (
                      <div
                        key={session.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectSession(session)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectSession(session);
                          }
                        }}
                        className={cn(
                          'group flex items-start justify-between gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer',
                          isActive
                            ? 'bg-indigo-600/12 border-indigo-500/40 text-foreground'
                            : 'bg-transparent border-transparent hover:bg-secondary/70 text-foreground'
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{session.title}</p>
                          {session.lastMessagePreview && (
                            <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                              {session.lastMessagePreview}
                            </p>
                          )}
                          {session.updatedAt && (
                            <p className="text-[10px] text-muted-foreground/80 mt-0.5">
                              {getDateDividerLabel(session.updatedAt)} •{' '}
                              {formatMessageTime(session.updatedAt)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteSession(e, session.id)}
                          disabled={deletingSessionId === session.id}
                          title="Delete this chat session"
                          aria-label="Delete chat session"
                          className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 shrink-0 transition-opacity"
                        >
                          {deletingSessionId === session.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Clean WhatsApp-Style Top Header */}
      <header className="border-b border-border/60 bg-background/95 backdrop-blur-xl shrink-0 z-10 px-2.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setHistoryDrawerOpen(true)}
            title="Past Lonki chat sessions"
            aria-label="Open chat history"
            className="relative h-8 w-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/80 shrink-0"
          >
            <History className="h-4 w-4" />
            {sessions.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-indigo-600 text-white text-[9px] font-bold flex items-center justify-center">
                {sessions.length > 9 ? '9+' : sessions.length}
              </span>
            )}
          </Button>

          <div className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
            <BrainCircuit className={cn('h-5 w-5 text-white', !dataSaverActive && 'animate-pulse')} />
            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-background" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm sm:text-base font-bold text-foreground truncate">
                Lonkind AI
              </h2>
              {dataSaverActive && (
                <Badge
                  variant="secondary"
                  className="text-[10px] h-4 px-1.5 gap-1 font-semibold hidden sm:inline-flex"
                >
                  <WifiOff className="h-2.5 w-2.5" />
                  Data Saver
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground font-medium truncate">
              {isGeneratingImage
                ? 'creating your image...'
                : isUploadingPhoto
                ? 'uploading photo...'
                : isSending
                ? 'typing...'
                : isRecording
                ? 'listening to your voice...'
                : rateLimit?.isUnlimited
                ? 'Online • Vision, Search & Image Studio'
                : rateLimit
                ? `Online • ${rateLimit.remaining}/${rateLimit.limit} msgs left this hr`
                : 'Online • Vision, Search & Creator Coach'}
            </p>
          </div>
        </div>

        {/* Right Controls: + New Chat, Voice Replies On/Off Toggle, and Top-Right ••• Menu */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleStartNewChat}
            disabled={isSending}
            title="Start a fresh Lonki chat session"
            className="h-8 px-2 sm:px-2.5 rounded-full text-[11px] sm:text-xs font-semibold gap-1 border-border/70 text-foreground hover:bg-indigo-600/10 hover:text-indigo-500 hover:border-indigo-500/40"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">New Chat</span>
          </Button>

          <Button
            variant={voiceRepliesEnabled ? 'default' : 'outline'}
            size="sm"
            onClick={handleToggleVoiceReplies}
            title={
              voiceRepliesEnabled
                ? 'Voice Replies: On — Lonkind AI speaks replies automatically'
                : 'Voice Replies: Off — tap to auto-speak AI replies'
            }
            className={cn(
              'h-8 px-2 sm:px-2.5 rounded-full text-[11px] sm:text-xs font-semibold gap-1.5 transition-colors',
              voiceRepliesEnabled
                ? 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-500'
                : 'border-border/70 text-muted-foreground hover:text-foreground'
            )}
          >
            {voiceRepliesEnabled ? (
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden md:inline">Voice: {voiceRepliesEnabled ? 'On' : 'Off'}</span>
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
                aria-label="Lonkind AI menu"
              >
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-xl p-1">
              <DropdownMenuItem
                onClick={handleStartNewChat}
                disabled={isSending}
                className="gap-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-indigo-500" />
                Start New Chat
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setHistoryDrawerOpen(true)}
                className="gap-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                <History className="h-3.5 w-3.5 text-muted-foreground" />
                Chat History ({sessions.length})
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setClearDialogOpen(true)}
                disabled={messages.length === 0 || isClearing}
                className="gap-2 text-xs font-medium text-rose-500 focus:text-rose-500 focus:bg-rose-500/10 rounded-lg cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Current Chat
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Single Continuous WhatsApp-Style Chat Stream */}
      <div
        ref={scrollRef}
        onScroll={handleChatScroll}
        className="flex-1 overflow-y-auto px-3 sm:px-4 py-4 space-y-2.5 bg-slate-100/80 dark:bg-[#0b0d12]"
      >
        {/* Scroll-Up Older Messages Indicator */}
        {loadingOlder && (
          <div className="flex justify-center py-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-background/90 border border-border/60 text-[11px] font-medium text-muted-foreground shadow-sm">
              <Loader2 className={cn('h-3 w-3 text-indigo-500', !dataSaverActive && 'animate-spin')} />
              Loading earlier messages...
            </span>
          </div>
        )}

        {!loadingOlder && hasMoreOlder && !loadingInitial && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={handleLoadOlderMessages}
              className="px-3 py-1 rounded-full bg-background/80 hover:bg-background border border-border/60 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors shadow-sm"
            >
              Load earlier messages
            </button>
          </div>
        )}

        {/* Smooth Skeleton Bubbles on Initial Load */}
        {loadingInitial ? (
          <div className="space-y-4 py-2" aria-label="Loading conversation">
            <div className="flex justify-center">
              <div
                className={cn(
                  'h-5 w-20 rounded-full bg-muted/80',
                  !dataSaverActive && 'animate-pulse'
                )}
              />
            </div>
            {[
              { align: 'left', width: 'w-[72%]', height: 'h-16' },
              { align: 'right', width: 'w-[58%]', height: 'h-12' },
              { align: 'left', width: 'w-[78%]', height: 'h-20' },
              { align: 'right', width: 'w-[48%]', height: 'h-11' },
              { align: 'left', width: 'w-[65%]', height: 'h-14' },
            ].map((skel, idx) => (
              <div
                key={idx}
                className={cn('flex w-full', skel.align === 'right' ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={cn(
                    'rounded-2xl',
                    skel.width,
                    skel.height,
                    skel.align === 'right'
                      ? 'bg-indigo-500/20 rounded-br-sm'
                      : 'bg-muted/80 rounded-bl-sm',
                    !dataSaverActive && 'animate-pulse'
                  )}
                />
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          /* Clean Welcome State when conversation is brand new or cleared */
          <div className="flex flex-col items-center justify-center min-h-full text-center px-3 py-6 max-w-sm mx-auto">
            <div className="h-16 w-16 rounded-full bg-gradient-to-tr from-indigo-500/20 to-pink-500/20 flex items-center justify-center mb-4 border border-indigo-500/20 shadow-lg">
              <Sparkles className="h-8 w-8 text-indigo-400" />
            </div>
            <h3 className="text-lg font-bold mb-1">Say hi to Lonki</h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Your personal Lonkind creator coach &amp; AI assistant. Ask about space, science,
              everyday life, or Lonkind — upload a photo for Vision analysis, tap the wand to
              create custom images, or hold the mic to talk hands-free.
            </p>
          </div>
        ) : (
          <div className="space-y-2 pb-1">
            <AnimatePresence initial={false}>
              {messages.map((msg, index) => {
                const isModel = msg.role === 'model';
                const prevMsg = index > 0 ? messages[index - 1] : null;
                const currentDayKey = getDateDividerKey(msg.createdAt);
                const prevDayKey = prevMsg ? getDateDividerKey(prevMsg.createdAt) : null;
                const showDateDivider = currentDayKey !== prevDayKey;
                const isThisSpeaking = speakingMessageId === msg.id;

                return (
                  <React.Fragment key={msg.id}>
                    {showDateDivider && (
                      <div className="flex justify-center py-2">
                        <span className="px-3 py-0.5 rounded-full bg-background/90 dark:bg-zinc-900/90 border border-border/60 text-[11px] font-semibold text-muted-foreground shadow-sm">
                          {getDateDividerLabel(msg.createdAt)}
                        </span>
                      </div>
                    )}

                    <motion.div
                      initial={dataSaverActive ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: dataSaverActive ? 0 : 0.16 }}
                      className={cn('flex w-full', isModel ? 'justify-start' : 'justify-end')}
                    >
                      <div
                        className={cn(
                          'relative max-w-[85%] sm:max-w-[78%] rounded-2xl px-3.5 py-2 shadow-sm',
                          isModel
                            ? cn(
                                'bg-background dark:bg-zinc-900 border text-foreground rounded-bl-sm',
                                isThisSpeaking
                                  ? 'border-indigo-500/70 ring-1 ring-indigo-500/25'
                                  : 'border-border/60'
                              )
                            : 'bg-indigo-600 text-white rounded-br-sm'
                        )}
                      >
                        {/* Subtle "Lonkind AI" badge on left AI replies */}
                        {isModel && (
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-indigo-500 dark:text-indigo-400">
                              <Sparkles className="h-2.5 w-2.5" />
                              {msg.isGeneratedImage ? 'Lonkind AI • Image Studio' : 'Lonkind AI'}
                            </span>
                          </div>
                        )}

                        {/* Inline Uploaded Photo or AI-Generated Artwork (Data Saver Aware) */}
                        {msg.imageUrl && (
                          <div className="mb-2">
                            {dataSaverActive && !loadedDataSaverImages[msg.id] ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setLoadedDataSaverImages((prev) => ({
                                    ...prev,
                                    [msg.id]: true,
                                  }))
                                }
                                className={cn(
                                  'w-full flex items-center justify-center gap-2 px-3 py-4 rounded-xl border text-xs font-medium transition-colors',
                                  isModel
                                    ? 'bg-secondary/50 border-border/70 text-foreground hover:bg-secondary'
                                    : 'bg-indigo-700/60 border-indigo-400/40 text-white hover:bg-indigo-700/80'
                                )}
                              >
                                <ImageIcon className="h-4 w-4 shrink-0" />
                                <span>
                                  Tap to view {msg.isGeneratedImage ? 'AI image' : 'photo'} (Data Saver)
                                </span>
                              </button>
                            ) : (
                              <div className="relative group overflow-hidden rounded-xl border border-black/10 dark:border-white/10 bg-black/5">
                                <a
                                  href={msg.imageUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block"
                                  title="Open full image in new tab"
                                >
                                  <img
                                    src={msg.imageUrl}
                                    alt={msg.isGeneratedImage ? 'Lonki AI generated image' : 'Uploaded photo'}
                                    loading="lazy"
                                    className="w-full max-h-72 object-cover rounded-xl transition-transform duration-200 group-hover:scale-[1.01]"
                                  />
                                </a>
                                {msg.isGeneratedImage && (
                                  <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDownloadGeneratedImage(msg.imageUrl!, msg.id)
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-600/90 hover:bg-indigo-700 text-white text-[11px] font-semibold backdrop-blur-sm shadow-sm transition-colors"
                                      title="Download generated image"
                                    >
                                      <Download className="h-3 w-3" />
                                      <span>Download</span>
                                    </button>
                                    <a
                                      href={msg.imageUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 hover:bg-black/85 text-white text-[11px] font-semibold backdrop-blur-sm transition-colors"
                                      title="Open full size"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <p className="whitespace-pre-wrap text-sm sm:text-[15px] leading-relaxed break-words">
                          {msg.content}
                        </p>

                        {/* Footer row: Timestamp + Checkmarks (User) OR Play/Pause Voice + Timestamp (AI) */}
                        <div
                          className={cn(
                            'mt-1.5 flex items-center gap-2',
                            isModel ? 'justify-between pt-1 border-t border-border/40' : 'justify-end'
                          )}
                        >
                          {isModel && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handlePlayPauseMessage(msg.id, msg.content)}
                                className={cn(
                                  'inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors',
                                  isThisSpeaking
                                    ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-300'
                                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/70'
                                )}
                                aria-label={
                                  isThisSpeaking && !isSpeechPaused
                                    ? 'Pause voice reply'
                                    : 'Play voice reply'
                                }
                              >
                                {isThisSpeaking && !isSpeechPaused ? (
                                  <>
                                    <Pause className="h-3 w-3 fill-current" />
                                    <span>Pause</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="h-3 w-3 fill-current" />
                                    <span>{isThisSpeaking && isSpeechPaused ? 'Resume' : 'Listen'}</span>
                                  </>
                                )}
                              </button>

                              {isThisSpeaking && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    stopLonkindAiSpeech();
                                    setSpeakingMessageId(null);
                                    setIsSpeechPaused(false);
                                  }}
                                  className="inline-flex items-center justify-center h-5 w-5 rounded-full text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                                  title="Stop audio"
                                  aria-label="Stop audio"
                                >
                                  <Square className="h-2.5 w-2.5 fill-current" />
                                </button>
                              )}
                            </div>
                          )}

                          <div
                            className={cn(
                              'inline-flex items-center gap-1 text-[10px] leading-none shrink-0',
                              isModel ? 'text-muted-foreground' : 'text-indigo-100/85'
                            )}
                          >
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            {!isModel &&
                              (msg.pending ? (
                                <Check className="h-3 w-3 text-indigo-200/80" />
                              ) : (
                                <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
                              ))}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  </React.Fragment>
                );
              })}
            </AnimatePresence>

            {/* WhatsApp-Style Typing / Generating Bubble */}
            {isSending && (
              <div className="flex w-full justify-start pt-1">
                <div className="bg-background dark:bg-zinc-900 border border-border/60 rounded-2xl rounded-bl-sm px-3.5 py-2.5 shadow-sm flex items-center gap-2">
                  <span className="text-[10px] font-bold text-indigo-500 dark:text-indigo-400">
                    Lonkind AI
                  </span>
                  {isGeneratingImage ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Wand2 className={cn('h-3.5 w-3.5 text-indigo-500', !dataSaverActive && 'animate-pulse')} />
                      Creating your image...
                    </span>
                  ) : isUploadingPhoto ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Loader2 className={cn('h-3.5 w-3.5 text-indigo-500', !dataSaverActive && 'animate-spin')} />
                      Uploading photo...
                    </span>
                  ) : dataSaverActive ? (
                    <span className="text-xs text-muted-foreground">typing...</span>
                  ) : (
                    <div className="flex items-center gap-1">
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce"
                        style={{ animationDelay: '0ms' }}
                      />
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce"
                        style={{ animationDelay: '140ms' }}
                      />
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-pink-500 animate-bounce"
                        style={{ animationDelay: '280ms' }}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom WhatsApp-Style Message, Vision Photo, Image Studio & Walkie-Talkie Voice Bar */}
      <div className="p-2.5 sm:p-3 bg-background/95 backdrop-blur-xl border-t border-border/60 shrink-0 space-y-2">
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          onChange={handlePhotoSelected}
          className="hidden"
          aria-label="Upload photo for Lonki Vision"
        />

        {/* Interactive Quick-Reply Suggestion Chips (Horizontal Scrollable) */}
        {!isRecording && !attachedPhoto && !imageGenMode && (
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-0.5 px-0.5"
            aria-label="Quick questions for Lonki"
          >
            {QUICK_REPLY_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={isSending}
                onClick={() => sendPrompt(chip)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-secondary/70 hover:bg-indigo-600/15 hover:text-indigo-500 dark:hover:text-indigo-300 border border-border/70 hover:border-indigo-500/40 text-foreground transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Sparkles className="h-3 w-3 text-indigo-400 shrink-0" />
                <span>{chip}</span>
              </button>
            ))}
          </div>
        )}

        {/* Attached Photo Preview Bar (Vision Mode) */}
        {!isRecording && attachedPhoto && (
          <div className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-2xl bg-secondary/70 dark:bg-zinc-900 border border-indigo-500/35 shadow-sm">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={attachedPhoto.previewUrl}
                alt="Attached preview"
                className="h-11 w-11 rounded-xl object-cover border border-border/70 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">
                  Photo ready for Lonki Vision
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  Ask a question about this photo or tap send
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRemoveAttachedPhoto}
              disabled={isSending}
              className="h-7 w-7 rounded-full inline-flex items-center justify-center text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 shrink-0 transition-colors"
              aria-label="Remove attached photo"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Create Image Mode Banner */}
        {!isRecording && imageGenMode && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-indigo-500/10 border border-indigo-500/35 text-indigo-600 dark:text-indigo-300 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Wand2 className="h-4 w-4 shrink-0" />
              <span className="font-medium truncate">
                Create Image Mode — describe any artwork, scene, or creator thumbnail
              </span>
            </div>
            <button
              type="button"
              onClick={() => setImageGenMode(false)}
              className="p-0.5 rounded-full hover:bg-indigo-500/20 shrink-0"
              aria-label="Exit Create Image mode"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Graceful Mic Permission / Browser Support Fallback */}
        {voiceFallbackNotice && (
          <div className="flex items-start justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-300 text-xs">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{voiceFallbackNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setVoiceFallbackNotice(null)}
              className="p-0.5 rounded hover:bg-amber-500/20 shrink-0"
              aria-label="Dismiss voice notice"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {isRecording ? (
          /* Sleek Recording Timer & Waveform Bar */
          <div className="flex items-center gap-2 bg-rose-500/10 border border-rose-500/35 rounded-full px-3 py-1.5 shadow-sm">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={cancelVoiceRecording}
              className="h-9 w-9 rounded-full text-muted-foreground hover:text-rose-500 hover:bg-rose-500/15 shrink-0"
              title="Cancel recording"
              aria-label="Cancel voice recording"
            >
              <Trash2 className="h-4 w-4" />
            </Button>

            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <span
                className={cn(
                  'h-2.5 w-2.5 rounded-full bg-rose-500 shrink-0',
                  !dataSaverActive && 'animate-pulse'
                )}
              />
              <span className="text-xs font-mono font-bold text-rose-500 dark:text-rose-400 shrink-0">
                {formatRecordingTimer(recordingSeconds)}
              </span>

              {/* Animated Waveform Bars (static in Data Saver Mode) */}
              <div className="flex items-center gap-0.5 h-5 shrink-0" aria-hidden="true">
                {[0, 1, 2, 3, 4, 5].map((bar) => (
                  <span
                    key={bar}
                    className={cn(
                      'w-0.5 rounded-full bg-rose-500/90',
                      dataSaverActive ? 'h-2.5' : 'animate-pulse'
                    )}
                    style={
                      dataSaverActive
                        ? undefined
                        : {
                            height: bar % 3 === 0 ? '16px' : bar % 2 === 0 ? '11px' : '7px',
                            animationDelay: `${bar * 100}ms`,
                            animationDuration: '650ms',
                          }
                    }
                  />
                ))}
              </div>

              <p className="text-xs text-muted-foreground truncate">
                {interimTranscript || 'Speak naturally... release or tap send'}
              </p>
            </div>

            <Button
              type="button"
              size="icon"
              onClick={finishAndSendVoiceRecording}
              className="h-10 w-10 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shrink-0"
              title="Send voice message"
              aria-label="Send voice message"
            >
              <Send className="h-4 w-4 ml-0.5" />
            </Button>
          </div>
        ) : (
          /* Standard WhatsApp-Style Message Pill: Photo + Image Studio + Textarea + Mic/Send */
          <div className="flex items-end gap-2">
            <div
              className={cn(
                'flex-1 flex items-end gap-1 bg-secondary/50 dark:bg-zinc-900/90 border rounded-3xl px-2 py-1 shadow-sm focus-within:ring-2 focus-within:ring-indigo-500/20 transition-all',
                imageGenMode
                  ? 'border-indigo-500/60 focus-within:border-indigo-500'
                  : 'border-border/80 focus-within:border-indigo-500/50'
              )}
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isSending}
                onClick={() => photoInputRef.current?.click()}
                title="Upload a photo for Lonki to examine"
                aria-label="Upload photo"
                className={cn(
                  'h-9 w-9 shrink-0 rounded-full mb-0.5 transition-colors',
                  attachedPhoto
                    ? 'text-indigo-500 bg-indigo-500/15 hover:bg-indigo-500/20'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/70'
                )}
              >
                <ImagePlus className="h-4 w-4" />
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isSending}
                onClick={handleToggleImageGenMode}
                title={imageGenMode ? 'Exit Create Image Mode' : 'Create an AI image with Lonki'}
                aria-label="Toggle Create Image Mode"
                className={cn(
                  'h-9 w-9 shrink-0 rounded-full mb-0.5 transition-colors',
                  imageGenMode
                    ? 'text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm'
                    : 'text-muted-foreground hover:text-indigo-500 hover:bg-indigo-500/10'
                )}
              >
                <Wand2 className="h-4 w-4" />
              </Button>

              <Textarea
                ref={textareaRef}
                placeholder={
                  imageGenMode
                    ? 'Describe the image you want Lonki to create...'
                    : attachedPhoto
                    ? 'Ask Lonki anything about this photo...'
                    : 'Message Lonkind AI...'
                }
                value={question}
                onChange={handleInput}
                onKeyDown={handleKeyDown}
                disabled={isSending}
                className="min-h-[40px] max-h-[132px] resize-none border-0 focus-visible:ring-0 bg-transparent py-2.5 px-1.5 text-sm sm:text-[15px] no-scrollbar shadow-none"
                rows={1}
              />
            </div>

            {canSend ? (
              <Button
                type="button"
                onClick={() => sendPrompt(question)}
                disabled={isSending}
                size="icon"
                className={cn(
                  'h-11 w-11 shrink-0 rounded-full text-white shadow-md transition-transform active:scale-95',
                  imageGenMode
                    ? 'bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 hover:opacity-95'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                )}
                aria-label={imageGenMode ? 'Generate image' : 'Send message'}
              >
                {isSending ? (
                  <Loader2 className={cn('h-4 w-4', !dataSaverActive && 'animate-spin')} />
                ) : imageGenMode ? (
                  <Wand2 className="h-5 w-5" />
                ) : (
                  <Send className="h-5 w-5 ml-0.5" />
                )}
              </Button>
            ) : (
              <Button
                type="button"
                onPointerDown={handleMicPointerDown}
                disabled={isSending}
                size="icon"
                title={
                  sttSupported
                    ? 'Tap or hold to talk to Lonkind AI'
                    : 'Voice input unavailable in this browser'
                }
                aria-label="Tap or hold to record voice message"
                className="h-11 w-11 shrink-0 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-md transition-transform active:scale-95 touch-none select-none"
              >
                {isSending ? (
                  <Loader2 className={cn('h-4 w-4', !dataSaverActive && 'animate-spin')} />
                ) : (
                  <Mic className="h-5 w-5" />
                )}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Confirm Clear Chat History Dialog */}
      <AlertDialog open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Clear Lonkind AI chat history?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes your saved Lonkind AI messages from your account. You can
              continue chatting immediately afterward.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isClearing} className="rounded-xl">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleClearHistory();
              }}
              disabled={isClearing}
              className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white"
            >
              {isClearing ? 'Clearing...' : 'Clear History'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
