'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, Send, MessageSquare, Loader2, Copy, Check, Mic, Square, Trash2, ChevronLeft, BadgeCheck, Star, Heart, Medal, Globe, Languages, Image as ImageIcon, Video, MoreHorizontal, Reply, X, SmilePlus, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import CreateGroupDialog from './create-group-dialog';
import { parseSharedGroupId } from '@/lib/group-utils';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth, db, storage } from '@/lib/firebase';
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { compressImage } from '@/lib/image-compression';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import { formatDistanceToNow } from 'date-fns';
import { collection, query, where, onSnapshot, doc, addDoc, serverTimestamp, orderBy, limit, getDoc, updateDoc, deleteDoc, deleteField, arrayUnion, increment, writeBatch } from 'firebase/firestore';
import { toast } from '@/hooks/use-toast';
// duplicate arrayUnion import removed
import { CallButton } from '@/components/social/CallButton';
import { initUserKeys, decryptMessage, getPublicKey } from '@/lib/e2ee';
import { cn } from '@/lib/utils';
import { sendClientPushNotification } from '@/lib/push-client';
import Link from 'next/link';
import { MessageActionMenu } from '@/components/social/MessageActionMenu';
import UnifiedReportDialog from '@/components/social/unified-report-dialog';
import { useLongPress } from '@/hooks/useLongPress';
import { useLiveUserProfile } from '@/hooks/use-live-user-profile';
import { requestLonkindPermission } from '@/lib/lonkind-permissions';
import { VoiceNotePlayer } from './voice-note-player';
import { VerifiedBadge, isVerifiedAccount } from '@/components/ui/verified-badge';

const DM_REACTION_EMOJIS = ['❤️', '😂', '👍', '🔥', '😮', '😢'] as const;

interface MessageReplyRef {
    id: string;
    senderId: string;
    senderName: string;
    type: 'text' | 'audio' | 'image' | 'video';
    previewText: string;
}

function isParticipantTyping(convo: Conversation | null | undefined, uid?: string): boolean {
    if (!convo || !uid) return false;
    if (!convo.typingIndicator?.[uid]) return false;
    const updatedAt = convo.typingUpdatedAt?.[uid];
    if (typeof updatedAt === 'number' && Date.now() - updatedAt > 8000) {
        return false;
    }
    return true;
}

function ConversationListItem({
    convo,
    otherUser,
    currentUserUid,
    isSelected,
    onSelect,
    lastMessageText,
}: {
    convo: Conversation;
    otherUser: { uid: string; name: string; avatarUrl: string; handle?: string; isProfessional?: boolean; badges?: string[] };
    currentUserUid?: string;
    isSelected: boolean;
    onSelect: (convo: Conversation) => void;
    lastMessageText: (convo: Conversation) => string;
}) {
    const liveOther = useLiveUserProfile(otherUser.uid, otherUser.avatarUrl, otherUser.name, otherUser.handle);
    const displayHandle = liveOther.handle !== 'member' ? liveOther.handle : otherUser.handle;
    const typingNow = isParticipantTyping(convo, otherUser.uid);
    const lastIsOwn = Boolean(currentUserUid && convo.lastMessage?.senderId === currentUserUid);
    const hasUnreadIncoming = Boolean(
        currentUserUid &&
        convo.lastMessage &&
        convo.lastMessage.senderId &&
        convo.lastMessage.senderId !== currentUserUid &&
        convo.lastMessage.read !== true
    );

    return (
        <div
            className={`flex items-center p-4 cursor-pointer border-b border-border/50 hover:bg-accent/50 transition-colors ${isSelected ? 'bg-accent' : ''}`}
            onClick={() => onSelect(convo)}
        >
            <div className="relative shrink-0">
                <Avatar className="h-12 w-12">
                    <AvatarImage src={liveOther.avatarUrl} alt={liveOther.name || 'User'} />
                    <AvatarFallback>{liveOther.name?.charAt(0) || '?'}</AvatarFallback>
                </Avatar>
                {typingNow && (
                    <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-emerald-500 border-2 border-background animate-pulse" title="Typing..." />
                )}
            </div>
            <div className="ml-4 flex-1 overflow-hidden">
                <div className="flex justify-between items-center select-none gap-2">
                    <div className="flex items-center gap-1 overflow-hidden">
                        <p className={cn("truncate", hasUnreadIncoming ? "font-extrabold text-foreground" : "font-semibold")}>
                            {liveOther.name || 'Unknown'}
                        </p>
                        {(liveOther.isProfessional || otherUser.isProfessional || isVerifiedAccount({ handle: displayHandle })) && (
                            <VerifiedBadge size="xs" />
                        )}
                    </div>
                    {convo.lastMessage?.timestamp?.toDate && (
                        <p className={cn("text-xs whitespace-nowrap", hasUnreadIncoming ? "text-emerald-500 font-semibold" : "text-muted-foreground")}>
                            {formatDistanceToNow(convo.lastMessage.timestamp.toDate(), { addSuffix: true })}
                        </p>
                    )}
                </div>
                <div className="flex justify-between items-center gap-2 mt-0.5">
                    {typingNow ? (
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-emerald-500 truncate">
                            <span>Typing</span>
                            <span className="inline-flex items-center gap-0.5">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                            </span>
                        </div>
                    ) : (
                        <p className={cn("text-sm truncate flex items-center gap-1", hasUnreadIncoming ? "text-foreground font-semibold" : "text-muted-foreground")}>
                            {lastIsOwn && (
                                <span
                                    className={cn(
                                        "text-xs font-extrabold tracking-tighter shrink-0",
                                        convo.lastMessage?.read ? "text-sky-400" : "text-muted-foreground/70"
                                    )}
                                    title={convo.lastMessage?.read ? 'Seen' : 'Sent'}
                                >
                                    {convo.lastMessage?.read ? '✓✓' : '✓'}
                                </span>
                            )}
                            <span className="truncate">{lastMessageText(convo)}</span>
                        </p>
                    )}
                    {hasUnreadIncoming && !typingNow && (
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" title="Unread message" />
                    )}
                </div>
            </div>
        </div>
    );
}

function ActiveChatHeader({
    otherUser,
    conversationId,
    isOtherTyping,
    onBack,
}: {
    otherUser?: { uid: string; name: string; avatarUrl: string; handle?: string; isProfessional?: boolean; badges?: string[] };
    conversationId?: string;
    isOtherTyping?: boolean;
    onBack: () => void;
}) {
    const liveOther = useLiveUserProfile(otherUser?.uid, otherUser?.avatarUrl, otherUser?.name, otherUser?.handle);
    const displayHandle = liveOther.handle !== 'member' ? liveOther.handle : otherUser?.handle;

    return (
        <CardHeader className="p-4 border-b flex-row items-center justify-between gap-4 bg-background shrink-0 z-10">
            <div className="flex items-center gap-3 min-w-0 flex-1">
                <Button variant="ghost" size="icon" className="md:hidden shrink-0" onClick={onBack}>
                    <ChevronLeft className="h-5 w-5" />
                </Button>
                <div className="relative shrink-0">
                    <Avatar>
                        {displayHandle ? (
                            <Link href={`/profile/${displayHandle}`}>
                                <AvatarImage src={liveOther.avatarUrl} alt={liveOther.name || 'User'} />
                                <AvatarFallback>{liveOther.name?.charAt(0) || '?'}</AvatarFallback>
                            </Link>
                        ) : (
                            <>
                                <AvatarImage src={liveOther.avatarUrl} alt={liveOther.name || 'User'} />
                                <AvatarFallback>{liveOther.name?.charAt(0) || '?'}</AvatarFallback>
                            </>
                        )}
                    </Avatar>
                    <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 border-2 border-background" title="Active" />
                </div>
                <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1 select-none overflow-hidden">
                        {displayHandle ? (
                            <Link href={`/profile/${displayHandle}`}>
                                <h2 className="text-base sm:text-lg font-bold truncate hover:underline">{liveOther.name || 'Unknown'}</h2>
                            </Link>
                        ) : (
                            <h2 className="text-base sm:text-lg font-bold truncate">{liveOther.name || 'Unknown'}</h2>
                        )}
                        {(liveOther.isProfessional || otherUser?.isProfessional || isVerifiedAccount({ handle: displayHandle })) && (
                            <VerifiedBadge size="sm" />
                        )}
                    </div>
                    {isOtherTyping ? (
                        <span className="text-[11px] text-emerald-500 font-bold animate-pulse">Typing...</span>
                    ) : (
                        <span className="text-[11px] text-emerald-500 font-medium">Audio & Video Call Ready</span>
                    )}
                </div>
            </div>
            <CallButton
                targetUserId={otherUser?.uid}
                targetUserName={liveOther.name || otherUser?.name || 'User'}
                targetUserAvatar={liveOther.avatarUrl || otherUser?.avatarUrl || ''}
                conversationId={conversationId}
            />
        </CardHeader>
    );
}

