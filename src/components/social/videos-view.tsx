'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  Play,
  Video as VideoIcon,
  Loader2,
  Music4,
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  MoreVertical,
  Download,
  Flag,
  Volume2,
  VolumeX,
  RefreshCw,
  ArrowLeft,
  Eye,
} from 'lucide-react';
import { formatCompactViews } from '@/lib/post-view-analytics';
import { submitUniquePostView } from '@/lib/unique-post-view-client';
import { downloadLonkindMediaWithWatermark } from '@/lib/lonkind-media-download';
import { db } from '@/lib/firebase';
import { collection, query, where, orderBy, onSnapshot, getDocs } from 'firebase/firestore';
import type { Post, ReactionType } from './post-card';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { buildCanonicalShareUrl } from '@/lib/share-url';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from '@/components/ui/carousel';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import UnifiedReportDialog from './unified-report-dialog';
import type { CurrentUser } from './social-dashboard';
import { useUserSettings } from '@/lib/settings-schema';
import { filterPostsForAudience } from '@/lib/content-safety-tier';

interface VideosViewProps {
  currentUser: CurrentUser;
  onReact: (postId: string, reaction: ReactionType, authorUid: string) => void;
  onComment: (post: Post) => void;
  onSavePost: (postId: string) => void;
  onDeletePost: (postId: string) => void;
  userReactions: Map<string, ReactionType>;
  savedPostIds: Set<string>;
  blockedUids?: Set<string>;
  mutedUids?: Set<string>;
  onClose?: () => void;
}

