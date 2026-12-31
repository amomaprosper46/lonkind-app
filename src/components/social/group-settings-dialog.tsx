'use client';

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Crown,
  Loader2,
  Lock,
  MessageSquarePlus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { arrayRemove, arrayUnion, doc, getDoc, increment, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { toast } from '@/hooks/use-toast';
import {
  canManageGroupAdmins,
  canRemoveGroupMember,
  getGroupRoleLabel,
  isGroupAdmin,
  isGroupCreator,
  isGroupModerator,
  type GroupRecord,
  type GroupWritePermission,
} from '@/lib/group-utils';
import type { CurrentUser } from './social-dashboard';

interface MemberProfile {
  uid: string;
  name: string;
  handle: string;
  avatarUrl: string;
}

interface GroupSettingsDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  group: GroupRecord;
  currentUser: CurrentUser;
}

export default function GroupSettingsDialog({
  isOpen,
  onOpenChange,
  group,
  currentUser,
}: GroupSettingsDialogProps) {
  const [membersList, setMembersList] = useState<MemberProfile[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [groupName, setGroupName] = useState(group.name);
  const [groupDescription, setGroupDescription] = useState(group.description);

  const actorUid = currentUser.uid;
  const actorIsCreator = isGroupCreator(group, actorUid);
  const actorIsAdmin = isGroupAdmin(group, actorUid);
  const actorCanManageAdmins = canManageGroupAdmins(group, actorUid);
  const currentWritePerm: GroupWritePermission = group.writePermission || 'everyone';

  useEffect(() => {
    setGroupName(group.name);
    setGroupDescription(group.description);
  }, [group.id, group.name, group.description]);

  const memberIdsKey = (group.members || []).join(',');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsLoadingMembers(true);

    const uniqueIds = Array.from(new Set([group.createdBy, ...(group.members || [])].filter(Boolean))).slice(0, 120);

    Promise.all(
      uniqueIds.map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'users', uid));
          if (snap.exists()) {
            const d = snap.data() || {};
            return {
              uid,
              name: String(d.name || 'Lonkind Member'),
              handle: String(d.handle || uid.slice(0, 8)),
              avatarUrl: String(d.avatarUrl || ''),
            };
          }
        } catch {
          // Ignore single profile read error
        }
        return {
          uid,
          name: uid === actorUid ? currentUser.name : 'Lonkind Member',
          handle: uid === actorUid ? currentUser.handle : uid.slice(0, 8),
          avatarUrl: uid === actorUid ? currentUser.avatarUrl : '',
        };
      })
    )
      .then((profiles) => {
        if (cancelled) return;
        profiles.sort((a, b) => {
          if (a.uid === group.createdBy) return -1;
          if (b.uid === group.createdBy) return 1;
          const aAdmin = isGroupAdmin(group, a.uid) ? 1 : isGroupModerator(group, a.uid) ? 0.5 : 0;
          const bAdmin = isGroupAdmin(group, b.uid) ? 1 : isGroupModerator(group, b.uid) ? 0.5 : 0;
          return bAdmin - aAdmin;
        });
        setMembersList(profiles);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMembers(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, memberIdsKey, group.createdBy, actorUid, currentUser.name, currentUser.handle, currentUser.avatarUrl]);

  const handleSaveDetails = async () => {
    if (!actorIsAdmin) return;
    const cleanName = groupName.trim();
    const cleanDesc = groupDescription.trim();
    if (cleanName.length < 2) {
      toast({ variant: 'destructive', title: 'Invalid Name', description: 'Group name must be at least 2 characters.' });
      return;
    }
    setIsSavingConfig(true);
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        name: cleanName,
        description: cleanDesc,
        isPrivate: true,
        updatedAt: serverTimestamp(),
      });
      toast({ title: 'Group Updated', description: 'Group details saved.' });
    } catch (err) {
      console.error('Error saving group details:', err);
      toast({ variant: 'destructive', title: 'Update Failed', description: 'Could not save group settings.' });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleToggleWritePermission = async (nextPermission: GroupWritePermission) => {
    if (!actorIsAdmin || nextPermission === currentWritePerm) return;
    setIsSavingConfig(true);
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        writePermission: nextPermission,
        updatedAt: serverTimestamp(),
      });
      toast({
        title: nextPermission === 'admins_only' ? 'Messaging Restricted' : 'Everyone Can Message',
        description:
          nextPermission === 'admins_only'
            ? 'Only group admins and moderators can write now.'
            : 'All group members can now write messages.',
      });
    } catch (err) {
      console.error('Error updating writePermission:', err);
      toast({ variant: 'destructive', title: 'Permission Error', description: 'Could not update messaging rule.' });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleToggleMessagingBox = async () => {
    if (!actorIsAdmin) return;
    const nextState = !group.messagingBoxCreated;
    setIsSavingConfig(true);
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        messagingBoxCreated: nextState,
        ...(nextState ? { messagingBoxCreatedBy: actorUid, messagingBoxCreatedAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp(),
      });
      toast({
        title: nextState ? 'Group Messaging Box Created' : 'Messaging Box Hidden',
        description: nextState
          ? 'Members can now start messaging inside the group.'
          : 'Group messaging box has been paused.',
      });
    } catch (err) {
      console.error('Error toggling messaging box:', err);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update messaging box state.' });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleToggleAdmin = async (member: MemberProfile) => {
    // Only the user who created the group can promote/demote other admins; creator cannot be demoted
    if (!actorCanManageAdmins || member.uid === group.createdBy) return;
    const currentlyAdmin = Array.isArray(group.admins) && group.admins.includes(member.uid);
    setBusyUid(member.uid);
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        admins: currentlyAdmin ? arrayRemove(member.uid) : arrayUnion(member.uid),
        updatedAt: serverTimestamp(),
      });
      toast({
        title: currentlyAdmin ? 'Admin Removed' : 'Admin Appointed',
        description: currentlyAdmin
          ? `${member.name} is no longer a group admin.`
          : `${member.name} can now manage members and host group calls.`,
      });
    } catch (err) {
      console.error('Error toggling admin role:', err);
      toast({ variant: 'destructive', title: 'Role Error', description: 'Only the group creator can change admins.' });
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleModerator = async (member: MemberProfile) => {
    if (!actorIsAdmin || member.uid === group.createdBy) return;
    const currentlyMod = Array.isArray(group.moderators) && group.moderators.includes(member.uid);
    setBusyUid(member.uid);
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        moderators: currentlyMod ? arrayRemove(member.uid) : arrayUnion(member.uid),
        updatedAt: serverTimestamp(),
      });
      toast({
        title: currentlyMod ? 'Moderator Removed' : 'Moderator Added',
        description: currentlyMod
          ? `${member.name} removed from moderators.`
          : `${member.name} can now write even when messaging is restricted to Admins & Moderators.`,
      });
    } catch (err) {
      console.error('Error toggling moderator:', err);
      toast({ variant: 'destructive', title: 'Role Error', description: 'Could not update moderator role.' });
    } finally {
      setBusyUid(null);
    }
  };

  const handleRemoveMember = async (member: MemberProfile) => {
    if (!canRemoveGroupMember(group, actorUid, member.uid)) {
      toast({
        variant: 'destructive',
        title: 'Protected Role',
        description: 'Group admins cannot remove the creator of the group.',
      });
      return;
    }
    setBusyUid(member.uid);
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        members: arrayRemove(member.uid),
        admins: arrayRemove(member.uid),
        moderators: arrayRemove(member.uid),
        memberCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      toast({
        title: 'Member Removed',
        description: `${member.name} has been removed from ${group.name}.`,
      });
    } catch (err) {
      console.error('Error removing member:', err);
      toast({ variant: 'destructive', title: 'Remove Failed', description: 'Could not remove this user.' });
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Group Settings &amp; Roles
          </DialogTitle>
          <DialogDescription>
            Private link-only group. Control messaging rules, group admins, moderators, and members.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pt-2">
          {/* Privacy Status Notice */}
          <div className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-muted/40 p-3 text-xs">
            <Lock className="h-4 w-4 text-primary shrink-0" />
            <span>
              <strong>Invite-Only Privacy:</strong> Only people with a shared group link or invite can find and join this group.
            </span>
          </div>

          {/* Messaging Rules & Messaging Box Toggle (Admins & Creator) */}
          {actorIsAdmin && (
            <div className="space-y-3 rounded-xl border border-border/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold">Who can send messages</h3>
                  <p className="text-xs text-muted-foreground">
                    Stop everyone from writing or allow only Admins &amp; Moderators.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={isSavingConfig}
                  variant={currentWritePerm === 'everyone' ? 'default' : 'outline'}
                  onClick={() => handleToggleWritePermission('everyone')}
                  className="justify-start gap-2"
                >
                  <Users className="h-4 w-4" />
                  Everyone in Group
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isSavingConfig}
                  variant={currentWritePerm === 'admins_only' ? 'default' : 'outline'}
                  onClick={() => handleToggleWritePermission('admins_only')}
                  className="justify-start gap-2"
                >
                  <ShieldAlert className="h-4 w-4" />
                  Only Admins &amp; Mods
                </Button>
              </div>

              <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Group Messaging Box</p>
                  <p className="text-xs text-muted-foreground">
                    {group.messagingBoxCreated
                      ? 'Active — members can message inside this group.'
                      : 'Not created yet — create it so everyone can start messaging.'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={isSavingConfig}
                  variant={group.messagingBoxCreated ? 'secondary' : 'default'}
                  onClick={handleToggleMessagingBox}
                >
                  <MessageSquarePlus className="mr-1.5 h-4 w-4" />
                  {group.messagingBoxCreated ? 'Pause Chat Box' : 'Create Messaging Box'}
                </Button>
              </div>
            </div>
          )}

          {/* Edit Group Details (Admins & Creator) */}
          {actorIsAdmin && (
            <div className="space-y-2.5 rounded-xl border border-border/70 p-4">
              <h3 className="text-sm font-bold">Group Info</h3>
              <Input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group name"
                maxLength={80}
              />
              <Textarea
                value={groupDescription}
                onChange={(e) => setGroupDescription(e.target.value)}
                placeholder="Group description"
                rows={2}
                maxLength={400}
              />
              <div className="flex justify-end">
                <Button type="button" size="sm" onClick={handleSaveDetails} disabled={isSavingConfig}>
                  {isSavingConfig && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  Save Info
                </Button>
              </div>
            </div>
          )}

          {/* Members & Role Management */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">
                Members ({group.members?.length || membersList.length})
              </h3>
              {!actorIsCreator && actorIsAdmin && (
                <span className="text-[11px] text-muted-foreground">
                  Creator is protected and only they can assign Admins
                </span>
              )}
            </div>

            {isLoadingMembers ? (
              <div className="flex justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {membersList.map((member) => {
                  const roleLabel = getGroupRoleLabel(group, member.uid);
                  const memberIsCreator = member.uid === group.createdBy;
                  const memberIsAdmin = Array.isArray(group.admins) && group.admins.includes(member.uid);
                  const memberIsMod = Array.isArray(group.moderators) && group.moderators.includes(member.uid);
                  const canRemove = canRemoveGroupMember(group, actorUid, member.uid);
                  const isBusy = busyUid === member.uid;

                  return (
                    <div
                      key={member.uid}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 p-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar className="h-9 w-9 shrink-0">
                          <AvatarImage src={member.avatarUrl} alt={member.name} />
                          <AvatarFallback>{member.name.charAt(0)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold truncate">{member.name}</span>
                            {memberIsCreator ? (
                              <Badge className="text-[10px] gap-1 bg-amber-500/20 text-amber-400 border-amber-500/40">
                                <Crown className="h-3 w-3" /> Creator
                              </Badge>
                            ) : roleLabel === 'Admin' ? (
                              <Badge variant="secondary" className="text-[10px] gap-1 text-primary">
                                <ShieldCheck className="h-3 w-3" /> Admin
                              </Badge>
                            ) : roleLabel === 'Moderator' ? (
                              <Badge variant="outline" className="text-[10px] gap-1">
                                <Shield className="h-3 w-3" /> Mod
                              </Badge>
                            ) : null}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">@{member.handle}</p>
                        </div>
                      </div>

                      {!memberIsCreator && actorIsAdmin && member.uid !== actorUid && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Only Group Creator can add or remove Admins */}
                          {actorCanManageAdmins && (
                            <Button
                              type="button"
                              size="sm"
                              variant={memberIsAdmin ? 'secondary' : 'outline'}
                              disabled={isBusy}
                              onClick={() => handleToggleAdmin(member)}
                              className="h-7 px-2 text-[11px]"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : memberIsAdmin ? (
                                'Remove Admin'
                              ) : (
                                'Make Admin'
                              )}
                            </Button>
                          )}

                          {/* Creator or Admins can toggle Moderator status */}
                          {!memberIsAdmin && (
                            <Button
                              type="button"
                              size="sm"
                              variant={memberIsMod ? 'secondary' : 'outline'}
                              disabled={isBusy}
                              onClick={() => handleToggleModerator(member)}
                              className="h-7 px-2 text-[11px]"
                            >
                              {memberIsMod ? 'Remove Mod' : 'Make Mod'}
                            </Button>
                          )}

                          {canRemove && (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              disabled={isBusy}
                              onClick={() => handleRemoveMember(member)}
                              aria-label={`Remove ${member.name} from group`}
                              className="h-7 px-2 text-[11px]"
                            >
                              <UserMinus className="h-3.5 w-3.5 mr-1" /> Remove
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