const conversationsRef = collection(db, 'conversations');

export interface Conversation {
    id: string;
    participants: { uid: string; name: string; avatarUrl: string; handle?: string; isProfessional?: boolean; badges?: string[]; }[];
    participantUids: string[];
    lastMessage: {
        text?: string;
        type: 'text' | 'audio' | 'image';
        timestamp: any;
        senderId?: string;
        read?: boolean;
        deletedFor?: string[];
    } | null;
    unreadCount?: number;
    typingIndicator?: { [key: string]: boolean };
    typingUpdatedAt?: { [key: string]: number };
}

interface Message {
    id: string;
    senderId: string;
    text?: string;
    audioUrl?: string;
    imageUrl?: string;
    videoUrl?: string;
    audioDurationSec?: number;
    type: 'text' | 'audio' | 'image' | 'video';
    timestamp: any;
    read?: boolean;
    readAt?: any;
    deletedFor?: string[];
    replyTo?: MessageReplyRef;
    reactions?: Record<string, string>;
}

interface MessagingViewProps {
    initialConversationId?: string;
    currentUser?: any;
    onOpenGroup?: (groupId: string) => void;
}


function MessageBubble({
  msg,
  user,
  setSelectedMessage,
  setActionMenuOpen,
  handleCopyMessage,
  copiedMessageId,
  onReply,
  onToggleReaction,
  onJumpToMessage,
}: any) {
  const isOwn = msg.senderId === user?.uid;
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [showReactionPicker, setShowReactionPicker] = useState(false);

  const reactionCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    const map = msg.reactions as Record<string, string> | undefined;
    if (map && typeof map === 'object') {
      Object.values(map).forEach((emoji) => {
        if (typeof emoji === 'string' && emoji) {
          counts.set(emoji, (counts.get(emoji) || 0) + 1);
        }
      });
    }
    return Array.from(counts.entries());
  }, [msg.reactions]);
  const myReaction = user?.uid && msg.reactions ? msg.reactions[user.uid] : undefined;

  const longPressHandlers = useLongPress(() => {
    setSelectedMessage(msg);
    setActionMenuOpen(true);
  }, 3000);

  const handleTranslate = async (lang: string = 'English') => {
    const textToTranslate = msg.text || (msg.type === 'audio' ? 'Audio Voice Note' : '');
    if (!textToTranslate) return;

    setIsTranslating(true);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
      const res = await fetch('/api/ai/voice-translator', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ text: textToTranslate, targetLanguage: lang }),
      });
      const data = await res.json();
      if (data.success && data.translatedText) {
        setTranslatedText(data.translatedText);
      } else {
        toast({ title: 'Translation Error', description: data.error || 'Failed to translate message', variant: 'destructive' });
      }
    } catch (err) {
      console.error('Translation error:', err);
    } finally {
      setIsTranslating(false);
    }
  };

  return (
    <div id={`msg-${msg.id}`} className={`group relative flex items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'}`} {...longPressHandlers}>
      {!isOwn && (
        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onReply(msg)} title="Reply">
            <Reply className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setShowReactionPicker((v) => !v)} title="React">
            <SmilePlus className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7 text-indigo-400 hover:text-indigo-300" onClick={() => handleTranslate('English')} title="Translate with Lonkind AI">
            {isTranslating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
          </Button>
          {msg.type === 'text' && (
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleCopyMessage(msg.text, msg.id)}>
              {copiedMessageId === msg.id ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Message options"
            title="More & Report"
            className="h-7 w-7"
            onClick={() => {
              setSelectedMessage(msg);
              setActionMenuOpen(true);
            }}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div className={cn(
        `relative max-w-xs lg:max-w-md p-3 rounded-xl ${isOwn ? 'bg-primary text-primary-foreground' : 'bg-background shadow-sm'} ${msg.type === 'audio' ? 'p-2.5' : ''}`
      )}>
        {showReactionPicker && (
          <div className={cn(
            'absolute -top-9 z-20 flex items-center gap-1 rounded-full border border-border/80 bg-card px-2 py-1 shadow-lg',
            isOwn ? 'right-0' : 'left-0'
          )}>
            {DM_REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onToggleReaction(msg.id, emoji);
                  setShowReactionPicker(false);
                }}
                className={cn(
                  'text-sm leading-none p-1 rounded-full hover:bg-muted transition-transform hover:scale-125',
                  myReaction === emoji && 'bg-primary/15'
                )}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {msg.replyTo && (
          <button
            type="button"
            onClick={() => onJumpToMessage?.(msg.replyTo.id)}
            className={cn(
              'mb-2 w-full text-left rounded-lg px-2.5 py-1.5 border-l-2 text-xs transition-opacity hover:opacity-90',
              isOwn
                ? 'bg-primary-foreground/15 border-primary-foreground/70 text-primary-foreground'
                : 'bg-muted/80 border-primary text-foreground'
            )}
          >
            <p className="font-bold text-[10px] opacity-85 truncate">{msg.replyTo.senderName}</p>
            <p className="text-[11px] opacity-80 truncate">{msg.replyTo.previewText}</p>
          </button>
        )}

        {msg.type === 'text' ? (
          <p className="whitespace-pre-wrap break-words">{msg.text}</p>
        ) : msg.type === 'video' && msg.videoUrl ? (
          <div className="space-y-1.5">
            <video
              src={msg.videoUrl}
              controls
              playsInline
              preload="metadata"
              className="max-h-72 w-full rounded-lg bg-black object-contain border border-border/30"
            />
            {msg.text && <p className="text-sm pt-1">{msg.text}</p>}
          </div>
        ) : msg.type === 'image' && msg.imageUrl ? (
          <div className="space-y-1.5">
            <a href={msg.imageUrl} target="_blank" rel="noopener noreferrer">
              <img
                src={msg.imageUrl}
                alt="Chat attachment"
                className="max-h-64 rounded-lg object-cover border border-border/30"
              />
            </a>
            {msg.text && <p className="text-sm pt-1">{msg.text}</p>}
          </div>
        ) : (
          <VoiceNotePlayer src={msg.audioUrl} durationSec={msg.audioDurationSec} inverted={isOwn} />
        )}

        {/* AI Voice Note & Chat Translator Result Banner */}
        {translatedText && (
          <div className="mt-2 pt-2 border-t border-indigo-400/30 text-xs bg-indigo-500/10 p-2 rounded-lg text-indigo-200">
            <div className="flex items-center justify-between font-bold mb-1 text-[10px] text-indigo-400">
              <span className="flex items-center gap-1">✨ Lonkind AI:</span>
              <button onClick={() => setTranslatedText(null)} className="hover:underline text-[9px] opacity-70">Close</button>
            </div>
            <p className="italic">{translatedText}</p>
          </div>
        )}

        {reactionCounts.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1.5">
            {reactionCounts.map(([emoji, count]) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onToggleReaction(msg.id, emoji)}
                className={cn(
                  'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold border transition-colors',
                  isOwn
                    ? 'bg-primary-foreground/15 border-primary-foreground/30 text-primary-foreground'
                    : 'bg-muted/80 border-border text-foreground',
                  myReaction === emoji && 'ring-1 ring-primary'
                )}
              >
                <span>{emoji}</span>
                {count > 1 && <span className="text-[10px]">{count}</span>}
              </button>
            ))}
          </div>
        )}

        {msg.timestamp && (
          <p className={`text-xs mt-1 text-right flex items-center justify-end gap-1 ${isOwn ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
            <span>{new Date(msg.timestamp.toDate()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            {isOwn && (
              <span className="ml-1 inline-flex items-center" title={msg.read ? 'Seen' : 'Sent'}>
                {msg.read ? (
                  <span className="text-sky-300 font-extrabold text-xs tracking-tighter">✓✓</span>
                ) : (
                  <span className="text-primary-foreground/70 text-xs">✓</span>
                )}
              </span>
            )}
          </p>
        )}
        {'editedAt' in msg && (
          <p className="text-xs text-muted-foreground italic">(edited)</p>
        )}
      </div>
      {isOwn && (
        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onReply(msg)} title="Reply">
            <Reply className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setShowReactionPicker((v) => !v)} title="React">
            <SmilePlus className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7 text-indigo-400 hover:text-indigo-300" onClick={() => handleTranslate('English')} title="Translate with Lonkind AI">
            {isTranslating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
          </Button>
          {msg.type === 'text' && (
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleCopyMessage(msg.text, msg.id)}>
              {copiedMessageId === msg.id ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Message options"
            title="More & Report"
            className="h-7 w-7"
            onClick={() => {
              setSelectedMessage(msg);
              setActionMenuOpen(true);
            }}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

export default function MessagingView({ initialConversationId, currentUser, onOpenGroup }: MessagingViewProps) {
    const [user, loadingAuth] = useAuthState(auth);
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [messageSearchQuery, setMessageSearchQuery] = useState('');
    const [isGroupsModalOpen, setIsGroupsModalOpen] = useState(false);
    const [groupSearchQuery, setGroupSearchQuery] = useState('');
    const [availableGroups, setAvailableGroups] = useState<Array<{ id: string; name: string; description: string; memberCount: number; members: string[] }>>([]);
    const [isLoadingGroups, setIsLoadingGroups] = useState(false);
    const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);
    const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
    const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
    const [messages, setMessages] = useState<Message[]>([]);
    const [newMessage, setNewMessage] = useState('');
    const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
    const [actionMenuOpen, setActionMenuOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [isSending, setIsSending] = useState(false);
    const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);

    const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
    const [reportMessageTarget, setReportMessageTarget] = useState<Message | null>(null);
    const [replyingTo, setReplyingTo] = useState<MessageReplyRef | null>(null);

    const [isRecording, setIsRecording] = useState(false);
    const [recordingSeconds, setRecordingSeconds] = useState(0);
    const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
    const imageInputRef = useRef<HTMLInputElement | null>(null);
    
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const lastTypingWriteRef = useRef<number>(0);
    const selectedConvoIdRef = useRef<string | null>(null);

    // Always read live conversation metadata (typingIndicator, lastMessage.read) instead of a stale snapshot
    const activeConversation = selectedConversation
        ? conversations.find((c) => c.id === selectedConversation.id) || selectedConversation
        : null;
    selectedConvoIdRef.current = activeConversation?.id || null;

    // Periodic 3-second tick so stale typing indicators (>8s) automatically clear in UI even if peer closed tab
    const [, setTypingTick] = useState(0);
    useEffect(() => {
        const iv = setInterval(() => setTypingTick((t) => t + 1), 3000);
        return () => clearInterval(iv);
    }, []);

    const messagesContainerRef = useRef<HTMLDivElement>(null);

    const scrollToBottom = () => {
        const container = messagesContainerRef.current;
        if (container) {
            container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
        } else {
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
    }

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    useEffect(() => {
        if (!user) return;

        initUserKeys(user.uid, db).catch(console.error);
        const q = query(conversationsRef, where('participantUids', 'array-contains', user.uid));

        // Keep persistent maps across conversation metadata updates so typingIndicator changes NEVER tear down message listeners!
        const convosMap = new Map<string, Conversation>();
        const lastMsgUnsubs = new Map<string, () => void>();
        const participantsCache = new Map<string, Conversation['participants']>();
        let didAutoSelectInitial = false;

        const publishSorted = () => {
            const list = Array.from(convosMap.values()).sort((a, b) => {
                const timeA = a.lastMessage?.timestamp?.toMillis?.() || 0;
                const timeB = b.lastMessage?.timestamp?.toMillis?.() || 0;
                return timeB - timeA;
            });
            setConversations(list);
            if (!didAutoSelectInitial && initialConversationId) {
                const match = list.find((c) => c.id === initialConversationId);
                if (match) {
                    didAutoSelectInitial = true;
                    setSelectedConversation(match);
                }
            }
            setIsLoading(false);
        };

        const unsubscribe = onSnapshot(q, async (querySnapshot) => {
            if (querySnapshot.empty) {
                lastMsgUnsubs.forEach((unsub) => unsub());
                lastMsgUnsubs.clear();
                convosMap.clear();
                setConversations([]);
                setIsLoading(false);
                return;
            }

            const activeIds = new Set(querySnapshot.docs.map((d) => d.id));
            // Clean up listeners for any deleted conversations
            for (const [id, unsub] of lastMsgUnsubs.entries()) {
                if (!activeIds.has(id)) {
                    unsub();
                    lastMsgUnsubs.delete(id);
                    convosMap.delete(id);
                }
            }

            for (const docSnap of querySnapshot.docs) {
                const data = docSnap.data();

                let participants = data.participants || participantsCache.get(docSnap.id) || [];
                if (participants.length === 0 && data.participantUids) {
                    participants = [];
                    for (const uid of data.participantUids) {
                        if (uid === user.uid) {
                            participants.push({ uid, name: user.displayName || 'You', avatarUrl: user.photoURL || '' });
                        } else {
                            try {
                                const userDoc = await getDoc(doc(db, 'users', uid));
                                if (userDoc.exists()) {
                                    const ud = userDoc.data();
                                    participants.push({ uid, name: ud.name || 'Unknown', avatarUrl: ud.avatarUrl || '', isProfessional: ud.isProfessional, badges: ud.badges });
                                } else {
                                    participants.push({ uid, name: 'Unknown', avatarUrl: '' });
                                }
                            } catch (e) {
                                console.error('Error fetching participant profile', e);
                            }
                        }
                    }
                }
                participantsCache.set(docSnap.id, participants);

                const prev = convosMap.get(docSnap.id);
                const convoUpdated: Conversation = {
                    id: docSnap.id,
                    participants,
                    participantUids: data.participantUids || [],
                    lastMessage: prev?.lastMessage || data.lastMessage || null,
                    typingIndicator: data.typingIndicator || {},
                    typingUpdatedAt: data.typingUpdatedAt || {},
                };
                convosMap.set(docSnap.id, convoUpdated);

                // Attach per-conversation last-message listener ONCE per conversation ID
                if (!lastMsgUnsubs.has(docSnap.id)) {
                    const lastMessageQuery = query(
                        collection(db, 'conversations', docSnap.id, 'messages'),
                        orderBy('timestamp', 'desc'),
                        limit(1)
                    );
                    const unsubMsg = onSnapshot(
                        lastMessageQuery,
                        (lastMessageSnapshot) => {
                            const lastMsgDoc = lastMessageSnapshot.empty ? null : lastMessageSnapshot.docs[0].data();
                            const cur = convosMap.get(docSnap.id);
                            if (!cur) return;
                            convosMap.set(docSnap.id, {
                                ...cur,
                                lastMessage: lastMsgDoc
                                    ? {
                                          text: lastMsgDoc.text,
                                          type: lastMsgDoc.type || 'text',
                                          timestamp: lastMsgDoc.timestamp,
                                          senderId: lastMsgDoc.senderId,
                                          read: Boolean(lastMsgDoc.read),
                                      }
                                    : { text: 'No messages yet', type: 'text', timestamp: null },
                            });
                            publishSorted();
                        },
                        (error) => {
                            console.error('Error fetching last message:', error);
                            setIsLoading(false);
                        }
                    );
                    lastMsgUnsubs.set(docSnap.id, unsubMsg);
                }
            }

            publishSorted();
        });

        return () => {
            unsubscribe();
            lastMsgUnsubs.forEach((unsub) => unsub());
            lastMsgUnsubs.clear();
        };
    }, [user, initialConversationId]);

    // Sync active DM thread state with browser history & in-app back navigation
    const activeConvoIdForNav = activeConversation?.id || null;
    useEffect(() => {
        if (typeof document !== 'undefined') {
            document.body.dataset.dmThreadOpen = activeConvoIdForNav ? '1' : '0';
        }
        return () => {
            if (typeof document !== 'undefined') {
                document.body.dataset.dmThreadOpen = '0';
            }
        };
    }, [activeConvoIdForNav]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        if (activeConvoIdForNav && window.history.state?.dmThreadId !== activeConvoIdForNav) {
            window.history.pushState(
                { ...(window.history.state || {}), lonkindView: 'messages', dmThreadId: activeConvoIdForNav },
                '',
                window.location.href
            );
        }
    }, [activeConvoIdForNav]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const handleDmBackInbox = () => {
            setSelectedConversation(null);
        };
        const handlePopState = (event: PopStateEvent) => {
            if (!event.state?.dmThreadId) {
                setSelectedConversation(null);
            }
        };
        window.addEventListener('lonkind:dm-back-inbox', handleDmBackInbox);
        window.addEventListener('popstate', handlePopState);
        return () => {
            window.removeEventListener('lonkind:dm-back-inbox', handleDmBackInbox);
            window.removeEventListener('popstate', handlePopState);
        };
    }, []);

    useEffect(() => {
        if (!isGroupsModalOpen || !user) return;
        setIsLoadingGroups(true);
        // Only load groups the current user is a member of (private groups require a shared link/invite)
        const groupsQ = query(collection(db, 'groups'), where('members', 'array-contains', user.uid));
        const unsub = onSnapshot(
            groupsQ,
            (snap) => {
                setAvailableGroups(
                    snap.docs
                        .map((d) => {
                            const data = d.data() || {};
                            return {
                                id: d.id,
                                name: String(data.name || 'Group'),
                                description: String(data.description || ''),
                                memberCount: Number(data.memberCount || 0),
                                members: Array.isArray(data.members) ? data.members : [],
                            };
                        })
                        .sort((a, b) => b.memberCount - a.memberCount)
                );
                setIsLoadingGroups(false);
            },
            () => setIsLoadingGroups(false)
        );
        return () => unsub();
    }, [isGroupsModalOpen, user]);

    const handleJoinOrOpenGroup = async (group: { id: string; name: string; members: string[] }) => {
        if (!user) return;
        setJoiningGroupId(group.id);
        try {
            if (!group.members.includes(user.uid)) {
                await updateDoc(doc(db, 'groups', group.id), {
                    members: arrayUnion(user.uid),
                    memberCount: increment(1),
                });
                toast({ title: 'Joined Group', description: `Welcome to ${group.name}!` });
            }
            setIsGroupsModalOpen(false);
            if (onOpenGroup) {
                onOpenGroup(group.id);
            } else if (typeof window !== 'undefined') {
                window.location.href = `/?view=group-details&groupId=${encodeURIComponent(group.id)}`;
            }
        } catch {
            toast({ variant: 'destructive', title: 'Error', description: 'Could not open group right now.' });
        } finally {
            setJoiningGroupId(null);
        }
    };

    // Decrypt incoming messages & immediately mark unread incoming messages as SEEN (read: true)
    const activeConvoId = activeConversation?.id || null;
    const activeParticipantUidsKey = activeConversation?.participantUids?.join(',') || '';

    useEffect(() => {
        if (!activeConvoId || !user) return;
        const participantUids = activeParticipantUidsKey.split(',').filter(Boolean);
        const messagesRef = collection(db, 'conversations', activeConvoId, 'messages');
        const q = query(messagesRef, orderBy('timestamp', 'asc'));

        const markUnreadAsSeen = async (docsToCheck: { id: string; data: any }[]) => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            const unreadIncoming = docsToCheck.filter(
                (m) => m.data.senderId && m.data.senderId !== user.uid && m.data.read !== true
            );
            if (unreadIncoming.length === 0) return;

            try {
                // Batch-mark incoming messages as read (chunks of 400 max for Firestore safety)
                const batch = writeBatch(db);
                unreadIncoming.slice(-100).forEach((m) => {
                    batch.update(doc(db, 'conversations', activeConvoId, 'messages', m.id), {
                        read: true,
                        readAt: serverTimestamp(),
                    });
                });
                await batch.commit();
                // Also sync conversation lastMessage.read flag for instant inbox badge clearing
                await updateDoc(doc(db, 'conversations', activeConvoId), {
                    'lastMessage.read': true,
                }).catch(() => {});
            } catch (err) {
                console.warn('Could not mark messages as read:', err);
            }
        };

        let latestRawDocs: { id: string; data: any }[] = [];

        const unsubscribe = onSnapshot(q, async (querySnapshot) => {
            latestRawDocs = querySnapshot.docs.map((d) => ({ id: d.id, data: d.data() }));
            const rawMsgs = latestRawDocs.map((d) => ({ id: d.id, ...d.data } as Message));

            // Immediately mark incoming unread messages as read when receiver has this chat open
            markUnreadAsSeen(latestRawDocs);

            // Decrypt text messages
            const decryptedMsgs = await Promise.all(
                rawMsgs.map(async (msg) => {
                    if (msg.type === 'text' && msg.text) {
                        try {
                            const otherUid = msg.senderId === user.uid
                                ? participantUids.find((id) => id !== user.uid)
                                : msg.senderId;
                            const pubKey = otherUid ? await getPublicKey(otherUid, db) : null;
                            const plain = await decryptMessage(msg.text, pubKey);
                            return { ...msg, text: plain };
                        } catch (e) {
                            console.error('Decryption failed', e);
                            return msg;
                        }
                    }
                    return msg;
                })
            );
            setMessages(decryptedMsgs);
        });

        const handleVisible = () => {
            if (document.visibilityState === 'visible') {
                markUnreadAsSeen(latestRawDocs);
            }
        };
        document.addEventListener('visibilitychange', handleVisible);

        return () => {
            unsubscribe();
            document.removeEventListener('visibilitychange', handleVisible);
        };
    }, [activeConvoId, activeParticipantUidsKey, user]);

    // Clear own typing indicator cleanly on unmount or conversation switch
    useEffect(() => {
        return () => {
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            if (user?.uid && selectedConvoIdRef.current) {
                updateDoc(doc(db, 'conversations', selectedConvoIdRef.current), {
                    [`typingIndicator.${user.uid}`]: false,
                }).catch(() => {});
            }
        };
    }, [activeConvoId, user?.uid]);

    const handleSelectConversation = (conversation: Conversation) => {
        setSelectedConversation(conversation);
    };

    const clearMyTyping = (convoId: string) => {
        if (!user) return;
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        lastTypingWriteRef.current = 0;
        updateDoc(doc(db, 'conversations', convoId), {
            [`typingIndicator.${user.uid}`]: false,
        }).catch(() => {});
    };

    const handleTyping = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setNewMessage(val);
        if (!activeConversation || !user) return;

        if (!val.trim()) {
            clearMyTyping(activeConversation.id);
            return;
        }

        const now = Date.now();
        if (now - lastTypingWriteRef.current > 1200) {
            lastTypingWriteRef.current = now;
            updateDoc(doc(db, 'conversations', activeConversation.id), {
                [`typingIndicator.${user.uid}`]: true,
                [`typingUpdatedAt.${user.uid}`]: now,
            }).catch(() => {});
        }

        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

        const targetConvoId = activeConversation.id;
        typingTimeoutRef.current = setTimeout(() => {
            lastTypingWriteRef.current = 0;
            updateDoc(doc(db, 'conversations', targetConvoId), {
                [`typingIndicator.${user.uid}`]: false,
            }).catch(() => {});
        }, 2500);
    };

    
    const handleEditMessage = (msg: any) => {
        if (msg.senderId !== user?.uid) return;
        setEditingMessageId(msg.id);
        setNewMessage(msg.text || '');
    };

    const handleDeleteMessageForMe = async (msgId: string) => {
        if (!selectedConversation) return;
        try {
            const msgRef = doc(db, 'conversations', selectedConversation.id, 'messages', msgId);
            await updateDoc(msgRef, {
                deletedFor: arrayUnion(user?.uid)
            });
        } catch(e) { console.error('Error deleting for me:', e); }
    };

    const buildReplyRef = (msg: Message): MessageReplyRef => {
        const other = activeConversation ? getOtherParticipant(activeConversation) : null;
        const senderName =
            msg.senderId === user?.uid
                ? 'You'
                : other?.name || 'Member';
        const previewText =
            msg.type === 'audio'
                ? '🎙️ Voice Note'
                : msg.type === 'video'
                ? '🎬 Video'
                : msg.type === 'image'
                ? '📷 Photo'
                : String(msg.text || '').slice(0, 100);
        return {
            id: msg.id,
            senderId: msg.senderId,
            senderName,
            type: msg.type,
            previewText,
        };
    };

    const handleToggleReaction = async (msgId: string, emoji: string) => {
        if (!activeConversation || !user) return;
        const msg = messages.find((m) => m.id === msgId);
        const existing = msg?.reactions?.[user.uid];
        const msgRef = doc(db, 'conversations', activeConversation.id, 'messages', msgId);
        try {
            await updateDoc(msgRef, {
                [`reactions.${user.uid}`]: existing === emoji ? deleteField() : emoji,
            });
        } catch (err) {
            console.warn('Could not react to message:', err);
        }
    };

    const handleJumpToMessage = (msgId: string) => {
        if (typeof document === 'undefined') return;
        const el = document.getElementById(`msg-${msgId}`);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    const handleDeleteMessageForAll = async (msgId: string) => {
        if (!selectedConversation) return;
        try {
            const msgRef = doc(db, 'conversations', selectedConversation.id, 'messages', msgId);
            await deleteDoc(msgRef);
        } catch(e) { console.error('Error deleting for all:', e); }
    };

const handleSendMessage = async () => {
        const cleanText = newMessage.trim();
        if (!cleanText || !user || !selectedConversation) return;
        const targetConvo = activeConversation || selectedConversation;

        // Instant optimistic feedback so text shows up immediately as clean readable text
        const tempId = `temp-${Date.now()}`;
        if (!editingMessageId) {
            setMessages((prev) => [
                ...prev,
                {
                    id: tempId,
                    senderId: user.uid,
                    text: cleanText,
                    type: 'text',
                    read: false,
                    ...(replyingTo ? { replyTo: replyingTo } : {}),
                    timestamp: { toDate: () => new Date() },
                },
            ]);
            setNewMessage('');
        }
        setIsSending(true);
        
        try {
            const recipientUid = targetConvo.participantUids.find(id => id !== user.uid);
            if (recipientUid) {
                const [blockedByRecipient, blockedRecipient] = await Promise.all([
                    getDoc(doc(db, 'blocks', `${recipientUid}_${user.uid}`)).catch(() => null),
                    getDoc(doc(db, 'blocks', `${user.uid}_${recipientUid}`)).catch(() => null),
                ]);
                if (blockedByRecipient?.exists() || blockedRecipient?.exists()) {
                    setMessages((prev) => prev.filter((m) => m.id !== tempId));
                    toast({
                        variant: 'destructive',
                        title: 'Messaging Unavailable',
                        description: 'You cannot send messages to a blocked account.',
                    });
                    setIsSending(false);
                    return;
                }
            }
            if (editingMessageId) {
                await updateDoc(doc(db, 'conversations', targetConvo.id, 'messages', editingMessageId), {
                    text: cleanText,
                    editedAt: serverTimestamp(),
                });
                setEditingMessageId(null);
                setNewMessage('');
            } else {
                await addDoc(collection(db, 'conversations', targetConvo.id, 'messages'), {
                    senderId: user.uid,
                    text: cleanText,
                    type: 'text',
                    read: false,
                    ...(replyingTo ? { replyTo: replyingTo } : {}),
                    timestamp: serverTimestamp(),
                });
                await updateDoc(doc(db, 'conversations', targetConvo.id), {
                    lastMessage: {
                        text: cleanText.slice(0, 140),
                        senderId: user.uid,
                        type: 'text',
                        read: false,
                        timestamp: serverTimestamp(),
                    },
                    [`typingIndicator.${user.uid}`]: false,
                }).catch(() => {});
            }
            
            // Clear typing state immediately
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            lastTypingWriteRef.current = 0;
            setReplyingTo(null);
            
            if (recipientUid) {
                 sendClientPushNotification(
                     recipientUid,
                     `${user.displayName || 'Someone'} sent you a message`,
                     cleanText.length > 50 ? cleanText.substring(0, 50) + '...' : cleanText,
                     { url: `/?view=messages&conversationId=${targetConvo.id}`, type: 'new_message', conversationId: targetConvo.id }
                 ).catch(console.error);
            }
            
        } catch(e: any) {
            console.error("Error sending message: ", e);
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
            setNewMessage(cleanText);
            toast({
                variant: 'destructive',
                title: 'Message Failed',
                description: safeErrorMessage(e, 'Could not send message. Please try again.'),
            });
        } finally {
            setIsSending(false);
        }
    };
    
    const handleSendAudioBlob = async (blobToUpload: Blob, durationSec?: number) => {
        if (!blobToUpload || !user || !selectedConversation) return;
        setIsSending(true);
        try {
            const ext = blobToUpload.type.includes('mp4') ? 'm4a' : 'webm';
            const storageRef = ref(storage, `audio_messages/${selectedConversation.id}/${Date.now()}.${ext}`);
            const snapshot = await uploadBytes(storageRef, blobToUpload, {
                contentType: blobToUpload.type || 'audio/webm',
            });
            const downloadURL = await getDownloadURL(snapshot.ref);

            await addDoc(collection(db, 'conversations', selectedConversation.id, 'messages'), {
                senderId: user.uid,
                audioUrl: downloadURL,
                audioDurationSec: durationSec ?? recordingSeconds,
                type: 'audio',
                read: false,
                ...(replyingTo ? { replyTo: replyingTo } : {}),
                timestamp: serverTimestamp(),
            });
            await updateDoc(doc(db, 'conversations', selectedConversation.id), {
                lastMessage: {
                    text: '🎙️ Voice note',
                    senderId: user.uid,
                    type: 'audio',
                    read: false,
                    timestamp: serverTimestamp(),
                },
            }).catch(() => {});

            setAudioBlob(null);
            setRecordingSeconds(0);
            setReplyingTo(null);

            const recipientUid = selectedConversation.participantUids.find(id => id !== user.uid);
            if (recipientUid) {
                sendClientPushNotification(
                    recipientUid,
                    `${user.displayName || 'Someone'} sent you a voice note`,
                    '🎙️ New voice note received.',
                    { url: `/?view=messages&conversationId=${selectedConversation.id}`, type: 'new_message', conversationId: selectedConversation.id }
                ).catch(console.error);
            }
        } catch (e) {
            console.error("Error sending audio message:", e);
            toast({ variant: 'destructive', title: 'Send Failed', description: 'Could not send voice note.' });
        } finally {
            setIsSending(false);
        }
    };

    const handleSendAudio = async () => {
        if (!audioBlob) return;
        await handleSendAudioBlob(audioBlob, recordingSeconds);
    };

    const handleSendMediaFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const rawFile = e.target.files?.[0];
        if (!rawFile || !user || !selectedConversation) return;
        const targetConvo = activeConversation || selectedConversation;

        const isVideo = Boolean(
            rawFile.type?.startsWith('video/') ||
            /\.(mp4|webm|mov)$/i.test(rawFile.name || '')
        );
        const isImage = Boolean(
            rawFile.type?.startsWith('image/') ||
            /\.(jpg|jpeg|png|webp|gif|avif)$/i.test(rawFile.name || '')
        );

        if (!isImage && !isVideo) {
            toast({
                variant: 'destructive',
                title: 'Unsupported File',
                description: 'Please pick a photo (JPG, PNG, WebP, GIF) or video (MP4, WebM, MOV).',
            });
            if (imageInputRef.current) imageInputRef.current.value = '';
            return;
        }

        if (isVideo && rawFile.size >= 30 * 1024 * 1024) {
            toast({
                variant: 'destructive',
                title: 'Video Too Large',
                description: 'Please choose a video smaller than 30 MB.',
            });
            if (imageInputRef.current) imageInputRef.current.value = '';
            return;
        }

        setIsSending(true);
        try {
            let fileToUpload: File = rawFile;
            let contentType = rawFile.type || (isVideo ? 'video/mp4' : 'image/jpeg');

            if (isImage) {
                fileToUpload = await compressImage(rawFile, 1440, 0.85);
                contentType = fileToUpload.type || 'image/jpeg';
                if (fileToUpload.size >= 5 * 1024 * 1024) {
                    throw new Error('Photo must be smaller than 5 MB.');
                }
            }

            const extMatch = (rawFile.name || '').match(/\.([a-z0-9]+)$/i);
            const fallbackExt = isVideo ? 'mp4' : 'jpg';
            const cleanExt = extMatch?.[1]?.toLowerCase() || fallbackExt;
            const safeBase = (rawFile.name || 'media')
                .replace(/\.[^.]+$/, '')
                .replace(/[^a-zA-Z0-9_-]/g, '_')
                .slice(0, 40) || 'media';
            const safeFileName = `${Date.now()}_${safeBase}.${cleanExt}`;
            const folder = isVideo ? 'chat_videos' : 'chat_images';
            const storageRef = ref(storage, `${folder}/${targetConvo.id}/${safeFileName}`);

            const snapshot = await uploadBytes(storageRef, fileToUpload, { contentType });
            const downloadURL = await getDownloadURL(snapshot.ref);

            const caption = newMessage.trim();
            await addDoc(collection(db, 'conversations', targetConvo.id, 'messages'), {
                senderId: user.uid,
                ...(isVideo ? { videoUrl: downloadURL } : { imageUrl: downloadURL }),
                ...(caption ? { text: caption } : {}),
                type: isVideo ? 'video' : 'image',
                read: false,
                ...(replyingTo ? { replyTo: replyingTo } : {}),
                timestamp: serverTimestamp(),
            });
            await updateDoc(doc(db, 'conversations', targetConvo.id), {
                lastMessage: {
                    text: caption || (isVideo ? '🎬 Sent a video' : '📷 Sent a photo'),
                    senderId: user.uid,
                    type: isVideo ? 'video' : 'image',
                    read: false,
                    timestamp: serverTimestamp(),
                },
            }).catch(() => {});

            const recipientUid = targetConvo.participantUids.find((id) => id !== user.uid);
            if (recipientUid) {
                sendClientPushNotification(
                    recipientUid,
                    `${user.displayName || 'Someone'} sent you a ${isVideo ? 'video' : 'photo'}`,
                    caption || (isVideo ? '🎬 Sent a video' : '📷 Sent a photo'),
                    { url: `/?view=messages&conversationId=${targetConvo.id}`, type: 'new_message', conversationId: targetConvo.id }
                ).catch(() => {});
            }

            setNewMessage('');
            setReplyingTo(null);
        } catch (err: any) {
            console.error('Error sending media in chat:', err);
            toast({
                variant: 'destructive',
                title: 'Upload Failed',
                description: safeErrorMessage(err, `Could not send ${isVideo ? 'video' : 'photo'}.`),
            });
        } finally {
            setIsSending(false);
            if (imageInputRef.current) imageInputRef.current.value = '';
        }
    };

     const handleCopyMessage = (text: string, messageId: string) => {
        navigator.clipboard.writeText(text).then(() => {
            setCopiedMessageId(messageId);
            setTimeout(() => setCopiedMessageId(null), 2000);
        }).catch(err => {
            console.error('Failed to copy text: ', err);
            toast({ variant: 'destructive', title: 'Copy Failed', description: 'Could not copy message to clipboard.' });
        });
    };

    const startRecording = async () => {
        try {
            const micPerm = await requestLonkindPermission('microphone', {
                contextLabel: 'Voice Note',
            });
            if (!micPerm.allowed) return;
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const preferredMimeTypes = [
                'audio/webm;codecs=opus',
                'audio/webm',
                'audio/mp4',
                'audio/ogg;codecs=opus',
            ];
            let selectedMime = '';
            if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
                selectedMime = preferredMimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
            }
            const recorder = selectedMime
                ? new MediaRecorder(stream, { mimeType: selectedMime })
                : new MediaRecorder(stream);

            mediaRecorderRef.current = recorder;
            const audioChunks: Blob[] = [];

            recorder.ondataavailable = (event) => {
                if (event.data && event.data.size > 0) {
                    audioChunks.push(event.data);
                }
            };

            recorder.onstop = () => {
                const mimeType = recorder.mimeType || selectedMime || 'audio/webm';
                const recordedBlob = new Blob(audioChunks, { type: mimeType });
                setAudioBlob(recordedBlob);
                stream.getTracks().forEach((track) => track.stop());
                if (recordingTimerRef.current) {
                    clearInterval(recordingTimerRef.current);
                    recordingTimerRef.current = null;
                }
            };

            setRecordingSeconds(0);
            setAudioBlob(null);
            recorder.start();
            setIsRecording(true);
            recordingTimerRef.current = setInterval(() => {
                setRecordingSeconds((prev) => prev + 1);
            }, 1000);
        } catch (err) {
            console.error('Error accessing microphone:', err);
            toast({ variant: 'destructive', title: 'Mic Access Denied', description: 'Please allow microphone access to record a voice note.' });
        }
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
        setIsRecording(false);
        if (recordingTimerRef.current) {
            clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
        }
    };

    const cancelRecording = () => {
        if (mediaRecorderRef.current) {
            mediaRecorderRef.current.onstop = () => {
                mediaRecorderRef.current?.stream?.getTracks().forEach((t) => t.stop());
            };
            if (mediaRecorderRef.current.state !== 'inactive') {
                mediaRecorderRef.current.stop();
            }
        }
        setIsRecording(false);
        setAudioBlob(null);
        setRecordingSeconds(0);
        if (recordingTimerRef.current) {
            clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
        }
    };

    if(loadingAuth){
        return (
            <div className="flex col-span-9 items-center justify-center p-8">
                <Loader2 className="h-8 w-8 animate-spin text-primary"/>
            </div>
        )
    }
    
    const getOtherParticipant = (convo: Conversation) => {
        return convo.participants.find(p => p.uid !== user?.uid);
    }

    const lastMessageText = (convo: Conversation) => {
        if (!convo.lastMessage) return "No messages yet";
        if (convo.lastMessage.type === 'audio') return "🎙️ Voice note";
        if ((convo.lastMessage as any).type === 'video') return "🎬 Sent a video";
        if ((convo.lastMessage as any).type === 'image') return "📷 Sent a photo";
        return convo.lastMessage.text || "";
    }

    return (
        <main className="h-full min-h-0 flex-1 flex flex-col w-full">
            <Card className="flex-1 min-h-0 h-full w-full flex overflow-hidden rounded-none border-0 md:rounded-2xl md:border">
                {/* Conversation List */}
                <div className={cn("border-r flex flex-col min-h-0 h-full transition-all", selectedConversation ? "hidden md:flex md:w-1/3" : "w-full md:w-1/3")}>
                    <CardHeader className="p-4 border-b shrink-0">
                         <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                                <Input
                                    placeholder="Search messages"
                                    value={messageSearchQuery}
                                    onChange={(e) => setMessageSearchQuery(e.target.value)}
                                    className="pl-10"
                                />
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                onClick={() => setIsGroupsModalOpen(true)}
                                title="Search existing groups or create group"
                                aria-label="Search or create group"
                                className="h-10 w-10 shrink-0 rounded-xl border-border/80 hover:border-primary/50"
                            >
                                <Users className="h-4 w-4 text-primary" />
                            </Button>
                        </div>
                    </CardHeader>
                     <ScrollArea className="flex-1 min-h-0 overscroll-y-contain touch-pan-y">
                        {isLoading ? (
                            <div className="p-4 space-y-4">
                                {[...Array(3)].map((_, i) => (
                                    <div key={i} className="flex items-center gap-4">
                                        <div className="h-12 w-12 rounded-full bg-muted animate-pulse" />
                                        <div className="flex-1 space-y-2">
                                            <div className="h-4 w-3/4 rounded bg-muted animate-pulse" />
                                            <div className="h-3 w-1/2 rounded bg-muted animate-pulse" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : conversations.length === 0 ? (
                             <div className="p-8 text-center text-muted-foreground">
                                <MessageSquare className="h-10 w-10 mx-auto mb-2" />
                                <p>No conversations yet.</p>
                                <p className="text-xs">Start a chat from a user's profile.</p>
                            </div>
                        ) : (
                            conversations
                                .filter((convo) => {
                                    const q = messageSearchQuery.trim().toLowerCase();
                                    if (!q) return true;
                                    const other = getOtherParticipant(convo);
                                    const name = (other?.name || '').toLowerCase();
                                    const handle = (other?.handle || '').toLowerCase();
                                    const last = lastMessageText(convo).toLowerCase();
                                    return name.includes(q) || handle.includes(q) || last.includes(q);
                                })
                                .map(convo => {
                                const otherUser = getOtherParticipant(convo);
                                if (!otherUser) return null;

                                return (
                                    <ConversationListItem
                                        key={convo.id}
                                        convo={convo}
                                        otherUser={otherUser}
                                        currentUserUid={user?.uid}
                                        isSelected={activeConversation?.id === convo.id}
                                        onSelect={handleSelectConversation}
                                        lastMessageText={lastMessageText}
                                    />
                                );
                            })
                        )}
                    </ScrollArea>
                </div>

                {/* Chat Window */}
                <div className={cn("flex flex-col min-h-0 h-full overflow-hidden bg-secondary/30 transition-all", activeConversation ? "w-full md:w-2/3" : "hidden md:flex md:w-2/3")}>
                    {activeConversation ? (
                        <>
                            <ActiveChatHeader
                                otherUser={getOtherParticipant(activeConversation)}
                                conversationId={activeConversation.id}
                                isOtherTyping={isParticipantTyping(activeConversation, getOtherParticipant(activeConversation)?.uid)}
                                onBack={() => {
                                    if (typeof window !== 'undefined' && window.history.state?.dmThreadId) {
                                        window.history.back();
                                    } else {
                                        setSelectedConversation(null);
                                    }
                                }}
                            />
                            <div ref={messagesContainerRef} className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain touch-pan-y p-3 sm:p-4">
                                <div className="space-y-2">
                                                    {messages
                      // Filter out messages the user has deleted
                      .filter(msg => !(user?.uid && msg.deletedFor?.includes(user.uid)))
                      .map(msg => {
                        return (
                          <MessageBubble
                            key={msg.id}
                            msg={msg}
                            user={user}
                            setSelectedMessage={setSelectedMessage}
                            setActionMenuOpen={setActionMenuOpen}
                            handleCopyMessage={handleCopyMessage}
                            copiedMessageId={copiedMessageId}
                            onReply={(m: Message) => setReplyingTo(buildReplyRef(m))}
                            onToggleReaction={handleToggleReaction}
                            onJumpToMessage={handleJumpToMessage}
                          />
                        );
                      })}
                    {/* Action menu */}
                    <MessageActionMenu
                      isOpen={actionMenuOpen}
                      isSender={selectedMessage?.senderId === user?.uid}
                      onClose={() => setActionMenuOpen(false)}
                      onReply={() => {
                        if (selectedMessage) {
                          setReplyingTo(buildReplyRef(selectedMessage));
                        }
                        setActionMenuOpen(false);
                      }}
                      onCopy={() => {
                        if (selectedMessage) {
                          handleCopyMessage(selectedMessage.text!, selectedMessage.id);
                        }
                        setActionMenuOpen(false);
                      }}
                      onDeleteForMe={() => {
                        if (selectedMessage) {
                          handleDeleteMessageForMe(selectedMessage.id);
                        }
                        setActionMenuOpen(false);
                      }}
                      onDeleteForAll={() => {
                        if (selectedMessage) {
                          handleDeleteMessageForAll(selectedMessage.id);
                        }
                        setActionMenuOpen(false);
                      }}
                      onEdit={() => {
                        if (selectedMessage) {
                          handleEditMessage(selectedMessage);
                        }
                        setActionMenuOpen(false);
                      }}
                      onMore={() => {
                        // placeholder for future actions
                        setActionMenuOpen(false);
                      }}
                      onReport={() => {
                        if (selectedMessage && selectedMessage.senderId !== user?.uid) {
                          setReportMessageTarget(selectedMessage);
                        }
                        setActionMenuOpen(false);
                      }}
                    />
                    {reportMessageTarget && user && (
                      <UnifiedReportDialog
                        isOpen={!!reportMessageTarget}
                        onClose={() => setReportMessageTarget(null)}
                        reporterUid={user.uid}
                        reporterName={user.displayName || 'Community Member'}
                        reporterHandle={user.email?.split('@')[0] || 'member'}
                        targetType="message"
                        targetId={reportMessageTarget.id}
                        targetOwnerUid={reportMessageTarget.senderId}
                        targetAuthorHandle={getOtherParticipant(activeConversation)?.name || 'user'}
                        targetContentSnippet={reportMessageTarget.text || 'Chat message'}
                      />
                    )}
                                {activeConversation && user && isParticipantTyping(activeConversation, getOtherParticipant(activeConversation)?.uid) && (
                                     <div className="flex items-center gap-2 text-muted-foreground p-3 max-w-[96px] bg-background shadow-sm rounded-xl">
                                         <div className="flex space-x-1 mx-auto">
                                           <div className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                                           <div className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                                           <div className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                                         </div>
                                     </div>
                                 )}
                                <div ref={messagesEndRef} />
                                </div>
                            </div>
                            <CardContent className="p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t bg-background space-y-2.5 shrink-0 z-10">
                                {replyingTo && (
                                    <div className="flex items-center justify-between gap-2 rounded-xl border-l-4 border-primary bg-muted/60 px-3 py-2 text-xs">
                                        <div className="min-w-0 flex-1">
                                            <p className="font-bold text-primary truncate">
                                                Replying to {replyingTo.senderName}
                                            </p>
                                            <p className="text-muted-foreground truncate">
                                                {replyingTo.previewText}
                                            </p>
                                        </div>
                                        <Button
                                            type="button"
                                            size="icon"
                                            variant="ghost"
                                            aria-label="Cancel reply"
                                            className="h-6 w-6 shrink-0 rounded-full"
                                            onClick={() => setReplyingTo(null)}
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </Button>
                                    </div>
                                )}
                                {isRecording ? (
                                    <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/30 rounded-2xl px-3.5 py-2">
                                        <Button size="icon" variant="ghost" onClick={cancelRecording} className="h-9 w-9 rounded-full text-rose-400 hover:text-rose-300 hover:bg-rose-500/20" title="Cancel Voice Note">
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                        <div className="flex-1 flex items-center justify-center gap-2.5 text-sm font-semibold text-rose-400">
                                            <span className="relative flex h-3 w-3">
                                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                                                <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500"></span>
                                            </span>
                                            <span>
                                                Recording Voice Note ({Math.floor(recordingSeconds / 60)}:{String(recordingSeconds % 60).padStart(2, '0')})
                                            </span>
                                        </div>
                                        <Button size="sm" variant="destructive" onClick={stopRecording} className="rounded-xl gap-1.5 font-bold">
                                            <Square className="h-3.5 w-3.5" /> Stop & Preview
                                        </Button>
                                    </div>
                                ) : audioBlob ? (
                                    <div className="flex items-center gap-2 bg-indigo-500/10 border border-indigo-500/30 rounded-2xl px-3 py-2">
                                        <Button size="icon" variant="ghost" onClick={() => { setAudioBlob(null); setRecordingSeconds(0); }} className="h-9 w-9 rounded-full text-rose-400 hover:bg-rose-500/20" title="Discard Voice Note">
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                        <audio controls src={URL.createObjectURL(audioBlob)} className="flex-1 h-9" />
                                        <Button size="sm" onClick={handleSendAudio} disabled={isSending} className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold gap-1.5">
                                            {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                                            Send Voice Note
                                        </Button>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2">
                                        <input
                                            ref={imageInputRef}
                                            type="file"
                                            accept="image/*,video/*"
                                            onChange={handleSendMediaFile}
                                            className="hidden"
                                        />
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            onClick={() => imageInputRef.current?.click()}
                                            disabled={isSending}
                                            title="Send Photo or Video"
                                            aria-label="Send Photo or Video"
                                            className="rounded-full shrink-0 text-muted-foreground hover:text-indigo-400"
                                        >
                                            <ImageIcon className="h-5 w-5" />
                                        </Button>
                                        <Input 
                                            placeholder="Type a message or record a voice note..." 
                                            value={newMessage}
                                            onChange={handleTyping}
                                            onKeyDown={(e) => e.key === 'Enter' && !isSending && handleSendMessage()}
                                            disabled={isSending}
                                            className="rounded-full"
                                        />
                                        <Button
                                            size="icon"
                                            variant="outline"
                                            onClick={startRecording}
                                            disabled={isSending}
                                            title="Record Voice Note"
                                            className="rounded-full shrink-0 border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/10"
                                        >
                                            <Mic className="h-5 w-5" />
                                        </Button>
                                        <Button size="icon" onClick={handleSendMessage} disabled={isSending || !newMessage.trim()} className="rounded-full shrink-0">
                                            {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                                        </Button>
                                    </div>
                                )}
                            </CardContent>
                        </>
                    ) : (
                        <div className="flex flex-col items-center justify-center h-full text-center">
                            <MessageSquare className="h-16 w-16 text-muted-foreground/50" />
                            <p className="text-muted-foreground mt-4 font-semibold">Select a conversation</p>
                             <p className="text-muted-foreground text-sm">Choose from your existing conversations to start chatting.</p>
                        </div>
                    )}
                </div>
            </Card>

            {/* Groups Discovery & Create Group Modal from Messages Header */}
            <Dialog open={isGroupsModalOpen} onOpenChange={setIsGroupsModalOpen}>
                <DialogContent className="sm:max-w-md rounded-2xl">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Users className="h-5 w-5 text-primary" />
                            Groups
                        </DialogTitle>
                        <DialogDescription>
                            Do you search existing groups? Find a community below or{' '}
                            <button
                                type="button"
                                onClick={() => {
                                    setIsGroupsModalOpen(false);
                                    setIsCreateGroupOpen(true);
                                }}
                                className="underline underline-offset-4 font-semibold text-primary hover:text-primary/80 cursor-pointer"
                            >
                                Create group
                            </button>
                            .
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-3 pt-1">
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Search your groups or paste a shared group link..."
                                value={groupSearchQuery}
                                onChange={(e) => setGroupSearchQuery(e.target.value)}
                                className="pl-9"
                            />
                        </div>

                        {(() => {
                            const sharedId = parseSharedGroupId(groupSearchQuery);
                            if (!sharedId) return null;
                            return (
                                <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-primary">Shared Group Link Detected</p>
                                        <p className="text-[11px] text-muted-foreground truncate">ID: {sharedId}</p>
                                    </div>
                                    <Button
                                        type="button"
                                        size="sm"
                                        onClick={() => {
                                            setIsGroupsModalOpen(false);
                                            setGroupSearchQuery('');
                                            if (onOpenGroup) {
                                                onOpenGroup(sharedId);
                                            } else if (typeof window !== 'undefined') {
                                                window.location.href = `/?view=group-details&groupId=${encodeURIComponent(sharedId)}`;
                                            }
                                        }}
                                        className="rounded-lg shrink-0 text-xs font-semibold"
                                    >
                                        Open Group
                                    </Button>
                                </div>
                            );
                        })()}

                        <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                            {isLoadingGroups ? (
                                <div className="flex items-center justify-center py-6">
                                    <Loader2 className="h-5 w-5 animate-spin text-primary" />
                                </div>
                            ) : (() => {
                                const q = groupSearchQuery.trim().toLowerCase();
                                const filtered = q
                                    ? availableGroups.filter(
                                          (g) =>
                                              g.name.toLowerCase().includes(q) ||
                                              g.description.toLowerCase().includes(q)
                                      )
                                    : availableGroups;
                                if (filtered.length === 0) {
                                    return (
                                        <p className="text-center text-xs text-muted-foreground py-6">
                                            No existing groups match &ldquo;{groupSearchQuery || 'your search'}&rdquo;.
                                        </p>
                                    );
                                }
                                return filtered.map((group) => {
                                    const isMember = Boolean(user && group.members.includes(user.uid));
                                    return (
                                        <div
                                            key={group.id}
                                            className="flex items-center justify-between gap-3 rounded-xl border border-border/70 p-3 hover:bg-muted/40 transition-colors"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <p className="text-sm font-bold truncate">{group.name}</p>
                                                    <Badge variant="secondary" className="text-[10px] shrink-0">
                                                        {group.memberCount} members
                                                    </Badge>
                                                </div>
                                                <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                                                    {group.description}
                                                </p>
                                            </div>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={isMember ? 'secondary' : 'default'}
                                                disabled={joiningGroupId === group.id}
                                                onClick={() => handleJoinOrOpenGroup(group)}
                                                className="rounded-lg shrink-0 text-xs font-semibold"
                                            >
                                                {joiningGroupId === group.id ? (
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                ) : isMember ? (
                                                    'Open'
                                                ) : (
                                                    'Join'
                                                )}
                                            </Button>
                                        </div>
                                    );
                                });
                            })()}
                        </div>

                        <div className="pt-2 border-t border-border/60 flex items-center justify-between text-xs text-muted-foreground">
                            <span>Want to start your own community?</span>
                            <button
                                type="button"
                                onClick={() => {
                                    setIsGroupsModalOpen(false);
                                    setIsCreateGroupOpen(true);
                                }}
                                className="underline underline-offset-4 font-bold text-primary hover:text-primary/80 cursor-pointer"
                            >
                                Create group
                            </button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {user && (
                <CreateGroupDialog
                    isOpen={isCreateGroupOpen}
                    onOpenChange={setIsCreateGroupOpen}
                    currentUser={
                        (currentUser || {
                            uid: user.uid,
                            name: user.displayName || 'Creator',
                            handle: 'creator',
                            avatarUrl: user.photoURL || '',
                        }) as any
                    }
                    onGroupCreated={(groupId) => {
                        onOpenGroup?.(groupId);
                    }}
                />
            )}
        </main>
    );
}