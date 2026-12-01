'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Megaphone,
  Eye,
  MousePointerClick,
  Clock,
  RefreshCw,
  Plus,
  Sparkles,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  TrendingUp,
  Image as ImageIcon,
  Film,
  BarChart3,
  Coins,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { auth, db } from '@/lib/firebase';
import { formatCtrPercent, type AdCampaign } from '@/lib/ads-schema';
import { AdCardSkeleton, EmptyState } from '@/components/ui/skeletons';
import { PromoteDialog, type PromoteTarget } from './promote-dialog';
import type { CurrentUser } from './social-dashboard';

interface PromotablePostItem {
  id: string;
  content: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  createdAtMs: number;
  promotionStatus?: string;
}

function formatRemainingDuration(expiresAt: string | null, status: string): string {
  if (status === 'pending_review' || status === 'pending_approval') {
    return 'Starts on approval';
  }
  if (status === 'rejected' || status === 'rejected_refund_needed') {
    return 'Ended (Refunded)';
  }
  if (status === 'completed') {
    return 'Completed';
  }
  if (!expiresAt) return 'Active';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return 'Completed';
  const totalHours = Math.ceil(diffMs / (60 * 60 * 1000));
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const hrs = totalHours % 24;
    return `${days}d ${hrs}h left`;
  }
  return `${totalHours}h left`;
}

function renderStatusBadge(camp: AdCampaign) {
  if (camp.status === 'active') {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/35 text-[10px] font-bold gap-1">
        <CheckCircle2 className="h-3 w-3" /> Active
      </Badge>
    );
  }
  if (camp.status === 'pending_review' || camp.status === 'pending_approval') {
    return (
      <Badge className="bg-amber-500/15 text-amber-500 border border-amber-500/40 text-[10px] font-bold gap-1">
        <ShieldAlert className="h-3 w-3" /> Pending Approval
      </Badge>
    );
  }
  if (camp.status === 'rejected' || camp.status === 'rejected_refund_needed') {
    return (
      <Badge className="bg-rose-500/15 text-rose-500 border border-rose-500/40 text-[10px] font-bold gap-1">
        <XCircle className="h-3 w-3" /> Rejected / Refunded
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="text-[10px] font-bold">
      Completed
    </Badge>
  );
}

