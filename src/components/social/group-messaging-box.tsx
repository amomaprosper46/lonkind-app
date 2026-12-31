'use client';

import React, { useEffect, useRef, useState } from 'react';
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
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Crown,
  Loader2,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import {
  canWriteInGroup,
  getGroupRoleLabel,
  isGroupAdmin,
  isGroupModerator,
  type GroupRecord,
} from '@/lib/group-utils';
import type { CurrentUser } from './social-dashboard';

export interface GroupChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderHandle: string;
  senderAvatar: string;
  text: string;
  timestamp: any;
}

interface GroupMessagingBoxProps {
  group: GroupRecord;
  currentUser: CurrentUser;
  focusTrigger?: number;
}

export default function GroupMessagingBox({
  group,
  currentUser,
  focusTrigger = 0,
}: GroupMessagingBoxProps) {
  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [isTogglingLock, setIsTogglingLock] = useState(false);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const actorIsAdmin = isGroupAdmin(group, currentUser.uid);
  const actorCanModerate = isGroupModerator(group, currentUser.uid);
  const userCanWrite = canWriteInGroup(group, currentUser.uid);
  const isAdminsOnly = group.writePermission === 'admins_only';

  useEffect(() => {
    if (!group.messagingBoxCreated) {
      setMessages([]);
      return;
    }

    const messagesQ = query(
      collection(db, 'groups', group.id, 'messages'),
      orderBy('timestamp', 'asc'),
      limit(120)
    );

    const unsub = onSnapshot(
      messagesQ,
      (snap) => {
        setMessages(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<GroupChatMessage, 'id'>),
          }))
        );
      },
      (err) => {
        console.warn('[GroupMessagingBox] Listener warning:', err);
      }
    );

    return () => unsub();
  }, [group.id, group.messagingBoxCreated]);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  useEffect(() => {
    if (focusTrigger > 0 && group.messagingBoxCreated && userCanWrite) {
      inputRef.current?.focus();
    }
  }, [focusTrigger, group.messagingBoxCreated, userCanWrite]);

  const handleCreateMessagingBox = async () => {
    if (!actorIsAdmin) return;
    setIsActivating(true);
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        messagingBoxCreated: true,
        messagingBoxCreatedBy: currentUser.uid,
        messagingBoxCreatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      toast({
        title: 'Messaging Box Created',
        description: 'Anyone in the group can now start messaging here.',
      });
    } catch (err) {
      console.error('Error activating messaging box:', err);
      toast({
        variant: 'destructive',
        title: 'Failed to Create Box',
        description: 'Could not enable the group messaging box.',
      });
    } finally {
      setIsActivating(false);
    }
  };

  const handleToggleLock = async () => {
    if (!actorIsAdmin) return;
    const nextPerm = isAdminsOnly ? 'everyone' : 'admins_only';
    setIsTogglingLock(true);
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        writePermission: nextPerm,
        updatedAt: serverTimestamp(),
      });
      toast({
        title: nextPerm === 'admins_only' ? 'Locked to Admins & Mods' : 'Everyone Can Message',
        description:
          nextPerm === 'admins_only'
            ? 'Regular members can read, while only Admins & Moderators can write.'
            : 'All group members can now send messages.',
      });
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update write setting.' });
    } finally {
      setIsTogglingLock(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || !userCanWrite || isSending) return;
    setIsSending(true);
    try {
      await addDoc(collection(db, 'groups', group.id, 'messages'), {
        senderId: currentUser.uid,
        senderName: currentUser.name,
        senderHandle: currentUser.handle,
        senderAvatar: currentUser.avatarUrl || '',
        text: clean.slice(0, 1500),
        timestamp: serverTimestamp(),
      });
      setDraft('');
    } catch (err) {
      console.error('Error sending group message:', err);
      toast({
        variant: 'destructive',
        title: 'Message Blocked',
        description: isAdminsOnly
          ? 'Only admins and moderators can write in this group right now.'
          : 'Could not send message. Please try again.',
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    try {
      await deleteDoc(doc(db, 'groups', group.id, 'messages', msgId));
    } catch {
      toast({ variant: 'destructive', title: 'Delete Failed', description: 'Could not delete message.' });
    }
  };

  if (!group.messagingBoxCreated) {
    return (
      <Card className="mb-6 border-dashed">
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-primary" />
            Group Messaging Box
          </CardTitle>
          <CardDescription>
            {actorIsAdmin
              ? 'Create the group messaging box so all members in this group can chat in real time.'
              : 'An admin has not created the messaging box for this group yet.'}
          </CardDescription>
        </CardHeader>
        {actorIsAdmin && (
          <CardContent className="pt-0">
            <Button type="button" onClick={handleCreateMessagingBox} disabled={isActivating}>
              {isActivating ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <MessageSquarePlus className="mr-2 h-4 w-4" />
              )}
              Create Messaging Box
            </Button>
          </CardContent>
        )}
      </Card>
    );
  }

  return (
    <Card id="group-messaging-box" className="mb-6">
      <CardHeader className="pb-3 border-b border-border/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-primary" />
              Group Messaging Box
              {isAdminsOnly && (
                <Badge variant="outline" className="text-[11px] gap-1 text-amber-500 border-amber-500/40">
                  <Lock className="h-3 w-3" /> Admins &amp; Mods Only
                </Badge>
              )}
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              {isAdminsOnly
                ? 'Only the Creator, Admins, and Moderators can write here right now.'
                : 'Open chat — anyone in this group can write messages.'}
            </CardDescription>
          </div>
          {actorIsAdmin && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isTogglingLock}
              onClick={handleToggleLock}
              className="gap-1.5 text-xs"
            >
              {isAdminsOnly ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              {isAdminsOnly ? 'Allow Everyone' : 'Admins & Mods Only'}
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-4 space-y-3">
        <div className="h-72 overflow-y-auto space-y-2.5 pr-1">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground text-xs gap-1">
              <MessageSquare className="h-7 w-7 opacity-40" />
              <p>No messages yet. Say hello to the group!</p>
            </div>
          ) : (
            messages.map((msg) => {
              const isOwn = msg.senderId === currentUser.uid;
              const role = getGroupRoleLabel(group, msg.senderId);
              const canDelete = isOwn || actorCanModerate;
              const msgTime = msg.timestamp?.toDate
                ? msg.timestamp.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : '';

              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-2.5 ${isOwn ? 'flex-row-reverse text-right' : ''}`}
                >
                  <Avatar className="h-8 w-8 shrink-0">
                    <AvatarImage src={msg.senderAvatar} alt={msg.senderName} />
                    <AvatarFallback>{msg.senderName?.charAt(0) || '?'}</AvatarFallback>
                  </Avatar>
                  <div className={`max-w-[78%] space-y-1 ${isOwn ? 'items-end' : 'items-start'}`}>
                    <div className={`flex items-center gap-1.5 text-[11px] text-muted-foreground ${isOwn ? 'justify-end' : ''}`}>
                      <span className="font-semibold text-foreground">{msg.senderName}</span>
                      {role === 'Creator' && (
                        <Badge variant="outline" className="h-4 px-1 text-[9px] gap-0.5 text-amber-500 border-amber-500/40">
                          <Crown className="h-2.5 w-2.5" /> Creator
                        </Badge>
                      )}
                      {role === 'Admin' && (
                        <Badge variant="outline" className="h-4 px-1 text-[9px] gap-0.5 text-primary">
                          <ShieldCheck className="h-2.5 w-2.5" /> Admin
                        </Badge>
                      )}
                      {role === 'Moderator' && (
                        <Badge variant="outline" className="h-4 px-1 text-[9px] gap-0.5">
                          <Shield className="h-2.5 w-2.5" /> Mod
                        </Badge>
                      )}
                      {msgTime && <span>{msgTime}</span>}
                    </div>
                    <div className={`flex items-center gap-1.5 ${isOwn ? 'flex-row-reverse' : ''}`}>
                      <div
                        className={`rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words ${
                          isOwn ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
                        }`}
                      >
                        {msg.text}
                      </div>
                      {canDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteMessage(msg.id)}
                          aria-label="Delete message"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={scrollBottomRef} />
        </div>

        {userCanWrite ? (
          <form onSubmit={handleSend} className="flex items-center gap-2 pt-2 border-t border-border/60">
            <Input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Write a message to the group..."
              disabled={isSending}
              maxLength={1500}
            />
            <Button type="submit" size="icon" disabled={isSending || !draft.trim()} aria-label="Send group message">
              {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        ) : (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-300 flex items-center gap-2">
            <Lock className="h-4 w-4 shrink-0" />
            <span>Only group admins and moderators can send messages right now.</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
