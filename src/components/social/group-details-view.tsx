'use client';

import React, { useState, useEffect } from 'react';
import {
  doc,
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  addDoc,
  serverTimestamp,
  updateDoc,
  arrayUnion,
  arrayRemove,
  increment,
} from 'firebase/firestore';
import { db, storage } from '@/lib/firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import {
  Loader2,
  Users,
  UserPlus,
  Mail,
  Settings,
  PhoneCall,
  Video,
  Share2,
  Lock,
  Radio,
  Crown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { isPermissionGrantedSilently } from '@/lib/lonkind-permissions';
import { sendClientPushNotification } from '@/lib/push-client';
import CreatePostCard from './create-post-card';
import PostCard from './post-card';
import type { Post, ReactionType } from './post-card';
import type { CurrentUser } from './social-dashboard';
import type { Group } from './groups-view';
import ngeohash from 'ngeohash';
import { compressImage } from '@/lib/image-compression';
import { runPrePublishSafetyCheck } from '@/lib/pre-publish-moderation-client';
import {
  canWriteInGroup,
  getGroupRoleLabel,
  isGroupAdmin,
  isGroupCreator,
  type GroupActiveCall,
} from '@/lib/group-utils';
import GroupSettingsDialog from './group-settings-dialog';
import GroupInviteDialog from './group-invite-dialog';
import GroupMessagingBox from './group-messaging-box';
import GroupCallDialog from './group-call-dialog';

interface NewPostMedia {
  file: File;
  url: string;
  type: 'image' | 'video';
}

interface GroupDetailsViewProps {
  groupId: string;
  onBack?: () => void;
  currentUser: CurrentUser;
  onReact: (postId: string, reaction: ReactionType, authorUid: string) => void;
  onComment: (post: Post) => void;
  onSavePost: (postId: string) => void;
  onDeletePost: (postId: string) => void;
  userReactions: Map<string, ReactionType>;
  savedPostIds: Set<string>;
}

const getUserLocation = async (): Promise<GeolocationPosition> => {
  const alreadyGranted = await isPermissionGrantedSilently('location');
  if (!alreadyGranted) {
    throw new Error('Location permission not enabled yet.');
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser.'));
    } else {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        timeout: 10000,
      });
    }
  });
};

