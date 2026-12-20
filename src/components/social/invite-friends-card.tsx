'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Gift,
  MessageCircle,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import type { AmbassadorTier } from '@/lib/referrals';

interface ReferralStatsResponse {
  handle: string;
  name: string;
  inviteUrl: string;
  whatsappUrl: string;
  verifiedReferralCount: number;
  unlockedTiers: AmbassadorTier[];
  nextTier: AmbassadorTier | null;
  referredByHandle: string | null;
  recentInvites: Array<{
    uid: string;
    name: string;
    handle: string;
    createdAtMs: number;
  }>;
}

export default function InviteFriendsCard({
  defaultExpanded = false,
}: {
  defaultExpanded?: boolean;
}) {
  const [stats, setStats] = useState<ReferralStatsResponse | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [copied, setCopied] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/referrals/stats', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data: ReferralStatsResponse = await res.json();
      if (data?.inviteUrl) {
        setStats(data);
      }
    } catch {
      // Non-blocking widget
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  if (!stats) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(stats.inviteUrl);
      setCopied(true);
      toast({
        title: 'Invite Link Copied!',
        description: 'Share it on WhatsApp or social media — earn +150 XP per verified friend.',
      });
      setTimeout(() => setCopied(false), 2200);
    } catch {
      toast({
        variant: 'destructive',
        title: 'Copy Failed',
        description: stats.inviteUrl,
      });
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Join me on Lonkind!',
          text: `${stats.name} invited you to Lonkind — watch live streams, vote on polls, and connect!`,
          url: stats.inviteUrl,
        });
        return;
      } catch {
        // Fall back to copy
      }
    }
    await handleCopy();
  };

  const targetCount = stats.nextTier?.requiredInvites || 10;
  const progressPct = Math.min(
    100,
    Math.round((stats.verifiedReferralCount / Math.max(1, targetCount)) * 100)
  );

  return (
    <div className="mb-4 rounded-2xl border border-emerald-500/25 bg-gradient-to-r from-emerald-500/[0.07] via-card to-cyan-500/[0.07] p-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2.5 min-w-0 text-left flex-1"
        >
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-md shadow-emerald-500/20 shrink-0">
            <Users className="h-4 w-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-xs font-extrabold text-foreground">
                Invite Friends &amp; Earn +150 XP
              </p>
              <Badge
                variant="secondary"
                className="text-[10px] px-1.5 py-0 h-4 bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
              >
                {stats.verifiedReferralCount} joined
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              {stats.nextTier
                ? `${Math.max(0, stats.nextTier.requiredInvites - stats.verifiedReferralCount)} more to unlock ${stats.nextTier.label}`
                : 'Top Promoter Ambassador unlocked!'}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={handleCopy}
            className="h-8 px-2.5 rounded-xl text-xs font-bold border-emerald-500/35 text-emerald-500 hover:bg-emerald-500/10"
          >
            {copied ? <Check className="h-3.5 w-3.5 mr-1" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
            {copied ? 'Copied' : 'Invite'}
          </Button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse invite panel' : 'Expand invite panel'}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent/50"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3.5 pt-3 border-t border-border/50 space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className="text-muted-foreground">
                {stats.nextTier
                  ? `Next milestone: ${stats.nextTier.label} (+${stats.nextTier.xpBonus} XP)`
                  : 'All Ambassador tiers unlocked'}
              </span>
              <span className="text-emerald-500 font-bold">
                {stats.verifiedReferralCount} / {targetCount}
              </span>
            </div>
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              asChild
              className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              <a href={stats.whatsappUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="h-3.5 w-3.5 mr-1.5" />
                Share on WhatsApp
              </a>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleNativeShare}
              className="h-8 px-3 rounded-xl text-xs font-bold"
            >
              <Share2 className="h-3.5 w-3.5 mr-1.5" />
              Share Link
            </Button>
          </div>

          <div className="rounded-xl bg-muted/50 border border-border/60 px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
            <code className="truncate text-foreground/90 font-mono">{stats.inviteUrl}</code>
            <button
              type="button"
              onClick={handleCopy}
              className="text-emerald-500 font-bold shrink-0 hover:underline"
            >
              {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>

          {stats.unlockedTiers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {stats.unlockedTiers.map((tier) => (
                <Badge
                  key={tier.id}
                  variant="outline"
                  className="text-[10px] border-emerald-500/35 text-emerald-500 bg-emerald-500/10 gap-1"
                >
                  <Sparkles className="h-2.5 w-2.5" />
                  {tier.label}
                </Badge>
              ))}
            </div>
          )}

          {stats.recentInvites.length > 0 && (
            <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
              <Gift className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
              <span>Recently joined:</span>
              {stats.recentInvites.slice(0, 3).map((inv) => (
                <span key={inv.uid} className="font-semibold text-foreground">
                  @{inv.handle}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
