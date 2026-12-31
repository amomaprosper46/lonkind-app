'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import {
  CreditCard,
  Megaphone,
  Loader2,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Wallet,
  PlusCircle,
  Eye,
  Clock,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { auth, getAppCheckHeaders } from '@/lib/firebase';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import {
  AD_CURRENCY_RATES_FROM_USD,
  AD_INTEREST_CATEGORIES,
  AD_TARGET_REGIONS,
  AD_VIEWS_PER_USD,
  calculateCustomAdPlan,
  convertUsdToAdCurrency,
  formatAdCurrency,
  type AdTargetRegion,
  MAX_CUSTOM_AD_BUDGET_USD,
  MIN_CUSTOM_AD_BUDGET_USD,
  type AdCampaign,
  type AdInterestCategory,
} from '@/lib/ads-schema';
import { SponsoredAdCard } from './sponsored-ad-card';
import { cn } from '@/lib/utils';

export interface PromoteTarget {
  targetType: 'post';
  targetPostId?: string;
  title: string;
  description: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  publisherUid: string;
  publisherName: string;
  publisherHandle: string;
  publisherAvatar: string;
  userAdCreditUsd?: number;
}

interface PromoteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: PromoteTarget | null;
  onPromoted?: (campaignId: string, remainingAdCreditUsd: number) => void;
  onRequestTopUp?: () => void;
}

