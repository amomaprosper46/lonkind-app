'use client';

import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { BadgeCheck, Download, Share2, Copy, Check, Sparkles, Flame, Radio } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { buildCanonicalShareUrl } from '@/lib/share-url';

export interface CreatorMediaKitProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  handle: string;
  avatarUrl?: string;
  bio?: string;
  isVerified?: boolean;
  postsCount: number;
  friendsCount: number;
  reactionsCount: number;
  streakDays?: number;
  creatorLevelTitle?: string;
}

function formatStat(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.max(0, Math.floor(n)));
}

export default function CreatorMediaKitModal({
  open,
  onOpenChange,
  name,
  handle,
  avatarUrl,
  bio,
  isVerified,
  postsCount,
  friendsCount,
  reactionsCount,
  streakDays = 0,
  creatorLevelTitle,
}: CreatorMediaKitProps) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const cleanHandle = (handle || 'creator').replace(/^@/, '');
  const shareUrl = buildCanonicalShareUrl(`/profile/${cleanHandle}`);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast({ title: 'Invite link copied!', description: shareUrl });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ variant: 'destructive', title: 'Could not copy link' });
    }
  };

  const handleShareWhatsApp = () => {
    const text = `Connect with ${name} (@${cleanHandle}) on Lonkind — live streams, creator collabs & community! ${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Deep luxury obsidian + indigo + gold gradient background
      const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
      bg.addColorStop(0, '#090915');
      bg.addColorStop(0.5, '#13112b');
      bg.addColorStop(1, '#0b1020');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1350);

      // Ambient radial glows
      const glow1 = ctx.createRadialGradient(220, 220, 10, 220, 220, 420);
      glow1.addColorStop(0, 'rgba(99, 102, 241, 0.35)');
      glow1.addColorStop(1, 'rgba(99, 102, 241, 0)');
      ctx.fillStyle = glow1;
      ctx.fillRect(0, 0, 1080, 1350);

      const glow2 = ctx.createRadialGradient(860, 1080, 10, 860, 1080, 460);
      glow2.addColorStop(0, 'rgba(245, 158, 11, 0.28)');
      glow2.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, 1080, 1350);

      // Outer border card
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(64, 64, 952, 1222, 48);
      ctx.stroke();

      // Header brand pill
      ctx.fillStyle = 'rgba(99,102,241,0.18)';
      ctx.beginPath();
      ctx.roundRect(350, 120, 380, 56, 28);
      ctx.fill();
      ctx.fillStyle = '#a5b4fc';
      ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('LONKIND CREATOR KIT', 540, 156);

      // Avatar circle
      const cx = 540;
      const cy = 340;
      const r = 112;
      const ringGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      ringGrad.addColorStop(0, '#6366f1');
      ringGrad.addColorStop(0.5, '#ec4899');
      ringGrad.addColorStop(1, '#f59e0b');
      ctx.fillStyle = ringGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1e1b4b';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Draw initial fallback (and attempt CORS-safe avatar image draw)
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 88px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((name || 'L').charAt(0).toUpperCase(), cx, cy + 30);

      if (avatarUrl) {
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            i.crossOrigin = 'anonymous';
            i.onload = () => resolve(i);
            i.onerror = reject;
            i.src = avatarUrl;
          });
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
          ctx.restore();
        } catch {
          // Keep clean monogram if cross-origin avatar blocks canvas export
        }
      }

      // Name & Handle
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 54px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((name || 'Lonkind Creator').slice(0, 24) + (isVerified ? ' ✓' : ''), 540, 535);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(`@${cleanHandle}`, 540, 588);

      // Bio (wrapped to 2 lines)
      const safeBio = (bio || 'Creating, going live & building community on Lonkind.').trim();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '400 28px system-ui, -apple-system, sans-serif';
      const words = safeBio.split(/\s+/);
      let line1 = '';
      let line2 = '';
      for (const w of words) {
        if ((line1 + ' ' + w).trim().length <= 42) line1 = (line1 + ' ' + w).trim();
        else if ((line2 + ' ' + w).trim().length <= 42) line2 = (line2 + ' ' + w).trim();
      }
      ctx.fillText(line1, 540, 668);
      if (line2) ctx.fillText(line2, 540, 710);

      // 3 Stat Tiles
      const stats = [
        { label: 'POSTS', value: formatStat(postsCount) },
        { label: 'COMMUNITY', value: formatStat(friendsCount) },
        { label: 'REACTIONS', value: formatStat(reactionsCount) },
      ];
      stats.forEach((st, idx) => {
        const bx = 114 + idx * 292;
        const by = 785;
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.roundRect(bx, by, 268, 170, 28);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 50px system-ui, -apple-system, sans-serif';
        ctx.fillText(st.value, bx + 134, by + 84);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 22px system-ui, -apple-system, sans-serif';
        ctx.fillText(st.label, bx + 134, by + 130);
      });

      // Badge / Level Row
      const pillText =
        streakDays > 0
          ? `🔥 ${streakDays}-Day Streak  •  ${creatorLevelTitle || 'Creator'} on Lonkind`
          : `✨ Live Streams  •  3D Gifts  •  Creator Collabs`;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      ctx.beginPath();
      ctx.roundRect(150, 1005, 780, 68, 34);
      ctx.fill();
      ctx.fillStyle = '#fcd34d';
      ctx.font = '700 26px system-ui, -apple-system, sans-serif';
      ctx.fillText(pillText, 540, 1048);

      // Footer CTA link
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 30px system-ui, -apple-system, sans-serif';
      ctx.fillText(`lonkind.com/profile/${cleanHandle}`, 540, 1175);
      ctx.fillStyle = '#64748b';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.fillText('Join me live & connect on Lonkind', 540, 1218);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `lonkind-creator-kit-${cleanHandle}.png`;
      a.click();
      toast({ title: 'Creator Media Kit Downloaded!', description: 'Ready to post on WhatsApp Status, Instagram Stories, or X.' });
    } catch {
      toast({ variant: 'destructive', title: 'Export Failed', description: 'Please try copying your invite link instead.' });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-3xl border-indigo-500/30 bg-slate-950 text-white p-5">
        <DialogHeader>
          <DialogTitle className="text-base font-black flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-400" />
            Creator Media Kit &amp; Invite Card
          </DialogTitle>
        </DialogHeader>

        {/* Live Branded Card Preview */}
        <div className="relative rounded-3xl border border-white/15 bg-gradient-to-br from-slate-900 via-indigo-950/80 to-slate-950 p-5 text-center space-y-4 overflow-hidden shadow-2xl">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/20 border border-indigo-400/30 px-3 py-1 text-[10px] font-black tracking-widest text-indigo-300 uppercase">
            <Radio className="h-3 w-3 text-rose-400" /> Lonkind Creator Kit
          </div>

          <div className="flex flex-col items-center">
            <Avatar className="h-20 w-20 ring-2 ring-amber-400 ring-offset-2 ring-offset-slate-950 shadow-xl">
              <AvatarImage src={avatarUrl} alt={name} />
              <AvatarFallback className="bg-indigo-600 text-white text-2xl font-black">
                {(name || 'L').charAt(0)}
              </AvatarFallback>
            </Avatar>
            <div className="mt-2.5 flex items-center gap-1.5">
              <h3 className="text-lg font-black text-white">{name}</h3>
              {isVerified && <BadgeCheck className="h-4 w-4 text-indigo-400" />}
            </div>
            <p className="text-xs text-slate-400 font-medium">@{cleanHandle}</p>
            {bio && <p className="text-xs text-slate-300 mt-1.5 line-clamp-2 max-w-xs">{bio}</p>}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-white/[0.06] border border-white/10 py-2.5 px-2">
              <div className="text-base font-black text-white">{formatStat(postsCount)}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase">Posts</div>
            </div>
            <div className="rounded-2xl bg-white/[0.06] border border-white/10 py-2.5 px-2">
              <div className="text-base font-black text-white">{formatStat(friendsCount)}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase">Community</div>
            </div>
            <div className="rounded-2xl bg-white/[0.06] border border-white/10 py-2.5 px-2">
              <div className="text-base font-black text-white">{formatStat(reactionsCount)}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase">Reactions</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {streakDays > 0 && (
              <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[10px] gap-1">
                <Flame className="h-3 w-3" /> {streakDays}-Day Streak
              </Badge>
            )}
            {creatorLevelTitle && (
              <Badge className="bg-indigo-500/20 text-indigo-300 border border-indigo-500/35 text-[10px]">
                {creatorLevelTitle} Creator
              </Badge>
            )}
          </div>

          <p className="text-[11px] font-mono text-indigo-300/90 pt-1">
            lonkind.com/profile/{cleanHandle}
          </p>
        </div>

        {/* Share & Download Actions */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <Button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPng}
            className="rounded-xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 hover:opacity-95 text-white font-bold text-xs gap-1.5"
          >
            <Download className="h-4 w-4" />
            {downloading ? 'Exporting…' : 'Download PNG'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleShareWhatsApp}
            className="rounded-xl border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-bold text-xs gap-1.5"
          >
            <Share2 className="h-4 w-4" /> Share WhatsApp
          </Button>
        </div>

        <Button
          type="button"
          variant="ghost"
          onClick={handleCopyLink}
          className="w-full rounded-xl text-xs text-slate-300 hover:text-white hover:bg-white/10 gap-1.5"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied Profile Link!' : `Copy ${shareUrl}`}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