export function MyPromotionsView({ currentUser }: { currentUser: CurrentUser }) {
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending' | 'completed'>('all');

  // Self-Serve Photo/Video Post Picker
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [myMediaPosts, setMyMediaPosts] = useState<PromotablePostItem[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<PromoteTarget | null>(null);
  const [isPromoteOpen, setIsPromoteOpen] = useState(false);

  const fetchMyCampaigns = useCallback(async () => {
    setIsLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/ads?scope=mine', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      setCampaigns(data.campaigns || []);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMyCampaigns();
  }, [fetchMyCampaigns]);

  const loadMyPromotableMediaPosts = useCallback(async () => {
    if (!currentUser?.uid) return;
    setLoadingPosts(true);
    try {
      let docs: any[] = [];
      try {
        const q = query(
          collection(db, 'posts'),
          where('authorId', '==', currentUser.uid),
          orderBy('createdAt', 'desc'),
          limit(30)
        );
        const snap = await getDocs(q);
        docs = snap.docs;
      } catch {
        const fallbackQ = query(
          collection(db, 'posts'),
          where('authorId', '==', currentUser.uid),
          limit(30)
        );
        const snap = await getDocs(fallbackQ);
        docs = snap.docs;
      }

      const items: PromotablePostItem[] = [];
      for (const d of docs) {
        const data = d.data();
        const videoUrl = typeof data.videoUrl === 'string' ? data.videoUrl.trim() : '';
        const imageUrl = typeof data.imageUrl === 'string' ? data.imageUrl.trim() : '';
        const mediaUrl = videoUrl || imageUrl;
        if (!mediaUrl) continue;
        const createdAtMs =
          typeof data.createdAt?.toMillis === 'function'
            ? data.createdAt.toMillis()
            : typeof data.createdAt === 'number'
            ? data.createdAt
            : 0;
        items.push({
          id: d.id,
          content: String(data.content || ''),
          mediaUrl,
          mediaType: videoUrl ? 'video' : 'image',
          createdAtMs,
          promotionStatus: data.promotionStatus,
        });
      }
      items.sort((a, b) => b.createdAtMs - a.createdAtMs);
      setMyMediaPosts(items);
    } finally {
      setLoadingPosts(false);
    }
  }, [currentUser?.uid]);

  const handleOpenLauncher = () => {
    setIsPickerOpen(true);
    loadMyPromotableMediaPosts();
  };

  const handleSelectPostToBoost = (item: PromotablePostItem) => {
    setSelectedTarget({
      targetType: 'post',
      targetPostId: item.id,
      title: (item.content || `${item.mediaType === 'video' ? 'Video' : 'Photo'} by ${currentUser.name}`).slice(0, 100),
      description: item.content.slice(0, 240),
      mediaUrl: item.mediaUrl,
      mediaType: item.mediaType,
      publisherUid: currentUser.uid,
      publisherName: currentUser.name,
      publisherHandle: currentUser.handle,
      publisherAvatar: currentUser.avatarUrl || '',
      userCoins: Number(currentUser.coins || 0),
    });
    setIsPickerOpen(false);
    setIsPromoteOpen(true);
  };

  const totalImpressions = campaigns.reduce((s, c) => s + (c.impressions || 0), 0);
  const totalClicks = campaigns.reduce((s, c) => s + (c.uniqueClicks || 0), 0);
  const activeCount = campaigns.filter((c) => c.status === 'active').length;
  const totalCoinsSpent = campaigns.reduce(
    (s, c) => s + (c.status === 'rejected' ? 0 : Number(c.coinsSpent || 0)),
    0
  );
  const overallCtr = formatCtrPercent(totalImpressions, totalClicks);

  const filteredCampaigns = campaigns.filter((c) => {
    if (statusFilter === 'active') return c.status === 'active';
    if (statusFilter === 'pending') {
      return c.status === 'pending_review' || c.status === 'pending_approval';
    }
    if (statusFilter === 'completed') {
      return c.status === 'completed' || c.status === 'rejected' || c.status === 'rejected_refund_needed';
    }
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header & Quick Launch CTA */}
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-card to-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" /> Business &amp; Creator Ad Portal
          </p>
          <h1 className="text-xl font-black tracking-tight">Photo &amp; Video Promotions</h1>
          <p className="text-xs text-muted-foreground">
            Boost your photo and video posts to real, interested Lonkind users for genuine Views,
            Likes, and Link Clicks — never paid followers.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchMyCampaigns}
            disabled={isLoading}
            className="rounded-xl h-9"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleOpenLauncher}
            className="rounded-xl h-9 font-bold gap-1.5 bg-amber-500 hover:bg-amber-600 text-black"
          >
            <Plus className="h-4 w-4" />
            Boost Photo / Video
          </Button>
        </div>
      </div>

      {/* Advertiser Analytics KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="rounded-2xl border-border/70">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Megaphone className="h-3.5 w-3.5 text-emerald-500" /> Active Ads
            </p>
            <p className="text-xl font-black mt-0.5">{activeCount}</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Eye className="h-3.5 w-3.5 text-sky-500" /> Valid Views
            </p>
            <p className="text-xl font-black mt-0.5">{totalImpressions.toLocaleString()}</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <MousePointerClick className="h-3.5 w-3.5 text-amber-500" /> Clicks • CTR
            </p>
            <p className="text-xl font-black mt-0.5">
              {totalClicks.toLocaleString()}{' '}
              <span className="text-xs font-bold text-emerald-500">({overallCtr})</span>
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Coins className="h-3.5 w-3.5 text-purple-500" /> Coins Invested
            </p>
            <p className="text-xl font-black mt-0.5">{totalCoinsSpent.toLocaleString()}</p>
          </CardContent>
        </Card>
      </div>

      {/* Status Filter Tabs */}
      {campaigns.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'active', 'pending', 'completed'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                statusFilter === tab
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border/70 hover:text-foreground'
              }`}
            >
              {tab === 'all'
                ? `All (${campaigns.length})`
                : tab === 'active'
                ? `Active (${activeCount})`
                : tab === 'pending'
                ? 'Pending Review'
                : 'Completed / Ended'}
            </button>
          ))}
        </div>
      )}

      {/* Campaigns List */}
      {isLoading ? (
        <div className="space-y-4">
          <AdCardSkeleton />
          <AdCardSkeleton />
        </div>
      ) : filteredCampaigns.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6 text-amber-500" />}
          title={campaigns.length === 0 ? 'No Photo or Video Promotions Yet' : 'No Matching Campaigns'}
          description="Select any of your photo or video posts to boost reach for genuine views, likes, and clicks across the Lonkind Feed."
          action={
            <Button
              type="button"
              onClick={handleOpenLauncher}
              className="rounded-xl font-bold gap-1.5 bg-amber-500 hover:bg-amber-600 text-black"
            >
              <Megaphone className="h-4 w-4" />
              Boost Your First Photo / Video
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredCampaigns.map((camp) => {
            const pct =
              camp.targetImpressions > 0
                ? Math.min(100, Math.round((camp.impressions / camp.targetImpressions) * 100))
                : 0;
            return (
              <Card key={camp.id} className="rounded-2xl border-border/70">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    {camp.mediaUrl && (
                      <div className="h-14 w-14 rounded-xl overflow-hidden bg-muted border border-border/60 shrink-0 relative">
                        {camp.mediaType === 'video' ? (
                          <video
                            src={camp.mediaUrl}
                            muted
                            playsInline
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={camp.mediaUrl}
                            alt={camp.title}
                            className="h-full w-full object-cover"
                          />
                        )}
                        <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 py-0.5 text-[9px] font-bold text-white uppercase">
                          {camp.mediaType === 'video' ? 'Video' : 'Photo'}
                        </span>
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-bold text-sm text-foreground truncate">{camp.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {camp.budgetTier} •{' '}
                            {camp.paymentMethod === 'flutterwave'
                              ? `${camp.currencyPaid || 'USD'} ${Number(camp.amountPaid || 0).toLocaleString()} via Flutterwave`
                              : `${camp.coinsSpent.toLocaleString()} Coins`}
                          </p>
                        </div>
                        {renderStatusBadge(camp)}
                      </div>
                    </div>
                  </div>

                  {/* Delivery Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted-foreground flex items-center gap-1">
                        <TrendingUp className="h-3 w-3 text-emerald-500" /> Delivery Progress
                      </span>
                      <span className="font-bold text-foreground">{pct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {camp.rejectionReason && (
                    <p className="text-[11px] text-rose-500 bg-rose-500/10 rounded-lg px-2.5 py-1.5">
                      Reason: <strong>{camp.rejectionReason}</strong> — Your refund has been processed.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-border/50 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5 text-sky-500" />
                      <strong className="text-foreground">{camp.impressions.toLocaleString()}</strong> /{' '}
                      {camp.targetImpressions.toLocaleString()} views
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MousePointerClick className="h-3.5 w-3.5 text-amber-500" />
                      <strong className="text-foreground">{camp.uniqueClicks.toLocaleString()}</strong> clicks (
                      {formatCtrPercent(camp.impressions, camp.uniqueClicks)})
                    </span>
                    <span className="inline-flex items-center gap-1 ml-auto">
                      <Clock className="h-3.5 w-3.5" />
                      {formatRemainingDuration(camp.expiresAt, camp.status)}
                    </span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Photo & Video Post Selector Dialog */}
      <Dialog open={isPickerOpen} onOpenChange={setIsPickerOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-extrabold">
              <Megaphone className="h-5 w-5 text-amber-500" />
              Choose a Photo or Video Post to Boost
            </DialogTitle>
            <DialogDescription className="text-xs">
              Lonkind Ads &amp; Promotions are exclusively for photo and video posts. Select one of
              your posts below to launch your campaign.
            </DialogDescription>
          </DialogHeader>

          {loadingPosts ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Loading your photo &amp; video posts...
            </div>
          ) : myMediaPosts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-6 text-center space-y-2">
              <div className="flex items-center justify-center gap-2 text-muted-foreground">
                <ImageIcon className="h-5 w-5" />
                <Film className="h-5 w-5" />
              </div>
              <p className="text-sm font-bold">No Photo or Video Posts Found</p>
              <p className="text-xs text-muted-foreground">
                Publish a photo or video post to your feed first, then tap{' '}
                <strong>Boost Photo / Video</strong> to promote it.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 pt-1">
              {myMediaPosts.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => handleSelectPostToBoost(post)}
                  className="w-full rounded-xl border border-border/70 hover:border-amber-500/60 hover:bg-amber-500/5 p-3 text-left transition-all flex items-center gap-3"
                >
                  <div className="h-14 w-14 rounded-lg overflow-hidden bg-muted shrink-0 relative border border-border/60">
                    {post.mediaType === 'video' ? (
                      <video
                        src={post.mediaUrl}
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={post.mediaUrl}
                        alt={post.content || 'Post media'}
                        className="h-full w-full object-cover"
                      />
                    )}
                    <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 text-[9px] font-bold text-white uppercase">
                      {post.mediaType === 'video' ? 'Video' : 'Photo'}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-foreground line-clamp-2">
                      {post.content || `${post.mediaType === 'video' ? 'Video' : 'Photo'} Post`}
                    </p>
                    <p className="text-[11px] text-amber-500 font-semibold mt-0.5">
                      Tap to boost this {post.mediaType} →
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <PromoteDialog
        open={isPromoteOpen}
        onOpenChange={setIsPromoteOpen}
        target={selectedTarget}
        onPromoted={() => {
          fetchMyCampaigns();
        }}
      />
    </div>
  );
}
