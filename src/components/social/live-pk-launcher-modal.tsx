'use client';

import React, { useEffect, useState } from 'react';
import { Swords, Flame, Clock, Loader2, Sparkles, Trophy, X } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { PK_ROUND_PRESETS, type PkBattleState } from '@/lib/pk-battle';

interface MatchedOpponent {
  uid: string;
  name: string;
  handle: string;
  avatarUrl?: string;
  source: 'cohost' | 'live' | 'match';
}

interface LivePkLauncherModalProps {
  open: boolean;
  onClose: () => void;
  streamId: string;
  hostName: string;
  hostAvatar?: string;
  activeBattle: PkBattleState | null;
  coHosts?: Array<{ uid: string; name: string; avatarUrl?: string }>;
  onBattleUpdated: (battle: PkBattleState | null) => void;
}

export default function LivePkLauncherModal({
  open,
  onClose,
  streamId,
  hostName,
  hostAvatar,
  activeBattle,
  coHosts = [],
  onBattleUpdated,
}: LivePkLauncherModalProps) {
  const [durationSec, setDurationSec] = useState<number>(180);
  const [selectedOpponent, setSelectedOpponent] = useState<MatchedOpponent | null>(null);
  const [customOpponentName, setCustomOpponentName] = useState('');
  const [matchedCreators, setMatchedCreators] = useState<MatchedOpponent[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingMatches(true);
    auth.currentUser
      ?.getIdToken()
      .then(async (token) => {
        if (!token) return;
        const [matchRes, liveRes] = await Promise.all([
          fetch('/api/creator-matching', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }).catch(() => null),
          fetch('/api/live/pk-battle', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }).catch(() => null),
        ]);
        const matchData = matchRes && matchRes.ok ? await matchRes.json().catch(() => null) : null;
        const liveData = liveRes && liveRes.ok ? await liveRes.json().catch(() => null) : null;
        if (cancelled) return;

        const liveOpps: MatchedOpponent[] = Array.isArray(liveData?.liveHosts)
          ? liveData.liveHosts.map((h: any) => ({
              uid: String(h.uid || ''),
              name: String(h.name || 'Live Creator'),
              handle: '',
              avatarUrl: String(h.avatarUrl || ''),
              source: 'live' as const,
            }))
          : [];

        const mutuals: MatchedOpponent[] = Array.isArray(matchData?.mutualMatches)
          ? matchData.mutualMatches.map((m: any) => ({
              uid: String(m.partnerUid || ''),
              name: String(m.partnerName || 'Matched Creator'),
              handle: String(m.partnerHandle || ''),
              avatarUrl: m.partnerAvatar || '',
              source: 'match' as const,
            }))
          : [];

        const combined: MatchedOpponent[] = [];
        for (const item of [...liveOpps, ...mutuals]) {
          if (item.uid && !combined.some((x) => x.uid === item.uid)) {
            combined.push(item);
          }
        }
        setMatchedCreators(combined);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingMatches(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const coHostOptions: MatchedOpponent[] = coHosts.map((g) => ({
    uid: g.uid,
    name: g.name,
    handle: '',
    avatarUrl: g.avatarUrl,
    source: 'cohost',
  }));
  const allOptions = [...coHostOptions, ...matchedCreators.filter((m) => !coHostOptions.some((c) => c.uid === m.uid))];

  const callPkApi = async (payload: Record<string, unknown>) => {
    setSubmitting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sign in required.');
      const res = await fetch('/api/live/pk-battle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ streamId, ...payload }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not update PK Battle.');
      }
      onBattleUpdated(data.pkBattle || null);
      return data.pkBattle as PkBattleState | null;
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'PK Battle Error', description: err.message });
      return null;
    } finally {
      setSubmitting(false);
    }
  };

  const handleStart = async () => {
    const oppName = selectedOpponent?.name || customOpponentName.trim() || 'Team Challenger';
    const oppUid = selectedOpponent?.uid || 'open_challenger';
    const oppAvatar = selectedOpponent?.avatarUrl || '';
    const started = await callPkApi({
      action: 'start',
      durationSec,
      host1Name: hostName,
      host1Avatar: hostAvatar || '',
      host2Uid: oppUid,
      host2Name: oppName,
      host2Avatar: oppAvatar,
    });
    if (started) {
      toast({
        title: '⚔️ Live PK Battle Started!',
        description: `${hostName} vs ${oppName} (${Math.round(durationSec / 60)} min) — all viewers see the live bar now!`,
      });
      onClose();
    }
  };

  const handleEnd = async () => {
    const ended = await callPkApi({ action: 'end' });
    if (ended) {
      toast({ title: '🏆 PK Battle Finished!', description: 'Final winner announced to all viewers.' });
      onClose();
    }
  };

  const handleBoost2x = async () => {
    const boosted = await callPkApi({ action: 'boost_2x' });
    if (boosted) {
      toast({ title: '🔥 2X Points Booster Activated!', description: 'All gifts now count DOUBLE for the rest of this round!' });
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 pointer-events-auto">
      <div className="w-full max-w-md rounded-3xl border border-fuchsia-500/40 bg-slate-950 text-white shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 bg-gradient-to-r from-blue-600/20 via-fuchsia-600/20 to-rose-600/20 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl bg-gradient-to-br from-fuchsia-500 to-rose-600 flex items-center justify-center shadow-lg">
              <Swords className="h-5 w-5 text-white" />
            </span>
            <div>
              <h3 className="text-sm font-black tracking-tight">Lonkind 1v1 Live PK Battle</h3>
              <p className="text-[11px] text-slate-300">Synced live to every viewer in your room</p>
            </div>
          </div>
          <Button size="icon" variant="ghost" onClick={onClose} className="h-8 w-8 rounded-full text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="p-5 space-y-4">
          {activeBattle?.active ? (
            <div className="space-y-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 text-center space-y-1.5">
                <Badge className="bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px]">LIVE ROUND IN PROGRESS</Badge>
                <p className="text-sm font-extrabold">
                  {activeBattle.host1Name} ({activeBattle.host1Score.toLocaleString()}) vs {activeBattle.host2Name} ({activeBattle.host2Score.toLocaleString()})
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  disabled={submitting || activeBattle.boosterForced}
                  onClick={handleBoost2x}
                  className="rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white font-bold gap-1.5"
                >
                  <Flame className="h-4 w-4" />
                  {activeBattle.boosterForced ? '2X Active' : 'Trigger 2X'}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={submitting}
                  onClick={handleEnd}
                  className="rounded-xl font-bold gap-1.5"
                >
                  <Trophy className="h-4 w-4" /> End &amp; Crown
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <p className="text-xs font-bold text-slate-300 mb-2 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-indigo-400" /> Round Length
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {PK_ROUND_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDurationSec(preset.durationSec)}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                        durationSec === preset.durationSec
                          ? 'border-fuchsia-400 bg-fuchsia-500/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold text-slate-300 mb-2 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-fuchsia-400" /> Pick Co-Host or Matched Creator
                </p>
                {loadingMatches ? (
                  <div className="py-3 flex items-center gap-2 text-xs text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading your matched creators…
                  </div>
                ) : allOptions.length > 0 ? (
                  <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                    {allOptions.slice(0, 6).map((opp) => {
                      const active = selectedOpponent?.uid === opp.uid;
                      return (
                        <button
                          key={opp.uid}
                          type="button"
                          onClick={() => {
                            setSelectedOpponent(active ? null : opp);
                            setCustomOpponentName('');
                          }}
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 shrink-0 transition-all ${
                            active
                              ? 'border-fuchsia-400 bg-fuchsia-500/25'
                              : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'
                          }`}
                        >
                          <Avatar className="h-6 w-6">
                            <AvatarImage src={opp.avatarUrl} alt={opp.name} />
                            <AvatarFallback className="bg-fuchsia-600 text-[10px] font-bold">
                              {opp.name.charAt(0)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="text-left">
                            <p className="text-[11px] font-bold text-white leading-tight max-w-[90px] truncate">{opp.name}</p>
                            <p className="text-[9px] text-fuchsia-300 uppercase font-semibold">
                              {opp.source === 'cohost'
                                ? 'On Stage'
                                : opp.source === 'live'
                                ? 'Live Now'
                                : 'Match'}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    No active co-hosts or mutual matches yet — enter a challenger name below or start an Open PK!
                  </p>
                )}

                <Input
                  value={customOpponentName}
                  onChange={(e) => {
                    setCustomOpponentName(e.target.value);
                    if (selectedOpponent) setSelectedOpponent(null);
                  }}
                  placeholder="Or type opponent / team name (e.g. Team Lagos)"
                  className="mt-2 h-9 bg-slate-900 border-white/15 text-xs text-white placeholder:text-slate-500 rounded-xl"
                />
              </div>

              <Button
                type="button"
                disabled={submitting}
                onClick={handleStart}
                className="w-full h-11 rounded-2xl bg-gradient-to-r from-blue-600 via-fuchsia-600 to-rose-600 hover:opacity-95 text-white font-black text-sm shadow-lg gap-2"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
                Launch Live PK Battle
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
