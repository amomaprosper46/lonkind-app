'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ThumbsUp, MessageCircle, Share2, MoreHorizontal, MoreVertical, Download, Play, Heart, Smile, Frown, Loader2, Bookmark, BadgeCheck, Languages, Image, Film, Wand2, Trash2, Coins, AlertTriangle, VolumeX, Music, Lock, Newspaper, ExternalLink, Video, ChevronDown, ChevronUp, Sparkles, EyeOff, Eye, TrendingUp, Flame, Scissors, Megaphone, BarChart3, CheckCircle2, Copy, Pin, Maximize2, X } from 'lucide-react';
import { VerifiedBadge, isVerifiedAccount } from '@/components/ui/verified-badge';
import { downloadLonkindMediaWithWatermark } from '@/lib/lonkind-media-download';
import { computePollPercentages, type FeedPollData } from '@/lib/post-polls';
import { formatCompactViews } from '@/lib/post-view-analytics';
import PostViewsAnalyticsDialog from './post-views-analytics-dialog';
import { PromoteDialog } from './promote-dialog';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Timestamp, doc, updateDoc } from 'firebase/firestore';
import { formatDistanceToNow } from 'date-fns';
import Link from 'next/link';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import ReactionListDialog from './reaction-list-dialog';
import { toast } from '@/hooks/use-toast';
import { buildCanonicalShareUrl } from '@/lib/share-url';
import { postAuthedJson } from '@/lib/authed-fetch';
import { PulseLoader } from 'react-spinners';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '../ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '../ui/alert-dialog';
import TipDialog from './tip-dialog';
import UnifiedReportDialog from './unified-report-dialog';
import type { CurrentUser } from './social-dashboard';
import { auth, db, getAppCheckHeaders } from '@/lib/firebase';
import { useLiveUserProfile } from '@/hooks/use-live-user-profile';
import { recommendationTracker } from '@/lib/recommendation-tracker';
import { submitUniquePostView } from '@/lib/unique-post-view-client';


interface PostAuthor {
    name: string;
    avatarUrl: string;
    handle: string;
    uid: string;
    isProfessional?: boolean;
}

export type ReactionType = 'like' | 'love' | 'laugh' | 'sad';

export interface Post {
    id: string;
    author: PostAuthor;
    content: string;
    imageUrl?: string;
    videoUrl?: string;
    reactions: { [key in ReactionType]?: number };
    comments: number;
    timestamp: Timestamp;
    geohash?: string;
    groupId?: string | null;
    music?: { title: string, url: string } | null;
    isVipOnly?: boolean;
    unlockCoins?: number;
    unlockedBy?: string[];
    isCause?: boolean;
    causeTitle?: string;
    targetCoins?: number;
    raisedCoins?: number;
    isHidden?: boolean;
    isPinned?: boolean;
    sharesCount?: number;
    viewsCount?: number;
    moderationStatus?: string;
    hashtags?: string[];
    searchKeywords?: string[];
    isSponsoredPost?: boolean;
    sponsorName?: string | null;
    promotionStatus?: string | null;
    attribution?: {
        publisher: string;
        originalTitle?: string;
        sourceUrl?: string;
        publishedDate?: string;
        license?: string;
    } | null;
    videoScript?: {
        hook: string;
        narration: string;
        visualCues: string[];
        anchorSignoff: string;
    } | null;
    isLiveClip?: boolean;
    clipId?: string;
    sourceStreamId?: string;
    clipDurationSec?: number;
    clippedByName?: string;
    poll?: FeedPollData | null;
    isAutomated?: boolean;
    botKind?: string;
}

interface PostCardProps {
    post: Post;
    currentUser: CurrentUser;
    onReact: (postId: string, reaction: ReactionType, authorUid: string) => void;
    onCommentClick: (post: Post) => void;
    onSavePost: (postId: string) => void;
    onDeletePost: (postId: string) => void;
    userReaction?: ReactionType | null;
    isSaved: boolean;
    onReportPost?: (post: Post) => void;
    onMuteUser?: (user: PostAuthor) => void;
    isAuthorLive?: boolean;
    onWatchLive?: (hostUid: string) => void;
    recommendationReason?: string;
    recommendationBadgeType?: 'interest' | 'creator' | 'rising' | 'trending' | 'discovery' | 'similar';
    onNotInterested?: (post: Post) => void;
    isGuest?: boolean;
    onRequireAuth?: () => void;
}

const reactionIcons: { [key in ReactionType]: React.ElementType } = {
    like: ThumbsUp,
    love: Heart,
    laugh: Smile,
    sad: Frown,
};

const ReactionButton = ({ reaction, onReact, isActive }: { reaction: ReactionType, onReact: () => void, isActive: boolean }) => {
    const Icon = reactionIcons[reaction];
    return (
        <Button variant="ghost" size="icon" onClick={onReact} className={cn('rounded-full', { 'bg-primary/20': isActive })}>
            <Icon className={cn('h-5 w-5', {
                'text-blue-500 fill-blue-500': reaction === 'like' && isActive,
                'text-red-500 fill-red-500': reaction === 'love' && isActive,
                'text-yellow-500 fill-yellow-500': reaction === 'laugh' && isActive,
                'text-yellow-600 fill-yellow-600': reaction === 'sad' && isActive,
                'text-muted-foreground': !isActive
            })} />
        </Button>
    )
};