const VideoPost = ({
  videoPost,
  currentUser,
  onReact,
  onComment,
  onSavePost,
  userReactions,
  savedPostIds,
  isVisible,
  isMuted,
  onToggleMute,
  onOpenReport,
}: {
  videoPost: Post;
  isVisible: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  onOpenReport: (post: Post) => void;
} & VideosViewProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPaused, setIsPaused] = useState(true);
  const [progress, setProgress] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [showDoubleTapHeart, setShowDoubleTapHeart] = useState(false);
  const [optimisticViews, setOptimisticViews] = useState<number>(
    Math.max(0, Number(videoPost.viewsCount ?? 0))
  );
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    setOptimisticViews((prev) => Math.max(prev, Number(videoPost.viewsCount ?? 0)));
  }, [videoPost.viewsCount]);

  const SPEED_STEPS = [1, 1.5, 2] as const;
  const speed = SPEED_STEPS[speedIdx]!;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
  }, [isMuted]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (isVisible) {
      video.play().catch((e) => console.log('Video play failed', e));
      setIsPaused(false);
      submitUniquePostView({
        uid: currentUser?.uid,
        authorUid: videoPost.author?.uid,
        postId: videoPost?.id,
        onCounted: () => setOptimisticViews((prev) => prev + 1),
      });
    } else {
      video.pause();
      video.currentTime = 0;
      setProgress(0);
      setIsPaused(true);
    }
  }, [isVisible]);

  const totalLikes = Object.values(videoPost.reactions || {}).reduce((acc, val) => acc + (val || 0), 0);
  const userReaction = userReactions.get(videoPost.id);
  const isSaved = savedPostIds.has(videoPost.id);

  const handleVideoClick = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      lastTapRef.current = 0;
      setShowDoubleTapHeart(true);
      setTimeout(() => setShowDoubleTapHeart(false), 650);
      if (userReaction !== 'love') {
        onReact(videoPost.id, 'love', videoPost.author.uid);
      }
      return;
    }
    lastTapRef.current = now;

    const video = videoRef.current;
    if (video) {
      if (video.paused) {
        video.play().catch(() => {});
        setIsPaused(false);
      } else {
        video.pause();
        setIsPaused(true);
      }
    }
  };

  const handleShareReel = async () => {
    const shareUrl = buildCanonicalShareUrl(`/?post=${encodeURIComponent(videoPost.id)}`);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${videoPost.author.name} on Lonkind`,
          text: videoPost.content?.slice(0, 100) || 'Watch this Reel on Lonkind',
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fall back to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast({
        title: 'Reel Link Copied!',
        description: 'Share it anywhere to bring friends onto Lonkind.',
      });
    } catch {
      toast({ variant: 'destructive', title: 'Could not copy link' });
    }
  };

  const formatCount = (num: number): string => {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toString();
  };

  return (
    <CarouselItem className="p-0 h-full">
      <div className="w-full h-full flex-shrink-0 relative flex items-center justify-center bg-black rounded-lg overflow-hidden">
        <video
          ref={videoRef}
          src={videoPost.videoUrl?.includes('#') ? videoPost.videoUrl : `${videoPost.videoUrl}#t=0.001`}
          preload="metadata"
          loop
          muted={isMuted}
          playsInline
          onClick={handleVideoClick}
          onTimeUpdate={() => {
            const v = videoRef.current;
            if (v && v.duration && Number.isFinite(v.duration)) {
              setProgress((v.currentTime / v.duration) * 100);
            }
          }}
          className="h-full w-auto object-contain cursor-pointer"
          data-ai-hint="social media video"
        />
        {showDoubleTapHeart && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20 animate-ping">
            <Heart className="h-24 w-24 text-rose-500 fill-rose-500 drop-shadow-2xl" />
          </div>
        )}
        {isPaused && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30 pointer-events-none">
            <Play className="h-20 w-20 text-white/70" fill="white" />
          </div>
        )}
        <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSpeedIdx((prev) => (prev + 1) % SPEED_STEPS.length)}
            className="h-8 px-2.5 rounded-full bg-black/55 text-white text-xs font-bold backdrop-blur-sm hover:bg-black/75"
            title="Playback speed"
          >
            {speed}x
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute video' : 'Mute video'}
            className="h-8 w-8 rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-sm hover:bg-black/75"
          >
            {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
        <div className="absolute bottom-24 sm:bottom-14 pb-[env(safe-area-inset-bottom)] left-4 text-white text-shadow-lg max-w-[74%] z-10">
          <Link href={`/profile/${videoPost.author.handle}`} className="flex items-center gap-3 group">
            <Avatar className="h-10 w-10 border-2 border-white">
              <AvatarImage src={videoPost.author.avatarUrl} alt={videoPost.author.name} data-ai-hint="user avatar" />
              <AvatarFallback>{videoPost.author.name.charAt(0)}</AvatarFallback>
            </Avatar>
            <p className="font-semibold group-hover:underline">{videoPost.author.name}</p>
          </Link>
          <p className="mt-2 text-sm line-clamp-3">{videoPost.content}</p>
          <div className="flex items-center gap-2 mt-2">
            <Music4 className="h-4 w-4" />
            <p className="text-xs">Original Audio - {videoPost.author.name}</p>
          </div>
        </div>

        <div className="absolute bottom-24 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 pb-[env(safe-area-inset-bottom)] right-3 sm:right-4 flex flex-col gap-3.5 sm:gap-4 z-10">
          <Button
            variant="ghost"
            size="icon"
            className="h-auto p-0 flex flex-col text-white"
            onClick={() => onReact(videoPost.id, 'love', videoPost.author.uid)}
          >
            <Heart className={cn('h-8 w-8', userReaction === 'love' && 'fill-red-500 text-red-500')} />
            <span className="text-sm font-semibold">{formatCount(totalLikes)}</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-auto p-0 flex flex-col text-white"
            onClick={() => onComment(videoPost)}
          >
            <MessageCircle className="h-8 w-8" />
            <span className="text-sm font-semibold">{formatCount(videoPost.comments)}</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-auto p-0 flex flex-col text-white"
            onClick={() => onSavePost(videoPost.id)}
          >
            <Bookmark className={cn('h-8 w-8', isSaved && 'fill-white')} />
            <span className="text-sm font-semibold">Save</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-auto p-0 flex flex-col text-white"
            onClick={handleShareReel}
          >
            <Share2 className="h-8 w-8" />
            <span className="text-sm font-semibold">Share</span>
          </Button>
          <div className="flex flex-col items-center text-white/95 select-none" title="Public views">
            <Eye className="h-7 w-7" />
            <span className="text-xs font-semibold tabular-nums">
              {formatCompactViews(optimisticViews)}
            </span>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Video options"
                className="h-auto p-1 flex flex-col text-white hover:bg-white/10 rounded-full"
              >
                <MoreVertical className="h-6 w-6" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-xl">
              {videoPost.videoUrl && (
                <DropdownMenuItem
                  onClick={async () => {
                    try {
                      toast({ title: 'Preparing Lonkind download', description: 'Adding Lonkind badge...' });
                      const res = await downloadLonkindMediaWithWatermark({
                        url: videoPost.videoUrl!,
                        mediaType: 'video',
                        authorHandle: videoPost.author?.handle,
                        postId: videoPost.id,
                      });
                      toast({ title: 'Video saved', description: `${res.filename}` });
                    } catch (err: any) {
                      toast({ variant: 'destructive', title: 'Download failed', description: err?.message || 'Try again.' });
                    }
                  }}
                  className="cursor-pointer font-semibold"
                >
                  <Download className="mr-2 h-4 w-4 text-primary" />
                  Download Video
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={() => onOpenReport(videoPost)}
                className="text-destructive cursor-pointer font-semibold"
              >
                <Flag className="mr-2 h-4 w-4" />
                Report
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Playback progress bar */}
        <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20 z-20">
          <div
            className="h-full bg-primary transition-all duration-100"
            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
          />
        </div>
      </div>
    </CarouselItem>
  );
};

