'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { runPrePublishSafetyCheck } from '@/lib/pre-publish-moderation-client';
import { BadgeCheck, Loader2, MessageSquare, Send, Sparkles, Trash2 } from 'lucide-react';
import type { CurrentUser } from './social-dashboard';

export interface HangoutRoomSpec {
  id: string;
  label: string;
  emoji: string;
  tagline: string;
}

export const HANGOUT_ROOMS: HangoutRoomSpec[] = [
  {
    id: 'naija-global-gist',
    label: 'Gist & Trending',
    emoji: '🌍',
    tagline: 'Daily gist, hot takes & real talk with the whole community',
  },
  {
    id: 'music-afrobeats',
    label: 'Music & Afrobeats',
    emoji: '🎵',
    tagline: 'Drop playlists, new tracks, artist debates & beats',
  },
  {
    id: 'football-banter',
    label: 'Football & Sports',
    emoji: '⚽',
    tagline: 'Matchdays, goals, Premier League & Super Eagles banter',
  },
  {
    id: 'comedy-memes',
    label: 'Comedy & Memes',
    emoji: '😂',
    tagline: 'Skits, funny clips, jokes & daily laughs',
  },
  {
    id: 'tech-hustle',
    label: 'Tech & Hustle',
    emoji: '💡',
    tagline: 'Side hustles, AI tools, coding & creator tips',
  },
];

interface HangoutMessageDoc {
  id: string;
  senderId: string;
  senderName: string;
  senderHandle: string;
  senderAvatar?: string;
  isProfessional?: boolean;
  text: string;
  createdAtMs?: number;
}

export default function TopicHangoutsView({
  currentUser,
  onRequireAuth,
}: {
  currentUser?: CurrentUser | null;
  onRequireAuth?: () => void;
}) {
  const [activeRoomId, setActiveRoomId] = useState<string>(HANGOUT_ROOMS[0].id);
  const [messages, setMessages] = useState<HangoutMessageDoc[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const listEndRef = useRef<HTMLDivElement>(null);

  const activeRoom = HANGOUT_ROOMS.find((r) => r.id === activeRoomId) || HANGOUT_ROOMS[0];

  useEffect(() => {
    setIsLoading(true);
    const msgsQ = query(
      collection(db, 'hangout_rooms', activeRoomId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );

    const unsub = onSnapshot(
      msgsQ,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<HangoutMessageDoc, 'id'>),
          }))
          .reverse();
        setMessages(docs);
        setIsLoading(false);
      },
      () => {
        setIsLoading(false);
      }
    );

    return () => unsub();
  }, [activeRoomId]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!currentUser?.uid) {
      onRequireAuth?.();
      return;
    }

    const text = draft.trim();
    if (!text) return;
    if (text.length > 500) {
      toast({
        variant: 'destructive',
        title: 'Message too long',
        description: 'Hangout messages must be 500 characters or less.',
      });
      return;
    }

    setIsSending(true);
    try {
      const safety = await runPrePublishSafetyCheck('comment', text, false);
      if (!safety.allowed) {
        toast({
          variant: 'destructive',
          title: 'Blocked by Safety Filter',
          description: safety.reason || 'This message violates Lonkind Community Rules.',
        });
        return;
      }

      await addDoc(collection(db, 'hangout_rooms', activeRoomId, 'messages'), {
        senderId: currentUser.uid,
        senderName: currentUser.name || 'Member',
        senderHandle: currentUser.handle || 'member',
        senderAvatar: currentUser.avatarUrl || '',
        isProfessional: Boolean(currentUser.isProfessional),
        text,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch {
      toast({
        variant: 'destructive',
        title: 'Send Failed',
        description: 'Could not send message right now. Please try again.',
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!currentUser?.uid) return;
    try {
      await deleteDoc(doc(db, 'hangout_rooms', activeRoomId, 'messages', msgId));
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not delete message.' });
    }
  };

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl border-indigo-500/25 bg-gradient-to-r from-indigo-500/[0.08] via-card to-emerald-500/[0.06]">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <CardTitle className="text-lg font-black flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-indigo-400" />
                Community Hangouts
              </CardTitle>
              <CardDescription className="text-xs">
                Jump into live public topic rooms and meet everyday people on Lonkind right away.
              </CardDescription>
            </div>
            <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30 font-bold text-[11px]">
              <Sparkles className="h-3 w-3 mr-1" />
              Open 24/7
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {HANGOUT_ROOMS.map((room) => {
              const active = room.id === activeRoomId;
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => setActiveRoomId(room.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-all flex items-center gap-1.5 ${
                    active
                      ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                      : 'bg-background/70 border-border/70 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{room.emoji}</span>
                  <span>{room.label}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-2xl border-border/70 overflow-hidden shadow-sm">
        <CardHeader className="py-3 px-4 border-b border-border/60 bg-muted/20">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold text-sm flex items-center gap-1.5">
                <span>{activeRoom.emoji}</span>
                <span>{activeRoom.label}</span>
              </p>
              <p className="text-[11px] text-muted-foreground truncate">{activeRoom.tagline}</p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0 flex flex-col h-[420px]">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {isLoading ? (
              <div className="h-full flex items-center justify-center text-muted-foreground text-xs gap-2">
                <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
                Loading room messages...
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground px-4">
                <p className="text-sm font-bold text-foreground">
                  {activeRoom.emoji} Start the conversation in {activeRoom.label}
                </p>
                <p className="text-xs mt-1">
                  Say hello, drop a hot take, or share what you are up to today!
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isOwn = currentUser?.uid && msg.senderId === currentUser.uid;
                return (
                  <div key={msg.id} className="flex items-start gap-2.5 group">
                    <Link href={`/profile/${encodeURIComponent(msg.senderHandle || 'member')}`}>
                      <Avatar className="h-8 w-8 border border-border shrink-0">
                        <AvatarImage src={msg.senderAvatar} alt={msg.senderName} />
                        <AvatarFallback className="text-xs font-bold bg-indigo-600 text-white">
                          {(msg.senderName || 'M').charAt(0)}
                        </AvatarFallback>
                      </Avatar>
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Link
                          href={`/profile/${encodeURIComponent(msg.senderHandle || 'member')}`}
                          className="text-xs font-bold hover:underline flex items-center gap-1"
                        >
                          <span>{msg.senderName}</span>
                          {msg.isProfessional && (
                            <BadgeCheck className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                          )}
                        </Link>
                        <span className="text-[11px] text-muted-foreground">@{msg.senderHandle}</span>
                      </div>
                      <p className="text-sm text-foreground/95 break-words mt-0.5 leading-snug">
                        {msg.text}
                      </p>
                    </div>
                    {isOwn && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(msg.id)}
                        title="Delete message"
                        className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive p-1 transition-opacity"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          <form
            onSubmit={handleSend}
            className="p-3 border-t border-border/60 bg-background/80 flex items-center gap-2"
          >
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              placeholder={
                currentUser?.uid
                  ? `Message ${activeRoom.label}...`
                  : 'Sign in to join the conversation...'
              }
              onFocus={() => {
                if (!currentUser?.uid) onRequireAuth?.();
              }}
              className="h-10 rounded-xl text-sm"
            />
            <Button
              type="submit"
              disabled={isSending || (Boolean(currentUser?.uid) && !draft.trim())}
              className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold shrink-0"
            >
              {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
