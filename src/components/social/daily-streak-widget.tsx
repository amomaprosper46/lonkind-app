'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Flame, CheckCircle2, ChevronDown, ChevronUp, Sparkles, Trophy, Loader2, Swords, Radio } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import Link from 'next/link';
import type { CreatorLevelInfo, DailyMissionId } from '@/lib/daily-streaks';

interface MissionRow {
  id: DailyMissionId;
  title: string;
  description: string;
  xpReward: number;
  actionLabel: string;
  actionType: 'check_in' | 'post_or_react' | 'live_or_match';
  claimed: boolean;
}

interface StreakPayload {
  currentStreak: number;
  longestStreak: number;
  totalXp: number;
  level: CreatorLevelInfo;
  checkedInToday: boolean;
  unlockedBadges: string[];
  missions: MissionRow[];
}

export default function DailyStreakWidget({
  onGoLive,
}: {
  onGoLive?: () => void;
}) {
  const [data, setData] = useState<StreakPayload | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadStreak = useCallback(async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/retention/streak', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success) {
        setData(json as StreakPayload);
      }
    } catch {
      // Non-blocking widget
    }
  }, []);

  useEffect(() => {
    loadStreak();
  }, [loadStreak]);

  const handleCheckIn = async () => {
    setBusyAction('check_in');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/retention/streak', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'check_in' }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not claim check-in right now.');
      }
      setData(json as StreakPayload);
      if (!json.alreadyCheckedIn) {
        toast({
          title: `🔥 Day ${json.currentStreak} Streak Claimed! (+${json.xpAwarded} XP)`,
          description: json.unlockedBadge
            ? `Unlocked milestone badge: ${json.unlockedBadge}!`
            : `Keep checking in daily to level up to ${json.level?.title || 'Creator'}.`,
        });
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Check-In Failed', description: err.message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimMission = async (missionId: DailyMissionId) => {
    setBusyAction(missionId);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/retention/streak', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'claim_mission', missionId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not claim mission XP.');
      }
      setData(json as StreakPayload);
      if (!json.alreadyClaimed) {
        toast({
          title: `✨ Mission Completed! (+${json.xpAwarded} XP)`,
          description: `Total Creator XP: ${Number(json.totalXp || 0).toLocaleString()} XP`,
        });
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Mission Error', description: err.message });
    } finally {
      setBusyAction(null);
    }
  };

  if (!data) return null;

  const unclaimedCount = data.missions.filter((m) => !m.claimed).length;

  return (
    <div className="mb-4 rounded-2xl border border-amber-500/25 bg-gradient-to-r from-amber-500/[0.08] via-card to-indigo-500/[0.08] p-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2.5 min-w-0 text-left flex-1"
        >
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
            <Flame className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs sm:text-sm font-extrabold text-foreground">
                {data.currentStreak > 0 ? `${data.currentStreak}-Day Streak` : 'Start Your Daily Streak'}
              </span>
              <Badge className="bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 text-[10px] font-bold px-1.5 py-0">
                Lv.{data.level.level} {data.level.title}
              </Badge>
              {unclaimedCount > 0 && (
                <Badge className="bg-amber-500/20 text-amber-400 border border-amber-500/35 text-[10px] font-bold px-1.5 py-0">
                  {unclaimedCount} mission{unclaimedCount > 1 ? 's' : ''}
                </Badge>
              )}
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div className="h-1.5 flex-1 max-w-[140px] rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 to-indigo-500 transition-all duration-500"
                  style={{ width: `${Math.max(6, data.level.progressPercent)}%` }}
                />
              </div>
              <span className="text-[10px] font-semibold text-muted-foreground whitespace-nowrap">
                {data.totalXp.toLocaleString()} / {data.level.nextLevelXp.toLocaleString()} XP
              </span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {!data.checkedInToday ? (
            <Button
              size="sm"
              disabled={busyAction === 'check_in'}
              onClick={handleCheckIn}
              className="h-8 px-3 rounded-full text-xs font-extrabold bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white shadow-md shadow-amber-500/25 gap-1"
            >
              {busyAction === 'check_in' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Check In
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-500 bg-emerald-500/10 border border-emerald-500/30 rounded-full px-2.5 py-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> Done
            </span>
          )}
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setExpanded((v) => !v)}
            className="h-8 w-8 rounded-full text-muted-foreground"
            aria-label="Toggle daily missions"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 pt-3 border-t border-border/50 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground px-0.5">
            <span className="font-bold flex items-center gap-1 text-foreground">
              <Trophy className="h-3.5 w-3.5 text-amber-500" /> Today&apos;s Creator Missions
            </span>
            <span>Best Streak: {data.longestStreak}d</span>
          </div>

          {data.missions.map((mission) => (
            <div
              key={mission.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-background/70 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <span>{mission.title}</span>
                  <span className="text-[10px] font-extrabold text-amber-500">+{mission.xpReward} XP</span>
                </p>
                <p className="text-[11px] text-muted-foreground truncate">{mission.description}</p>
              </div>

              {mission.claimed ? (
                <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px] shrink-0">
                  Claimed ✓
                </Badge>
              ) : mission.id === 'check_in' ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAction === 'check_in'}
                  onClick={handleCheckIn}
                  className="h-7 px-2.5 text-[11px] font-bold rounded-lg shrink-0"
                >
                  Check In
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAction === mission.id}
                  onClick={() => handleClaimMission(mission.id)}
                  className="h-7 px-2.5 text-[11px] font-bold rounded-lg border-indigo-500/35 text-indigo-400 hover:bg-indigo-500/10 shrink-0"
                >
                  {busyAction === mission.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    mission.actionLabel
                  )}
                </Button>
              )}
            </div>
          ))}

          <div className="flex items-center gap-2 pt-1">
            <Link href="/matching" className="flex-1">
              <Button
                size="sm"
                variant="outline"
                className="w-full h-8 text-[11px] font-bold rounded-xl border-fuchsia-500/30 text-fuchsia-400 hover:bg-fuchsia-500/10 gap-1.5"
              >
                <Swords className="h-3.5 w-3.5" /> Find PK / Co-Host Match
              </Button>
            </Link>
            {onGoLive && (
              <Button
                size="sm"
                variant="outline"
                onClick={onGoLive}
                className="flex-1 h-8 text-[11px] font-bold rounded-xl border-rose-500/30 text-rose-400 hover:bg-rose-500/10 gap-1.5"
              >
                <Radio className="h-3.5 w-3.5" /> Go Live Now
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
