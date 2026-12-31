'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { collection, onSnapshot, query, orderBy, addDoc, serverTimestamp, where, getDocs, limit, startAfter, type QueryDocumentSnapshot, type DocumentData } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '@/lib/firebase';
import CreatePostCard from './create-post-card';
import PostCard from './post-card';
import { FeedCardSkeleton, AdCardSkeleton, EmptyState } from '@/components/ui/skeletons';
import { Loader2, Users, Radio, Eye, RefreshCw } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { PullToRefresh } from '@/components/ui/pull-to-refresh';
import type { Post, ReactionType } from './post-card';
import type { CurrentUser } from './social-dashboard';
import { errorEmitter } from '@/lib/error-emitter';
import { FirestorePermissionError, type SecurityRuleContext } from '@/lib/errors';
import { Card, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Badge } from '../ui/badge';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { compressImage } from '@/lib/image-compression';
import UpcomingLivesBanner, { type ScheduledStreamDoc } from './upcoming-lives-banner';
import { SponsoredAdCard } from './sponsored-ad-card';
import type { AdCampaign } from '@/lib/ads-schema';
import { filterEligibleAdsForViewer } from '@/lib/ad-frequency';
import { recommendationTracker } from '@/lib/recommendation-tracker';
import type { UserInterestProfile } from '@/lib/recommendation-engine';
import { runPrePublishSafetyCheck } from '@/lib/pre-publish-moderation-client';
import { isPermissionGrantedSilently } from '@/lib/lonkind-permissions';
import { rankAndDiversifyForYouFeed } from '@/lib/feed-ranking';
import { useUserSettings } from '@/lib/settings-schema';
import {
    classifyPostAudienceRating,
    filterPostsForAudience,
    type ViewerAudienceOptions,
} from '@/lib/content-safety-tier';

interface NewPostMedia {
    file: File;
    url: string;
    type: 'image' | 'video';
}

interface HomeFeedProps {
    currentUser: CurrentUser;
    onReact: (postId: string, reaction: ReactionType, authorUid: string) => void;
    onComment: (post: Post) => void;
    onSavePost: (postId: string) => void;
    onDeletePost: (postId: string) => void;
    userReactions: Map<string, ReactionType>;
    savedPostIds: Set<string>;
    onReportPost?: (post: any) => void;
    onMuteUser?: (user: any) => void;
    mutedUids?: Set<string>;
    blockedUids?: Set<string>;
    activeHashtag?: string | null;
    onClearHashtag?: () => void;
    onWatchLive?: (hostUid: string) => void;
    onGoLive?: () => void;
    onStartScheduledLive?: (event: ScheduledStreamDoc) => void;
    sharedActiveStreams?: any[];
    externalRefreshKey?: number;
    onRefreshExtra?: () => Promise<void> | void;
}

const getUserLocation = async (): Promise<GeolocationPosition> => {
    const alreadyGranted = await isPermissionGrantedSilently('location');
    if (!alreadyGranted) {
        throw new Error('Location permission not enabled yet.');
    }
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("Geolocation is not supported by your browser."));
        } else {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: false,
                maximumAge: 5 * 60 * 1000,
                timeout: 1500,
            });
        }
    });
};