export default function PostCard({ post, currentUser, onReact, onCommentClick, onSavePost, onDeletePost, userReaction, isSaved, onReportPost, onMuteUser, isAuthorLive, onWatchLive, recommendationReason, recommendationBadgeType, onNotInterested, isGuest = false, onRequireAuth }: PostCardProps) {
    const isGuestVisitor = Boolean(isGuest || !currentUser?.uid);
    const rawAuthor = post?.author || { name: 'Lonkind Member', handle: 'member', avatarUrl: '', uid: '' };
    const liveAuthor = useLiveUserProfile(
        rawAuthor.uid,
        rawAuthor.avatarUrl,
        rawAuthor.name,
        rawAuthor.handle
    );
    const author: PostAuthor = {
        ...rawAuthor,
        name: liveAuthor.name,
        handle: liveAuthor.handle,
        avatarUrl: liveAuthor.avatarUrl,
        isProfessional: liveAuthor.isProfessional ?? rawAuthor.isProfessional,
    };
    const { content, imageUrl, videoUrl, reactions, comments, timestamp } = post || {};
    const totalReactions = Object.values(reactions || {}).reduce((a, b) => a + (b || 0), 0);
    const CurrentReactionIcon = userReaction ? reactionIcons[userReaction] : ThumbsUp;
    const [isReactionDialogOpen, setIsReactionDialogOpen] = useState(false);
    const [isReactionTrayOpen, setIsReactionTrayOpen] = useState(false);
    const reactionWrapperRef = useRef<HTMLDivElement>(null);
    const reactionHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const reactionHoldTriggeredRef = useRef(false);
    const reactionPressStartRef = useRef<{ x: number; y: number } | null>(null);

    useEffect(() => {
        if (!isReactionTrayOpen) return;
        const handleOutside = (event: PointerEvent | MouseEvent | TouchEvent) => {
            if (
                reactionWrapperRef.current &&
                !reactionWrapperRef.current.contains(event.target as Node)
            ) {
                setIsReactionTrayOpen(false);
            }
        };
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setIsReactionTrayOpen(false);
        };
        document.addEventListener('pointerdown', handleOutside);
        document.addEventListener('keydown', handleKey);
        return () => {
            document.removeEventListener('pointerdown', handleOutside);
            document.removeEventListener('keydown', handleKey);
        };
    }, [isReactionTrayOpen]);

    useEffect(() => {
        return () => {
            if (reactionHoldTimerRef.current) clearTimeout(reactionHoldTimerRef.current);
        };
    }, []);

    const clearReactionHoldTimer = () => {
        if (reactionHoldTimerRef.current) {
            clearTimeout(reactionHoldTimerRef.current);
            reactionHoldTimerRef.current = null;
        }
        reactionPressStartRef.current = null;
    };

    const handleLikePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        clearReactionHoldTimer();
        reactionHoldTriggeredRef.current = false;
        reactionPressStartRef.current = { x: e.clientX, y: e.clientY };
        reactionHoldTimerRef.current = setTimeout(() => {
            reactionHoldTriggeredRef.current = true;
            setIsReactionTrayOpen(true);
        }, 360);
    };

    const handleLikePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
        if (!reactionPressStartRef.current || !reactionHoldTimerRef.current) return;
        const dx = e.clientX - reactionPressStartRef.current.x;
        const dy = e.clientY - reactionPressStartRef.current.y;
        if (Math.hypot(dx, dy) > 12) {
            clearReactionHoldTimer();
        }
    };

    const handleLikeClick = () => {
        clearReactionHoldTimer();
        if (reactionHoldTriggeredRef.current) {
            reactionHoldTriggeredRef.current = false;
            return;
        }
        if (isGuestVisitor) {
            onRequireAuth?.();
            return;
        }
        setIsReactionTrayOpen(false);
        onReact(post.id, userReaction || 'like', post.author.uid);
    };
    
    const [translatedContent, setTranslatedContent] = useState<string | null>(null);
    const [isTranslating, setIsTranslating] = useState(false);
    const [showOriginal, setShowOriginal] = useState(false);
    
    const [translatedImageText, setTranslatedImageText] = useState<string | null>(null);
    const [isTranslatingImage, setIsTranslatingImage] = useState(false);
    const [showImageTranslation, setShowImageTranslation] = useState(false);

    const [activeAiTask, setActiveAiTask] = useState<string | null>(null);
    const [isTipOpen, setIsTipOpen] = useState(false);
    const [isReportOpen, setIsReportOpen] = useState(false);
    const [isViewsDashboardOpen, setIsViewsDashboardOpen] = useState(false);
    const [optimisticViewsCount, setOptimisticViewsCount] = useState<number>(
        Math.max(0, Number((post as any)?.viewsCount ?? 0))
    );
    const [isUnlocking, setIsUnlocking] = useState(false);
    const [isUnlocked, setIsUnlocked] = useState(false);
    const [showVideoScript, setShowVideoScript] = useState(false);

    const cardRef = useRef<HTMLDivElement>(null);
    const videoElementRef = useRef<HTMLVideoElement>(null);
    const expandedVideoRef = useRef<HTMLVideoElement>(null);
    const [isVideoExpanded, setIsVideoExpanded] = useState(false);
    const [isInlineVideoPlaying, setIsInlineVideoPlaying] = useState(false);
    const [isDownloadingMedia, setIsDownloadingMedia] = useState(false);
    const videoPreviewSrc = videoUrl ? (videoUrl.includes('#') ? videoUrl : `${videoUrl}#t=0.001`) : undefined;
    const expandResumeTimeRef = useRef(0);
    const visibleStartMsRef = useRef<number | null>(null);
    const videoPlayStartMsRef = useRef<number | null>(null);

    useEffect(() => {
        setOptimisticViewsCount((prev) => Math.max(prev, Number((post as any)?.viewsCount ?? 0)));
    }, [post?.viewsCount]);

    const recordPostView = React.useCallback(() => {
        submitUniquePostView({
            uid: currentUser?.uid,
            authorUid: author?.uid,
            postId: post?.id,
            isGuest: isGuestVisitor,
            onCounted: () => setOptimisticViewsCount((prev) => prev + 1),
        });
    }, [post?.id, currentUser?.uid, author?.uid, isGuestVisitor]);

    const handleDownloadMedia = async (mediaType: 'image' | 'video', targetUrl: string) => {
        if (!targetUrl || isDownloadingMedia) return;
        setIsDownloadingMedia(true);
        try {
            const result = await downloadLonkindMediaWithWatermark({
                url: targetUrl,
                mediaType,
                authorHandle: author.handle,
                postId: post.id,
                onStatus: (message) => {
                    toast({ title: 'Preparing Lonkind download', description: message });
                },
            });
            toast({
                title: result.watermarked ? 'Saved with Lonkind badge' : 'Download started',
                description: `${result.filename} saved cleanly.`,
            });
        } catch (err: any) {
            toast({
                variant: 'destructive',
                title: 'Download failed',
                description: err?.message || 'Could not download this media file right now.',
            });
        } finally {
            setIsDownloadingMedia(false);
        }
    };

    const openExpandedVideo = () => {
        if (!videoUrl) return;
        const inlineVid = videoElementRef.current;
        if (inlineVid) {
            expandResumeTimeRef.current = Number.isFinite(inlineVid.currentTime) ? inlineVid.currentTime : 0;
            if (!inlineVid.paused) inlineVid.pause();
        }
        setIsVideoExpanded(true);
    };

    const closeExpandedVideo = () => {
        const expVid = expandedVideoRef.current;
        const inlineVid = videoElementRef.current;
        if (expVid && inlineVid && Number.isFinite(expVid.currentTime)) {
            try {
                inlineVid.currentTime = expVid.currentTime;
            } catch {}
        }
        if (expVid && !expVid.paused) expVid.pause();
        setIsVideoExpanded(false);
    };

    useEffect(() => {
        if (!isVideoExpanded) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') closeExpandedVideo();
        };
        document.addEventListener('keydown', handleEsc);
        return () => {
            document.body.style.overflow = prevOverflow;
            document.removeEventListener('keydown', handleEsc);
        };
    }, [isVideoExpanded]);

    const [isPromoteOpen, setIsPromoteOpen] = useState(false);
    const [pollState, setPollState] = useState<FeedPollData | null>(post.poll || null);
    const [selectedPollOptionId, setSelectedPollOptionId] = useState<string | null>(null);
    const [isVotingPoll, setIsVotingPoll] = useState(false);

    useEffect(() => {
        setPollState(post.poll || null);
    }, [post.poll]);

    const isAuthor = author.uid === currentUser.uid;
    const isOwnerPost = isAuthor;
    const isSuperAdmin =
        (currentUser as any)?.role === 'super_admin' ||
        (currentUser as any)?.isAdmin === true ||
        String(currentUser?.handle || '').toLowerCase() === 'mow';
    const [isPinnedLocal, setIsPinnedLocal] = useState(Boolean(post.isPinned));
    const sharesCount = Math.max(0, Number(post.sharesCount || 0));
    const canViewVip = !post.isVipOnly || isAuthor || post.unlockedBy?.includes(currentUser?.uid) || isUnlocked;

    useEffect(() => {
        setIsPinnedLocal(Boolean(post.isPinned));
    }, [post.isPinned]);

    const handleTogglePin = async () => {
        if (!isSuperAdmin || !post?.id) return;
        const nextPinned = !isPinnedLocal;
        setIsPinnedLocal(nextPinned);
        try {
            await updateDoc(doc(db, 'posts', post.id), { isPinned: nextPinned });
            toast({
                title: nextPinned ? 'Post Pinned to Top' : 'Post Unpinned',
                description: nextPinned
                    ? 'This post is now anchored near the top of the Home Feed.'
                    : 'Removed from top pinned highlights.',
            });
        } catch {
            setIsPinnedLocal(!nextPinned);
            toast({
                variant: 'destructive',
                title: 'Pin Failed',
                description: 'Could not update pin status right now.',
            });
        }
    };

    // Viewport-based impression, dwell time, and offscreen video pause tracking
    useEffect(() => {
        const el = cardRef.current;
        if (!el || !currentUser?.uid || !post?.id) return;

        let impressionTimer: ReturnType<typeof setTimeout> | null = null;

        const observer = new IntersectionObserver(
            (entries) => {
                const entry = entries[0];
                if (!entry) return;

                if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
                    if (!visibleStartMsRef.current) {
                        visibleStartMsRef.current = Date.now();
                    }
                    if (!impressionTimer) {
                        impressionTimer = setTimeout(() => {
                            recommendationTracker.track(currentUser.uid, {
                                type: 'impression',
                                post,
                                postId: post.id,
                                authorUid: author.uid,
                            });
                            recordPostView();
                        }, 1500);
                    }
                } else {
                    if (impressionTimer) {
                        clearTimeout(impressionTimer);
                        impressionTimer = null;
                    }
                    if (visibleStartMsRef.current) {
                        const dwellSeconds = (Date.now() - visibleStartMsRef.current) / 1000;
                        visibleStartMsRef.current = null;
                        if (dwellSeconds >= 3.5) {
                            recommendationTracker.track(currentUser.uid, {
                                type: 'dwell',
                                post,
                                postId: post.id,
                                authorUid: author.uid,
                                dwellSeconds,
                            });
                        }
                    }
                    // Pause inline video when scrolled out of view to save bandwidth & battery
                    const vid = videoElementRef.current;
                    if (vid && !vid.paused) {
                        vid.pause();
                    }
                }
            },
            { threshold: [0, 0.5] }
        );

        observer.observe(el);
        return () => {
            if (impressionTimer) clearTimeout(impressionTimer);
            observer.disconnect();
        };
    }, [currentUser?.uid, post, author.uid]);

    const handleVideoPlay = () => {
        videoPlayStartMsRef.current = Date.now();
        recordPostView();
    };

    const handleVideoPauseOrEnd = () => {
        if (!videoPlayStartMsRef.current || !currentUser?.uid) return;
        const watchSeconds = (Date.now() - videoPlayStartMsRef.current) / 1000;
        videoPlayStartMsRef.current = null;
        const duration = videoElementRef.current?.duration || 15;

        if (watchSeconds >= 3) {
            recommendationTracker.track(currentUser.uid, {
                type: 'video_watch',
                post,
                postId: post.id,
                authorUid: author.uid,
                watchSeconds,
                videoDurationSeconds: Number.isFinite(duration) ? duration : 15,
            });
        } else if (watchSeconds > 0.3 && watchSeconds < 2.0) {
            recommendationTracker.track(currentUser.uid, {
                type: 'video_skip',
                post,
                postId: post.id,
                authorUid: author.uid,
            });
        }
    };

    const handleUnlockVip = async () => {
        if (isGuestVisitor) {
            onRequireAuth?.();
            return;
        }
        if (!currentUser) {
            toast({ variant: 'destructive', title: 'Error', description: 'You must be logged in to unlock VIP content.' });
            return;
        }
        setIsUnlocking(true);
        try {
            const [idToken, appCheckHeaders] = await Promise.all([
                auth.currentUser?.getIdToken(),
                getAppCheckHeaders(),
            ]);
            if (!idToken) throw new Error("Authentication token missing.");

            const res = await fetch('/api/vip-unlock', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`,
                    ...appCheckHeaders,
                },
                body: JSON.stringify({ postId: post.id }),
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Failed to unlock post.');
            }
            setIsUnlocked(true);
            toast({ title: '🎉 Unlocked!', description: 'You now have permanent VIP access to this post!' });
        } catch (err: any) {
            toast({ variant: 'destructive', title: 'Unlock Failed', description: err.message || 'An error occurred.' });
        } finally {
            setIsUnlocking(false);
        }
    };


    const formattedTimestamp = React.useMemo(() => {
        if (!timestamp) return 'Just now';
        try {
            if (typeof (timestamp as any).toDate === 'function') {
                return formatDistanceToNow((timestamp as any).toDate(), { addSuffix: true });
            }
            if (typeof timestamp === 'number') {
                return formatDistanceToNow(new Date(timestamp), { addSuffix: true });
            }
            if (typeof timestamp === 'string') {
                const parsed = new Date(timestamp);
                if (!Number.isNaN(parsed.getTime())) {
                    return formatDistanceToNow(parsed, { addSuffix: true });
                }
            }
            if (typeof (timestamp as any).seconds === 'number') {
                return formatDistanceToNow(new Date((timestamp as any).seconds * 1000), { addSuffix: true });
            }
        } catch {
            // fallback
        }
        return 'Just now';
    }, [timestamp]);

    const postShareUrl = buildCanonicalShareUrl(`/?post=${encodeURIComponent(post.id)}`);

    const handleCopyPostLink = async () => {
        try {
            await navigator.clipboard.writeText(postShareUrl);
            toast({
                title: 'Post Link Copied!',
                description: `${postShareUrl} has been copied to your clipboard.`,
            });
        } catch (err) {
            console.error('Failed to copy: ', err);
            toast({
                variant: 'destructive',
                title: 'Failed to Copy',
                description: 'Could not copy the link.',
            });
        }
    };

    const handleShareWhatsApp = () => {
        const snippet = (content || pollState?.question || `Check out @${author.handle}'s post on Lonkind!`).slice(0, 120);
        const waText = `${snippet} — see it on Lonkind: ${postShareUrl}`;
        if (typeof window !== 'undefined') {
            window.open(`https://wa.me/?text=${encodeURIComponent(waText)}`, '_blank', 'noopener,noreferrer');
        }
    };

    const handleShare = async () => {
        const shareTitle = `${author.name} (@${author.handle}) on Lonkind`;
        try {
            if (typeof navigator !== 'undefined' && navigator.share) {
                await navigator.share({
                    title: shareTitle,
                    text: (content || pollState?.question || `Check out ${author.name}'s post on Lonkind!`).slice(0, 140),
                    url: postShareUrl,
                });
                return;
            }
        } catch {
            // Fall back to clipboard copy
        }
        await handleCopyPostLink();
    };

    const handleVotePoll = async (optionId: string) => {
        if (isGuestVisitor) {
            onRequireAuth?.();
            return;
        }
        if (isVotingPoll || selectedPollOptionId) return;
        setIsVotingPoll(true);
        try {
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken) {
                onRequireAuth?.();
                return;
            }
            const res = await fetch('/api/posts/poll-vote', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ postId: post.id, optionId }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.status === 409 && data.poll) {
                setPollState(data.poll);
                if (data.selectedOptionId) setSelectedPollOptionId(data.selectedOptionId);
                toast({ title: 'Already Voted', description: 'Your vote on this poll is already recorded.' });
                return;
            }
            if (!res.ok || !data.poll) {
                throw new Error(data.error || 'Could not record vote.');
            }
            setPollState(data.poll);
            setSelectedPollOptionId(data.selectedOptionId || optionId);
            toast({ title: 'Vote Counted!', description: 'Thanks for voting on this Lonkind poll.' });
        } catch (err: any) {
            toast({ variant: 'destructive', title: 'Vote Failed', description: err.message || 'Could not vote.' });
        } finally {
            setIsVotingPoll(false);
        }
    };

    const handleTranslate = async () => {
        if (translatedContent) {
            setShowOriginal(!showOriginal);
            return;
        }
        setIsTranslating(true);
        setActiveAiTask('Translating...');
        try {
            const res = await postAuthedJson<{ success?: boolean; translation?: string }>('/api/ai/tools', {
                action: 'translate_text',
                text: content,
            });
            if (!res.ok || !res.data?.translation) {
                throw new Error('Could not translate the post.');
            }
            setTranslatedContent(res.data.translation);
            setShowOriginal(false);
        } catch (error) {
            console.error("Translation error:", error);
            toast({ variant: 'destructive', title: 'Translation Failed', description: 'Could not translate the post.' });
        } finally {
            setIsTranslating(false);
            setActiveAiTask(null);
        }
    };
    
    const handleTranslateImage = async () => {
        if (!imageUrl) return;
        if (isGuestVisitor) {
            onRequireAuth?.();
            return;
        }
        if (translatedImageText) {
            setShowImageTranslation(!showImageTranslation);
            return;
        }
        setIsTranslatingImage(true);
        setActiveAiTask('Reading image...');
        try {
            if (!currentUser) {
                 toast({ variant: 'destructive', title: 'Error', description: 'You must be logged in.' });
                 return;
            }
            const res = await postAuthedJson<{ success?: boolean; translation?: string; message?: string; error?: string }>(
                '/api/ai/tools',
                { action: 'translate_image', imageUrl }
            );
            const result = res.data;
            if (res.ok && result?.success && result.translation?.trim()) {
                setTranslatedImageText(result.translation);
                setShowImageTranslation(true);
            } else {
                 toast({ title: 'No Text Found', description: result?.message || result?.error || 'The AI could not find any text in this image.' });
            }
        } catch (error) {
            console.error("Image translation error:", error);
            toast({ variant: 'destructive', title: 'Translation Failed', description: 'Could not translate text in the image.' });
        } finally {
            setIsTranslatingImage(false);
            setActiveAiTask(null);
        }
    };

    const isAiBusy = isTranslating || isTranslatingImage;

    if (post.isHidden && currentUser?.uid !== post.author.uid) {
        return null;
    }

    return (
        <Card ref={cardRef} className={cn("relative z-0 isolate overflow-hidden rounded-2xl border-border/70 hover:border-border shadow-sm transition-all duration-150")}>
            {!isGuestVisitor && currentUser && <TipDialog isOpen={isTipOpen} onOpenChange={setIsTipOpen} currentUser={currentUser} recipient={post.author} postId={post.id} isCauseDonation={post.isCause} />}
            {!isGuestVisitor && currentUser && (
                <UnifiedReportDialog
                    isOpen={isReportOpen}
                    onClose={() => setIsReportOpen(false)}
                    reporterUid={currentUser.uid}
                    reporterName={currentUser.name || 'Community Member'}
                    reporterHandle={currentUser.handle || 'anonymous'}
                    targetType="post"
                    targetId={post.id}
                    targetOwnerUid={post.author.uid}
                    targetAuthorHandle={post.author.handle}
                    targetContentSnippet={post.content}
                />
            )}
            {isPinnedLocal && (
                <div className="px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center gap-1.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                    <Pin className="h-3.5 w-3.5 shrink-0" />
                    <span>Pinned Post</span>
                </div>
            )}
            {recommendationReason && (
                <div className="px-4 py-1.5 bg-indigo-500/5 border-b border-border/40 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1.5 font-medium text-indigo-400/90 truncate">
                        {recommendationBadgeType === 'rising' ? (
                            <TrendingUp className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        ) : recommendationBadgeType === 'trending' ? (
                            <Flame className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                        ) : (
                            <Sparkles className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                        )}
                        <span className="truncate">{recommendationReason}</span>
                    </span>
                    {onNotInterested && !isAuthor && (
                        <button
                            type="button"
                            onClick={() => onNotInterested(post)}
                            className="text-[10px] text-muted-foreground hover:text-foreground transition-colors shrink-0 ml-2"
                            title="Hide this post and show fewer like it"
                        >
                            Not interested
                        </button>
                    )}
                </div>
            )}
            {post.isHidden && (
                <div className="bg-destructive/15 border-b border-destructive/30 text-destructive px-4 py-2 text-xs font-bold flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>This post has been hidden from the public timeline by Lonkind Moderator AI following community safety reports.</span>
                </div>
            )}
            <CardHeader className="p-4 flex flex-row items-center justify-between">
                <div className="flex items-center gap-3">
                    {isAuthorLive && onWatchLive ? (
                        <div 
                            onClick={() => onWatchLive(author.uid)} 
                            className="relative cursor-pointer group"
                            title={`${author.name} is streaming live! Click to watch.`}
                        >
                            <Avatar className="ring-2 ring-rose-500 ring-offset-2 ring-offset-background animate-pulse transition-transform group-hover:scale-105">
                                <AvatarImage src={author.avatarUrl} alt={author.name} data-ai-hint="user avatar" />
                                <AvatarFallback className="bg-rose-600 text-white font-bold">{author.name.charAt(0)}</AvatarFallback>
                            </Avatar>
                            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-rose-600 text-[8px] font-black text-white px-1.5 py-0.2 rounded-full uppercase shadow tracking-wider">
                                LIVE
                            </span>
                        </div>
                    ) : (
                        <Link href={`/profile/${author.handle}`}>
                            <Avatar>
                                <AvatarImage src={author.avatarUrl} alt={author.name} data-ai-hint="user avatar" />
                                <AvatarFallback>{author.name.charAt(0)}</AvatarFallback>
                            </Avatar>
                        </Link>
                    )}
                    <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <Link href={`/profile/${author.handle}`} className="font-semibold hover:underline">{author.name}</Link>
                            {isAuthorLive && onWatchLive && (
                                <button
                                    onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        onWatchLive(author.uid);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black tracking-wide shadow-sm hover:bg-rose-500 transition-colors animate-pulse cursor-pointer"
                                    title="Watch Live Stream"
                                >
                                    <span className="h-1.5 w-1.5 rounded-full bg-white animate-ping" />
                                    🔴 LIVE NOW
                                </button>
                            )}
                            {isVerifiedAccount(author) && <VerifiedBadge size="md" />}
                            {(author as any).badges?.includes('Top Creator') && <span title="Top Creator" className="inline-flex items-center rounded-full bg-yellow-500/15 px-2 py-0.5 text-[10px] font-bold text-yellow-600 dark:text-yellow-400 border border-yellow-500/30">👑 Top Creator</span>}
                            {(author as any).badges?.includes('Whale') && <span title="Whale" className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400 border border-amber-500/30">🐋 Whale</span>}
                            {(author as any).badges?.includes('Top Supporter') && <span title="Top Supporter" className="inline-flex items-center rounded-full bg-pink-500/15 px-2 py-0.5 text-[10px] font-bold text-pink-600 dark:text-pink-400 border border-pink-500/30">💖 Top Supporter</span>}
                            {(author as any).badges?.includes('Rising Star') && <span title="Rising Star" className="inline-flex items-center rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">⭐ Rising Star</span>}
                            {(author as any).proStatus === 'active' && <span title="Lonkind Pro" className="inline-flex items-center rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-600 dark:text-violet-400 border border-violet-500/30">⚡ Pro</span>}
                            {Number((author as any).verifiedReferralCount || 0) >= 5 && <span title="Lonkind Ambassador" className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">🏆 Ambassador</span>}
                            {post.isLiveClip && (
                                <span
                                    title="Captured from a live broadcast on Lonkind"
                                    className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-rose-600 to-fuchsia-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white shadow-sm"
                                >
                                    <Scissors className="h-2.5 w-2.5" />
                                    LIVE CLIP
                                </span>
                            )}
                            {(post.isSponsoredPost || post.promotionStatus === 'active') && (
                                <span
                                    title="Sponsored / Paid Partnership disclosure"
                                    className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400 border border-amber-500/35"
                                >
                                    <Megaphone className="h-2.5 w-2.5" />
                                    {post.sponsorName ? `Paid Partnership • ${post.sponsorName}` : 'Sponsored • Paid Partnership'}
                                </span>
                            )}
                        </div>
                        <p className="text-sm text-muted-foreground">@{author.handle} &middot; {formattedTimestamp}</p>
                    </div>
                </div>
                 <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" onClick={() => onSavePost(post.id)} >
                        <Bookmark className={cn("h-5 w-5", isSaved && "fill-primary text-primary")} />
                    </Button>
                     <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon">
                                <MoreHorizontal className="h-5 w-5" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={handleShare} className="cursor-pointer">
                                <Share2 className="mr-2 h-4 w-4" />
                                Share Post
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={handleCopyPostLink} className="cursor-pointer">
                                <Copy className="mr-2 h-4 w-4" />
                                Copy Post Link
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {isSuperAdmin && (
                                <DropdownMenuItem onClick={handleTogglePin} className="cursor-pointer">
                                    <Pin className="mr-2 h-4 w-4 text-amber-500" />
                                    {isPinnedLocal ? 'Unpin Post' : 'Pin to Top of Feed'}
                                </DropdownMenuItem>
                            )}
                            {onNotInterested && !isAuthor && (
                                <DropdownMenuItem onClick={() => onNotInterested(post)} className="cursor-pointer">
                                    <EyeOff className="mr-2 h-4 w-4" />
                                    Not Interested
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                                onClick={() => {
                                    if (isGuestVisitor) {
                                        onRequireAuth?.();
                                        return;
                                    }
                                    setIsReportOpen(true);
                                }}
                                className="text-destructive cursor-pointer"
                            >
                                <AlertTriangle className="mr-2 h-4 w-4" />
                                Report Post
                            </DropdownMenuItem>
                            {!isAuthor && !isGuestVisitor && (
                                <DropdownMenuItem onClick={() => onMuteUser?.(author)}>
                                    <VolumeX className="mr-2 h-4 w-4" />
                                    Mute @{author.handle}
                                </DropdownMenuItem>
                            )}
                            {isAuthor && (
                                <>
                                <DropdownMenuSeparator />
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <DropdownMenuItem
                                            className="text-destructive"
                                            onSelect={(e) => e.preventDefault()}
                                        >
                                            <Trash2 className="mr-2 h-4 w-4" />
                                            Delete Post
                                        </DropdownMenuItem>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                                        <AlertDialogDescription>
                                            This action cannot be undone. This will permanently delete your post and all its comments and reactions.
                                        </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                        <AlertDialogAction
                                            onClick={() => onDeletePost(post.id)}
                                            className="bg-destructive hover:bg-destructive/90"
                                        >
                                            Delete
                                        </AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </CardHeader>
            <CardContent className={cn("px-4", content ? "pb-2" : "p-0")}>
                {!canViewVip ? (
                    <div className="my-4 p-6 rounded-2xl bg-gradient-to-br from-amber-500/10 via-yellow-500/5 to-amber-600/10 border-2 border-amber-500/30 text-center backdrop-blur-md relative overflow-hidden shadow-inner">
                        <div className="absolute -right-6 -top-6 w-24 h-24 bg-amber-500/10 rounded-full blur-xl" />
                        <div className="mx-auto w-14 h-14 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center mb-3 shadow-md">
                            <Lock className="h-7 w-7 text-amber-500 animate-pulse" />
                        </div>
                        <h4 className="text-lg font-extrabold text-amber-600 dark:text-amber-400">🔒 VIP Members-Only Content</h4>
                        <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1 mb-4">
                            This exclusive post is locked by <span className="font-bold text-foreground">@{author.name}</span>. Unlock it instantly with your Lonkind Coins!
                        </p>
                        <Button 
                            onClick={handleUnlockVip}
                            disabled={isUnlocking}
                            className="bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 text-white font-bold px-6 py-2 rounded-full shadow-lg transition-all transform hover:scale-105"
                        >
                            {isUnlocking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Coins className="mr-2 h-4 w-4" />}
                            Unlock Post ({post.unlockCoins || 50} Coins)
                        </Button>
                    </div>
                ) : (
                    <>
                        {content && (
                            <div className="mb-4">
                                <p className="whitespace-pre-wrap leading-relaxed">
                                    {(showOriginal || !translatedContent ? content : translatedContent)
                                        .split(/(#\w+)/g)
                                        .map((part: string, i: number) =>
                                            part.startsWith('#') ? (
                                                <a
                                                    key={i}
                                                    href={`/?hashtag=${encodeURIComponent(part.slice(1))}`}
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        const cleanTag = part.slice(1);
                                                        if (typeof window !== 'undefined') {
                                                            const url = new URL(window.location.href);
                                                            url.searchParams.set('hashtag', cleanTag);
                                                            url.searchParams.delete('view');
                                                            window.history.pushState({}, '', url.toString());
                                                        }
                                                        window.dispatchEvent(new CustomEvent('lonkind:hashtag-search', { detail: part }));
                                                    }}
                                                    className="text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer transition-colors hover:underline"
                                                >
                                                    {part}
                                                </a>
                                            ) : (
                                                <span key={i}>{part}</span>
                                            )
                                        )}
                                </p>
                                {isTranslating && <div className="flex items-center gap-2 text-sm text-muted-foreground mt-2"><Loader2 className="h-4 w-4 animate-spin" /> Translating...</div>}
                                {translatedContent && (
                                     <Button variant="link" size="sm" className="p-0 h-auto mt-1" onClick={() => setShowOriginal(!showOriginal)}>
                                        {showOriginal ? 'Show translation' : 'Show original'}
                                    </Button>
                                )}
                            </div>
                        )}
                        
                        {(imageUrl || videoUrl) && (
                            <div className="relative z-0 isolate rounded-xl border overflow-hidden bg-black/5">
                                {activeAiTask ? (
                                    <div className="aspect-video w-full flex flex-col items-center justify-center bg-muted text-center p-4">
                                        <PulseLoader color="hsl(var(--primary))" loading={true} size={15} />
                                        <p className="mt-6 text-muted-foreground font-semibold">{activeAiTask}</p>
                                        <p className="text-sm text-muted-foreground">This can take up to a minute. Please be patient.</p>
                                    </div>
                                ) : (
                                    <>
                                        {/* Three-dot Media Action Menu (Download with Lonkind label + Share) */}
                                        <div
                                            className="absolute top-3 right-3 z-[4]"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        type="button"
                                                        size="icon"
                                                        variant="ghost"
                                                        aria-label={imageUrl ? 'Photo options' : 'Video options'}
                                                        className="h-8 w-8 rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/20 backdrop-blur-md shadow"
                                                    >
                                                        {isDownloadingMedia ? (
                                                            <Loader2 className="h-4 w-4 animate-spin" />
                                                        ) : (
                                                            <MoreVertical className="h-4 w-4" />
                                                        )}
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end" className="w-52 rounded-xl z-[80]">
                                                    <DropdownMenuItem
                                                        disabled={isDownloadingMedia}
                                                        onClick={() => handleDownloadMedia(imageUrl ? 'image' : 'video', (imageUrl || videoUrl)!)}
                                                        className="cursor-pointer font-semibold"
                                                    >
                                                        <Download className="mr-2 h-4 w-4 text-primary" />
                                                        {isDownloadingMedia
                                                            ? 'Saving...'
                                                            : imageUrl
                                                            ? 'Download Photo'
                                                            : 'Download Video'}
                                                    </DropdownMenuItem>
                                                    <DropdownMenuSeparator />
                                                    <DropdownMenuItem onClick={handleShareWhatsApp} className="cursor-pointer font-semibold text-emerald-500">
                                                        <MessageCircle className="mr-2 h-4 w-4" />
                                                        Share on WhatsApp
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onClick={handleCopyPostLink} className="cursor-pointer">
                                                        <Copy className="mr-2 h-4 w-4" />
                                                        Copy Post Link
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onClick={handleShare} className="cursor-pointer">
                                                        <Share2 className="mr-2 h-4 w-4" />
                                                        More Share Options
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </div>

                                        {imageUrl ? (
                                            <>
                                                <img src={imageUrl} alt="Post content" loading="lazy" decoding="async" className="w-full h-auto max-h-[680px] object-contain bg-black/5" data-ai-hint="social media post image" />
                                                {showImageTranslation && translatedImageText && (
                                                    <div 
                                                        className="absolute inset-0 bg-black/70 p-4 text-white text-center flex items-center justify-center cursor-pointer" 
                                                        onClick={() => setShowImageTranslation(false)}
                                                    >
                                                        <p className="text-lg font-semibold whitespace-pre-wrap">{translatedImageText}</p>
                                                    </div>
                                                )}
                                            </>
                                        ) : videoUrl && (
                                            <div className="relative z-0 isolate bg-slate-950 overflow-hidden group min-h-[220px]">
                                                <video
                                                    ref={videoElementRef}
                                                    src={videoPreviewSrc}
                                                    controls
                                                    playsInline
                                                    preload="metadata"
                                                    onLoadedData={(e) => {
                                                        const el = e.currentTarget;
                                                        if (el.currentTime === 0 && Number.isFinite(el.duration) && el.duration > 0.1) {
                                                            try {
                                                                el.currentTime = 0.05;
                                                            } catch {}
                                                        }
                                                    }}
                                                    onPlay={() => {
                                                        setIsInlineVideoPlaying(true);
                                                        handleVideoPlay();
                                                    }}
                                                    onPause={() => {
                                                        setIsInlineVideoPlaying(false);
                                                        handleVideoPauseOrEnd();
                                                    }}
                                                    onEnded={() => {
                                                        setIsInlineVideoPlaying(false);
                                                        handleVideoPauseOrEnd();
                                                    }}
                                                    className="w-full max-h-[460px] sm:max-h-[540px] object-contain bg-slate-950 block"
                                                    data-ai-hint="social media post video"
                                                />
                                                {/* Click video area to enlarge cleanly; show centered Play badge over rendered first frame when paused */}
                                                <button
                                                    type="button"
                                                    onClick={openExpandedVideo}
                                                    aria-label="Enlarge video"
                                                    title="Tap video to watch fullscreen"
                                                    className="absolute inset-x-0 top-0 bottom-12 z-[2] cursor-pointer bg-transparent focus:outline-none flex items-center justify-center"
                                                >
                                                    {!isInlineVideoPlaying && (
                                                        <span className="h-14 w-14 rounded-full bg-black/55 backdrop-blur-md border border-white/25 flex items-center justify-center shadow-xl group-hover:scale-105 transition-transform">
                                                            <Play className="h-6 w-6 fill-white text-white ml-0.5" />
                                                        </span>
                                                    )}
                                                    <span className="pointer-events-none absolute top-3 right-12 inline-flex items-center gap-1 rounded-full bg-black/65 backdrop-blur-md border border-white/20 px-2.5 py-1 text-[10px] font-bold text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow">
                                                        <Maximize2 className="h-3 w-3" />
                                                        <span>Expand</span>
                                                    </span>
                                                </button>
                                                {post.isLiveClip && (
                                                    <div className="pointer-events-none absolute top-3 left-3 z-[3] flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-600/90 backdrop-blur-md border border-white/20 text-[10px] font-black uppercase tracking-wider text-white shadow-lg">
                                                        <Scissors className="h-3 w-3" />
                                                        <span>LIVE CLIP{post.clipDurationSec ? ` • ${post.clipDurationSec}s` : ''}</span>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                        
                        {post.music && (
                            <div className="mt-4 bg-indigo-50 dark:bg-indigo-950/20 rounded-xl p-3 border border-indigo-100 dark:border-indigo-900/40 flex flex-col gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="h-8 w-8 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center shrink-0">
                                        <Music className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                                    </div>
                                    <div className="flex-1 overflow-hidden">
                                        <p className="text-sm font-semibold truncate">{post.music.title}</p>
                                        <p className="text-xs text-muted-foreground">Attached Music</p>
                                    </div>
                                </div>
                                <audio controls src={post.music.url} className="w-full h-10" />
                            </div>
                        )}

                        {post.attribution && (
                            <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground border-t border-border/50 pt-2">
                                <span className="truncate">
                                    Via <span className="font-medium text-foreground/80">{post.attribution.publisher}</span>
                                </span>
                                {post.attribution.sourceUrl && (
                                    <a
                                        href={post.attribution.sourceUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-primary/90 hover:underline font-medium shrink-0"
                                    >
                                        Source <ExternalLink className="h-3 w-3" />
                                    </a>
                                )}
                            </div>
                        )}

                        {post.videoScript && (
                            <div className="mt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowVideoScript(!showVideoScript)}
                                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground bg-muted/60 hover:bg-muted px-2.5 py-1 rounded-full border border-border/50 transition-colors"
                                >
                                    <Video className="h-3 w-3" />
                                    <span>{showVideoScript ? 'Hide Script' : 'Broadcast Script'}</span>
                                    {showVideoScript ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                                </button>
                                {showVideoScript && (
                                    <div className="mt-2 rounded-lg border border-border/60 bg-muted/30 p-3 text-xs space-y-2">
                                        <div>
                                            <span className="font-semibold text-foreground block mb-0.5">Opening Hook:</span>
                                            <p className="text-muted-foreground italic">"{post.videoScript.hook}"</p>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-foreground block mb-0.5">Narration:</span>
                                            <p className="text-foreground leading-relaxed whitespace-pre-wrap">{post.videoScript.narration}</p>
                                        </div>
                                        {post.videoScript.visualCues && post.videoScript.visualCues.length > 0 && (
                                            <div>
                                                <span className="font-semibold text-foreground block mb-1">Visual Cues:</span>
                                                <div className="flex flex-wrap gap-1">
                                                    {post.videoScript.visualCues.map((cue, i) => (
                                                        <span key={i} className="bg-muted text-[10px] px-2 py-0.5 rounded-md font-mono">
                                                            {cue}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {post.videoScript.anchorSignoff && (
                                            <p className="text-muted-foreground text-[11px] italic pt-1">
                                                Sign-off: "{post.videoScript.anchorSignoff}"
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}

                {pollState && canViewVip && Array.isArray(pollState.options) && pollState.options.length >= 2 && (
                    <div className="my-3 rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.04] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
                                <BarChart3 className="h-4 w-4 text-indigo-400 shrink-0" />
                                <span>{pollState.question}</span>
                            </p>
                            <span className="text-[11px] font-semibold text-muted-foreground shrink-0">
                                {Number(pollState.totalVotes || 0).toLocaleString()} votes
                            </span>
                        </div>
                        <div className="space-y-1.5">
                            {computePollPercentages(pollState).map((opt) => {
                                const isChosen = selectedPollOptionId === opt.id;
                                const showResults = Boolean(selectedPollOptionId) || isAuthor;
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        disabled={isVotingPoll || Boolean(selectedPollOptionId)}
                                        onClick={() => handleVotePoll(opt.id)}
                                        className={cn(
                                            'relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-all',
                                            isChosen
                                                ? 'border-indigo-500 bg-indigo-500/10 text-foreground'
                                                : 'border-border/70 hover:border-indigo-400/60 bg-background/60'
                                        )}
                                    >
                                        {showResults && (
                                            <div
                                                className={cn(
                                                    'absolute inset-y-0 left-0 transition-all duration-500',
                                                    isChosen ? 'bg-indigo-500/25' : 'bg-muted/70'
                                                )}
                                                style={{ width: `${opt.percent}%` }}
                                            />
                                        )}
                                        <div className="relative z-10 flex items-center justify-between gap-2">
                                            <span className="flex items-center gap-1.5 min-w-0 truncate">
                                                {isChosen && <CheckCircle2 className="h-3.5 w-3.5 text-indigo-400 shrink-0" />}
                                                <span className="truncate">{opt.label}</span>
                                            </span>
                                            {showResults && (
                                                <span className="font-extrabold text-[11px] shrink-0">
                                                    {opt.percent}%
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                {post.isCause && (
                    <div className="my-4 p-4 rounded-xl bg-gradient-to-r from-pink-500/10 via-rose-500/5 to-purple-500/10 border border-pink-500/30 shadow-sm">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-pink-600 dark:text-pink-400 flex items-center gap-1">
                                <Heart className="h-3.5 w-3.5 fill-pink-500 text-pink-500 animate-pulse" /> Lonkind Cause Fundraise
                            </span>
                            <span className="text-xs font-bold bg-pink-500/20 text-pink-700 dark:text-pink-300 px-2 py-0.5 rounded-full">
                                {Math.min(100, Math.floor(((post.raisedCoins || 0) / (post.targetCoins || 5000)) * 100))}% Reached
                            </span>
                        </div>
                        <h4 className="font-extrabold text-base mb-1">{post.causeTitle || 'Community Cause'}</h4>
                        <div className="w-full bg-muted rounded-full h-2.5 mb-3 overflow-hidden border border-border/40">
                            <div 
                                className="bg-gradient-to-r from-pink-500 to-purple-500 h-2.5 rounded-full transition-all duration-500" 
                                style={{ width: `${Math.min(100, Math.floor(((post.raisedCoins || 0) / (post.targetCoins || 5000)) * 100))}%` }}
                            />
                        </div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground mb-3">
                            <span>Raised: <strong className="text-foreground font-bold">{post.raisedCoins || 0} Coins</strong></span>
                            <span>Goal: <strong className="text-foreground font-bold">{post.targetCoins || 5000} Coins</strong></span>
                        </div>
                        <Button 
                            size="sm" 
                            onClick={() => {
                                if (isGuestVisitor) {
                                    onRequireAuth?.();
                                    return;
                                }
                                setIsTipOpen(true);
                            }}
                            className="w-full bg-gradient-to-r from-pink-500 to-rose-600 hover:from-pink-600 hover:to-rose-700 text-white font-bold shadow-md rounded-lg transition-all transform hover:scale-[1.01]"
                        >
                            💖 Donate Coins to Support Cause
                        </Button>
                    </div>
                )}
            </CardContent>
            <CardFooter className="px-2 sm:px-3 py-2 flex justify-between items-center gap-1 border-t border-border/60 bg-card/50">
                 <div className="flex gap-1 items-center min-w-0">
                    <div ref={reactionWrapperRef} className="relative flex items-center">
                        {isReactionTrayOpen && (
                            <div
                                role="menu"
                                aria-label="Choose reaction"
                                className="absolute bottom-full left-0 mb-2 z-50 rounded-2xl border border-border/80 bg-popover p-1.5 shadow-xl flex gap-1"
                            >
                                {(Object.keys(reactionIcons) as ReactionType[]).map(reaction => (
                                    <ReactionButton
                                        key={reaction}
                                        reaction={reaction}
                                        onReact={() => {
                                            setIsReactionTrayOpen(false);
                                            if (isGuestVisitor) {
                                                onRequireAuth?.();
                                                return;
                                            }
                                            onReact(post.id, reaction, post.author.uid);
                                        }}
                                        isActive={userReaction === reaction}
                                    />
                                ))}
                            </div>
                        )}
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            title="Tap to Like • Hold for more reactions"
                            onPointerDown={handleLikePointerDown}
                            onPointerMove={handleLikePointerMove}
                            onPointerUp={clearReactionHoldTimer}
                            onPointerCancel={clearReactionHoldTimer}
                            onContextMenu={(e) => e.preventDefault()}
                            onClick={handleLikeClick}
                            className={cn("flex items-center gap-1.5 h-9 px-2.5 rounded-xl text-muted-foreground hover:text-primary active:scale-95 transition-transform select-none touch-manipulation", {
                                'text-blue-500 bg-blue-500/10': userReaction === 'like',
                                'text-red-500 bg-red-500/10': userReaction === 'love',
                                'text-amber-500 bg-amber-500/10': userReaction === 'laugh',
                                'text-amber-600 bg-amber-600/10': userReaction === 'sad',
                            })}
                        >
                            <CurrentReactionIcon className={cn("h-4 w-4 sm:h-5 sm:w-5", { 'fill-current': userReaction })}/>
                            <span className="text-xs font-semibold tabular-nums">{totalReactions}</span>
                            <span className="text-xs font-semibold hidden sm:inline">{userReaction ? userReaction.charAt(0).toUpperCase() + userReaction.slice(1) : 'Like'}</span>
                        </Button>
                        {totalReactions > 0 && (
                            <Dialog open={isReactionDialogOpen} onOpenChange={setIsReactionDialogOpen}>
                                <DialogTrigger asChild>
                                    <button
                                        type="button"
                                        aria-label="View reactions"
                                        className="text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline px-1 hidden md:inline"
                                    >
                                        •
                                    </button>
                                </DialogTrigger>
                                <ReactionListDialog postId={post.id} open={isReactionDialogOpen} />
                            </Dialog>
                        )}
                    </div>
                    <Button variant="ghost" size="sm" className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl text-muted-foreground hover:text-primary active:scale-95 transition-transform" onClick={() => onCommentClick(post)}>
                        <MessageCircle className="h-4 w-4 sm:h-5 sm:w-5" />
                         <span className="text-xs font-semibold tabular-nums">{Math.max(0, Number(comments || 0))}</span>
                         <span className="text-xs font-medium hidden sm:inline">Comment</span>
                    </Button>
                    {currentUser?.uid && author?.uid === currentUser.uid ? (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setIsViewsDashboardOpen(true)}
                            title="Open Post Views Dashboard (Past hours, weeks, months)"
                            className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl text-sky-400/90 hover:text-sky-300 hover:bg-sky-500/10 active:scale-95 transition-transform"
                        >
                            <Eye className="h-4 w-4 sm:h-5 sm:w-5" />
                            <span className="text-xs font-semibold tabular-nums">
                                {formatCompactViews(optimisticViewsCount)}
                            </span>
                            <BarChart3 className="h-3.5 w-3.5 hidden sm:inline opacity-80" />
                        </Button>
                    ) : (
                        <div
                            title={`${optimisticViewsCount.toLocaleString()} views`}
                            className="inline-flex items-center gap-1.5 h-9 px-2 text-muted-foreground select-none"
                        >
                            <Eye className="h-4 w-4 sm:h-5 sm:w-5" />
                            <span className="text-xs font-semibold tabular-nums">
                                {formatCompactViews(optimisticViewsCount)}
                            </span>
                        </div>
                    )}
                </div>
                 <div className="flex items-center gap-1 shrink-0">
                    {!isAuthor && (
                         <Button
                            variant="ghost"
                            size="sm"
                            className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl text-muted-foreground hover:text-amber-500 active:scale-95 transition-transform"
                            onClick={() => {
                                if (isGuestVisitor) {
                                    onRequireAuth?.();
                                    return;
                                }
                                setIsTipOpen(true);
                            }}
                            title="Tip Creator with Coins"
                        >
                            <Coins className="h-4 w-4 sm:h-5 sm:w-5" />
                            <span className="text-xs font-semibold">Tip</span>
                        </Button>
                    )}
                     <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                             <Button variant="ghost" size="sm" className="flex items-center gap-1.5 h-9 px-2 rounded-xl text-muted-foreground hover:text-indigo-400 active:scale-95 transition-transform" disabled={isAiBusy} title="Translate Post">
                                {isAiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4 sm:h-5 sm:w-5" />}
                                <span className="text-xs font-semibold hidden md:inline">Translate</span>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="rounded-xl">
                             {content && (
                                <DropdownMenuItem onClick={handleTranslate} disabled={isAiBusy}>
                                    <Languages className="mr-2 h-4 w-4" />
                                    <span>{translatedContent ? (showOriginal ? 'Show Translation' : 'Show Original') : 'Translate Post'}</span>
                                </DropdownMenuItem>
                            )}
                             {imageUrl && (
                                    <DropdownMenuItem onClick={handleTranslateImage} disabled={isAiBusy}>
                                        <Image className="mr-2 h-4 w-4" />
                                        <span>{showImageTranslation ? 'Hide Image Text' : 'Translate Image Text'}</span>
                                    </DropdownMenuItem>
                            )}
                        </DropdownMenuContent>
                     </DropdownMenu>

                    {isOwnerPost && ((post as any)?.promotionStatus === 'pending_review' || (post as any)?.promotionStatus === 'pending_approval') ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-[10px] font-bold text-amber-500">
                            <Megaphone className="h-3 w-3 shrink-0" />
                            <span className="hidden sm:inline">Under Review</span>
                        </span>
                    ) : isOwnerPost && (post as any)?.promotionStatus === 'active' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-1 text-[10px] font-bold text-emerald-500">
                            <Megaphone className="h-3 w-3 shrink-0" />
                            <span className="hidden sm:inline">Promoted</span>
                        </span>
                    ) : isOwnerPost && Boolean(post.imageUrl || post.videoUrl) ? (
                        <Button
                            variant="outline"
                            size="sm"
                            className="flex items-center gap-1 rounded-full h-8 px-2.5 border-amber-500/45 bg-amber-500/15 text-amber-500 hover:text-amber-400 hover:bg-amber-500/25 font-bold text-xs active:scale-95 transition-transform"
                            onClick={() => setIsPromoteOpen(true)}
                        >
                            <Megaphone className="h-3.5 w-3.5" />
                            <span>Boost</span>
                        </Button>
                    ) : null}

                    <Button
                        variant="ghost"
                        size="sm"
                        className={cn("flex items-center gap-1 h-9 px-2 rounded-xl active:scale-95 transition-transform", isSaved ? "text-indigo-500 bg-indigo-500/10" : "text-muted-foreground hover:text-indigo-400")}
                        onClick={() => onSavePost(post.id)}
                        title={isSaved ? 'Remove Bookmark' : 'Save Post'}
                        aria-label={isSaved ? 'Remove Bookmark' : 'Save Post'}
                    >
                        <Bookmark className={cn("h-4 w-4 sm:h-5 sm:w-5", isSaved && "fill-current")} />
                        <span className="text-xs font-medium hidden md:inline">{isSaved ? 'Saved' : 'Save'}</span>
                    </Button>
                </div>
            </CardFooter>

            {isOwnerPost && currentUser && Boolean(post.imageUrl || post.videoUrl) && (
                <PromoteDialog
                    open={isPromoteOpen}
                    onOpenChange={setIsPromoteOpen}
                    target={{
                        targetType: 'post',
                        targetPostId: post.id,
                        title: (post.content || `${post.videoUrl ? 'Video' : 'Photo'} by ${currentUser.name}`).slice(0, 100),
                        description: (post.content || '').slice(0, 240),
                        mediaUrl: post.imageUrl || post.videoUrl || '',
                        mediaType: post.videoUrl ? 'video' : 'image',
                        publisherUid: currentUser.uid,
                        publisherName: currentUser.name || 'Creator',
                        publisherHandle: currentUser.handle || 'creator',
                        publisherAvatar: currentUser.avatarUrl || '',
                        userAdCreditUsd: Number((currentUser as any).adCreditUsd || 0),
                    }}
                />
            )}
            {isVideoExpanded &&
                videoUrl &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={`${author.name}'s video`}
                        onClick={closeExpandedVideo}
                        className="fixed inset-0 w-screen h-[100dvh] z-[9995] bg-black flex flex-col items-center justify-between p-3 sm:p-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]"
                    >
                        {/* Top Header Bar */}
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full max-w-4xl flex items-center justify-between gap-3 text-white shrink-0"
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar className="h-9 w-9 border border-white/20 shrink-0">
                                    <AvatarImage src={author.avatarUrl} alt={author.name} />
                                    <AvatarFallback>{author.name.charAt(0)}</AvatarFallback>
                                </Avatar>
                                <div className="min-w-0">
                                    <p className="text-sm font-bold truncate">{author.name}</p>
                                    <p className="text-[11px] text-white/60 truncate">@{author.handle}</p>
                                </div>
                            </div>
                            <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={closeExpandedVideo}
                                aria-label="Close enlarged video"
                                className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white shrink-0"
                            >
                                <X className="h-5 w-5" />
                            </Button>
                        </div>

                        {/* Centered Large Video Stage */}
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex-1 w-full max-w-5xl min-h-0 flex items-center justify-center my-3"
                        >
                            <video
                                ref={expandedVideoRef}
                                src={videoUrl}
                                controls
                                autoPlay
                                playsInline
                                onLoadedMetadata={(e) => {
                                    if (expandResumeTimeRef.current > 0) {
                                        try {
                                            e.currentTarget.currentTime = expandResumeTimeRef.current;
                                        } catch {}
                                    }
                                }}
                                onPlay={handleVideoPlay}
                                onPause={handleVideoPauseOrEnd}
                                onEnded={handleVideoPauseOrEnd}
                                className="max-h-full max-w-full w-full rounded-xl bg-black object-contain shadow-2xl"
                            />
                        </div>

                        {/* Bottom Quick Engagement & Caption */}
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full max-w-4xl space-y-2 text-white shrink-0"
                        >
                            {content && (
                                <p className="text-xs sm:text-sm text-white/85 line-clamp-2 text-center px-2">
                                    {content}
                                </p>
                            )}
                            <div className="flex items-center justify-center gap-3 pt-1">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                        if (isGuestVisitor) {
                                            onRequireAuth?.();
                                            return;
                                        }
                                        onReact(post.id, userReaction || 'like', post.author.uid);
                                    }}
                                    className={cn(
                                        'rounded-full bg-white/10 hover:bg-white/20 text-white gap-1.5 px-4',
                                        userReaction && 'bg-indigo-600/80 hover:bg-indigo-600'
                                    )}
                                >
                                    <ThumbsUp className={cn('h-4 w-4', userReaction && 'fill-current')} />
                                    <span className="tabular-nums text-xs font-bold">{totalReactions}</span>
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                        closeExpandedVideo();
                                        onCommentClick(post);
                                    }}
                                    className="rounded-full bg-white/10 hover:bg-white/20 text-white gap-1.5 px-4"
                                >
                                    <MessageCircle className="h-4 w-4" />
                                    <span className="tabular-nums text-xs font-bold">{Math.max(0, Number(comments || 0))}</span>
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={isDownloadingMedia}
                                    onClick={() => videoUrl && handleDownloadMedia('video', videoUrl)}
                                    className="rounded-full bg-white/10 hover:bg-white/20 text-white gap-1.5 px-4"
                                >
                                    {isDownloadingMedia ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                                    <span className="text-xs font-bold">Download</span>
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={handleShare}
                                    className="rounded-full bg-white/10 hover:bg-white/20 text-white gap-1.5 px-4"
                                >
                                    <Share2 className="h-4 w-4" />
                                    <span className="text-xs font-bold">Share</span>
                                </Button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
            {currentUser?.uid && author?.uid === currentUser.uid && (
                <PostViewsAnalyticsDialog
                    open={isViewsDashboardOpen}
                    onOpenChange={setIsViewsDashboardOpen}
                    initialPostId={post.id}
                    authorName={author.name}
                />
            )}
        </Card>
    );
}
