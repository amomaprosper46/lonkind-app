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
  Wallet,
  CreditCard,
  PlusCircle,
  Loader2,
  Globe,
  History,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { auth, db, getAppCheckHeaders } from '@/lib/firebase';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import {
  AD_CREDIT_TOPUP_PACKS_USD,
  AD_CURRENCY_RATES_FROM_USD,
  convertUsdToAdCurrency,
  formatAdCurrency,
  formatCtrPercent,
  MAX_AD_CREDIT_TOPUP_USD,
  MIN_AD_CREDIT_TOPUP_USD,
  type AdCampaign,
} from '@/lib/ads-schema';
import { AdCardSkeleton, EmptyState } from '@/components/ui/skeletons';
import { PromoteDialog, type PromoteTarget } from './promote-dialog';
import type { CurrentUser } from './social-dashboard';
import { cn } from '@/lib/utils';

interface PromotablePostItem {
  id: string;
  content: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  createdAtMs: number;
  promotionStatus?: string;
}

interface AdCreditLedgerItem {
  id: string;
  type: string;
  amountUsd: number;
  balanceAfterUsd: number;
  currencyPaid: string;
  amountPaid: number;
  description: string;
  reference: string;
  createdAt: string | null;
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

  // Ads Credit Wallet State
  const [currency, setCurrency] = useState<string>('USD');
  const [adCreditUsd, setAdCreditUsd] = useState<number>(
    Number((currentUser as any)?.adCreditUsd || 0)
  );
  const [creditHistory, setCreditHistory] = useState<AdCreditLedgerItem[]>([]);
  const [showCreditHistory, setShowCreditHistory] = useState(false);
  const [isTopUpOpen, setIsTopUpOpen] = useState(false);
  const [topUpUsd, setTopUpUsd] = useState<string>('15');
  const [isStartingTopUp, setIsStartingTopUp] = useState(false);

