'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Sparkles,
  Users,
  Radio,
  Flame,
  Check,
  X,
  MessageSquare,
  SlidersHorizontal,
  Loader2,
  RefreshCw,
  Crown,
  Handshake,
  Swords,
  CheckCircle2,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/hooks/use-toast';
import {
  CREATOR_COLLAB_GOALS,
  CREATOR_MATCH_NICHES,
  DEFAULT_CREATOR_MATCH_PROFILE,
  type AudienceRangePref,
  type AvailabilitySlot,
  type CreatorCollabGoal,
  type CreatorMatchProfile,
} from '@/lib/creator-matching';
import { cn } from '@/lib/utils';

interface MatchCandidate {
  uid: string;
  name: string;
  handle: string;
  avatarUrl?: string;
  bio?: string;
  followersCount?: number;
  isLive?: boolean;
  isPro?: boolean;
  matchProfile: CreatorMatchProfile;
  match: {
    score: number;
    tierLabel: string;
    sharedNiches: string[];
    sharedGoals: CreatorCollabGoal[];
    audienceTier: string;
    reasons: string[];
  };
}

interface MutualCreatorMatch {
  matchId: string;
  partnerUid: string;
  partnerName: string;
  partnerHandle: string;
  partnerAvatar?: string;
  score: number;
  sharedNiches: string[];
  sharedGoals: CreatorCollabGoal[];
  conversationId: string;
  isLive?: boolean;
  followersCount?: number;
}

export interface CreatorMatchingViewProps {
  onOpenMessages?: (conversationId: string) => void;
  onWatchLive?: (hostUid: string) => void;
  onGoLive?: () => void;
}