export function PromoteDialog({
  open,
  onOpenChange,
  target,
  onPromoted,
  onRequestTopUp,
}: PromoteDialogProps) {
  const [paymentMethod, setPaymentMethod] = useState<'ad_credit' | 'flutterwave'>('ad_credit');
  const [currency, setCurrency] = useState<string>('USD');
  const [liveAdCreditUsd, setLiveAdCreditUsd] = useState<number>(target?.userAdCreditUsd || 0);
  const [selectedBudgetUsd, setSelectedBudgetUsd] = useState<number>(MIN_CUSTOM_AD_BUDGET_USD);
  const [headline, setHeadline] = useState(target?.title || '');
  const [ctaLabel, setCtaLabel] = useState(
    target?.mediaType === 'video' ? 'Watch Now' : 'View Post'
  );
  const [interestCategories, setInterestCategories] = useState<AdInterestCategory[]>([]);
  const [targetRegion, setTargetRegion] = useState<AdTargetRegion>('global');
  const [arconVettingNumber, setArconVettingNumber] = useState('');
  const [arconComplianceConfirmed, setArconComplianceConfirmed] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [insufficientError, setInsufficientError] = useState<{
    requiredUsd: number;
    currentUsd: number;
  } | null>(null);

  const toggleInterest = (category: AdInterestCategory) => {
    setInterestCategories((prev) => {
      if (prev.includes(category)) return prev.filter((c) => c !== category);
      if (prev.length >= 3) return prev;
      return [...prev, category];
    });
  };

  useEffect(() => {
    if (open && target) {
      setHeadline(
        target.title ||
          (target.mediaType === 'video' ? 'Watch my video on Lonkind' : 'Check out my photo post')
      );
      setCtaLabel(target.mediaType === 'video' ? 'Watch Now' : 'View Post');
      setInterestCategories([]);
      setTargetRegion(currency === 'NGN' ? 'nigeria' : 'global');
      setArconVettingNumber('');
      setArconComplianceConfirmed(false);
      setInsufficientError(null);

      const initCredit = Number(Number(target.userAdCreditUsd || 0).toFixed(2));
      setLiveAdCreditUsd(initCredit);
      setSelectedBudgetUsd(
        initCredit >= MIN_CUSTOM_AD_BUDGET_USD
          ? Math.max(MIN_CUSTOM_AD_BUDGET_USD, Math.min(initCredit, Math.round(initCredit * 50) / 100))
          : MIN_CUSTOM_AD_BUDGET_USD
      );

      // Refresh live Ads Credit balance from server
      auth.currentUser
        ?.getIdToken()
        .then((token) =>
          fetch('/api/ads/credits', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          })
        )
        .then((res) => (res && res.ok ? res.json() : null))
        .then((data) => {
          if (data && typeof data.adCreditUsd === 'number') {
            const freshCredit = Number(data.adCreditUsd.toFixed(2));
            setLiveAdCreditUsd(freshCredit);
            setSelectedBudgetUsd((prev) => {
              if (freshCredit < MIN_CUSTOM_AD_BUDGET_USD) return MIN_CUSTOM_AD_BUDGET_USD;
              return Math.min(freshCredit, Math.max(MIN_CUSTOM_AD_BUDGET_USD, prev));
            });
          }
        })
        .catch(() => {});
    }
  }, [open, target]);

  if (!target) return null;

  const currentCreditUsd = Number(Number(liveAdCreditUsd || 0).toFixed(2));
  const sliderMaxUsd =
    paymentMethod === 'ad_credit'
      ? Math.max(MIN_CUSTOM_AD_BUDGET_USD, currentCreditUsd)
      : 500;
  const sliderStep = sliderMaxUsd <= 10 ? 0.25 : sliderMaxUsd <= 50 ? 0.5 : 1;

  const effectiveBudgetUsd =
    paymentMethod === 'ad_credit'
      ? currentCreditUsd >= MIN_CUSTOM_AD_BUDGET_USD
        ? Math.min(currentCreditUsd, Math.max(MIN_CUSTOM_AD_BUDGET_USD, selectedBudgetUsd))
        : MIN_CUSTOM_AD_BUDGET_USD
      : Math.min(MAX_CUSTOM_AD_BUDGET_USD, Math.max(MIN_CUSTOM_AD_BUDGET_USD, selectedBudgetUsd));

  const customPlan = calculateCustomAdPlan(effectiveBudgetUsd);
  const lacksCredit =
    paymentMethod === 'ad_credit' && currentCreditUsd + 0.001 < customPlan.budgetUsd;
  const remainingAfterUsd = Math.max(
    0,
    Number((currentCreditUsd - customPlan.budgetUsd).toFixed(2))
  );

  const selectedFiatPrice = convertUsdToAdCurrency(customPlan.budgetUsd, currency);
  const formattedSelectedPrice = formatAdCurrency(selectedFiatPrice, currency);
  const displayCreditInCurr = formatAdCurrency(
    convertUsdToAdCurrency(currentCreditUsd, currency),
    currency
  );
  const displayRemainingInCurr = formatAdCurrency(
    convertUsdToAdCurrency(remainingAfterUsd, currency),
    currency
  );

  const previewCampaign: AdCampaign = {
    id: 'preview',
    kind: 'user_promote',
    status: 'active',
    targetAudience: '18+',
    interestCategories,
    publisherUid: target.publisherUid,
    publisherName: target.publisherName,
    publisherHandle: target.publisherHandle,
    publisherAvatar: target.publisherAvatar,
    isOfficialBrand: false,
    title: headline.trim() || target.title || 'Sponsored Promotion',
    description: target.description || '',
    mediaUrl: target.mediaUrl || '',
    thumbnailUrl: target.mediaUrl || '',
    mediaType: target.mediaType || 'image',
    ctaLabel,
    destinationUrl: target.targetPostId ? `/?post=${encodeURIComponent(target.targetPostId)}` : '/',
    targetType: 'post',
    targetPostId: target.targetPostId || null,
    targetHostUid: null,
    placement: 'feed',
    packageId: customPlan.packageId,
    budgetTier: customPlan.budgetTier,
    coinsSpent: 0,
    amountPaid: customPlan.budgetUsd,
    currencyPaid: 'USD',
    paymentMethod,
    targetImpressions: customPlan.targetImpressions,
    durationHours: customPlan.durationHours,
    impressions: 0,
    uniqueClicks: 0,
    createdAt: new Date().toISOString(),
    expiresAt: null,
  };

  const handleDirectBudgetInput = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const cap =
      paymentMethod === 'ad_credit'
        ? Math.max(MIN_CUSTOM_AD_BUDGET_USD, currentCreditUsd)
        : MAX_CUSTOM_AD_BUDGET_USD;
    setSelectedBudgetUsd(Math.min(cap, Math.max(MIN_CUSTOM_AD_BUDGET_USD, Number(parsed.toFixed(2)))));
    setInsufficientError(null);
  };

  const handleLaunch = async () => {
    if (paymentMethod === 'ad_credit' && lacksCredit) {
      setInsufficientError({
        requiredUsd: customPlan.budgetUsd,
        currentUsd: currentCreditUsd,
      });
      return;
    }

    setIsLaunching(true);
    setInsufficientError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast({
          variant: 'destructive',
          title: 'Sign In Required',
          description: 'Please sign in again to launch your promotion.',
        });
        return;
      }

      const appCheckHeaders = await getAppCheckHeaders();

      if (paymentMethod === 'flutterwave') {
        const safeCurrency = currency && /^[A-Z]{3}$/.test(currency) ? currency : 'USD';
        const res = await fetch('/api/ads/flutterwave/initialize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...appCheckHeaders,
          },
          body: JSON.stringify({
            budgetUsd: customPlan.budgetUsd,
            currency: safeCurrency,
            customerEmail: auth.currentUser?.email || '',
            customerName: target.publisherName || auth.currentUser?.displayName || 'Lonkind Advertiser',
            targetType: 'post',
            targetPostId: target.targetPostId,
            title: headline.trim() || target.title,
            description: target.description,
            mediaUrl: target.mediaUrl || '',
            mediaType: target.mediaType || 'image',
            ctaLabel,
            interestCategories,
            targetRegion,
            arconVettingNumber: arconVettingNumber.trim() || null,
            arconComplianceConfirmed: targetRegion === 'nigeria' ? arconComplianceConfirmed : true,
          }),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.paymentLink) {
          throw new Error(data?.error || 'Could not initialize Flutterwave ad payment.');
        }

        toast({
          title: 'Redirecting to Flutterwave...',
          description: 'Complete your payment — Lonkind will automatically review and launch your ad.',
        });
        window.location.href = data.paymentLink;
        return;
      }

      const res = await fetch('/api/ads/promote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          budgetUsd: customPlan.budgetUsd,
          paymentMethod: 'ad_credit',
          targetType: 'post',
          targetPostId: target.targetPostId,
          title: headline.trim() || target.title,
          description: target.description,
          mediaUrl: target.mediaUrl || '',
          mediaType: target.mediaType || 'image',
          ctaLabel,
          interestCategories,
          targetRegion,
          arconVettingNumber: arconVettingNumber.trim() || null,
          arconComplianceConfirmed: targetRegion === 'nigeria' ? arconComplianceConfirmed : true,
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.status === 402 || data?.code === 'INSUFFICIENT_AD_CREDIT') {
        setInsufficientError({
          requiredUsd: data?.requiredUsd ?? customPlan.budgetUsd,
          currentUsd: data?.currentUsd ?? currentCreditUsd,
        });
        return;
      }

      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not launch promotion.');
      }

      if (data.status === 'active') {
        toast({
          title: 'Promotion Approved & Live!',
          description: `Your ad (${customPlan.targetImpressions.toLocaleString()} est. views • ${customPlan.durationLabel}) passed automated safety review and is live now.`,
        });
      } else if (data.status === 'rejected') {
        toast({
          variant: 'destructive',
          title: 'Promotion Not Approved — Ads Credit Refunded',
          description:
            data.reviewSummary ||
            `Your $${customPlan.budgetUsd.toFixed(2)} USD Ads Credit has been refunded automatically.`,
        });
      } else {
        toast({
          title: 'Promotion Submitted for Review',
          description: `Your $${customPlan.budgetUsd.toFixed(2)} campaign (${customPlan.targetImpressions.toLocaleString()} est. views) was routed to our safety team (auto-refunded to Ads Credit if rejected).`,
        });
      }

      setLiveAdCreditUsd(Number(data.remainingAdCreditUsd ?? 0));
      onPromoted?.(data.campaignId, Number(data.remainingAdCreditUsd ?? 0));
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Promotion Not Launched',
        description: safeErrorMessage(err),
      });
    } finally {
      setIsLaunching(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-extrabold">
            <Megaphone className="h-5 w-5 text-amber-500" />
            Promote {target.mediaType === 'video' ? 'Video' : 'Photo'} Post
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Drag the budget slider to choose how much of your{' '}
            <strong className="text-foreground">Ads Credit</strong> to spend. Views ({AD_VIEWS_PER_USD.toLocaleString()}/\$1)
            and duration update live as you slide — zero forced packages.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {/* Payment Method Selector (Ads Credit vs Direct Flutterwave — ZERO Coins) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Payment Method
              </Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger className="h-7 w-24 text-[11px] font-bold rounded-lg">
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
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('ad_credit');
                  setInsufficientError(null);
                  if (currentCreditUsd >= MIN_CUSTOM_AD_BUDGET_USD) {
                    setSelectedBudgetUsd((prev) =>
                      Math.min(currentCreditUsd, Math.max(MIN_CUSTOM_AD_BUDGET_USD, prev))
                    );
                  }
                }}
                className={cn(
                  'rounded-xl border p-2.5 text-left transition-all flex items-center gap-2',
                  paymentMethod === 'ad_credit'
                    ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500'
                    : 'border-border/70 hover:bg-muted/40'
                )}
              >
                <Wallet className="h-4 w-4 text-indigo-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-foreground">Ads Credit</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    Balance: {displayCreditInCurr}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('flutterwave');
                  setInsufficientError(null);
                }}
                className={cn(
                  'rounded-xl border p-2.5 text-left transition-all flex items-center gap-2',
                  paymentMethod === 'flutterwave'
                    ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                    : 'border-border/70 hover:bg-muted/40'
                )}
              >
                <CreditCard className="h-4 w-4 text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-foreground">Card / Bank Direct</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    Flutterwave Multi-Currency
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Draggable Custom Budget Slider (Calculated Live From Balance) */}
          <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-400" />
                1. Slide to Set Your Ad Budget
              </Label>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground">USD $</span>
                <Input
                  type="number"
                  min={MIN_CUSTOM_AD_BUDGET_USD}
                  max={
                    paymentMethod === 'ad_credit'
                      ? Math.max(MIN_CUSTOM_AD_BUDGET_USD, currentCreditUsd)
                      : MAX_CUSTOM_AD_BUDGET_USD
                  }
                  step="0.50"
                  disabled={paymentMethod === 'ad_credit' && currentCreditUsd < MIN_CUSTOM_AD_BUDGET_USD}
                  value={customPlan.budgetUsd}
                  onChange={(e) => handleDirectBudgetInput(e.target.value)}
                  className="h-7 w-20 text-xs font-bold text-right px-2"
                />
              </div>
            </div>

            {/* Live Estimated Reach + Duration + Spend Readout */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-background/80 border border-border/60 p-2.5 text-center">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">Spend</p>
                <p className="text-sm font-black text-emerald-500 mt-0.5 truncate">
                  {formattedSelectedPrice}
                </p>
              </div>
              <div className="rounded-xl bg-background/80 border border-border/60 p-2.5 text-center">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground flex items-center justify-center gap-1">
                  <Eye className="h-3 w-3 text-indigo-400" /> Est. Views
                </p>
                <p className="text-sm font-black text-foreground mt-0.5">
                  {customPlan.targetImpressions.toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl bg-background/80 border border-border/60 p-2.5 text-center">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground flex items-center justify-center gap-1">
                  <Clock className="h-3 w-3 text-amber-500" /> Duration
                </p>
                <p className="text-sm font-black text-foreground mt-0.5">
                  {customPlan.durationLabel}
                </p>
              </div>
            </div>

            {/* Straight Draggable Slider Track */}
            <div className="pt-1 pb-0.5 space-y-2">
              <Slider
                value={[Math.min(sliderMaxUsd, customPlan.budgetUsd)]}
                min={MIN_CUSTOM_AD_BUDGET_USD}
                max={sliderMaxUsd}
                step={sliderStep}
                disabled={paymentMethod === 'ad_credit' && currentCreditUsd < MIN_CUSTOM_AD_BUDGET_USD}
                onValueChange={(vals) => {
                  const nextVal = vals[0];
                  if (typeof nextVal === 'number') {
                    setSelectedBudgetUsd(Number(nextVal.toFixed(2)));
                    setInsufficientError(null);
                  }
                }}
                aria-label="Select Ads Credit budget"
                className="cursor-pointer"
              />
              <div className="flex items-center justify-between text-[11px] text-muted-foreground font-medium">
                <span>
                  Min: {formatAdCurrency(convertUsdToAdCurrency(MIN_CUSTOM_AD_BUDGET_USD, currency), currency)}{' '}
                  ({AD_VIEWS_PER_USD} views)
                </span>
                <span>
                  {paymentMethod === 'ad_credit'
                    ? `Max Balance: ${displayCreditInCurr}`
                    : `Slider Max: ${formatAdCurrency(convertUsdToAdCurrency(sliderMaxUsd, currency), currency)}`}
                </span>
              </div>
            </div>

            {paymentMethod === 'ad_credit' && !lacksCredit && (
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border/50 text-muted-foreground">
                <span>Remaining Ads Credit after launch:</span>
                <span className="font-bold text-foreground">{displayRemainingInCurr}</span>
              </div>
            )}
          </div>

          {/* Headline & CTA */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2 space-y-1">
              <Label className="text-xs font-semibold">Promotion Headline</Label>
              <Input
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                maxLength={120}
                placeholder="Catchy headline for your sponsored card"
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Button Text</Label>
              <Input
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                maxLength={30}
                placeholder="Watch Now / View Post"
                className="h-9 text-xs"
              />
            </div>
          </div>

          {/* Optional Interest / Category Tags */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                2. Audience Interests (Optional — up to 3)
              </Label>
              <span className="text-[10px] text-muted-foreground">
                Matches users who enjoy these topics
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {AD_INTEREST_CATEGORIES.map((category) => {
                const selected = interestCategories.includes(category);
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => toggleInterest(category)}
                    className={cn(
                      'px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors',
                      selected
                        ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                        : 'bg-secondary/50 text-muted-foreground border-border/70 hover:text-foreground hover:border-indigo-500/40'
                    )}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Target Region & ARCON Compliance (Nigeria Ads) */}
          <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Target Market &amp; Ad Compliance
              </Label>
              <div className="flex items-center gap-1.5">
                {AD_TARGET_REGIONS.map((region) => {
                  const active = targetRegion === region.id;
                  return (
                    <button
                      key={region.id}
                      type="button"
                      onClick={() => setTargetRegion(region.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors',
                        active
                          ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground'
                      )}
                    >
                      {region.id === 'nigeria' ? '🇳🇬 Nigeria' : '🌍 Global'}
                    </button>
                  );
                })}
              </div>
            </div>

            {targetRegion === 'nigeria' && (
              <div className="space-y-2 pt-1 border-t border-border/50">
                <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed">
                  Paid ads directed at Nigerian audiences are subject to{' '}
                  <strong>ARCON / Advertising Standards Panel (ASP)</strong> vetting and mandatory{' '}
                  <strong>Sponsored</strong> disclosure labeling.
                </p>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">
                    ARCON / ASP Vetting Certificate No. (Recommended for brands)
                  </Label>
                  <Input
                    value={arconVettingNumber}
                    onChange={(e) => setArconVettingNumber(e.target.value)}
                    placeholder="e.g. ASP/2026/00123 (or leave blank for admin check)"
                    maxLength={40}
                    className="h-8 text-xs"
                  />
                </div>
                <label className="flex items-start gap-2 text-[11px] text-muted-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={arconComplianceConfirmed}
                    onChange={(e) => setArconComplianceConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-border"
                  />
                  <span>
                    I confirm this promotion complies with Nigeria{' '}
                    <strong className="text-foreground">ARCON / ASP</strong> ad rules and carries clear{' '}
                    <strong className="text-foreground">Sponsored</strong> labeling.
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* Sponsored Preview */}
          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              3. Sponsored Card Preview (Views, Likes &amp; Link Clicks Only)
            </Label>
            <SponsoredAdCard campaign={previewCampaign} variant="feed" isPreview />
          </div>

          {/* Insufficient Ads Credit Prompt */}
          {paymentMethod === 'ad_credit' && (lacksCredit || insufficientError) && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-foreground">Top up Ads Credit to launch</p>
                  <p className="text-muted-foreground">
                    Minimum ad budget is{' '}
                    <strong>
                      {formatAdCurrency(
                        convertUsdToAdCurrency(insufficientError?.requiredUsd ?? MIN_CUSTOM_AD_BUDGET_USD, currency),
                        currency
                      )}
                    </strong>{' '}
                    (Balance: <strong>{displayCreditInCurr}</strong>). Top up your main Ads Credit or switch to{' '}
                    <strong>Card / Bank Direct</strong>.
                  </p>
                </div>
              </div>
              {onRequestTopUp ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onOpenChange(false);
                    onRequestTopUp();
                  }}
                  className="rounded-xl gap-1.5 font-bold shrink-0 w-full sm:w-auto"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Top Up Credit
                </Button>
              ) : (
                <Link href="/settings/promotions" onClick={() => onOpenChange(false)}>
                  <Button size="sm" className="rounded-xl gap-1.5 font-bold shrink-0 w-full sm:w-auto">
                    <PlusCircle className="h-3.5 w-3.5" />
                    Top Up Ads Credit
                  </Button>
                </Link>
              )}
            </div>
          )}

          {/* Launch Button */}
          <Button
            type="button"
            onClick={handleLaunch}
            disabled={
              isLaunching ||
              lacksCredit ||
              !headline.trim() ||
              (targetRegion === 'nigeria' && !arconComplianceConfirmed)
            }
            className="w-full h-11 rounded-xl font-bold gap-2"
          >
            {isLaunching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : paymentMethod === 'flutterwave' ? (
              <CreditCard className="h-4 w-4" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            {isLaunching
              ? paymentMethod === 'flutterwave'
                ? 'Connecting to Flutterwave...'
                : 'Reviewing & Launching Ad...'
              : paymentMethod === 'flutterwave'
              ? `Pay ${formattedSelectedPrice} for ${customPlan.targetImpressions.toLocaleString()} Views`
              : `Launch Ad (${formattedSelectedPrice} • ${customPlan.targetImpressions.toLocaleString()} Views)`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