  // Self-Serve Photo/Video Post Picker
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [myMediaPosts, setMyMediaPosts] = useState<PromotablePostItem[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<PromoteTarget | null>(null);
  const [isPromoteOpen, setIsPromoteOpen] = useState(false);

  const fetchMyCampaignsAndCredits = useCallback(async () => {
    setIsLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const [adsRes, credRes] = await Promise.all([
        fetch('/api/ads?scope=mine', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
        fetch('/api/ads/credits', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
      ]);
      if (adsRes.ok) {
        const data = await adsRes.json();
        setCampaigns(data.campaigns || []);
      }
      if (credRes.ok) {
        const cData = await credRes.json();
        setAdCreditUsd(Number(cData.adCreditUsd || 0));
        setCreditHistory(cData.history || []);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMyCampaignsAndCredits();
  }, [fetchMyCampaignsAndCredits]);

  // Show return toast after Flutterwave Ads Credit top-up redirect
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const state = params.get('adCreditTopup');
    const addedUsd = params.get('addedUsd');
    if (state === 'success') {
      toast({
        title: 'Ads Credit Added!',
        description: addedUsd
          ? `$${Number(addedUsd).toFixed(2)} USD has been added to your Ads Credit balance.`
          : 'Your Ads Credit balance has been updated.',
      });
      fetchMyCampaignsAndCredits();
    } else if (state === 'cancelled') {
      toast({ title: 'Top-Up Cancelled', description: 'No payment was charged.' });
    } else if (state === 'failed' || state === 'mismatch' || state === 'error') {
      toast({
        variant: 'destructive',
        title: 'Top-Up Verification Issue',
        description: 'Could not confirm your top-up automatically. Contact support@lonkind.com if debited.',
      });
    }
  }, [fetchMyCampaignsAndCredits]);

  const handleStartTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedUsd = Number(topUpUsd);
    if (!Number.isFinite(parsedUsd) || parsedUsd < MIN_AD_CREDIT_TOPUP_USD || parsedUsd > MAX_AD_CREDIT_TOPUP_USD) {
      toast({
        variant: 'destructive',
        title: 'Invalid Amount',
        description: `Enter between $${MIN_AD_CREDIT_TOPUP_USD} and $${MAX_AD_CREDIT_TOPUP_USD.toLocaleString()} USD equivalent.`,
      });
      return;
    }

    setIsStartingTopUp(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in again.');
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/ads/credits/topup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          amountUsd: parsedUsd,
          currency,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.paymentLink) {
        throw new Error(data?.error || 'Could not start Ads Credit top-up.');
      }

      toast({
        title: 'Opening Flutterwave Checkout...',
        description: `Adding ${formatAdCurrency(convertUsdToAdCurrency(parsedUsd, currency), currency)} to your Ads Credit.`,
      });
      window.location.href = data.paymentLink;
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Top-Up Failed',
        description: safeErrorMessage(err),
      });
    } finally {
      setIsStartingTopUp(false);
    }
  };

  const loadMyPromotableMediaPosts = useCallback(async () => {
    if (!currentUser?.uid) return;
    setLoadingPosts(true);
    try {
      let docs: any[] = [];
      try {
        const q = query(
          collection(db, 'posts'),
          where('author.uid', '==', currentUser.uid),
          orderBy('timestamp', 'desc'),
          limit(30)
        );
        const snap = await getDocs(q);
        docs = snap.docs;
      } catch {
        const fallbackQ = query(
          collection(db, 'posts'),
          where('author.uid', '==', currentUser.uid),
          limit(30)
        );
        const snap = await getDocs(fallbackQ);
        docs = [...snap.docs].sort((a, b) => {
          const tA = a.data()?.timestamp?.toMillis?.() || 0;
          const tB = b.data()?.timestamp?.toMillis?.() || 0;
          return tB - tA;
        });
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
      userAdCreditUsd: adCreditUsd,
    });
    setIsPickerOpen(false);
    setIsPromoteOpen(true);
  };

  const totalImpressions = campaigns.reduce((s, c) => s + (c.impressions || 0), 0);
  const totalClicks = campaigns.reduce((s, c) => s + (c.uniqueClicks || 0), 0);
  const activeCount = campaigns.filter((c) => c.status === 'active').length;
  const totalSpendUsd = campaigns.reduce((s, c) => {
    if (c.status === 'rejected' || c.status === 'rejected_refund_needed') return s;
    if (c.currencyPaid === 'USD' || c.paymentMethod === 'ad_credit') {
      return s + Number(c.amountPaid || 0);
    }
    return s;
  }, 0);
  const overallCtr = formatCtrPercent(totalImpressions, totalClicks);
  const displayAdCredit = formatAdCurrency(convertUsdToAdCurrency(adCreditUsd, currency), currency);
  const displayTotalSpend = formatAdCurrency(convertUsdToAdCurrency(totalSpendUsd, currency), currency);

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
            Boost photo &amp; video posts with your <strong>Ads Credit</strong> or direct Card/Bank
            checkout (Virtual Coins are strictly for creator gifting).
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchMyCampaignsAndCredits}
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

      {/* Ads Credit Wallet Balance Card (Check Balance & Top Up Anytime) */}
      <Card className="rounded-2xl border-indigo-500/35 bg-gradient-to-br from-indigo-500/10 via-card to-emerald-500/5">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                  <Wallet className="h-3.5 w-3.5" /> Ads Credit Balance
                </span>
                <div className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/80 px-2 py-0.5">
                  <Globe className="h-3 w-3 text-muted-foreground" />
                  <Select value={currency} onValueChange={setCurrency}>
                    <SelectTrigger className="h-5 border-0 bg-transparent px-0.5 text-[11px] font-bold focus:ring-0 w-[64px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(AD_CURRENCY_RATES_FROM_USD).map(([code, meta]) => (
                        <SelectItem key={code} value={code} className="text-xs">
                          {code} ({meta.symbol.trim()})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <p className="text-3xl font-black tracking-tight text-foreground tabular-nums">
                {displayAdCredit}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Available for photo &amp; video promotions • Rejected campaigns auto-refund to Ads Credit
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowCreditHistory((v) => !v)}
                className="rounded-xl h-9 text-xs font-bold gap-1.5"
              >
                <History className="h-3.5 w-3.5" />
                {showCreditHistory ? 'Hide History' : `Credit History (${creditHistory.length})`}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setIsTopUpOpen(true)}
                className="rounded-xl h-9 font-bold gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                <PlusCircle className="h-4 w-4" />
                Top Up Ads Credit
              </Button>
            </div>
          </div>

          {showCreditHistory && (
            <div className="pt-3 border-t border-border/60 space-y-2">
              {creditHistory.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-3">
                  No Ads Credit activity yet. Top up anytime to launch photo &amp; video ads in 1 click.
                </p>
              ) : (
                creditHistory.slice(0, 10).map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-border/60 bg-background/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">{entry.description}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : 'Recent'} • Ref:{' '}
                        {entry.reference}
                      </p>
                    </div>
                    <span
                      className={`font-extrabold tabular-nums shrink-0 ${
                        entry.amountUsd >= 0 ? 'text-emerald-500' : 'text-foreground'
                      }`}
                    >
                      {entry.amountUsd >= 0 ? '+' : ''}
                      {formatAdCurrency(convertUsdToAdCurrency(entry.amountUsd, currency), currency)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </CardContent>
      </Card>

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
              <CreditCard className="h-3.5 w-3.5 text-indigo-400" /> Ad Spend
            </p>
            <p className="text-xl font-black mt-0.5 tabular-nums">{displayTotalSpend}</p>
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
          description="Top up your Ads Credit or pay directly to boost any of your photo or video posts across the Lonkind Feed."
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
                            {camp.paymentMethod === 'ad_credit'
                              ? `$${Number(camp.amountPaid || 0).toFixed(2)} USD via Ads Credit`
                              : camp.paymentMethod === 'flutterwave'
                              ? `${camp.currencyPaid || 'USD'} ${Number(camp.amountPaid || 0).toLocaleString()} via Flutterwave`
                              : 'Sponsored Campaign'}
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

      {/* Top Up Ads Credit Dialog */}
      <Dialog open={isTopUpOpen} onOpenChange={setIsTopUpOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-extrabold">
              <Wallet className="h-5 w-5 text-indigo-400" />
              Top Up Ads Credit
            </DialogTitle>
            <DialogDescription className="text-xs">
              Add funds to your Lonkind Ads Credit balance via Card, Bank Transfer, USSD, or Mobile
              Money. Use your credit anytime to boost photo &amp; video posts.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleStartTopUp} className="space-y-4 pt-1">
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2">
              <span className="text-xs font-semibold text-muted-foreground">Payment Currency</span>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger className="h-8 w-28 text-xs font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(AD_CURRENCY_RATES_FROM_USD).map(([code, meta]) => (
                    <SelectItem key={code} value={code} className="text-xs">
                      {code} ({meta.symbol.trim()})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Quick Packs</Label>
              <div className="grid grid-cols-3 gap-2">
                {AD_CREDIT_TOPUP_PACKS_USD.map((amtUsd) => {
                  const active = Number(topUpUsd) === amtUsd;
                  return (
                    <button
                      key={amtUsd}
                      type="button"
                      onClick={() => setTopUpUsd(String(amtUsd))}
                      className={cn(
                        'rounded-xl border py-2.5 px-2 text-center transition-all',
                        active
                          ? 'border-indigo-500 bg-indigo-500/15 ring-1 ring-indigo-500'
                          : 'border-border/70 hover:bg-muted/40'
                      )}
                    >
                      <p className="text-xs font-black text-foreground">
                        {formatAdCurrency(convertUsdToAdCurrency(amtUsd, currency), currency)}
                      </p>
                      {currency !== 'USD' && (
                        <p className="text-[10px] text-muted-foreground">${amtUsd} USD</p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold">
                Custom Amount (USD Equivalent — min ${MIN_AD_CREDIT_TOPUP_USD})
              </Label>
              <Input
                type="number"
                min={MIN_AD_CREDIT_TOPUP_USD}
                max={MAX_AD_CREDIT_TOPUP_USD}
                step="1"
                value={topUpUsd}
                onChange={(e) => setTopUpUsd(e.target.value)}
                className="h-10 font-bold"
              />
              {Number(topUpUsd) >= MIN_AD_CREDIT_TOPUP_USD && (
                <p className="text-[11px] text-muted-foreground">
                  Total due:{' '}
                  <strong className="text-foreground">
                    {formatAdCurrency(convertUsdToAdCurrency(Number(topUpUsd), currency), currency)}{' '}
                    ({currency})
                  </strong>
                </p>
              )}
            </div>

            <Button
              type="submit"
              disabled={isStartingTopUp}
              className="w-full h-11 rounded-xl font-bold gap-2 bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {isStartingTopUp ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CreditCard className="h-4 w-4" />
              )}
              {isStartingTopUp
                ? 'Connecting to Flutterwave...'
                : `Pay ${formatAdCurrency(
                    convertUsdToAdCurrency(Math.max(0, Number(topUpUsd) || 0), currency),
                    currency
                  )} via Flutterwave`}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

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
        onRequestTopUp={() => setIsTopUpOpen(true)}
        onPromoted={(_id, remainingUsd) => {
          setAdCreditUsd(remainingUsd);
          fetchMyCampaignsAndCredits();
        }}
      />
    </div>
  );
}
