'use client';

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { useParams, notFound, useRouter } from 'next/navigation';
import { doc, getDoc, collection, getDocs, query, where, orderBy, updateDoc, increment, serverTimestamp, addDoc, onSnapshot, runTransaction, writeBatch, deleteDoc, setDoc, collectionGroup } from 'firebase/firestore';
import { db, auth, storage, isFirebaseConfigValid } from '@/lib/firebase';
import { updateProfile } from 'firebase/auth';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { compressImage } from '@/lib/image-compression';
import Link from 'next/link';
import Image from 'next/image';
import ProfileView from '@/components/social/profile-view';
import type { Post, ReactionType } from '@/components/social/post-card';
import { Loader2 } from 'lucide-react';
import SocialHomePage from '@/components/social/social-home-page';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import CommentSheet from '@/components/social/comment-sheet';
import CallView from '@/components/social/call-view';
import type { ProfileData } from '@/components/social/edit-profile-dialog';
import type { CurrentUser } from '@/components/social/social-dashboard';
import { useAuthState } from 'react-firebase-hooks/auth';
import type { PublicCreatorProfileData, SerializedPublicPost } from '@/lib/public-profile';


interface UserProfile {
    uid: string;
    name: string;
    handle: string;
    avatarUrl: string;
    coverUrl?: string;
    isProfessional?: boolean;
    friendsCount?: number;
    bio?: string;
    businessUrl?: string;
    followerPrivacy?: 'public' | 'private';
}

export type FriendStatus = 'not_friends' | 'pending_sent' | 'pending_received' | 'friends';

export interface ProfilePageClientProps {
    initialPublicProfile?: PublicCreatorProfileData;
    initialPublicPosts?: SerializedPublicPost[];
}

const GUEST_VIEWER_PROFILE: CurrentUser = {
    uid: '',
    name: 'Guest Viewer',
    handle: 'guest',
    avatarUrl: '',
    email: '',
};