export default function VideosView({
  currentUser,
  onReact,
  onComment,
  onSavePost,
  onDeletePost,
  userReactions,
  savedPostIds,
  blockedUids,
  mutedUids,
  onClose,
}: VideosViewProps) {
  const [videos, setVideos] = useState<Post[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { settings: userSettings } = useUserSettings(currentUser?.uid);
  const [api, setApi] = React.useState<CarouselApi>();
  const [current, setCurrent] = React.useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [reportTarget, setReportTarget] = useState<Post | null>(null);
  const [isRefreshingVideos, setIsRefreshingVideos] = useState(false);

  const handleRefreshVideos = async () => {
    if (isRefreshingVideos) return;
    setIsRefreshingVideos(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'posts'), where('videoUrl', '!=', null), orderBy('videoUrl'), orderBy('timestamp', 'desc'))
      );
      setVideos(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Post)));
    } catch {
      // Ignore transient error
    } finally {
      setIsRefreshingVideos(false);
    }
  };

  useEffect(() => {
    if (!api) return;
    setCurrent(api.selectedScrollSnap());
    api.on('select', () => {
      setCurrent(api.selectedScrollSnap());
    });
  }, [api]);

  useEffect(() => {
    const postsRef = collection(db, 'posts');
    const q = query(
      postsRef,
      where('videoUrl', '!=', null),
      orderBy('videoUrl'),
      orderBy('timestamp', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const videoList = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Post));
        setVideos(videoList);
        setIsLoading(false);
      },
      (error) => {
        console.error('Error fetching videos: ', error);
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const visibleVideos = filterPostsForAudience(
    videos.filter((v) => {
      const authorUid = v.author?.uid || '';
      if ((v as any).isHidden && currentUser?.uid !== authorUid) return false;
      if ((v as any).groupId) return false;
      if (blockedUids?.has(authorUid)) return false;
      if (mutedUids?.has(authorUid)) return false;
      return true;
    }),
    {
      viewerUid: currentUser?.uid,
      isAdult: (currentUser as any)?.isAdult,
      age: typeof (currentUser as any)?.age === 'number' ? (currentUser as any).age : null,
      safeModeEnabled: Boolean(userSettings?.privacy?.familySafeMode),
    }
  );

  if (isLoading) {
    return (
      <main className="fixed inset-0 z-[9985] w-screen h-[100dvh] bg-black flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-white" />
      </main>
    );
  }

  return (
    <main className="fixed inset-0 z-[9985] w-screen h-[100dvh] bg-black overflow-hidden flex flex-col">
      <button
        type="button"
        onClick={() => {
          if (onClose) onClose();
          else if (typeof window !== 'undefined') window.history.back();
        }}
        aria-label="Back from videos"
        className="absolute top-[max(0.75rem,env(safe-area-inset-top))] left-3 z-30 h-9 w-9 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 backdrop-blur-md flex items-center justify-center"
      >
        <ArrowLeft className="h-4 w-4" />
      </button>
      <Button
        type="button"
        variant="secondary"
        size="icon"
        disabled={isRefreshingVideos}
        onClick={() => void handleRefreshVideos()}
        title="Refresh short videos"
        aria-label="Refresh short videos"
        className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-30 rounded-full h-9 w-9 bg-black/60 hover:bg-black/80 text-white border border-white/15 backdrop-blur-md"
      >
        <RefreshCw className={`h-4 w-4 ${isRefreshingVideos ? 'animate-spin' : ''}`} />
      </Button>
      {reportTarget && currentUser && (
        <UnifiedReportDialog
          isOpen={!!reportTarget}
          onClose={() => setReportTarget(null)}
          reporterUid={currentUser.uid}
          reporterName={currentUser.name || 'Community Member'}
          reporterHandle={currentUser.handle || 'anonymous'}
          targetType="video"
          targetId={reportTarget.id}
          targetOwnerUid={reportTarget.author?.uid || 'unknown'}
          targetAuthorHandle={reportTarget.author?.handle}
          targetContentSnippet={reportTarget.content || 'Video post'}
        />
      )}

      {visibleVideos.length === 0 ? (
        <div className="flex flex-col h-full items-center justify-center text-center text-muted-foreground bg-background rounded-lg">
          <VideoIcon className="h-12 w-12 mx-auto mb-4" />
          <h3 className="text-xl font-semibold">No Videos Yet</h3>
          <p>Share a video in a post to see it here.</p>
        </div>
      ) : (
        <Carousel setApi={setApi} orientation="vertical" className="w-full h-full">
          <CarouselContent className="h-full">
            {visibleVideos.map((videoPost, index) => (
              <VideoPost
                key={videoPost.id}
                videoPost={videoPost}
                currentUser={currentUser}
                onReact={onReact}
                onComment={onComment}
                onSavePost={onSavePost}
                onDeletePost={onDeletePost}
                userReactions={userReactions}
                savedPostIds={savedPostIds}
                isVisible={current === index}
                isMuted={isMuted}
                onToggleMute={() => setIsMuted((m) => !m)}
                onOpenReport={(p) => setReportTarget(p)}
              />
            ))}
          </CarouselContent>
        </Carousel>
      )}
    </main>
  );
}