export default function GroupDetailsView({
  groupId,
  onBack,
  currentUser,
  onReact,
  onComment,
  onSavePost,
  onDeletePost,
  userReactions,
  savedPostIds,
}: GroupDetailsViewProps) {
  const [group, setGroup] = useState<Group | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [newPostContent, setNewPostContent] = useState('');
  const [newPostMedia, setNewPostMedia] = useState<NewPostMedia | null>(null);
  const [newPostMusic, setNewPostMusic] = useState<{ title: string; url: string } | null>(null);
  const [isCreatingPost, setIsCreatingPost] = useState(false);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [isInGroupCall, setIsInGroupCall] = useState(false);
  const [isStartingCall, setIsStartingCall] = useState(false);
  const [chatFocusCounter, setChatFocusCounter] = useState(0);

  useEffect(() => {
    setIsLoading(true);
    const groupRef = doc(db, 'groups', groupId);

    const unsubscribeGroup = onSnapshot(groupRef, (docSnap) => {
      if (docSnap.exists()) {
        setGroup({ id: docSnap.id, ...docSnap.data() } as Group);
      } else {
        setGroup(null);
        toast({ variant: 'destructive', title: 'Error', description: 'Group not found.' });
      }
      setIsLoading(false);
    });

    const postsRef = collection(db, 'posts');
    const q = query(postsRef, where('groupId', '==', groupId), orderBy('timestamp', 'desc'));

    const unsubscribePosts = onSnapshot(
      q,
      (snapshot) => {
        const postList = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() } as Post));
        setPosts(postList);
      },
      () => {}
    );

    return () => {
      unsubscribeGroup();
      unsubscribePosts();
    };
  }, [groupId]);

  const actorIsCreator = isGroupCreator(group, currentUser.uid);
  const actorIsAdmin = isGroupAdmin(group, currentUser.uid);
  const userCanWrite = canWriteInGroup(group, currentUser.uid);
  const roleLabel = getGroupRoleLabel(group, currentUser.uid);

  const handleCreatePost = async (extraSettings?: any) => {
    if (!currentUser || (!newPostContent.trim() && !newPostMedia) || !group) return;
    if (!userCanWrite) {
      toast({
        variant: 'destructive',
        title: 'Posting Restricted',
        description: 'Only group admins and moderators can post while admin-only mode is active.',
      });
      return;
    }

    setIsCreatingPost(true);

    try {
      const safetyCheck = await runPrePublishSafetyCheck('post', newPostContent, Boolean(newPostMedia));
      if (!safetyCheck.allowed) {
        toast({
          variant: 'destructive',
          title: 'Post Blocked by Content Safety',
          description: safetyCheck.reason || 'This post violates Lonkind Community Guidelines.',
        });
        return;
      }

      let mediaUrl: string | undefined;
      let mediaType: 'image' | 'video' | undefined;
      let geohash: string | undefined;

      try {
        const location = await getUserLocation();
        geohash = ngeohash.encode(location.coords.latitude, location.coords.longitude, 7);
      } catch (locationError) {
        console.warn('Could not get user location:', locationError);
      }

      if (newPostMedia) {
        const fileToUpload =
          newPostMedia.type === 'image' ? await compressImage(newPostMedia.file) : newPostMedia.file;

        const storageRef = ref(storage, `posts/${currentUser.uid}/${Date.now()}_${fileToUpload.name}`);
        const snapshot = await uploadBytes(storageRef, fileToUpload);
        mediaUrl = await getDownloadURL(snapshot.ref);
        mediaType = newPostMedia.type;
      }

      const postData: any = {
        author: {
          name: currentUser.name,
          handle: currentUser.handle,
          avatarUrl: currentUser.avatarUrl,
          uid: currentUser.uid,
          isProfessional: currentUser.isProfessional || false,
        },
        content: newPostContent,
        reactions: { like: 0, love: 0, laugh: 0, sad: 0 },
        comments: 0,
        timestamp: serverTimestamp(),
        groupId: groupId,
        groupIsPrivate: group.isPrivate !== false,
        mediaUrl: mediaUrl || null,
        mediaType: mediaType || null,
        geohash: geohash || null,
        music: newPostMusic || null,
      };
      if (mediaType === 'image' && mediaUrl) postData.imageUrl = mediaUrl;
      if (mediaType === 'video' && mediaUrl) postData.videoUrl = mediaUrl;
      if (geohash) postData.geohash = geohash;

      if (extraSettings?.isVipOnly) {
        postData.isVipOnly = true;
        postData.unlockCoins = extraSettings.unlockCoins || 50;
        postData.unlockedBy = [currentUser.uid];
      }
      if (extraSettings?.isCause) {
        postData.isCause = true;
        postData.causeTitle = extraSettings.causeTitle || 'Community Cause';
        postData.targetCoins = extraSettings.targetCoins || 5000;
        postData.raisedCoins = 0;
      }
      if (extraSettings?.isSponsoredPost) {
        postData.isSponsoredPost = true;
        if (extraSettings.sponsorName) {
          postData.sponsorName = String(extraSettings.sponsorName).trim().slice(0, 60);
        }
      }

      if (safetyCheck.flaggedForReview) {
        postData.aiModerationFlagged = true;
      }

      const newPostRef = await addDoc(collection(db, 'posts'), postData);

      const completePost = { ...postData, id: newPostRef.id };
      setPosts([completePost, ...posts]);
      setNewPostContent('');
      setNewPostMedia(null);
      setNewPostMusic(null);
      toast({ title: 'Success', description: 'Your post has been published to the group.' });
    } catch (e) {
      console.error('Error during post creation: ', e);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not create post. Please try again.' });
    } finally {
      setIsCreatingPost(false);
    }
  };

  const handleJoinLeaveGroup = async () => {
    if (!group) return;
    const groupRef = doc(db, 'groups', group.id);
    const isMember = group.members.includes(currentUser.uid);

    if (isMember && actorIsCreator) {
      toast({
        variant: 'destructive',
        title: 'Creator Account',
        description: 'As the group creator, your admin seat stays protected inside this group.',
      });
      return;
    }

    try {
      if (isMember) {
        await updateDoc(groupRef, {
          members: arrayRemove(currentUser.uid),
          admins: arrayRemove(currentUser.uid),
          moderators: arrayRemove(currentUser.uid),
          memberCount: increment(-1),
        });
        toast({ title: "You've left the group" });
      } else {
        await updateDoc(groupRef, {
          members: arrayUnion(currentUser.uid),
          memberCount: increment(1),
        });
        toast({ title: 'Group Joined!', description: `You are now a member of ${group.name}.` });
      }
    } catch (e) {
      console.error('Error joining/leaving group', e);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update your group membership.' });
    }
  };

  const handleStartGroupCall = async (callType: 'audio' | 'video') => {
    if (!group || !actorIsAdmin || isStartingCall) return;
    setIsStartingCall(true);
    try {
      const nextCall: GroupActiveCall = {
        roomId: `gcall_${group.id}_${Date.now()}`,
        callType,
        hostUid: currentUser.uid,
        hostName: currentUser.name,
        hostAvatar: currentUser.avatarUrl || '',
        startedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'groups', group.id), {
        activeCall: nextCall,
        updatedAt: serverTimestamp(),
      });
      setIsInGroupCall(true);

      // Notify members about the live group call (capped at 40 members)
      const notifyTargets = (group.members || [])
        .filter((uid) => uid && uid !== currentUser.uid)
        .slice(0, 40);

      Promise.all(
        notifyTargets.map(async (targetUid) => {
          await addDoc(collection(db, 'users', targetUid, 'notifications'), {
            type: 'group_call',
            fromUser: {
              uid: currentUser.uid,
              name: currentUser.name,
              handle: currentUser.handle,
              avatarUrl: currentUser.avatarUrl,
            },
            groupId: group.id,
            groupName: group.name,
            message: `${currentUser.name} started a ${callType} call in ${group.name}.`,
            timestamp: serverTimestamp(),
            read: false,
          }).catch(() => {});

          sendClientPushNotification(
            targetUid,
            `${callType === 'video' ? '📹' : '📞'} ${group.name} Call Started`,
            `${currentUser.name} is hosting a live ${callType} call. Tap to join.`,
            {
              url: `/?view=group-details&groupId=${encodeURIComponent(group.id)}`,
              type: 'group_call',
              groupId: group.id,
              groupName: group.name,
            }
          ).catch(() => {});
        })
      ).catch(() => {});
    } catch (err) {
      console.error('Error starting group call:', err);
      toast({ variant: 'destructive', title: 'Call Error', description: 'Could not start the group call.' });
    } finally {
      setIsStartingCall(false);
    }
  };

  const handleOpenChatBox = async () => {
    if (!group) return;
    if (!group.messagingBoxCreated) {
      if (!actorIsAdmin) {
        toast({
          title: 'Messaging Box Not Ready',
          description: 'Ask a group admin to create the messaging box first.',
        });
        return;
      }
      await updateDoc(doc(db, 'groups', group.id), {
        messagingBoxCreated: true,
        messagingBoxCreatedBy: currentUser.uid,
        messagingBoxCreatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    const el = document.getElementById('group-messaging-box');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setChatFocusCounter((c) => c + 1);
  };

  if (isLoading) {
    return (
      <div className="col-span-9 flex justify-center items-center p-10">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!group) {
    return (
      <main className="col-span-9">
        <Card>
          <CardHeader>
            <CardTitle>Group Not Found</CardTitle>
            <CardDescription>This group may have been deleted or the shared link is incorrect.</CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  const isMember = group.members.includes(currentUser.uid);

  return (
    <main className="col-span-12 md:col-span-8 lg:col-span-6">
      {isInGroupCall && group.activeCall && (
        <GroupCallDialog
          group={group}
          activeCall={group.activeCall}
          currentUser={currentUser}
          onLeave={() => setIsInGroupCall(false)}
        />
      )}

      <GroupSettingsDialog
        isOpen={isSettingsOpen}
        onOpenChange={setIsSettingsOpen}
        group={group}
        currentUser={currentUser}
      />

      <GroupInviteDialog
        isOpen={isInviteOpen}
        onOpenChange={setIsInviteOpen}
        group={group}
        currentUser={currentUser}
      />

      {onBack && (
        <Button variant="ghost" onClick={onBack} className="mb-4">
          ← Back to Groups
        </Button>
      )}

      <Card className="mb-6 overflow-hidden">
        <div className="h-48 bg-cover bg-center" style={{ backgroundImage: `url(${group.coverUrl})` }} />
        <CardHeader>
          <div className="flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <CardTitle className="text-2xl sm:text-3xl">{group.name}</CardTitle>
                  <Badge variant="outline" className="text-[11px] gap-1">
                    <Lock className="h-3 w-3" /> Invite Only
                  </Badge>
                  {isMember && roleLabel !== 'Member' && (
                    <Badge className="text-[11px] gap-1 bg-amber-500/20 text-amber-400 border-amber-500/40">
                      <Crown className="h-3 w-3" /> {roleLabel}
                    </Badge>
                  )}
                </div>
                <CardDescription className="flex items-center gap-2 mt-2">
                  <Users className="h-4 w-4" /> {group.memberCount} members
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!actorIsCreator && (
                <Button onClick={handleJoinLeaveGroup} variant={isMember ? 'secondary' : 'default'}>
                  <UserPlus className="mr-2 h-4 w-4" />
                  {isMember ? 'Leave Group' : 'Join Group'}
                </Button>
              )}

              {isMember && (
                <>
                  <Button type="button" variant="outline" onClick={() => setIsInviteOpen(true)}>
                    <Share2 className="mr-2 h-4 w-4" /> Invite &amp; Share Link
                  </Button>

                  <Button type="button" variant="outline" onClick={handleOpenChatBox}>
                    <Mail className="mr-2 h-4 w-4" />
                    {group.messagingBoxCreated ? 'Group Chat' : actorIsAdmin ? 'Create Messaging Box' : 'Group Chat'}
                  </Button>

                  {actorIsAdmin && !group.activeCall && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isStartingCall}
                        onClick={() => handleStartGroupCall('audio')}
                      >
                        <PhoneCall className="mr-2 h-4 w-4 text-emerald-500" /> Host Audio Call
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isStartingCall}
                        onClick={() => handleStartGroupCall('video')}
                      >
                        <Video className="mr-2 h-4 w-4 text-indigo-400" /> Host Video Call
                      </Button>
                    </>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Group settings"
                    title="Group Settings & Roles"
                    onClick={() => setIsSettingsOpen(true)}
                  >
                    <Settings className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{group.description}</p>
        </CardContent>
      </Card>

      {/* Active Group Call Banner */}
      {isMember && group.activeCall && (
        <Card className="mb-6 border-rose-500/40 bg-rose-500/10">
          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="h-9 w-9 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0">
                <Radio className="h-4 w-4 animate-pulse" />
              </span>
              <div>
                <p className="text-sm font-bold">
                  {group.activeCall.hostName} is hosting a live {group.activeCall.callType} call
                </p>
                <p className="text-xs text-muted-foreground">Tap Join Call to talk live with group members.</p>
              </div>
            </div>
            <Button type="button" onClick={() => setIsInGroupCall(true)} className="bg-rose-600 hover:bg-rose-500 text-white">
              Join {group.activeCall.callType === 'video' ? 'Video' : 'Audio'} Call
            </Button>
          </CardContent>
        </Card>
      )}

      {isMember ? (
        <>
          <GroupMessagingBox
            group={group}
            currentUser={currentUser}
            focusTrigger={chatFocusCounter}
          />

          {userCanWrite ? (
            <CreatePostCard
              currentUser={currentUser}
              newPostContent={newPostContent}
              setNewPostContent={setNewPostContent}
              newPostMedia={newPostMedia}
              setNewPostMedia={setNewPostMedia}
              newPostMusic={newPostMusic}
              setNewPostMusic={setNewPostMusic}
              handleCreatePost={handleCreatePost}
              isCreatingPost={isCreatingPost}
            />
          ) : (
            <Card className="mb-6 border-amber-500/30 bg-amber-500/10">
              <CardContent className="p-4 text-xs text-amber-300 flex items-center gap-2">
                <Lock className="h-4 w-4 shrink-0" />
                <span>Only group admins and moderators can publish posts while write restriction is enabled.</span>
              </CardContent>
            </Card>
          )}

          <div className="space-y-6 mt-8">
            {posts.length > 0 ? (
              posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  currentUser={currentUser}
                  onReact={onReact}
                  onCommentClick={onComment}
                  onSavePost={onSavePost}
                  onDeletePost={onDeletePost}
                  userReaction={userReactions.get(post.id)}
                  isSaved={savedPostIds.has(post.id)}
                />
              ))
            ) : (
              <Card>
                <CardContent className="p-8 text-center text-muted-foreground">
                  <h3 className="text-xl font-semibold">This Group is Quiet</h3>
                  <p>Be the first to share a post or message in this group!</p>
                </CardContent>
              </Card>
            )}
          </div>
        </>
      ) : (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            <h3 className="text-xl font-semibold">Join via Invite Link</h3>
            <p className="mt-1">Join this private group to see posts, chat inside the messaging box, and join calls.</p>
            <Button className="mt-4" onClick={handleJoinLeaveGroup}>
              <UserPlus className="mr-2 h-4 w-4" /> Join Group
            </Button>
          </CardContent>
        </Card>
      )}
    </main>
  );
}
