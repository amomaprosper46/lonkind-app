'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Check,
  Copy,
  Loader2,
  Search,
  Send,
  Share2,
  UserPlus,
} from 'lucide-react';
import { addDoc, arrayUnion, collection, doc, increment, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { toast } from '@/hooks/use-toast';
import { sendClientPushNotification } from '@/lib/push-client';
import { buildGroupInviteUrl, isGroupAdmin, type GroupRecord } from '@/lib/group-utils';
import type { CurrentUser } from './social-dashboard';

interface LonkindPerson {
  uid: string;
  name: string;
  handle: string;
  avatarUrl: string;
}

interface GroupInviteDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  group: GroupRecord;
  currentUser: CurrentUser;
}

function legacyCopyText(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const prevFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    prevFocus?.focus?.({ preventScroll: true });
  }
}

export default function GroupInviteDialog({
  isOpen,
  onOpenChange,
  group,
  currentUser,
}: GroupInviteDialogProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LonkindPerson[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [sentInviteUids, setSentInviteUids] = useState<Set<string>>(new Set());
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [copyStatusText, setCopyStatusText] = useState('');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const inviteUrl = buildGroupInviteUrl(group.id);
  const actorIsAdmin = isGroupAdmin(group, currentUser.uid);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const clean = searchQuery.trim();
    if (!clean) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch('/api/explore/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: clean, scope: 'people', limit: 12 }),
        });
        const data = await res.json();
        setSearchResults(Array.isArray(data?.users) ? data.users : []);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [isOpen, searchQuery]);

  const handleCopyLink = async () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    let ok = false;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      ok = true;
    } catch {
      ok = legacyCopyText(inviteUrl);
    }
    setCopyStatusText(ok ? 'Copied' : 'Copy failed');
    if (ok) {
      toast({ title: 'Group Link Copied', description: 'Share this link anywhere to invite people.' });
    }
    copyTimerRef.current = setTimeout(() => setCopyStatusText(''), 2200);
  };

  const handleShareNative = async () => {
    const shareText = `Join "${group.name}" on Lonkind: ${inviteUrl}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${group.name} on Lonkind`,
          text: `Join my group "${group.name}" on Lonkind`,
          url: inviteUrl,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleCopyLink();
    if (typeof window !== 'undefined') {
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
    }
  };

  const handleInviteOrAddPerson = async (person: LonkindPerson, mode: 'invite' | 'add') => {
    setBusyUid(person.uid);
    try {
      if (mode === 'add' && actorIsAdmin) {
        await updateDoc(doc(db, 'groups', group.id), {
          members: arrayUnion(person.uid),
          memberCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, 'groups', group.id), {
          invitedUids: arrayUnion(person.uid),
        }).catch(() => {});
      }

      await addDoc(collection(db, 'users', person.uid, 'notifications'), {
        type: 'group_invite',
        fromUser: {
          uid: currentUser.uid,
          name: currentUser.name,
          handle: currentUser.handle,
          avatarUrl: currentUser.avatarUrl,
        },
        groupId: group.id,
        groupName: group.name,
        message:
          mode === 'add' && actorIsAdmin
            ? `${currentUser.name} added you to ${group.name}.`
            : `${currentUser.name} invited you to join ${group.name}.`,
        timestamp: serverTimestamp(),
        read: false,
      });

      sendClientPushNotification(
        person.uid,
        `${currentUser.name} invited you to ${group.name}`,
        mode === 'add' && actorIsAdmin
          ? `You were added to ${group.name}. Tap to open.`
          : `Tap to open and join ${group.name} on Lonkind.`,
        {
          url: `/?view=group-details&groupId=${encodeURIComponent(group.id)}`,
          type: 'group_invite',
          groupId: group.id,
          groupName: group.name,
        }
      ).catch(() => {});

      setSentInviteUids((prev) => new Set(prev).add(person.uid));
      toast({
        title: mode === 'add' && actorIsAdmin ? 'Member Added' : 'Invite Sent',
        description:
          mode === 'add' && actorIsAdmin
            ? `${person.name} was added to ${group.name}.`
            : `Invited ${person.name} to ${group.name}.`,
      });
    } catch (err) {
      console.error('Error inviting user to group:', err);
      toast({ variant: 'destructive', title: 'Invite Failed', description: 'Could not invite user right now.' });
    } finally {
      setBusyUid(null);
    }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`Join "${group.name}" on Lonkind: ${inviteUrl}`)}`;
  const xShareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(`Join "${group.name}" on Lonkind`)}&url=${encodeURIComponent(inviteUrl)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${encodeURIComponent(`Join "${group.name}" on Lonkind`)}`;

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-primary" />
            Invite &amp; Share Group Link
          </DialogTitle>
          <DialogDescription>
            Invite people directly from Lonkind or share this private link to WhatsApp, X, Telegram, and other apps.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pt-2">
          {/* Shareable Link Box */}
          <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/30 p-3.5">
            <label htmlFor="group-invite-link" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Shareable Group Link
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="group-invite-link"
                readOnly
                value={inviteUrl}
                className="text-xs font-mono bg-background"
                onClick={(e) => e.currentTarget.select()}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={handleCopyLink}
                aria-label="Copy group invite link"
                className="min-w-[84px] shrink-0 gap-1.5"
              >
                {copyStatusText === 'Copied' ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                {copyStatusText || 'Copy'}
              </Button>
              <span role="status" className="sr-only">
                {copyStatusText}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" size="sm" onClick={handleShareNative} className="gap-1.5">
                <Share2 className="h-3.5 w-3.5" /> Share to Other Apps
              </Button>
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                <Button type="button" size="sm" variant="outline" className="text-xs">
                  WhatsApp
                </Button>
              </a>
              <a href={xShareUrl} target="_blank" rel="noopener noreferrer">
                <Button type="button" size="sm" variant="outline" className="text-xs">
                  X
                </Button>
              </a>
              <a href={telegramUrl} target="_blank" rel="noopener noreferrer">
                <Button type="button" size="sm" variant="outline" className="text-xs">
                  Telegram
                </Button>
              </a>
            </div>
          </div>

          {/* Search & Invite Lonkind Users */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold">Add or Invite from Lonkind</h3>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Lonkind users by name or @handle..."
                className="pl-9"
              />
            </div>

            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {isSearching ? (
                <div className="flex justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                </div>
              ) : searchQuery.trim() && searchResults.length === 0 ? (
                <p className="text-center text-xs text-muted-foreground py-6">
                  No Lonkind users found for &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : !searchQuery.trim() ? (
                <p className="text-center text-xs text-muted-foreground py-5">
                  Type a friend’s name or @handle above to invite them into this group.
                </p>
              ) : (
                searchResults.map((person) => {
                  const alreadyMember = Array.isArray(group.members) && group.members.includes(person.uid);
                  const alreadySent = sentInviteUids.has(person.uid);
                  const isBusy = busyUid === person.uid;

                  return (
                    <div
                      key={person.uid}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar className="h-9 w-9 shrink-0">
                          <AvatarImage src={person.avatarUrl} alt={person.name} />
                          <AvatarFallback>{person.name.charAt(0)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{person.name}</p>
                          <p className="text-xs text-muted-foreground truncate">@{person.handle}</p>
                        </div>
                      </div>

                      {alreadyMember ? (
                        <Badge variant="secondary" className="text-[11px] shrink-0">
                          In Group
                        </Badge>
                      ) : alreadySent ? (
                        <Badge variant="outline" className="text-[11px] text-emerald-500 shrink-0">
                          Invited
                        </Badge>
                      ) : (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {actorIsAdmin && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleInviteOrAddPerson(person, 'add')}
                              className="h-7 px-2.5 text-xs"
                            >
                              {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Add'}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant={actorIsAdmin ? 'outline' : 'default'}
                            disabled={isBusy}
                            onClick={() => handleInviteOrAddPerson(person, 'invite')}
                            className="h-7 px-2.5 text-xs gap-1"
                          >
                            <Send className="h-3 w-3" /> Invite
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