function UserProfilePageInner({
    initialPublicProfile,
    initialPublicPosts = [],
}: ProfilePageClientProps) {
    const params = useParams();
    const router = useRouter();
    const handle = params?.handle as string | undefined;
    const [loggedInUser, loadingAuth] = useAuthState(auth as any);
    const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
    const [profileUser, setProfileUser] = useState<UserProfile | null>(() =>
        initialPublicProfile?.found
            ? {
                  uid: initialPublicProfile.uid,
                  name: initialPublicProfile.name,
                  handle: initialPublicProfile.handle,
                  avatarUrl: initialPublicProfile.avatarUrl,
                  coverUrl: initialPublicProfile.coverUrl,
                  isProfessional: initialPublicProfile.isProfessional,
                  friendsCount: initialPublicProfile.friendsCount,
                  bio: initialPublicProfile.bio,
                  businessUrl: initialPublicProfile.businessUrl,
                  followerPrivacy: initialPublicProfile.followerPrivacy,
              }
            : null
    );
    const [posts, setPosts] = useState<Post[]>(() => (initialPublicPosts as unknown as Post[]));
    const [isLoading, setIsLoading] = useState(() => !initialPublicProfile);
    const [userReactions, setUserReactions] = useState<Map<string, ReactionType>>(new Map());
    const [savedPostIds, setSavedPostIds] = useState<Set<string>>(new Set());
    
    const [friendStatus, setFriendStatus] = useState<FriendStatus>('not_friends');

    const [selectedPostForComments, setSelectedPostForComments] = useState<Post | null>(null);

    const [callState, setCallState] = useState<{
        active: boolean;
        type: 'audio' | 'video';
        roomId?: string;
        callDocId?: string;
    }>({ active: false, type: 'video' });

     useEffect(() => {
        if (!loggedInUser) {
            setCurrentUser(null);
            return;
        }
        const userDocRef = doc(db, 'users', loggedInUser.uid);
        const unsubscribe = onSnapshot(
            userDocRef,
            (docSnap) => {
                if (docSnap.exists()) {
                    setCurrentUser(docSnap.data() as CurrentUser);
                }
            },
            () => {}
        );
        return () => unsubscribe();
    }, [loggedInUser]);


     useEffect(() => {
        if (!handle || loadingAuth) return;

        // Signed-out visitors view the sanitized SSR public profile & public posts
        // without opening unauthenticated `users` collection listeners (forbidden by firestore.rules).
        if (!loggedInUser) {
            if (initialPublicProfile?.found) {
                setProfileUser({
                    uid: initialPublicProfile.uid,
                    name: initialPublicProfile.name,
                    handle: initialPublicProfile.handle,
                    avatarUrl: initialPublicProfile.avatarUrl,
                    coverUrl: initialPublicProfile.coverUrl,
                    isProfessional: initialPublicProfile.isProfessional,
                    friendsCount: initialPublicProfile.friendsCount,
                    bio: initialPublicProfile.bio,
                    businessUrl: initialPublicProfile.businessUrl,
                    followerPrivacy: initialPublicProfile.followerPrivacy,
                });
                setPosts(initialPublicPosts as unknown as Post[]);
            } else {
                setProfileUser(null);
                setPosts([]);
            }
            setIsLoading(false);
            return;
        }
    
        let profileUnsubscribe: (() => void) | null = null;
        let postsUnsubscribe: (() => void) | null = null;
        let cancelled = false;
    
        const attachPostsForUid = (targetUid: string) => {
            if (postsUnsubscribe) postsUnsubscribe();
            const postsCollection = collection(db, "posts");
            const q = query(postsCollection, where("author.uid", "==", targetUid));
            postsUnsubscribe = onSnapshot(q, (postSnapshot) => {
                if (cancelled) return;
                const postList = postSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Post));
                postList.sort((a, b) => {
                    const timeA = a.timestamp?.toMillis ? a.timestamp.toMillis() : (a.timestamp?.seconds ? a.timestamp.seconds * 1000 : 0);
                    const timeB = b.timestamp?.toMillis ? b.timestamp.toMillis() : (b.timestamp?.seconds ? b.timestamp.seconds * 1000 : 0);
                    return timeB - timeA;
                });
                setPosts(postList);
                setIsLoading(false);
            }, (error) => {
                console.error("Error fetching posts in real-time:", error);
                toast({ variant: 'destructive', title: 'Error', description: 'Could not load posts.' });
                setIsLoading(false);
            });
        };

        const setupListeners = async () => {
            if (!initialPublicProfile?.found) {
                setIsLoading(true);
            }
            try {
                const decodedHandle = decodeURIComponent(handle || '').trim().replace(/^@/, '');
                const lowerHandle = decodedHandle.toLowerCase();
                const usersRef = collection(db, 'users');

                // Resolve exact account even if stored with mixed case, URL @ prefix, or UID link
                let resolvedUid: string | null = initialPublicProfile?.found ? initialPublicProfile.uid : null;
                if (!resolvedUid) {
                    const snapLower = await getDocs(query(usersRef, where('handle', '==', lowerHandle)));
                    if (!snapLower.empty) {
                        resolvedUid = snapLower.docs[0].id;
                    } else if (decodedHandle !== lowerHandle) {
                        const snapExact = await getDocs(query(usersRef, where('handle', '==', decodedHandle)));
                        if (!snapExact.empty) resolvedUid = snapExact.docs[0].id;
                    }
                    if (!resolvedUid && decodedHandle) {
                        const byUidSnap = await getDoc(doc(db, 'users', decodedHandle)).catch(() => null);
                        if (byUidSnap?.exists()) resolvedUid = byUidSnap.id;
                    }
                }

                if (cancelled) return;

                if (!resolvedUid) {
                    setProfileUser(null);
                    setIsLoading(false);
                    return;
                }

                attachPostsForUid(resolvedUid);
                profileUnsubscribe = onSnapshot(doc(db, 'users', resolvedUid), (userSnap) => {
                    if (cancelled) return;
                    if (!userSnap.exists()) {
                        if (!initialPublicProfile?.found) {
                            setProfileUser(null);
                        }
                        setIsLoading(false);
                        return;
                    }

                    const userData = { uid: userSnap.id, ...userSnap.data() } as UserProfile;
                    setProfileUser(userData);

                    // Silently grant verified badge when followers reach 800k+
                    const followersCount = (userData as any).followersCount || 0;
                    if (followersCount >= 800000 && !userData.isProfessional) {
                        updateDoc(doc(db, 'users', userSnap.id), { isProfessional: true }).catch(() => {});
                    }
                }, (error) => {
                    console.error("Error fetching profile in real-time:", error);
                    setIsLoading(false);
                });
            } catch (error) {
                console.error("Error setting up profile fetch: ", error);
                toast({ variant: 'destructive', title: 'Error', description: 'Could not load profile data.' });
                setIsLoading(false);
            }
        };
    
        void setupListeners();
    
        return () => {
            cancelled = true;
            if (profileUnsubscribe) profileUnsubscribe();
            if (postsUnsubscribe) postsUnsubscribe();
        };
    }, [handle, loggedInUser, loadingAuth, initialPublicProfile, initialPublicPosts]);
    
    // This effect now sets up real-time listeners for user-specific data
    useEffect(() => {
        if (!loggedInUser || !profileUser) return;
    
        // Real-time friend status
        const friendRef = doc(db, 'users', loggedInUser.uid, 'friends', profileUser.uid);
        const requestSentRef = doc(db, 'users', profileUser.uid, 'friendRequests', loggedInUser.uid);
        const requestReceivedRef = doc(db, 'users', loggedInUser.uid, 'friendRequests', profileUser.uid);

        let unsubSent: (() => void) | null = null;
        let unsubReceived: (() => void) | null = null;

        const unsubFriend = onSnapshot(friendRef, (snap) => {
            if (snap.exists()) {
                setFriendStatus('friends');
                if (unsubSent) { unsubSent(); unsubSent = null; }
                if (unsubReceived) { unsubReceived(); unsubReceived = null; }
            } else {
                // Not friends, check if we sent a request
                unsubSent = onSnapshot(requestSentRef, (sentSnap) => {
                    if (sentSnap.exists()) {
                        setFriendStatus('pending_sent');
                        if (unsubReceived) { unsubReceived(); unsubReceived = null; }
                    } else {
                        // Not sent, check if we received a request
                        unsubReceived = onSnapshot(requestReceivedRef, (receivedSnap) => {
                            if (receivedSnap.exists()) setFriendStatus('pending_received');
                            else setFriendStatus('not_friends');
                        });
                    }
                });
            }
        });
    
        // Real-time saved posts
        const savedPostsRef = collection(db, 'users', loggedInUser.uid, 'savedPosts');
        const unsubSaved = onSnapshot(savedPostsRef, (snapshot) => {
            const postIds = new Set(snapshot.docs.map(doc => doc.id));
            setSavedPostIds(postIds);
        });
    
        // Real-time reactions for all posts on the page
        const reactionsQuery = query(collectionGroup(db, 'reactions'), where('user.uid', '==', loggedInUser.uid));
        const unsubReactions = onSnapshot(reactionsQuery, (reactionSnapshots) => {
            const newReactions = new Map<string, ReactionType>();
            reactionSnapshots.forEach(doc => {
                const parentPostId = doc.ref.parent.parent?.id;
                if (parentPostId && posts.some(p => p.id === parentPostId)) {
                    newReactions.set(parentPostId, doc.data().type);
                }
            });
             setUserReactions(newReactions);
        });

    
        return () => {
            unsubFriend();
            if (unsubSent) unsubSent();
            if (unsubReceived) unsubReceived();
            unsubSaved();
            unsubReactions();
        };
    
    }, [loggedInUser, profileUser, posts]);


    const handleReact = async (postId: string, reaction: ReactionType, authorUid: string) => {
        if (!loggedInUser || !currentUser) return;

        const postRef = doc(db, 'posts', postId);
        const reactionRef = doc(collection(postRef, 'reactions'), loggedInUser.uid);

        try {
            await runTransaction(db, async (transaction) => {
                const reactionDoc = await transaction.get(reactionRef);
                const postDoc = await transaction.get(postRef);

                if (!postDoc.exists()) throw "Post does not exist!";
                
                const postData = postDoc.data() as Post;
                const newReactionsMap = new Map(userReactions);
                const existingReaction = reactionDoc.exists() ? reactionDoc.data().type : null;

                if (existingReaction === reaction) { // Un-reacting
                    transaction.delete(reactionRef);
                    if (postData.reactions?.[reaction]) {
                        transaction.update(postRef, { [`reactions.${reaction}`]: increment(-1) });
                    }
                    newReactionsMap.delete(postId);
                } else { // Reacting or changing reaction
                    if (existingReaction) { // Changing reaction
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
                }
                // This state update is now optimistic and will be confirmed by the onSnapshot listener
                setUserReactions(newReactionsMap);
            });
        } catch (e) {
            console.error("Error updating reaction: ", e);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not apply reaction.' });
        }
    };
  
    const handleComment = async (postId: string, commentText: string) => {
       if (!loggedInUser || !currentUser) return false;
        const postRef = doc(db, 'posts', postId);
        const commentsRef = collection(db, 'posts', postId, 'comments');
        
        try {
            await addDoc(commentsRef, {
                text: commentText,
                author: {
                    uid: currentUser.uid,
                    name: currentUser.name,
                    handle: currentUser.handle,
                    avatarUrl: currentUser.avatarUrl,
                },
                timestamp: serverTimestamp(),
            });
            await updateDoc(postRef, { comments: increment(1) });
            return true;
        } catch(e) {
            console.error("Error adding comment: ", e);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not add comment.' });
            return false;
        }
    };
    
    const handleSavePost = async (postId: string) => {
        if (!loggedInUser) return;
        const savedPostRef = doc(db, 'users', loggedInUser.uid, 'savedPosts', postId);
        
        try {
            if (savedPostIds.has(postId)) {
                await deleteDoc(savedPostRef);
                toast({ title: 'Post unsaved' });
            } else {
                await setDoc(savedPostRef, { timestamp: serverTimestamp() });
                toast({ title: 'Post saved!' });
            }
        } catch (error) {
            console.error('Error saving post:', error);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not update saved post.' });
        }
    };

    const handleDeletePost = async (postId: string) => {
        if (!currentUser) return;
        
        const postRef = doc(db, 'posts', postId);

        try {
            // Must be author to delete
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

    const handleFriendAction = async (action: 'add' | 'cancel' | 'accept' | 'unfriend', targetUser: UserProfile) => {
        if (!loggedInUser || !currentUser) return;

        const currentUserRef = doc(db, 'users', loggedInUser.uid);
        const targetUserRef = doc(db, 'users', targetUser.uid);
    
        const friend1Ref = doc(db, 'users', loggedInUser.uid, 'friends', targetUser.uid);
        const friend2Ref = doc(db, 'users', targetUser.uid, 'friends', loggedInUser.uid);

        const requestSentRef = doc(db, 'users', targetUser.uid, 'friendRequests', loggedInUser.uid);
        const requestReceivedRef = doc(db, 'users', loggedInUser.uid, 'friendRequests', targetUser.uid);
    
        const batch = writeBatch(db);
    
        try {
            if (action === 'add') {
                batch.set(requestSentRef, {
                    name: currentUser.name,
                    handle: currentUser.handle,
                    avatarUrl: currentUser.avatarUrl,
                    timestamp: serverTimestamp(),
                });
                toast({ title: `Friend request sent to ${targetUser.name}` });
            } else if (action === 'cancel') {
                batch.delete(requestSentRef);
                toast({ title: `Friend request canceled` });
            } else if (action === 'accept') {
                batch.delete(requestReceivedRef);
                batch.set(friend1Ref, {
                    name: targetUser.name,
                    handle: targetUser.handle,
                    avatarUrl: targetUser.avatarUrl,
                    timestamp: serverTimestamp(),
                });
                batch.set(friend2Ref, {
                    name: currentUser.name,
                    handle: currentUser.handle,
                    avatarUrl: currentUser.avatarUrl,
                    timestamp: serverTimestamp(),
                });
                batch.update(currentUserRef, { friendsCount: increment(1) });
                batch.update(targetUserRef, { friendsCount: increment(1) });
                toast({ title: `You and ${targetUser.name} are now friends!` });
            } else if (action === 'unfriend') {
                batch.delete(friend1Ref);
                batch.delete(friend2Ref);
                batch.update(currentUserRef, { friendsCount: increment(-1) });
                batch.update(targetUserRef, { friendsCount: increment(-1) });
                toast({ title: `You have unfriended ${targetUser.name}` });
            }
    
            await batch.commit();

            // Attempt to send notification separately
            if (action === 'add') {
                try {
                    const notificationRef = doc(collection(db, 'users', targetUser.uid, 'notifications'));
                    await setDoc(notificationRef, {
                        type: 'friend_request',
                        fromUser: { name: currentUser.name, handle: currentUser.handle, avatarUrl: currentUser.avatarUrl, uid: currentUser.uid },
                        timestamp: serverTimestamp(),
                        read: false,
                    });
                } catch (notifError) {
                    console.warn("Could not send friend notification:", notifError);
                }
            }
        } catch (error) {
            console.error("Error updating friend status: ", error);
            toast({ variant: 'destructive', title: 'Error', description: 'Something went wrong.' });
        }
    };
    
    const handleUpdateProfile = async (data: ProfileData): Promise<boolean> => {
        if (!currentUser) return false;
        
        try {
            const userDocRef = doc(db, 'users', currentUser.uid);
            const updateData: any = {
                name: data.name,
                handle: data.handle,
                bio: data.bio,
                businessUrl: data.businessUrl,
                followerPrivacy: data.followerPrivacy || 'public',
            };

            if (data.avatarFile) {
                const fileToUpload = await compressImage(data.avatarFile);
                const storageRef = ref(storage, `avatars/${currentUser.uid}/${Date.now()}_${fileToUpload.name}`);
                const snapshot = await uploadBytes(storageRef, fileToUpload);
                updateData.avatarUrl = await getDownloadURL(snapshot.ref);
            }

            if (data.coverFile) {
                const coverToUpload = await compressImage(data.coverFile);
                const coverRef = ref(storage, `covers/${currentUser.uid}/${Date.now()}_${coverToUpload.name}`);
                const coverSnap = await uploadBytes(coverRef, coverToUpload);
                updateData.coverUrl = await getDownloadURL(coverSnap.ref);
            }

            await updateDoc(userDocRef, updateData);

            if (auth?.currentUser && (updateData.name || updateData.avatarUrl)) {
                await updateProfile(auth.currentUser, {
                    displayName: updateData.name || currentUser.name,
                    photoURL: updateData.avatarUrl || currentUser.avatarUrl,
                }).catch(() => {});
            }

            // Immediately update local state so profile header and historical posts update without reload
            const nextAvatar = updateData.avatarUrl || currentUser.avatarUrl;
            const nextName = updateData.name || currentUser.name;
            const nextHandle = updateData.handle || currentUser.handle;

            setCurrentUser((prev) =>
                prev
                    ? {
                          ...prev,
                          name: nextName,
                          handle: nextHandle,
                          avatarUrl: nextAvatar,
                          bio: updateData.bio ?? prev.bio,
                          businessUrl: updateData.businessUrl ?? prev.businessUrl,
                      }
                    : prev
            );

            setProfileUser((prev) =>
                prev && prev.uid === currentUser.uid
                    ? {
                          ...prev,
                          name: nextName,
                          handle: nextHandle,
                          avatarUrl: nextAvatar,
                          coverUrl: updateData.coverUrl ?? prev.coverUrl,
                          bio: updateData.bio ?? prev.bio,
                          businessUrl: updateData.businessUrl ?? prev.businessUrl,
                      }
                    : prev
            );

            setPosts((prevPosts) =>
                prevPosts.map((p) =>
                    p.author?.uid === currentUser.uid
                        ? {
                              ...p,
                              author: {
                                  ...p.author,
                                  name: nextName,
                                  handle: nextHandle,
                                  avatarUrl: nextAvatar,
                              },
                          }
                        : p
                )
            );

            // Retroactively update all historical posts, group posts, comments, DMs, friends lists & notifications
            if (auth?.currentUser) {
                auth.currentUser
                    .getIdToken()
                    .then((token) => {
                        fetch('/api/profile/sync-avatar', {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                Authorization: `Bearer ${token}`,
                            },
                            body: JSON.stringify({
                                avatarUrl: nextAvatar,
                                name: nextName,
                                handle: nextHandle,
                            }),
                        }).catch((err) => console.warn('Background avatar sync warning:', err));
                    })
                    .catch(() => {});
            }

            toast({ title: "Success", description: "Profile updated everywhere!" });

            if (data.handle && handle && data.handle.toLowerCase() !== handle.toLowerCase()) {
                router.push(`/profile/${data.handle.toLowerCase()}`);
            }
            return true;

        } catch (error) {
            console.error("Error updating profile:", error);
            toast({ variant: 'destructive', title: 'Update Failed', description: 'Could not update your profile.' });
            return false;
        }
    };
    
    const handleStartCall = async (type: 'audio' | 'video') => {
        if (!currentUser || !profileUser || currentUser.uid === profileUser.uid) return;
        const baseRoomId = [currentUser.uid, profileUser.uid].sort().join('_call_');
        const sessionRoomId = `${baseRoomId}_${Date.now()}`;
        const incomingCallDocId = baseRoomId.replace(/[^a-zA-Z0-9_]/g, '_');

        try {
            await setDoc(doc(db, 'users', profileUser.uid, 'incomingCalls', incomingCallDocId), {
                roomId: sessionRoomId,
                baseRoomId,
                callType: type,
                callerUid: currentUser.uid,
                callerName: currentUser.name || 'Lonkind Member',
                callerAvatar: currentUser.avatarUrl || '',
                status: 'ringing',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            setCallState({ active: true, type, roomId: sessionRoomId, callDocId: incomingCallDocId });
        } catch (err) {
            console.error('Failed to initiate call:', err);
            toast({
                variant: 'destructive',
                title: 'Call Could Not Ring',
                description: 'Could not reach this user right now. Please try again.',
            });
        }
    };

    const handleEndCall = () => {
        const closingDocId = callState.callDocId;
        setCallState({ active: false, type: 'video' });
        if (currentUser && profileUser && closingDocId) {
            const callRef = doc(db, 'users', profileUser.uid, 'incomingCalls', closingDocId);
            updateDoc(callRef, { status: 'ended', endedAt: serverTimestamp() }).catch(() => {});
            setTimeout(() => {
                deleteDoc(callRef).catch(() => {});
            }, 1000);
        }
    };

    const handleStartMessage = async () => {
        if (!currentUser || !profileUser) return;
        try {
            const conversationsRef = collection(db, 'conversations');
            const participantUids = [currentUser.uid, profileUser.uid].sort();

            const q = query(conversationsRef, where('participantUids', 'array-contains', currentUser.uid));
            const querySnapshot = await getDocs(q);

            let conversationId;
            const existingDoc = querySnapshot.docs.find(doc => {
                const uids = doc.data().participantUids || [];
                return uids.length === participantUids.length && uids.includes(profileUser.uid);
            });

            if (existingDoc) {
                conversationId = existingDoc.id;
            } else {
                const newDoc = await addDoc(conversationsRef, {
                    participantUids,
                    createdAt: serverTimestamp(),
                });
                conversationId = newDoc.id;
            }

            router.push(`/?view=messages&conversationId=${conversationId}`);

        } catch (e) {
            console.error("Error starting conversation: ", e);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not start a conversation.' });
        }
    }

    const promptGuestAuth = useCallback((actionLabel: string) => {
        toast({
            title: 'Sign in required',
            description: `Sign in to ${actionLabel} on Lonkind.`,
        });
        const redirectTarget = handle ? `/profile/${encodeURIComponent(handle)}` : '/';
        router.push(`/?redirect=${encodeURIComponent(redirectTarget)}`);
    }, [handle, router]);

    if (loadingAuth) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    if (loggedInUser && (isLoading || !currentUser)) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    if (!profileUser && !isLoading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background px-4">
                <div className="text-center max-w-md space-y-4">
                    <h1 className="text-4xl font-bold">User Not Found</h1>
                    <p className="text-muted-foreground">Sorry, we couldn&apos;t find a profile for @{handle}.</p>
                    <div className="flex items-center justify-center gap-3 pt-2">
                        <Button asChild>
                            <Link href="/">Go Home</Link>
                        </Button>
                        {!loggedInUser && (
                            <Button asChild variant="outline">
                                <Link href="/signup">Join Lonkind</Link>
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        );
    }
    
    if (!profileUser) {
         return (
            <div className="flex min-h-screen items-center justify-center bg-background">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    const isGuestVisitor = !loggedInUser;
    const effectiveViewer: CurrentUser = currentUser || GUEST_VIEWER_PROFILE;

    return (
        <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div>}>
        <div className="min-h-screen bg-background">
             <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/85 backdrop-blur-xl">
                <div className="container max-w-6xl mx-auto flex items-center justify-between h-16 px-4">
                    <Link href="/" className="flex items-center gap-2.5 group">
                        <Image
                            src="/logo.png"
                            alt="Lonkind Logo"
                            width={36}
                            height={36}
                            className="h-9 w-9 rounded-xl object-cover border border-cyan-400/40 shadow-md shadow-blue-500/20"
                        />
                        <span className="text-xl font-bold tracking-tight">Lonkind</span>
                    </Link>

                    <div className="flex items-center gap-2">
                        {isGuestVisitor ? (
                            <>
                                <Button asChild variant="outline" size="sm" className="rounded-xl text-xs font-semibold">
                                    <Link href="/">Sign In</Link>
                                </Button>
                                <Button asChild size="sm" className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold">
                                    <Link href="/signup">Join Lonkind</Link>
                                </Button>
                            </>
                        ) : (
                            <>
                                <Button asChild variant="outline" size="sm" className="rounded-xl text-xs font-semibold">
                                    <Link href="/">← Back to Feed</Link>
                                </Button>
                                {loggedInUser.uid === profileUser.uid && (
                                    <Button asChild size="sm" className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold">
                                        <Link href="/settings">Settings</Link>
                                    </Button>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </header>
             <div className="container max-w-6xl mx-auto px-4 py-6">
                <main className="w-full">
                    <ProfileView 
                        user={profileUser} 
                        posts={posts} 
                        currentUser={effectiveViewer}
                        isGuest={isGuestVisitor}
                        isCurrentUser={!isGuestVisitor && loggedInUser.uid === profileUser.uid}
                        onReact={(postId, reaction) => {
                            if (isGuestVisitor) {
                                promptGuestAuth('react to posts');
                                return;
                            }
                            const post = posts.find(p => p.id === postId);
                            if (post) handleReact(postId, reaction, post.author.uid);
                        }}
                        onComment={(post) => {
                            if (isGuestVisitor) {
                                promptGuestAuth('comment on posts');
                                return;
                            }
                            setSelectedPostForComments(post);
                        }}
                        onSavePost={(postId) => {
                            if (isGuestVisitor) {
                                promptGuestAuth('save posts');
                                return;
                            }
                            handleSavePost(postId);
                        }}
                        onDeletePost={handleDeletePost}
                        userReactions={userReactions}
                        savedPostIds={savedPostIds}
                        onFriendAction={(action, targetUser) => {
                            if (isGuestVisitor) {
                                promptGuestAuth('add friends');
                                return;
                            }
                            handleFriendAction(action, targetUser);
                        }}
                        onMessage={() => {
                            if (isGuestVisitor) {
                                promptGuestAuth(`message @${profileUser.handle}`);
                                return;
                            }
                            handleStartMessage();
                        }}
                        friendStatus={friendStatus}
                        onStartCall={(type) => {
                            if (isGuestVisitor) {
                                promptGuestAuth(`call @${profileUser.handle}`);
                                return;
                            }
                            handleStartCall(type);
                        }}
                        onUpdateProfile={handleUpdateProfile}
                    />
                </main>
            </div>
            {currentUser && (
                <CommentSheet 
                    post={selectedPostForComments}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) {
                            setSelectedPostForComments(null);
                        }
                    }}
                    onCommentSubmit={handleComment}
                    currentUser={currentUser}
                />
            )}
            {callState.active && loggedInUser && callState.roomId && (
                <CallView 
                    roomId={callState.roomId}
                    userId={loggedInUser.uid}
                    userName={currentUser?.name || loggedInUser.displayName || 'User'}
                    isInitiator={true}
                    callDocPath={callState.callDocId ? { targetUserId: profileUser.uid, callDocId: callState.callDocId } : undefined}
                    callTargetUser={{
                        uid: profileUser.uid,
                        name: profileUser.name,
                        handle: profileUser.handle,
                        avatarUrl: profileUser.avatarUrl
                    }}
                    callType={callState.type}
                    onEndCall={handleEndCall}
                />
            )}
        </div>
        </Suspense>
    );
}

export default function UserProfilePage({
    initialPublicProfile,
    initialPublicPosts,
}: ProfilePageClientProps) {
    if (!isFirebaseConfigValid) {
        return <div className="flex min-h-screen items-center justify-center bg-background"><div className="text-muted-foreground">App requires Firebase configuration.</div></div>;
    }
    return (
        <UserProfilePageInner
            initialPublicProfile={initialPublicProfile}
            initialPublicPosts={initialPublicPosts}
        />
    );
}
