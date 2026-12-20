'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  BadgeCheck,
  Compass,
  Download,
  Flame,
  Loader2,
  MessageCircle,
  Radio,
  Sparkles,
  Store,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import PostCard, { type Post } from '@/components/social/post-card';
import { SignInForm } from '@/components/social/sign-in-form';
import { EXPLORE_TOPICS, type ExploreTopicId } from '@/lib/recommendation-engine';
import type { CurrentUser } from '@/components/social/social-dashboard';
import type {
  PublicCreatorSpotlight,
  PublicGuestFeedPayload,
  PublicLiveStreamSummary,
  SerializedPublicPost,
} from '@/lib/public-profile';

const GUEST_VIEWER: CurrentUser = {
  uid: '',
  name: 'Guest Viewer',
  handle: 'guest',
  avatarUrl: '',
  email: '',
};

interface GuestDiscoveryFeedProps {
  initialFeed: PublicGuestFeedPayload;
  initialFocusedPostId?: string;
  onOpenAuthModal: (view: 'signIn' | 'signUp', actionLabel?: string) => void;
  onWatchLive: (hostUid: string) => void;
  onSignInSuccess: () => void;
  onForgotPassword: () => void;
  onGoToSignUp: () => void;
}

export default function GuestDiscoveryFeed({
  initialFeed,
  initialFocusedPostId,
  onOpenAuthModal,
  onWatchLive,
  onSignInSuccess,
  onForgotPassword,
  onGoToSignUp,
}: GuestDiscoveryFeedProps) {
  const [selectedCategory, setSelectedCategory] = useState<ExploreTopicId>('all');
  const [posts, setPosts] = useState<SerializedPublicPost[]>(initialFeed.posts || []);
  const [liveStreams, setLiveStreams] = useState<PublicLiveStreamSummary[]>(
    initialFeed.liveStreams || []
  );
  const [risingCreators, setRisingCreators] = useState<PublicCreatorSpotlight[]>(
    initialFeed.risingCreators || []
  );
  const [focusedPost, setFocusedPost] = useState<SerializedPublicPost | null>(
    initialFeed.focusedPost || null
  );
  const [missingFocusedPost, setMissingFocusedPost] = useState<boolean>(
    Boolean(initialFocusedPostId && !initialFeed.focusedPost)
  );
  const [nextCursor, setNextCursor] = useState<string | null>(initialFeed.nextCursor || null);
  const [hasMore, setHasMore] = useState<boolean>(Boolean(initialFeed.hasMore));
  const [isLoadingCategory, setIsLoadingCategory] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const handleSelectCategory = async (topicId: ExploreTopicId) => {
    setSelectedCategory(topicId);
    setIsLoadingCategory(true);
    try {
      const res = await fetch(
        `/api/public/feed?category=${encodeURIComponent(topicId)}&limit=12`
      );
      if (res.ok) {
        const data: PublicGuestFeedPayload = await res.json();
        setPosts(data.posts || []);
        setNextCursor(data.nextCursor || null);
        setHasMore(Boolean(data.hasMore));
        if (Array.isArray(data.liveStreams)) setLiveStreams(data.liveStreams);
        if (Array.isArray(data.risingCreators) && data.risingCreators.length > 0) {
          setRisingCreators(data.risingCreators);
        }
      }
    } catch {
      // Preserve currently rendered posts if network fetch fails
    } finally {
      setIsLoadingCategory(false);
    }
  };

  const handleLoadMore = async () => {
    if (!nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const res = await fetch(
        `/api/public/feed?category=${encodeURIComponent(selectedCategory)}&cursor=${encodeURIComponent(
          nextCursor
        )}&limit=12`
      );
      if (res.ok) {
        const data: PublicGuestFeedPayload = await res.json();
        setPosts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          const additions = (data.posts || []).filter((p) => !seen.has(p.id));
          return [...prev, ...additions];
        });
        setNextCursor(data.nextCursor || null);
        setHasMore(Boolean(data.hasMore));
      }
    } catch {
      // Non-blocking fallback
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleDismissFocusedPost = () => {
    setFocusedPost(null);
    setMissingFocusedPost(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('post');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const requireAuth = (label: string) => {
    onOpenAuthModal('signUp', label);
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground relative">
      {/* Subtle Ambient Background */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-32 left-1/3 w-[520px] h-[340px] rounded-full bg-indigo-500/10 blur-[120px]" />
        <div className="absolute bottom-0 right-1/4 w-[380px] h-[260px] rounded-full bg-cyan-500/5 blur-[100px]" />
      </div>

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-xl">
        <div className="container max-w-7xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <Image
              src="/logo.png"
              alt="Lonkind Logo"
              width={36}
              height={36}
              priority
              className="h-9 w-9 rounded-xl object-cover border border-cyan-400/40 shadow-md shadow-indigo-500/20"
            />
            <div className="flex flex-col leading-none">
              <span className="text-lg font-black tracking-tight">Lonkind</span>
              <span className="text-[10px] font-semibold text-muted-foreground hidden sm:inline">
                Connect, Watch Live &amp; Share
              </span>
            </div>
          </Link>

          <div className="hidden md:flex items-center gap-1.5 text-xs font-semibold">
            <Button asChild variant="ghost" size="sm" className="rounded-xl gap-1.5">
              <Link href="/marketplace">
                <Store className="h-4 w-4 text-emerald-400" />
                Marketplace
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="rounded-xl gap-1.5">
              <Link href="/download">
                <Download className="h-4 w-4 text-sky-400" />
                Get App
              </Link>
            </Button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenAuthModal('signIn')}
              className="rounded-xl text-xs font-bold"
            >
              Sign In
            </Button>
            <Button
              size="sm"
              onClick={onGoToSignUp}
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-bold shadow-md shadow-indigo-500/20"
            >
              <UserPlus className="h-3.5 w-3.5 mr-1.5" />
              Join Free
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content Grid */}
      <main className="relative z-10 flex-1 container max-w-7xl mx-auto px-3 sm:px-4 py-5 pb-24 lg:pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left / Main Feed Column */}
          <div className="lg:col-span-8 space-y-5 min-w-0">
            {/* Compact Hero Strip */}
            <Card className="rounded-2xl border-indigo-500/25 bg-gradient-to-r from-indigo-950/50 via-slate-900/70 to-purple-950/40 overflow-hidden shadow-lg">
              <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 border border-indigo-400/30 px-2.5 py-0.5 text-[11px] font-bold text-indigo-300">
                    <Flame className="h-3.5 w-3.5 text-amber-400" />
                    Browse Live &amp; Trending Posts Free
                  </div>
                  <h1 className="text-lg sm:text-xl font-black tracking-tight text-white">
                    See what creators &amp; friends are sharing today
                  </h1>
                  <p className="text-xs text-slate-300">
                    Watch live broadcasts, browse posts, and explore creators — join in under 60 seconds to chat, post, and react.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    onClick={onGoToSignUp}
                    className="rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs px-4"
                  >
                    Create Free Account
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Shared Post Spotlight (when arriving via /?post=... or /post/...) */}
            {missingFocusedPost && (
              <Card className="rounded-2xl border-amber-500/30 bg-amber-500/5">
                <CardContent className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-sm">This shared post is unavailable or private</p>
                    <p className="text-xs text-muted-foreground">
                      Explore trending posts and live streams on Lonkind below.
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={handleDismissFocusedPost}>
                    Dismiss
                  </Button>
                </CardContent>
              </Card>
            )}

            {focusedPost && (
              <div className="space-y-3 rounded-2xl border-2 border-indigo-500/45 bg-indigo-500/5 p-3 sm:p-4 shadow-lg">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-indigo-400">
                    <Sparkles className="h-3.5 w-3.5" />
                    Shared Post on Lonkind
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleDismissFocusedPost}
                    className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5 mr-1" />
                    Browse Feed
                  </Button>
                </div>

                <PostCard
                  post={focusedPost as unknown as Post}
                  currentUser={GUEST_VIEWER}
                  isGuest={true}
                  onRequireAuth={() => requireAuth('interact with this post')}
                  onReact={() => requireAuth('react to posts')}
                  onCommentClick={() => requireAuth('comment on posts')}
                  onSavePost={() => requireAuth('save posts')}
                  onDeletePost={() => {}}
                  isSaved={false}
                />

                {Array.isArray(focusedPost.comments) && focusedPost.comments.length > 0 && (
                  <div className="rounded-xl border border-border/60 bg-card/80 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-muted-foreground">
                        <MessageCircle className="h-3.5 w-3.5" />
                        Comments ({focusedPost.comments.length})
                      </span>
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto p-0 text-xs font-bold text-indigo-400"
                        onClick={() => requireAuth('reply to this post')}
                      >
                        Sign in to reply →
                      </Button>
                    </div>
                    <div className="space-y-2">
                      {focusedPost.comments.slice(0, 4).map((c: any, idx: number) => (
                        <div key={c.id || idx} className="flex items-start gap-2 text-xs">
                          <Avatar className="h-6 w-6 shrink-0">
                            <AvatarImage src={c?.author?.avatarUrl || ''} />
                            <AvatarFallback className="text-[10px]">
                              {c?.author?.name?.charAt(0) || 'M'}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 bg-muted/60 rounded-xl px-2.5 py-1.5">
                            <span className="font-bold mr-1.5">{c?.author?.name || 'Member'}</span>
                            <span className="text-foreground/90 break-words">{c?.text || ''}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Active Live Streams Carousel */}
            {liveStreams.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-sm font-black uppercase tracking-wider flex items-center gap-2 text-rose-400">
                    <Radio className="h-4 w-4 animate-pulse" />
                    Live Now on Lonkind
                  </h2>
                  <span className="text-[11px] text-muted-foreground font-medium">
                    Tap any stream to watch free
                  </span>
                </div>
                <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
                  {liveStreams.map((stream) => (
                    <button
                      key={stream.roomId}
                      type="button"
                      onClick={() => onWatchLive(stream.hostUid)}
                      className="min-w-[230px] max-w-[250px] text-left rounded-2xl border border-rose-500/35 bg-gradient-to-br from-rose-950/40 via-slate-900/90 to-indigo-950/40 p-3.5 hover:border-rose-400/70 transition-all shrink-0 group shadow-md"
                    >
                      <div className="flex items-center justify-between gap-2 mb-2.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-ping" />
                          LIVE
                        </span>
                        <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {stream.viewerCount} watching
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Avatar className="h-10 w-10 border-2 border-rose-500/70 shrink-0">
                          <AvatarImage src={stream.hostAvatar} alt={stream.hostName} />
                          <AvatarFallback className="bg-rose-600 text-white font-bold">
                            {stream.hostName.charAt(0)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-white truncate group-hover:text-rose-300 transition-colors">
                            {stream.hostName}
                          </p>
                          <p className="text-[11px] text-slate-300 truncate">{stream.streamTitle}</p>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Category Filter Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {EXPLORE_TOPICS.slice(0, 9).map((topic) => {
                const isActive = selectedCategory === topic.id;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => handleSelectCategory(topic.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-all ${
                      isActive
                        ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                        : 'bg-card/80 border-border/70 text-muted-foreground hover:text-foreground hover:border-border'
                    }`}
                  >
                    {topic.label}
                  </button>
                );
              })}
            </div>

            {/* Public Feed Stream */}
            {isLoadingCategory ? (
              <div className="py-14 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
                <span className="text-xs font-medium">Loading public feed...</span>
              </div>
            ) : posts.length === 0 ? (
              <Card className="rounded-2xl border-dashed border-border/70">
                <CardContent className="p-8 text-center space-y-3">
                  <Compass className="h-9 w-9 mx-auto text-indigo-400 opacity-80" />
                  <h3 className="font-bold text-base">
                    {selectedCategory === 'all'
                      ? 'Fresh posts are on the way'
                      : 'No public posts in this topic yet'}
                  </h3>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    {selectedCategory === 'all'
                      ? 'Join Lonkind free to publish the first post, share photos or videos, or start a live stream.'
                      : 'Try another category or sign up free to post the first update in this topic.'}
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    {selectedCategory !== 'all' && (
                      <Button variant="outline" size="sm" onClick={() => handleSelectCategory('all')}>
                        View All Topics
                      </Button>
                    )}
                    <Button size="sm" onClick={onGoToSignUp}>
                      Join &amp; Post Free
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {posts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post as unknown as Post}
                    currentUser={GUEST_VIEWER}
                    isGuest={true}
                    onRequireAuth={() => requireAuth('like, comment, or tip')}
                    onReact={() => requireAuth('react to posts')}
                    onCommentClick={() => requireAuth('comment on posts')}
                    onSavePost={() => requireAuth('save posts')}
                    onDeletePost={() => {}}
                    isSaved={false}
                    onWatchLive={(uid) => onWatchLive(uid)}
                  />
                ))}

                {hasMore && (
                  <div className="flex justify-center pt-2">
                    <Button
                      variant="outline"
                      onClick={handleLoadMore}
                      disabled={isLoadingMore}
                      className="rounded-xl px-6 font-bold text-xs"
                    >
                      {isLoadingMore ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
                          Loading more...
                        </>
                      ) : (
                        'Load More Posts'
                      )}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Sidebar Column (Desktop Sign-In Card + Rising Creators) */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-20">
            <Card className="w-full rounded-2xl border-border/70 bg-card/95 backdrop-blur-xl shadow-xl">
              <CardHeader className="pb-3 text-center">
                <CardTitle className="text-lg font-extrabold">Sign In to Lonkind</CardTitle>
                <CardDescription className="text-xs">
                  Join the conversation — react, comment, go live, and message friends.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <SignInForm
                  onSignIn={onSignInSuccess}
                  onForgotPassword={onForgotPassword}
                  onShowSignUp={onGoToSignUp}
                />
              </CardContent>
            </Card>

            {risingCreators.length > 0 && (
              <Card className="rounded-2xl border-border/70 bg-card/85">
                <CardHeader className="pb-2.5">
                  <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-amber-400" />
                    Creators to Discover
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {risingCreators.slice(0, 5).map((creator) => (
                    <Link
                      key={creator.uid}
                      href={`/profile/${encodeURIComponent(creator.handle)}`}
                      className="flex items-center justify-between gap-2.5 p-2 rounded-xl hover:bg-secondary/50 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar className="h-9 w-9 border border-border shrink-0">
                          <AvatarImage src={creator.avatarUrl} alt={creator.name} />
                          <AvatarFallback className="bg-indigo-600 text-white text-xs font-bold">
                            {creator.name.charAt(0)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate flex items-center gap-1">
                            <span className="truncate">{creator.name}</span>
                            {creator.isProfessional && (
                              <BadgeCheck className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                            )}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            @{creator.handle}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-indigo-400 shrink-0">
                        View
                      </span>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            )}

            <Card className="rounded-2xl border-border/70 bg-card/85">
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold">Install Lonkind on Mobile</p>
                  <p className="text-[11px] text-muted-foreground">
                    Fast Android APK &amp; web app notifications
                  </p>
                </div>
                <Button asChild size="sm" variant="outline" className="rounded-xl text-xs shrink-0">
                  <Link href="/download">Download</Link>
                </Button>
              </CardContent>
            </Card>
          </aside>
        </div>
      </main>

      {/* Mobile Floating Sign-Up / Sign-In Bar */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-border/70 bg-background/95 backdrop-blur-xl px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold truncate">Enjoying Lonkind?</p>
          <p className="text-[10px] text-muted-foreground truncate">
            Sign up free to chat, like &amp; post
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenAuthModal('signIn')}
            className="rounded-xl text-xs h-8 px-3"
          >
            Sign In
          </Button>
          <Button
            size="sm"
            onClick={onGoToSignUp}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold h-8 px-3"
          >
            Join Free
          </Button>
        </div>
      </div>

      {/* Public Legal & SEO Footer */}
      <footer className="relative z-10 py-5 border-t border-border/60 bg-background/80 backdrop-blur-sm mb-14 lg:mb-0">
        <div className="container max-w-4xl mx-auto px-4 flex flex-wrap justify-center items-center text-muted-foreground gap-x-4 gap-y-2 text-xs font-medium">
          <p>&copy; 2026 Lonkind Technologies. All rights reserved.</p>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/about" className="hover:text-primary hover:underline transition-colors">
            About
          </Link>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/privacy" className="hover:text-primary hover:underline transition-colors">
            Privacy Policy
          </Link>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/terms" className="hover:text-primary hover:underline transition-colors">
            Terms of Service
          </Link>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/refund-policy" className="hover:text-primary hover:underline transition-colors">
            Virtual Coins, Gifts, Ads &amp; Refund Policy
          </Link>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/contact" className="hover:text-primary hover:underline transition-colors">
            Contact
          </Link>
        </div>
      </footer>
    </div>
  );
}