export default function HomeFeed({
    currentUser,
    onReact,
    onComment,
    onSavePost,
    onDeletePost,
    userReactions,
    savedPostIds,
    onMuteUser,
    mutedUids,
    blockedUids,
    activeHashtag,
    onClearHashtag,
    onWatchLive,
    onGoLive,
    onStartScheduledLive,
    sharedActiveStreams,
    externalRefreshKey = 0,
    onRefreshExtra,
}: HomeFeedProps) {
    const [followingPosts, setFollowingPosts] = useState<Post[]>([]);
    const [rawForYouPosts, setRawForYouPosts] = useState<Post[]>([]);
    const [pinnedPosts, setPinnedPosts] = useState<Post[]>([]);
    const [localActiveStreams, setLocalActiveStreams] = useState<any[]>([]);
    const activeStreams = (sharedActiveStreams ?? localActiveStreams).filter((s: any) => {
        if (s?.isHidden === true || s?.moderationStatus === 'hidden') return false;
        const hUid = String(s?.hostUid || '').replace(/^live_/, '');
        if (hUid && blockedUids?.has(hUid)) return false;
        return true;
    });
    const [feedType, setFeedType] = useState<'foryou' | 'following'>('foryou');
    const [activeAds, setActiveAds] = useState<AdCampaign[]>([]);

    useEffect(() => {
        let cancelled = false;
        let interestsQuery = '';
        if (currentUser?.uid) {
            try {
                const profile = recommendationTracker.getCachedProfile(currentUser.uid);
                const topScored = Object.entries(profile.topicScores || {})
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 4)
                    .map(([k]) => k);
                const combined = Array.from(
                    new Set([...(profile.explicitTopics || []), ...topScored])
                ).slice(0, 6);
                if (combined.length > 0) {
                    interestsQuery = `&interests=${encodeURIComponent(combined.join(','))}`;
                }
            } catch {
                // Ignore local profile read errors
            }
        }
        fetch(`/api/ads?placement=all${interestsQuery}`, { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (!cancelled && Array.isArray(data?.campaigns)) {
                    setActiveAds(data.campaigns);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [currentUser?.uid]);
    const [isLoadingForYou, setIsLoadingForYou] = useState(true);
    const [isLoadingFollowing, setIsLoadingFollowing] = useState(false);
    const isLoadingPosts = feedType === 'foryou' ? isLoadingForYou : isLoadingFollowing;

    // Only open a fallback live_streams listener if SocialDashboard didn't pass sharedActiveStreams (saves 50% live reads)
    useEffect(() => {
        if (sharedActiveStreams !== undefined) return;
        const streamsCol = collection(db, 'live_streams');
        const q = query(streamsCol, where('status', '==', 'active'), limit(20));
        const unsub = onSnapshot(q, (snapshot) => {
            const list = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })).filter((s: any) => {
                // Filter out stale streams (> 12 hours old)
                if (s.startedAt && typeof s.startedAt.toDate === 'function') {
                    const ageMs = Date.now() - s.startedAt.toDate().getTime();
                    if (ageMs > 12 * 60 * 60 * 1000) return false;
                }
                return true;
            });
            setLocalActiveStreams(list);
        }, (err) => {
            console.warn("Active streams listener notice:", err);
        });
        return () => unsub();
    }, [sharedActiveStreams]);

    const activeLiveUids = React.useMemo(() => {
        const set = new Set<string>();
        activeStreams.forEach(s => {
            const uid = (s.hostUid || s.id || '').replace(/^live_/, '');
            if (uid) set.add(uid);
        });
        return set;
    }, [activeStreams]);
    const [isCreatingPost, setIsCreatingPost] = useState(false);
    const [newPostContent, setNewPostContent] = useState('');
    const [newPostMedia, setNewPostMedia] = useState<NewPostMedia | null>(null);
    const [newPostMusic, setNewPostMusic] = useState<{title: string, url: string} | null>(null);
    const [followingUids, setFollowingUids] = useState<string[] | null>(null);
    const [refreshNowMs, setRefreshNowMs] = useState<number>(() => Date.now());
    const [refreshSeed, setRefreshSeed] = useState<number>(0);

    const { settings: userSettings } = useUserSettings(currentUser?.uid);
    const audienceAccessOptions: ViewerAudienceOptions = React.useMemo(
        () => ({
            viewerUid: currentUser?.uid,
            isAdult: (currentUser as any)?.isAdult,
            age: typeof (currentUser as any)?.age === 'number' ? (currentUser as any).age : null,
            safeModeEnabled: Boolean(userSettings?.privacy?.familySafeMode),
        }),
        [currentUser, userSettings?.privacy?.familySafeMode]
    );

    const [recProfile, setRecProfile] = useState<UserInterestProfile | null>(() =>
        currentUser?.uid ? recommendationTracker.getCachedProfile(currentUser.uid) : null
    );
    const [dismissedPostIds, setDismissedPostIds] = useState<Set<string>>(() => new Set());

    useEffect(() => {
        if (!currentUser?.uid) return;
        let cancelled = false;
        recommendationTracker
            .getProfile(currentUser.uid)
            .then((prof) => {
                if (!cancelled && prof) setRecProfile(prof);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [currentUser?.uid]);

    const handleNotInterested = useCallback(
        (post: Post) => {
            if (!post?.id) return;
            setDismissedPostIds((prev) => {
                const next = new Set(prev);
                next.add(post.id);
                return next;
            });
            if (currentUser?.uid) {
                recommendationTracker.track(currentUser.uid, {
                    type: 'not_interested',
                    post,
                    postId: post.id,
                    authorUid: post.author?.uid,
                });
            }
            toast({
                title: 'Got it',
                description: "We'll show fewer posts like this in your For You feed.",
            });
        },
        [currentUser?.uid]
    );

    const sortForYouPosts = useCallback(
        (posts: Post[]) => {
            return rankAndDiversifyForYouFeed(posts, {
                maxNewsPosts: 2,
                maxAutomatedPosts: Math.max(4, Math.ceil(posts.length / 5)),
                nowMs: refreshNowMs,
                userProfile: recProfile,
                followingUids: followingUids || undefined,
                audienceAccess: audienceAccessOptions,
                refreshSeed,
            });
        },
        [recProfile, followingUids, audienceAccessOptions, refreshNowMs, refreshSeed]
    );

    // Lazily fetch following UIDs ONLY when the user switches to the "Following" tab (unblocks initial For You paint & cuts idle reads)
    useEffect(() => {
        if (!currentUser || feedType !== 'following' || followingUids !== null) return;

        const fetchFollowing = async () => {
            setIsLoadingFollowing(true);
            try {
                const followingRef = collection(db, 'users', currentUser.uid, 'following');
                const snapshot = await getDocs(query(followingRef, limit(100)));
                const uids = snapshot.docs.map(doc => doc.id);
                setFollowingUids([currentUser.uid, ...uids]);
            } catch (serverError) {
                const permissionError = new FirestorePermissionError({
                    path: `users/${currentUser.uid}/following`,
                    operation: 'list',
                } satisfies SecurityRuleContext);
                errorEmitter.emit('permission-error', permissionError);
                setFollowingUids([currentUser.uid]);
            }
        };

        fetchFollowing();
    }, [currentUser, feedType, followingUids]);

    const [newPostsAvailableCount, setNewPostsAvailableCount] = useState(0);
    const [lastForYouDoc, setLastForYouDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
    const [hasMoreForYou, setHasMoreForYou] = useState(true);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [extraForYouPosts, setExtraForYouPosts] = useState<Post[]>([]);
    const [isRefreshingFeed, setIsRefreshingFeed] = useState(false);
    const initialLoadRef = React.useRef(false);
    const forYouCountRef = React.useRef(0);
    const prevExternalRefreshRef = React.useRef(externalRefreshKey);

    const handleRefreshFeed = useCallback(async () => {
        if (isRefreshingFeed) return;
        setIsRefreshingFeed(true);
        try {
            const postsCollection = collection(db, 'posts');
            const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
            const pinnedPromise = getDocs(
                query(postsCollection, where('isPinned', '==', true), limit(5))
            ).catch(() => null);

            const feedPromise =
                feedType === 'following' && followingUids && followingUids.length > 0
                    ? getDocs(
                          query(
                              postsCollection,
                              where('author.uid', 'in', followingUids.slice(0, 10)),
                              limit(35)
                          )
                      ).catch(() => null)
                    : getDocs(
                          query(
                              postsCollection,
                              where('groupId', '==', null),
                              orderBy('timestamp', 'desc'),
                              where('timestamp', '>=', cutoff),
                              limit(35)
                          )
                      ).catch(() => null);

            const [pinnedSnap, feedSnap] = await Promise.all([
                pinnedPromise,
                feedPromise,
                onRefreshExtra ? Promise.resolve(onRefreshExtra()).catch(() => {}) : Promise.resolve(),
            ]);

            if (pinnedSnap) {
                setPinnedPosts(pinnedSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Post)));
            }
            if (feedSnap) {
                const list = feedSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Post));
                if (feedType === 'following') {
                    list.sort((a, b) => {
                        const tA = a.timestamp?.toMillis ? a.timestamp.toMillis() : (a.timestamp?.seconds ? a.timestamp.seconds * 1000 : 0);
                        const tB = b.timestamp?.toMillis ? b.timestamp.toMillis() : (b.timestamp?.seconds ? b.timestamp.seconds * 1000 : 0);
                        return tB - tA;
                    });
                    setFollowingPosts(list);
                } else {
                    setRawForYouPosts(list);
                    setExtraForYouPosts([]);
                    setLastForYouDoc(feedSnap.docs[feedSnap.docs.length - 1] || null);
                    setHasMoreForYou(feedSnap.docs.length === 35);
                }
            }
            setNewPostsAvailableCount(0);
            setRefreshNowMs(Date.now());
            setRefreshSeed((s) => s + 1);
        } catch (err) {
            console.warn('Feed refresh failed:', err);
        } finally {
            setIsRefreshingFeed(false);
        }
    }, [feedType, followingUids, isRefreshingFeed, onRefreshExtra]);

    useEffect(() => {
        if (externalRefreshKey > prevExternalRefreshRef.current) {
            prevExternalRefreshRef.current = externalRefreshKey;
            void handleRefreshFeed();
        }
    }, [externalRefreshKey, handleRefreshFeed]);

    const loadMoreForYouPosts = useCallback(async () => {
        if (!lastForYouDoc || isLoadingMore || !hasMoreForYou) return;
        setIsLoadingMore(true);
        try {
            const maxAgeDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
            const nextQuery = query(
                collection(db, "posts"),
                where('groupId', '==', null),
                orderBy("timestamp", "desc"),
                where("timestamp", ">=", maxAgeDate),
                startAfter(lastForYouDoc),
                limit(12)
            );
            const timeoutPromise = new Promise<null>((resolve) =>
                setTimeout(() => resolve(null), 6000)
            );
            const snap = await Promise.race([getDocs(nextQuery), timeoutPromise]);
            if (!snap || snap.empty) {
                setHasMoreForYou(false);
                return;
            }
            const nextBatch = snap.docs.map(d => ({ id: d.id, ...d.data() } as Post));
            setLastForYouDoc(snap.docs[snap.docs.length - 1] || null);
            setHasMoreForYou(snap.docs.length === 12);
            setExtraForYouPosts((prev) => {
                const seen = new Set(prev.map(p => p.id));
                return [...prev, ...nextBatch.filter(p => !seen.has(p.id))];
            });
        } catch (err) {
            console.warn("Load more posts error:", err);
            setHasMoreForYou(false);
        } finally {
            setIsLoadingMore(false);
        }
    }, [lastForYouDoc, isLoadingMore, hasMoreForYou]);

    const loadMoreSentinelRef = React.useRef<HTMLDivElement | null>(null);

    // Auto-lazy-load the next batch of For You posts as the user scrolls near the bottom
    useEffect(() => {
        if (feedType !== 'foryou' || !hasMoreForYou || isLoadingMore) return;
        const el = loadMoreSentinelRef.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting) {
                    loadMoreForYouPosts();
                }
            },
            { rootMargin: '250px 0px' }
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [feedType, hasMoreForYou, isLoadingMore, loadMoreForYouPosts]);

    // Fetch pinned posts cleanly once so fresh curated/founder highlights always anchor the top
    useEffect(() => {
        let cancelled = false;
        getDocs(query(collection(db, 'posts'), where('isPinned', '==', true), limit(5)))
            .then((snap) => {
                if (cancelled) return;
                setPinnedPosts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Post)));
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    // 1. Real-time "For You" feed — decoupled from ranking dependencies so profile updates never re-subscribe/stall!
    useEffect(() => {
        if (feedType !== 'foryou') return;
        if (rawForYouPosts.length === 0) setIsLoadingForYou(true);

        const safetyTimer = setTimeout(() => {
            setIsLoadingForYou(false);
        }, 4500);

        const postsCollection = collection(db, "posts");
        const forYouQuery = query(
            postsCollection,
            where('groupId', '==', null),
            orderBy("timestamp", "desc"),
            where("timestamp", ">=", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)),
            limit(20)
        );

        const unsubForYou = onSnapshot(forYouQuery, (querySnapshot) => {
            clearTimeout(safetyTimer);
            const postList = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Post));
            setLastForYouDoc(querySnapshot.docs[querySnapshot.docs.length - 1] || null);
            setHasMoreForYou(querySnapshot.docs.length === 20);

            if (initialLoadRef.current && postList.length > forYouCountRef.current && forYouCountRef.current > 0) {
                const diff = postList.length - forYouCountRef.current;
                setNewPostsAvailableCount(prev => prev + diff);
            } else {
                initialLoadRef.current = true;
            }

            forYouCountRef.current = postList.length;
            setRawForYouPosts(postList);
            setIsLoadingForYou(false);
        }, (serverError: any) => {
            clearTimeout(safetyTimer);
            console.error("For You listener error:", serverError);
            setIsLoadingForYou(false);
        });

        return () => {
            clearTimeout(safetyTimer);
            unsubForYou();
        };
    }, [feedType]);

    const forYouPosts = React.useMemo(() => {
        if (rawForYouPosts.length === 0 && pinnedPosts.length === 0) return [];
        const seen = new Set<string>();
        const merged: Post[] = [];
        for (const p of [...pinnedPosts, ...rawForYouPosts]) {
            if (!p?.id || seen.has(p.id)) continue;
            seen.add(p.id);
            merged.push(p);
        }
        return sortForYouPosts(merged);
    }, [pinnedPosts, rawForYouPosts, sortForYouPosts]);

    // 2. Real-time "Following" feed — ONLY subscribes when the user activates the "Following" tab (cuts 50% feed reads)
    useEffect(() => {
        if (feedType !== 'following' || followingUids === null) return;
        if (followingPosts.length === 0) setIsLoadingFollowing(true);

        const postsCollection = collection(db, "posts");
        const followingQuery =
            followingUids.length <= 1
                ? query(
                      postsCollection,
                      where("author.uid", "==", currentUser.uid),
                      where('groupId', '==', null),
                      orderBy("timestamp", "desc"),
                      limit(20)
                  )
                : query(
                      postsCollection,
                      where("author.uid", "in", followingUids.slice(0, 30)),
                      where('groupId', '==', null),
                      orderBy("timestamp", "desc"),
                      limit(20)
                  );

        const unsubFollowing = onSnapshot(followingQuery, (querySnapshot) => {
            const postList = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Post));
            setFollowingPosts(postList);
            setIsLoadingFollowing(false);
        }, (serverError: any) => {
            console.error("Following listener error:", serverError);
            setIsLoadingFollowing(false);
        });

        return () => unsubFollowing();
    }, [feedType, followingUids, currentUser.uid]);

    const [hashtagDbPosts, setHashtagDbPosts] = useState<Post[]>([]);
    const [isLoadingHashtag, setIsLoadingHashtag] = useState(false);

    const cleanTag = activeHashtag ? activeHashtag.replace(/^#/, '').toLowerCase() : null;
    const normalizedTag = cleanTag ? `#${cleanTag}` : null;

    useEffect(() => {
        if (!cleanTag) {
            setHashtagDbPosts([]);
            setIsLoadingHashtag(false);
            return;
        }

        setIsLoadingHashtag(true);
        const postsCollection = collection(db, "posts");
        const q = query(
            postsCollection,
            where("searchKeywords", "array-contains", cleanTag),
            orderBy("timestamp", "desc"),
            limit(25)
        );

        const unsub = onSnapshot(q, (snapshot) => {
            const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Post));
            setHashtagDbPosts(list);
            setIsLoadingHashtag(false);
        }, (err) => {
            console.warn("Hashtag query fallback to local feed filter:", err);
            setIsLoadingHashtag(false);
        });

        return () => unsub();
    }, [cleanTag]);

    // Local filter fallback to guarantee instantaneous results
    const localHashtagPosts = React.useMemo(() => {
        if (!cleanTag) return [];
        const combined = [...forYouPosts, ...followingPosts];
        const seen = new Set<string>();
        return combined.filter(post => {
            if (seen.has(post.id)) return false;
            seen.add(post.id);
            const inHashtags = post.hashtags?.some(h => h.replace(/^#/, '').toLowerCase() === cleanTag);
            const inKeywords = post.searchKeywords?.some(k => k.replace(/^#/, '').toLowerCase() === cleanTag);
            const inContent = post.content?.toLowerCase().includes(`#${cleanTag}`);
            return inHashtags || inKeywords || inContent;
        });
    }, [cleanTag, forYouPosts, followingPosts]);

    const activeDisplayPosts = React.useMemo(() => {
        const baseList = cleanTag
            ? (hashtagDbPosts.length > 0 ? hashtagDbPosts : localHashtagPosts)
            : (feedType === 'foryou' ? forYouPosts : followingPosts);
        const safetyFiltered = baseList.filter((post) => {
            const authorUid = post.author?.uid || '';
            if ((post as any).isHidden && currentUser?.uid !== authorUid) return false;
            if (dismissedPostIds.has(post.id)) return false;
            if (blockedUids?.has(authorUid)) return false;
            if (mutedUids?.has(authorUid)) return false;
            return true;
        });
        return filterPostsForAudience(safetyFiltered, audienceAccessOptions);
    }, [cleanTag, hashtagDbPosts, localHashtagPosts, feedType, forYouPosts, followingPosts, currentUser?.uid, dismissedPostIds, blockedUids, mutedUids, audienceAccessOptions]);

    const handleCreatePost = async (extraSettings?: any) => {
        if (!currentUser || (!newPostContent.trim() && !newPostMedia && !extraSettings?.poll)) return;
        setIsCreatingPost(true);

        try {
            // Run safety pre-check (3.5s bound), cached geolocation (1.5s bound), and media compression+upload IN PARALLEL
            const pollCheckText = extraSettings?.poll
                ? `${extraSettings.poll.question} ${(extraSettings.poll.options || []).map((o: any) => o.label).join(' ')}`
                : '';

            const safetyPromise = runPrePublishSafetyCheck(
                'post',
                `${newPostContent} ${pollCheckText}`.trim(),
                Boolean(newPostMedia)
            );

            const geoPromise: Promise<string | undefined> = (async () => {
                try {
                    const [location, { default: ngeohash }] = await Promise.all([
                        getUserLocation(),
                        import('ngeohash'),
                    ]);
                    return ngeohash.encode(location.coords.latitude, location.coords.longitude, 7);
                } catch {
                    return undefined;
                }
            })();

            const mediaUploadPromise: Promise<{ url?: string; type?: 'image' | 'video' }> = (async () => {
                if (!newPostMedia) return {};
                const fileToUpload =
                    newPostMedia.type === 'image'
                        ? await compressImage(newPostMedia.file)
                        : newPostMedia.file;
                const storageRef = ref(
                    storage,
                    `posts/${currentUser.uid}/${Date.now()}_${fileToUpload.name}`
                );
                const snapshot = await uploadBytes(storageRef, fileToUpload, {
                    contentType: fileToUpload.type || undefined,
                });
                const url = await getDownloadURL(snapshot.ref);
                return { url, type: newPostMedia.type };
            })();

            const [safetyCheck, geohash, uploadedMedia] = await Promise.all([
                safetyPromise,
                geoPromise,
                mediaUploadPromise,
            ]);

            if (!safetyCheck.allowed) {
                toast({
                    variant: 'destructive',
                    title: 'Post Blocked by Content Safety',
                    description: safetyCheck.reason || 'This post violates Lonkind Community Guidelines.',
                });
                return;
            }

            const mediaUrl = uploadedMedia.url;
            const mediaType = uploadedMedia.type;
            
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
                groupId: null, // This is a global post
                mediaUrl: mediaUrl || null,
                mediaType: mediaType || null,
                geohash: geohash || null,
                music: newPostMusic || null,
            };
            if(mediaType === 'image' && mediaUrl) postData.imageUrl = mediaUrl;
            if(mediaType === 'video' && mediaUrl) postData.videoUrl = mediaUrl;
            if(geohash) postData.geohash = geohash;

            if (extraSettings?.isVipOnly) {
                postData.isVipOnly = true;
                postData.unlockCoins = extraSettings.unlockCoins || 50;
                postData.unlockedBy = [currentUser.uid];
            }
            const resolvedRating = classifyPostAudienceRating({
                ...postData,
                content: newPostContent,
                isAdultOnly: Boolean(extraSettings?.isAdultOnly),
                isVipOnly: Boolean(extraSettings?.isVipOnly),
            });
            postData.audienceRating = resolvedRating;
            postData.isAdultOnly = resolvedRating === 'mature_18';
            if (extraSettings?.isCause) {
                postData.isCause = true;
                postData.causeTitle = extraSettings.causeTitle || 'Community Cause';
                postData.targetCoins = extraSettings.targetCoins || 5000;
                postData.raisedCoins = 0;
            }
            if (extraSettings?.poll) {
                postData.poll = extraSettings.poll;
            }
            if (extraSettings?.isSponsoredPost) {
                postData.isSponsoredPost = true;
                if (extraSettings.sponsorName) {
                    postData.sponsorName = String(extraSettings.sponsorName).trim().slice(0, 60);
                }
            }

            // ── Auto-index for search ─────────────────────────────────────
            // Extract hashtags (#word) from the post content
            const hashtagMatches = newPostContent.match(/#\w+/g) || [];
            const hashtags = hashtagMatches.map((h: string) => h.toLowerCase());

            // Build searchKeywords: tokenize content + author name/handle + hashtags
            const contentTokens = newPostContent.toLowerCase()
                .split(/\s+/)
                .map((t: string) => t.replace(/[^a-z0-9#]/g, ''))
                .filter((t: string) => t.length > 1);
            const authorTokens = [
                currentUser.name.toLowerCase(),
                currentUser.handle.toLowerCase(),
                ...currentUser.name.toLowerCase().split(' '),
            ];
            const searchKeywords = Array.from(new Set([
                ...contentTokens,
                ...authorTokens,
                ...hashtags,
            ])).slice(0, 40); // Firestore array-contains-any limit safety

            postData.hashtags = hashtags;
            postData.searchKeywords = searchKeywords;
            if (safetyCheck.flaggedForReview) {
                postData.aiModerationFlagged = true;
            }
            // ─────────────────────────────────────────────────────────────

            const newPostRef = await addDoc(collection(db, 'posts'), postData);
            const completePost = { ...postData, id: newPostRef.id };
            // Optimistically add to top of both feeds
            setFollowingPosts(prev => [completePost, ...prev]);
            setRawForYouPosts(prev => [completePost, ...prev]);
            setNewPostContent('');
            setNewPostMedia(null);
            setNewPostMusic(null);
            toast({ title: 'Success', description: 'Your post has been published.' });
        } catch (serverError: any) {
            // Check if it's a permission error
            if (serverError.code === 'permission-denied') {
                const permissionError = new FirestorePermissionError({
                    path: 'posts',
                    operation: 'create',
                } satisfies SecurityRuleContext);
                errorEmitter.emit('permission-error', permissionError);
            } else {
                // Handle other errors
                console.error("Error creating post: ", serverError);
                toast({ variant: 'destructive', title: 'Error', description: 'Could not create post. Please try again later.' });
            }
        } finally {
            setIsCreatingPost(false);
        }
    };


    return (
        <PullToRefresh onRefresh={handleRefreshFeed} disabled={Boolean(cleanTag)} className="col-span-12 md:col-span-8 lg:col-span-6 relative">
        <main className="relative">
            {newPostsAvailableCount > 0 && (
                <button
                    onClick={() => {
                        setNewPostsAvailableCount(0);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold px-5 py-2.5 rounded-full shadow-2xl transition-all border border-emerald-400/40 flex items-center gap-2 text-sm animate-bounce cursor-pointer"
                >
                    <span>↑ {newPostsAvailableCount} New Post{newPostsAvailableCount > 1 ? 's' : ''} - Tap to view</span>
                </button>
            )}

            {/* Sleek Live Discovery Strip (Expands when creators are LIVE; compact Go Live bar when quiet) */}
            {activeStreams.length > 0 ? (
                <div className="mb-5 p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-rose-950/90 via-fuchsia-950/55 to-slate-900 border border-rose-500/35 shadow-lg">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <span className="relative flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span>
                            </span>
                            <span className="font-extrabold text-xs sm:text-sm text-white uppercase tracking-wider">Live Now</span>
                            <Badge className="bg-rose-600 text-white text-[10px] px-2 py-0.5 rounded-full font-bold">
                                {activeStreams.length} LIVE
                            </Badge>
                        </div>
                        {onGoLive && (
                            <Button
                                size="sm"
                                onClick={onGoLive}
                                className="h-8 px-3 text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-full shadow-md flex items-center gap-1.5 active:scale-95 transition-transform"
                            >
                                <Radio className="h-3.5 w-3.5" />
                                Go Live
                            </Button>
                        )}
                    </div>

                    <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-0.5">
                        {activeStreams.map((stream) => {
                            const rawUid = stream.hostUid || stream.id;
                            const cleanHostUid = rawUid ? rawUid.replace(/^live_/, '') : '';
                            return (
                                <button
                                    type="button"
                                    key={stream.id}
                                    onClick={() => {
                                        if (onWatchLive && cleanHostUid) onWatchLive(cleanHostUid);
                                    }}
                                    className="flex-shrink-0 flex items-center gap-2.5 p-2 pr-3 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-rose-500/30 hover:border-rose-400/70 cursor-pointer transition-all active:scale-[0.98] group text-left shadow-sm"
                                >
                                    <div className="relative shrink-0">
                                        <Avatar className="h-11 w-11 ring-2 ring-rose-500 ring-offset-2 ring-offset-slate-950 shadow-md">
                                            <AvatarImage src={stream.hostAvatar} alt={stream.hostName || 'Host'} />
                                            <AvatarFallback className="bg-rose-600 text-white text-xs font-bold">
                                                {stream.hostName ? stream.hostName.charAt(0) : 'L'}
                                            </AvatarFallback>
                                        </Avatar>
                                        <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-rose-600 text-[8px] font-black text-white px-1.5 py-0.5 rounded-full uppercase shadow">LIVE</span>
                                    </div>
                                    <div className="flex flex-col min-w-0 max-w-[135px]">
                                        <span className="text-xs font-bold text-white group-hover:text-rose-300 transition-colors truncate">
                                            {stream.hostName || 'Live Creator'}
                                        </span>
                                        {stream.streamTitle && (
                                            <span className="text-[10px] text-slate-300 truncate">
                                                {stream.streamTitle}
                                            </span>
                                        )}
                                        <span className="text-[10px] text-rose-300 flex items-center gap-1 mt-0.5 font-semibold">
                                            <Eye className="h-3 w-3 text-rose-400 shrink-0" /> {typeof stream.viewerCount === 'number' ? stream.viewerCount : 0} watching
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            ) : onGoLive ? (
                <div className="mb-4 px-3.5 py-2.5 rounded-2xl bg-card border border-border/70 flex items-center justify-between gap-3 shadow-sm">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-8 w-8 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                            <Radio className="h-4 w-4 text-rose-500" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-xs font-extrabold text-foreground truncate">Go Live on Lonkind</p>
                            <p className="text-[11px] text-muted-foreground truncate">Host a broadcast, invite co-hosts &amp; earn gifts</p>
                        </div>
                    </div>
                    <Button
                        size="sm"
                        onClick={onGoLive}
                        className="h-8 px-3.5 text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-full shadow-sm shrink-0 active:scale-95 transition-transform"
                    >
                        Start Live
                    </Button>
                </div>
            ) : null}

            {/* Upcoming Scheduled Lives Horizontal Row */}
            <UpcomingLivesBanner
                currentUser={currentUser}
                onWatchLive={onWatchLive}
                onStartScheduledLive={onStartScheduledLive}
                className="mb-5"
            />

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
            
            <div className="space-y-6 mt-6">
                {cleanTag ? (
                    <div className="flex items-center justify-between p-4 bg-indigo-500/10 border border-indigo-500/30 rounded-2xl mb-4 backdrop-blur-md shadow-sm">
                        <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 font-extrabold text-xl">
                                #
                            </div>
                            <div>
                                <h2 className="text-base font-bold text-foreground">{normalizedTag}</h2>
                                <p className="text-xs text-muted-foreground">
                                    {activeDisplayPosts.length} {activeDisplayPosts.length === 1 ? 'post' : 'posts'} found
                                </p>
                            </div>
                        </div>
                        {onClearHashtag && (
                            <Button 
                                variant="ghost" 
                                size="sm" 
                                onClick={onClearHashtag}
                                className="text-xs font-semibold text-slate-300 hover:text-white bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 rounded-lg px-3 py-1.5 transition-colors"
                            >
                                Clear filter ✕
                            </Button>
                        )}
                    </div>
                ) : (
                    <div className="flex items-center gap-2 mb-4">
                        <Tabs value={feedType} onValueChange={(v) => setFeedType(v as any)} className="flex-1">
                            <TabsList className="grid w-full grid-cols-2 rounded-2xl p-1 h-11 bg-muted/70 border border-border/60">
                                <TabsTrigger value="foryou" className="rounded-xl font-extrabold text-xs sm:text-sm data-[state=active]:shadow-sm">
                                    ✨ For You
                                </TabsTrigger>
                                <TabsTrigger value="following" className="rounded-xl font-extrabold text-xs sm:text-sm data-[state=active]:shadow-sm">
                                    Following
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleRefreshFeed()}
                            disabled={isRefreshingFeed}
                            title="Refresh homepage feed"
                            aria-label="Refresh homepage feed"
                            className="h-11 px-3 rounded-2xl border-border/60 bg-muted/50 hover:bg-muted font-semibold text-xs gap-1.5 shrink-0"
                        >
                            <RefreshCw className={`h-4 w-4 ${isRefreshingFeed ? 'animate-spin text-indigo-400' : ''}`} />
                            <span className="hidden sm:inline">Refresh</span>
                        </Button>
                    </div>
                )}

                {(isLoadingPosts || (cleanTag && isLoadingHashtag && activeDisplayPosts.length === 0)) ? (
                    <div className="flex flex-col space-y-5">
                        <FeedCardSkeleton withMedia />
                        <AdCardSkeleton />
                        <FeedCardSkeleton withMedia={false} />
                    </div>
                ) : activeDisplayPosts.length > 0 ? (() => {
                    const viewerAge = typeof (currentUser as any)?.age === 'number' ? (currentUser as any).age : null;
                    const eligibleAds = filterEligibleAdsForViewer(activeAds, viewerAge);
                    const feedAds = eligibleAds.filter(
                        (a) => a.placement !== 'live' && a.targetType !== 'live' && Boolean(a.mediaUrl)
                    );
                    const filteredExtras = filterPostsForAudience(
                        extraForYouPosts.filter((ep) => {
                            const authorUid = ep.author?.uid || '';
                            if ((ep as any).isHidden && currentUser?.uid !== authorUid) return false;
                            if (dismissedPostIds.has(ep.id)) return false;
                            if (blockedUids?.has(authorUid) || mutedUids?.has(authorUid)) return false;
                            return !activeDisplayPosts.some((ap) => ap.id === ep.id);
                        }),
                        audienceAccessOptions
                    );
                    const mergedFeedPosts =
                        feedType === 'foryou' && !cleanTag
                            ? [...activeDisplayPosts, ...sortForYouPosts(filteredExtras)]
                            : activeDisplayPosts;

                    return (
                    <div className="flex flex-col space-y-6">
                        {mergedFeedPosts.map((post, idx) => {
                            // Max 1 sponsored card every 8 organic posts (never back-to-back)
                            const shouldInjectAd = feedAds.length > 0 && (idx + 1) % 8 === 0;
                            const adForSlot = shouldInjectAd
                                ? feedAds[Math.floor(idx / 8) % feedAds.length]
                                : null;
                            return (
                                <React.Fragment key={post.id}>
                                    <PostCard 
                                        post={post}
                                        currentUser={currentUser}
                                        onReact={(postId, reaction) => onReact && onReact(postId, reaction, post.author?.uid || '')} 
                                        onCommentClick={onComment} 
                                        onSavePost={onSavePost} 
                                        onDeletePost={onDeletePost}
                                        onMuteUser={onMuteUser}
                                        userReaction={userReactions?.get ? userReactions.get(post.id) : undefined} 
                                        isSaved={savedPostIds?.has ? savedPostIds.has(post.id) : false}
                                        isAuthorLive={Boolean(post.author?.uid && activeLiveUids?.has && activeLiveUids.has(post.author.uid))}
                                        onWatchLive={onWatchLive}
                                        onNotInterested={feedType === 'foryou' ? handleNotInterested : undefined}
                                    />
                                    {adForSlot && (
                                        <SponsoredAdCard
                                            campaign={adForSlot}
                                            viewerUid={currentUser?.uid}
                                            variant="feed"
                                            onHidden={(id) => setActiveAds((prev) => prev.filter((a) => a.id !== id))}
                                        />
                                    )}
                                </React.Fragment>
                            );
                        })}

                        {feedType === 'foryou' && !cleanTag && hasMoreForYou && (
                            <div ref={loadMoreSentinelRef} className="pt-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={loadMoreForYouPosts}
                                    disabled={isLoadingMore}
                                    className="w-full rounded-xl h-10 font-bold text-xs"
                                >
                                    {isLoadingMore ? (
                                        <><Loader2 className="h-3.5 w-3.5 animate-spin mr-2" /> Loading more posts...</>
                                    ) : (
                                        'Load More Posts'
                                    )}
                                </Button>
                            </div>
                        )}
                    </div>
                    );
                })() : cleanTag ? (
                    <EmptyState
                        icon={<span className="text-xl font-black">#</span>}
                        title={`No posts found with ${normalizedTag}`}
                        description="Be the first creator to share a post with this hashtag!"
                        action={
                            onClearHashtag ? (
                                <Button variant="outline" size="sm" className="rounded-xl" onClick={onClearHashtag}>
                                    View All Posts
                                </Button>
                            ) : undefined
                        }
                    />
                ) : (
                    <EmptyState
                        icon={<Users className="h-6 w-6" />}
                        title="Your Feed is Quiet"
                        description="Follow creators to see their posts here, or explore trending posts across Lonkind."
                        action={
                            <Link href="/?view=explore">
                                <Button variant="outline" size="sm" className="rounded-xl">
                                    Explore Lonkind
                                </Button>
                            </Link>
                        }
                    />
                )}
            </div>
        </main>
        </PullToRefresh>
    );
}
