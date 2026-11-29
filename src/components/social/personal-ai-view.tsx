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
  Loader2,
  Mic,
  MoreVertical,
  Pause,
  Play,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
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
  appendLonkindAiMessage,
  clearLonkindAiHistory,
  fetchLonkindAiMessagesPage,
  requestLonkindAiReply,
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
  'How do payouts & coins work?',
  'How do I promote my post?',
  'Tips to grow my live viewers',
];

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

  // Continuous single-thread message state (`users/{uid}/lonkind_ai_messages`)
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

  // Load the most recent 25 messages immediately on open
  useEffect(() => {
    if (!activeUid) {
      setLoadingInitial(false);
      return;
    }

    let cancelled = false;
    setLoadingInitial(true);
    shouldScrollBottomRef.current = true;

    fetchLonkindAiMessagesPage(activeUid)
      .then((page) => {
        if (cancelled || !mountedRef.current) return;
        setMessages(page.messages);
        oldestDocRef.current = page.oldestDoc;
        setHasMoreOlder(page.hasMore);
      })
      .catch((err) => {
        console.error('[LonkindAI] Failed to load recent messages:', err);
      })
      .finally(() => {
        if (!cancelled && mountedRef.current) {
          setLoadingInitial(false);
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

  // Load older messages (`startAfter`) when scrolling near the top — WhatsApp style
  const handleLoadOlderMessages = useCallback(async () => {
    if (!activeUid || !oldestDocRef.current || loadingOlder || !hasMoreOlder) return;
    const el = scrollRef.current;
    const prevScrollHeight = el ? el.scrollHeight : 0;

    setLoadingOlder(true);
    shouldScrollBottomRef.current = false;

    try {
      const page = await fetchLonkindAiMessagesPage(activeUid, oldestDocRef.current);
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
  }, [activeUid, hasMoreOlder, loadingOlder]);

  const handleChatScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    shouldScrollBottomRef.current = nearBottom;

    if (el.scrollTop <= 72 && hasMoreOlder && !loadingOlder && !loadingInitial) {
      handleLoadOlderMessages();
    }
  };

  const handleClearHistory = async () => {
    if (!activeUid || isClearing) return;
    setIsClearing(true);
    stopLonkindAiSpeech();
    try {
      await clearLonkindAiHistory(activeUid);
      if (!mountedRef.current) return;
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
        description: 'Please try again in a moment.',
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

  const sendPrompt = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isSending) return;
      if (!activeUid) {
        toast({
          variant: 'destructive',
          title: 'Sign in required',
          description: 'Please sign in to chat with Lonkind AI.',
        });
        return;
      }

      stopLonkindAiSpeech();
      shouldScrollBottomRef.current = true;

      const priorMessages = messages;
      const optimisticId = `temp-user-${Date.now()}`;
      const optimisticMsg: LonkindAiMessage = {
        id: optimisticId,
        role: 'user',
        content: text,
        createdAt: new Date(),
        pending: true,
      };

      setMessages((prev) => [...prev, optimisticMsg]);
      setQuestion('');
      setInterimTranscript('');
      setIsSending(true);
      if (textareaRef.current) {
        textareaRef.current.style.height = '42px';
      }

      try {
        // 1. Persist user message in `users/{uid}/lonkind_ai_messages`
        const savedUserId = await appendLonkindAiMessage(activeUid, 'user', text);
        if (mountedRef.current) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === optimisticId ? { ...m, id: savedUserId, pending: false } : m
            )
          );
        }

        // 2. Call App-Check-protected Cloud Function with ONLY the last 10–12 messages
        const reply = await requestLonkindAiReply({
          question: text,
          history: priorMessages.slice(-AI_CONTEXT_WINDOW).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        });

        if (reply.rateLimit && mountedRef.current) {
          setRateLimit(reply.rateLimit);
        }

        // 3. Persist Lonkind AI reply in `users/{uid}/lonkind_ai_messages`
        const savedAiId = await appendLonkindAiMessage(activeUid, 'model', reply.answer);
        if (mountedRef.current) {
          shouldScrollBottomRef.current = true;
          setMessages((prev) => [
            ...prev,
            {
              id: savedAiId,
              role: 'model',
              content: reply.answer,
              createdAt: new Date(),
            },
          ]);

          // 4. Auto-speak reply if Voice Replies toggle is On
          if (voiceRepliesRef.current && isSpeechSynthesisSupported()) {
            speakLonkindAiText(reply.answer, {
              onStart: () => {
                if (mountedRef.current) {
                  setSpeakingMessageId(savedAiId);
                  setIsSpeechPaused(false);
                }
              },
              onEnd: () => {
                if (mountedRef.current) {
                  setSpeakingMessageId((curr) => (curr === savedAiId ? null : curr));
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
          toast({
            variant: 'destructive',
            title: 'Lonkind AI Notice',
            description: safeErrorMessage(error, 'Could not reach Lonki right now. Please try again.'),
          });
        }
      } finally {
        if (mountedRef.current) setIsSending(false);
      }
    },
    [activeUid, isSending, messages]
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

  return (
    <Card className="flex flex-col h-[calc(100vh-132px)] md:h-[calc(100vh-115px)] lg:h-[740px] border-none shadow-none md:border-solid md:shadow-xl overflow-hidden bg-background md:bg-card rounded-none md:rounded-2xl">
      {/* Clean WhatsApp-Style Top Header */}
      <header className="border-b border-border/60 bg-background/95 backdrop-blur-xl shrink-0 z-10 px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative h-10 w-10 rounded-full bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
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
              {isSending
                ? 'typing...'
                : isRecording
                ? 'listening to your voice...'
                : rateLimit?.isUnlimited
                ? 'Online • Unlimited'
                : rateLimit
                ? `Online • ${rateLimit.remaining}/${rateLimit.limit} msgs left this hr`
                : 'Online • Private AI Assistant'}
            </p>
          </div>
        </div>

        {/* Right Controls: Compact Voice Replies On/Off Toggle + Top-Right ••• Menu */}
        <div className="flex items-center gap-1.5 shrink-0">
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
              'h-8 px-2.5 rounded-full text-[11px] sm:text-xs font-semibold gap-1.5 transition-colors',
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
            <span>Voice Replies: {voiceRepliesEnabled ? 'On' : 'Off'}</span>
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
                onClick={() => setClearDialogOpen(true)}
                disabled={messages.length === 0 || isClearing}
                className="gap-2 text-xs font-medium text-rose-500 focus:text-rose-500 focus:bg-rose-500/10 rounded-lg cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Chat History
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
              Your personal Lonkind creator coach &amp; assistant. Pick a quick question below, type
              a message, or tap/hold the mic to talk hands-free.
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
                              Lonkind AI
                            </span>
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

            {/* WhatsApp-Style Typing Bubble */}
            {isSending && (
              <div className="flex w-full justify-start pt-1">
                <div className="bg-background dark:bg-zinc-900 border border-border/60 rounded-2xl rounded-bl-sm px-3.5 py-2.5 shadow-sm flex items-center gap-2">
                  <span className="text-[10px] font-bold text-indigo-500 dark:text-indigo-400">
                    Lonkind AI
                  </span>
                  {dataSaverActive ? (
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

      {/* Bottom WhatsApp-Style Message & Walkie-Talkie Voice Bar */}
      <div className="p-2.5 sm:p-3 bg-background/95 backdrop-blur-xl border-t border-border/60 shrink-0 space-y-2">
        {/* Interactive Quick-Reply Suggestion Chips (Horizontal Scrollable) */}
        {!isRecording && (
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
          /* Standard WhatsApp-Style Message Pill: Mic switches smoothly to Send when typing */
          <div className="flex items-end gap-2">
            <div className="flex-1 flex items-end bg-secondary/50 dark:bg-zinc-900/90 border border-border/80 rounded-3xl px-3.5 py-1 shadow-sm focus-within:ring-2 focus-within:ring-indigo-500/20 focus-within:border-indigo-500/50 transition-all">
              <Textarea
                ref={textareaRef}
                placeholder="Message Lonkind AI..."
                value={question}
                onChange={handleInput}
                onKeyDown={handleKeyDown}
                disabled={isSending}
                className="min-h-[40px] max-h-[132px] resize-none border-0 focus-visible:ring-0 bg-transparent py-2.5 px-0 text-sm sm:text-[15px] no-scrollbar shadow-none"
                rows={1}
              />
            </div>

            {hasTypedText ? (
              <Button
                type="button"
                onClick={() => sendPrompt(question)}
                disabled={isSending}
                size="icon"
                className="h-11 w-11 shrink-0 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-md transition-transform active:scale-95"
                aria-label="Send message"
              >
                {isSending ? (
                  <Loader2 className={cn('h-4 w-4', !dataSaverActive && 'animate-spin')} />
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