export default function CreatorMatchingView({
  onOpenMessages,
  onWatchLive,
  onGoLive,
}: CreatorMatchingViewProps) {
  const [activeTab, setActiveTab] = useState<'discover' | 'matches' | 'card'>('discover');
  const [loading, setLoading] = useState(true);
  const [goalFilter, setGoalFilter] = useState<string>('');
  const [liveOnly, setLiveOnly] = useState(false);

  const [candidates, setCandidates] = useState<MatchCandidate[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<MatchCandidate[]>([]);
  const [mutualMatches, setMutualMatches] = useState<MutualCreatorMatch[]>([]);
  const [myProfile, setMyProfile] = useState<CreatorMatchProfile>(DEFAULT_CREATOR_MATCH_PROFILE);
  const [savingProfile, setSavingProfile] = useState(false);
  const [swipingUid, setSwipingUid] = useState<string | null>(null);
  const [celebrationMatch, setCelebrationMatch] = useState<{
    partnerName: string;
    partnerHandle: string;
    partnerAvatar?: string;
    score: number;
    conversationId: string;
  } | null>(null);

  const fetchMatchingData = useCallback(async () => {
    setLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setLoading(false);
        return;
      }
      const params = new URLSearchParams();
      if (goalFilter) params.set('goal', goalFilter);
      if (liveOnly) params.set('liveOnly', '1');
      const res = await fetch(`/api/creator-matching?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.myMatchProfile) setMyProfile(data.myMatchProfile);
      setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
      setIncomingRequests(Array.isArray(data.incomingRequests) ? data.incomingRequests : []);
      setMutualMatches(Array.isArray(data.mutualMatches) ? data.mutualMatches : []);
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [goalFilter, liveOnly]);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((u) => {
      if (u) void fetchMatchingData();
      else setLoading(false);
    });
    return () => unsub();
  }, [fetchMatchingData]);

  const handleSwipe = async (target: MatchCandidate, decision: 'like' | 'pass') => {
    setSwipingUid(target.uid);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/creator-matching', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'swipe',
          targetUid: target.uid,
          decision,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          variant: 'destructive',
          title: 'Action Failed',
          description: data?.error || 'Could not process match action.',
        });
        return;
      }

      // Remove from discovery & incoming lists immediately
      setCandidates((prev) => prev.filter((c) => c.uid !== target.uid));
      setIncomingRequests((prev) => prev.filter((c) => c.uid !== target.uid));

      if (data.matched) {
        setCelebrationMatch({
          partnerName: target.name,
          partnerHandle: target.handle,
          partnerAvatar: target.avatarUrl,
          score: Number(data.score || target.match.score),
          conversationId: String(data.conversationId || ''),
        });
        void fetchMatchingData();
      } else if (decision === 'like') {
        toast({
          title: 'Collab Invite Sent!',
          description: `If @${target.handle} connects back, you'll unlock an instant DM & Live PK match.`,
        });
      }
    } finally {
      setSwipingUid(null);
    }
  };

  const handleResetPasses = async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch('/api/creator-matching', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'reset_passes' }),
    });
    toast({ title: 'Match Feed Refreshed', description: 'Showing fresh creator matches again.' });
    void fetchMatchingData();
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/creator-matching', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'update_profile',
          profile: myProfile,
        }),
      });
      if (!res.ok) throw new Error('Save failed');
      toast({
        title: 'Collab Card Saved!',
        description: 'Your compatibility scores have been recalculated for better PK & Co-Host matches.',
      });
      setActiveTab('discover');
      void fetchMatchingData();
    } catch {
      toast({
        variant: 'destructive',
        title: 'Could Not Save',
        description: 'Please try again.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const toggleGoal = (id: CreatorCollabGoal) => {
    setMyProfile((prev) => {
      const exists = prev.goals.includes(id);
      const next = exists ? prev.goals.filter((g) => g !== id) : [...prev.goals, id];
      return { ...prev, goals: next.length > 0 ? next : [id] };
    });
  };

  const toggleNiche = (id: string) => {
    setMyProfile((prev) => {
      const exists = prev.niches.includes(id);
      const next = exists ? prev.niches.filter((n) => n !== id) : [...prev.niches, id].slice(0, 6);
      return { ...prev, niches: next };
    });
  };

  const openDm = (conversationId: string) => {
    if (onOpenMessages) {
      onOpenMessages(conversationId);
    } else if (typeof window !== 'undefined') {
      window.location.href = `/?view=messages&conversationId=${encodeURIComponent(conversationId)}`;
    }
  };

  const watchHostLive = (hostUid: string) => {
    if (onWatchLive) {
      onWatchLive(hostUid);
    } else if (typeof window !== 'undefined') {
      window.location.href = `/?view=live&live=${encodeURIComponent(hostUid)}`;
    }
  };

  const startLive = () => {
    if (onGoLive) {
      onGoLive();
    } else if (typeof window !== 'undefined') {
      window.location.href = '/?view=live';
    }
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header Banner */}
      <section className="rounded-3xl border border-border/70 bg-card/85 backdrop-blur-xl p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 px-3 py-1 text-[11px] font-extrabold text-indigo-400">
              <Swords className="h-3.5 w-3.5" />
              CREATOR &amp; LIVE CO-HOST MATCHING
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-foreground">
              Find Your Next Co-Host, Collab or Live PK Rival
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
              Smart compatibility matching by niche, audience tier, and live goals — pair up with balanced creators for split-screen broadcasts and PK battles.
            </p>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={startLive}
            className="rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs gap-1.5 shadow-md"
          >
            <Radio className="h-3.5 w-3.5" />
            Go Live Studio
          </Button>
        </div>

        {/* 3-Tab Switcher */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-secondary/70 border border-border/50">
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            className={cn(
              'py-2 px-3 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5',
              activeTab === 'discover'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
            <span>Discover</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('matches')}
            className={cn(
              'py-2 px-3 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5',
              activeTab === 'matches'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Handshake className="h-3.5 w-3.5 text-emerald-500" />
            <span>Matches</span>
            {(incomingRequests.length + mutualMatches.length) > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-black">
                {incomingRequests.length + mutualMatches.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('card')}
            className={cn(
              'py-2 px-3 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5',
              activeTab === 'card'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-500" />
            <span>My Collab Card</span>
          </button>
        </div>
      </section>

      {/* TAB 1: DISCOVER CREATOR MATCHES */}
      {activeTab === 'discover' && (
        <section className="space-y-4">
          {/* Quick Filter Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGoalFilter('')}
              className={cn(
                'px-3 py-1.5 rounded-full text-xs font-bold border transition-colors',
                goalFilter === ''
                  ? 'bg-foreground text-background border-foreground'
                  : 'bg-card border-border/70 text-muted-foreground hover:text-foreground'
              )}
            >
              All Goals
            </button>
            {CREATOR_COLLAB_GOALS.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGoalFilter(goalFilter === g.id ? '' : g.id)}
                className={cn(
                  'px-3 py-1.5 rounded-full text-xs font-bold border transition-colors',
                  goalFilter === g.id
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : 'bg-card border-border/70 text-muted-foreground hover:text-foreground'
                )}
              >
                {g.shortLabel}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setLiveOnly((v) => !v)}
              className={cn(
                'px-3 py-1.5 rounded-full text-xs font-bold border transition-colors inline-flex items-center gap-1.5',
                liveOnly
                  ? 'bg-rose-600 text-white border-rose-500'
                  : 'bg-card border-border/70 text-muted-foreground hover:text-foreground'
              )}
            >
              <span className="h-2 w-2 rounded-full bg-rose-400 animate-pulse" />
              Live Now
            </button>
          </div>

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              Calculating creator compatibility scores...
            </div>
          ) : candidates.length === 0 ? (
            <div className="rounded-3xl border border-border/70 bg-card/60 p-8 text-center space-y-3">
              <Users className="h-10 w-10 text-indigo-400 mx-auto" />
              <h3 className="text-base font-extrabold text-foreground">No more creators in this filter</h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Try clearing a filter, updating your niches on your Collab Card, or refreshing passed creators.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {(goalFilter || liveOnly) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setGoalFilter('');
                      setLiveOnly(false);
                    }}
                    className="rounded-xl text-xs font-bold"
                  >
                    Clear Filters
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={handleResetPasses}
                  className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Creator Pool
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {candidates.map((cand) => {
                const isBusy = swipingUid === cand.uid;
                return (
                  <div
                    key={cand.uid}
                    className="rounded-3xl border border-border/70 bg-card/85 p-5 shadow-sm flex flex-col justify-between gap-4 hover:border-indigo-500/40 transition-colors"
                  >
                    <div className="space-y-3.5">
                      {/* Top Creator Row + Compatibility Badge */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            <Avatar className="h-14 w-14 border-2 border-indigo-500/40 shadow">
                              <AvatarImage src={cand.avatarUrl} alt={cand.name} />
                              <AvatarFallback className="bg-indigo-600 text-white font-black">
                                {cand.name.charAt(0)}
                              </AvatarFallback>
                            </Avatar>
                            {cand.isLive && (
                              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-black uppercase tracking-wider shadow">
                                LIVE
                              </span>
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-extrabold text-foreground truncate">
                                {cand.name}
                              </p>
                              {cand.isPro && (
                                <Crown className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground truncate">@{cand.handle}</p>
                            <div className="flex items-center gap-1.5 mt-1">
                              <Badge variant="secondary" className="text-[10px] font-bold px-2 py-0">
                                {cand.match.audienceTier} • {(cand.followersCount || 0).toLocaleString()} followers
                              </Badge>
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 font-black text-xs">
                            <Flame className="h-3.5 w-3.5" />
                            {cand.match.score}%
                          </div>
                          <p className="text-[10px] font-bold text-muted-foreground mt-0.5">
                            {cand.match.tierLabel}
                          </p>
                        </div>
                      </div>

                      {/* Collab Pitch / Bio */}
                      {(cand.matchProfile.collabPitch || cand.bio) && (
                        <p className="text-xs text-foreground/90 leading-relaxed bg-secondary/45 border border-border/50 rounded-2xl p-3 line-clamp-2">
                          {cand.matchProfile.collabPitch || cand.bio}
                        </p>
                      )}

                      {/* Goal & Shared Niche Tags */}
                      <div className="flex flex-wrap gap-1.5">
                        {cand.matchProfile.goals.slice(0, 3).map((goalId) => {
                          const meta = CREATOR_COLLAB_GOALS.find((g) => g.id === goalId);
                          return (
                            <span
                              key={goalId}
                              className="px-2.5 py-0.5 rounded-full bg-indigo-500/12 border border-indigo-500/30 text-[10px] font-bold text-indigo-400"
                            >
                              {meta?.shortLabel || goalId}
                            </span>
                          );
                        })}
                        {cand.matchProfile.niches.slice(0, 3).map((nicheId) => {
                          const meta = CREATOR_MATCH_NICHES.find((n) => n.id === nicheId);
                          const isShared = cand.match.sharedNiches.includes(nicheId);
                          return (
                            <span
                              key={nicheId}
                              className={cn(
                                'px-2.5 py-0.5 rounded-full text-[10px] font-bold border',
                                isShared
                                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-500'
                                  : 'bg-secondary border-border/60 text-muted-foreground'
                              )}
                            >
                              {meta?.label || nicheId}
                            </span>
                          );
                        })}
                      </div>

                      {/* Transparent Match Reasons */}
                      <ul className="space-y-1">
                        {cand.match.reasons.map((reason) => (
                          <li key={reason} className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                            <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
                            <span>{reason}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Action Footer */}
                    <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleSwipe(cand, 'pass')}
                        className="h-10 px-4 rounded-xl text-xs font-bold gap-1"
                      >
                        <X className="h-3.5 w-3.5" />
                        Skip
                      </Button>

                      {cand.isLive && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => watchHostLive(cand.uid)}
                          className="h-10 px-3 rounded-xl text-xs font-bold border-rose-500/40 text-rose-500 hover:bg-rose-500/10 gap-1"
                        >
                          <Radio className="h-3.5 w-3.5" />
                          Watch
                        </Button>
                      )}

                      <Button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSwipe(cand, 'like')}
                        className="flex-1 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs gap-1.5 shadow-sm"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Handshake className="h-3.5 w-3.5" />
                        )}
                        Match &amp; Collab
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: INCOMING REQUESTS & MUTUAL MATCHES */}
      {activeTab === 'matches' && (
        <section className="space-y-6">
          {incomingRequests.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-extrabold text-foreground flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-500" />
                Creators Wanting to Collab With You ({incomingRequests.length})
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {incomingRequests.map((req) => (
                  <div
                    key={req.uid}
                    className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.06] p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar className="h-11 w-11 border border-amber-400/50">
                        <AvatarImage src={req.avatarUrl} alt={req.name} />
                        <AvatarFallback>{req.name.charAt(0)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-foreground truncate">{req.name}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          @{req.handle} • <span className="text-emerald-500 font-bold">{req.match.score}% Match</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        disabled={swipingUid === req.uid}
                        onClick={() => handleSwipe(req, 'pass')}
                        className="h-9 w-9 rounded-xl"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={swipingUid === req.uid}
                        onClick={() => handleSwipe(req, 'like')}
                        className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs gap-1"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <h2 className="text-sm font-extrabold text-foreground flex items-center gap-2">
              <Handshake className="h-4 w-4 text-emerald-500" />
              Confirmed Creator Matches ({mutualMatches.length})
            </h2>
            {mutualMatches.length === 0 ? (
              <div className="rounded-3xl border border-border/70 bg-card/60 p-8 text-center space-y-2">
                <p className="text-sm font-bold text-foreground">No mutual matches yet</p>
                <p className="text-xs text-muted-foreground">
                  Tap <strong>Match &amp; Collab</strong> on creators in Discover — when they connect back, a private collab chat unlocks automatically!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {mutualMatches.map((m) => (
                  <div
                    key={m.matchId}
                    className="rounded-2xl border border-border/70 bg-card/85 p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar className="h-11 w-11 border border-emerald-500/40">
                        <AvatarImage src={m.partnerAvatar} alt={m.partnerName} />
                        <AvatarFallback>{m.partnerName.charAt(0)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-foreground truncate">{m.partnerName}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          @{m.partnerHandle} • <span className="text-emerald-500 font-bold">{m.score}% Fit</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {m.isLive && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => watchHostLive(m.partnerUid)}
                          className="h-9 px-2.5 rounded-xl border-rose-500/40 text-rose-500 text-xs font-bold"
                        >
                          Live
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openDm(m.conversationId)}
                        className="h-9 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold gap-1.5"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Chat
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: MY COLLAB CARD SETTINGS */}
      {activeTab === 'card' && (
        <section className="rounded-3xl border border-border/70 bg-card/85 p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-border/60">
            <div>
              <h2 className="text-sm font-extrabold text-foreground">Open to Creator Collabs &amp; Live PK</h2>
              <p className="text-xs text-muted-foreground">
                Show your card in Creator Matching so compatible hosts can invite you.
              </p>
            </div>
            <Switch
              checked={myProfile.openToCollab}
              onCheckedChange={(v) => setMyProfile((prev) => ({ ...prev, openToCollab: v }))}
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-extrabold text-foreground">What are you looking for?</label>
            <div className="flex flex-wrap gap-2">
              {CREATOR_COLLAB_GOALS.map((g) => {
                const active = myProfile.goals.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGoal(g.id)}
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors',
                      active
                        ? 'bg-indigo-600 text-white border-indigo-500'
                        : 'bg-background border-border text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-extrabold text-foreground">Your Content Niches (pick up to 6)</label>
            <div className="flex flex-wrap gap-2">
              {CREATOR_MATCH_NICHES.map((n) => {
                const active = myProfile.niches.includes(n.id);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => toggleNiche(n.id)}
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors',
                      active
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-background border-border text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {n.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-extrabold text-foreground">Preferred Audience Size</label>
              <select
                value={myProfile.preferredAudienceRange}
                onChange={(e) =>
                  setMyProfile((prev) => ({
                    ...prev,
                    preferredAudienceRange: e.target.value as AudienceRangePref,
                  }))
                }
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground"
              >
                <option value="similar">Similar to mine (Best for fair PK battles)</option>
                <option value="any">Any audience size</option>
                <option value="growing">Growing creators (100 – 10k)</option>
                <option value="established">Established creators (5k+)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-extrabold text-foreground">Usual Live / Collab Schedule</label>
              <select
                value={myProfile.availability}
                onChange={(e) =>
                  setMyProfile((prev) => ({
                    ...prev,
                    availability: e.target.value as AvailabilitySlot,
                  }))
                }
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground"
              >
                <option value="flexible">Flexible schedule</option>
                <option value="evenings">Evenings</option>
                <option value="weekends">Weekends</option>
                <option value="live_now">Going live frequently right now</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-extrabold text-foreground">Short Collab Pitch (max 140 chars)</label>
            <Input
              maxLength={140}
              value={myProfile.collabPitch}
              onChange={(e) => setMyProfile((prev) => ({ ...prev, collabPitch: e.target.value }))}
              placeholder="e.g. Afrobeats & Comedy host looking for high-energy 10-min Live PK battles!"
              className="h-10 rounded-xl text-xs"
            />
          </div>

          <Button
            type="button"
            disabled={savingProfile}
            onClick={handleSaveProfile}
            className="w-full sm:w-auto h-11 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs gap-2"
          >
            {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save Collab Card &amp; Recalculate Matches
          </Button>
        </section>
      )}

      {/* Celebratory Mutual Creator Match Modal */}
      {celebrationMatch && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setCelebrationMatch(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-slate-950 border border-emerald-500/45 p-6 text-center space-y-4 shadow-2xl text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[10px] font-black uppercase tracking-wider">
              {celebrationMatch.score}% Creator Compatibility
            </Badge>
            <Avatar className="h-20 w-20 mx-auto border-2 border-emerald-400 shadow-lg">
              <AvatarImage src={celebrationMatch.partnerAvatar} alt={celebrationMatch.partnerName} />
              <AvatarFallback className="bg-indigo-600 text-white text-2xl font-black">
                {celebrationMatch.partnerName.charAt(0)}
              </AvatarFallback>
            </Avatar>
            <div className="space-y-1">
              <h3 className="text-xl font-black">It&apos;s a Creator Match! 🤝</h3>
              <p className="text-xs text-slate-300">
                You and <strong>@{celebrationMatch.partnerHandle}</strong> both want to collab. We&apos;ve opened a private chat with an icebreaker!
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-1">
              <Button
                type="button"
                onClick={() => {
                  const convoId = celebrationMatch.conversationId;
                  setCelebrationMatch(null);
                  if (convoId) openDm(convoId);
                }}
                className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs gap-2"
              >
                <MessageSquare className="h-4 w-4" />
                Open Collab Chat Now
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCelebrationMatch(null)}
                className="w-full h-10 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white text-xs font-bold"
              >
                Keep Discovering Matches
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
