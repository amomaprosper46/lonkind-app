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
import { Badge } from '@/components/ui/badge';
import {
  CreditCard,
  Megaphone,
  Loader2,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Wallet,
  PlusCircle,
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
  convertUsdToAdCurrency,
  formatAdCurrency,
  getPromoPackagePrice,
  PROMO_PACKAGE_LIST,
  PROMO_PACKAGES,
  type AdCampaign,
  type AdInterestCategory,
  type PromoPackageId,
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
  const [selectedPkgId, setSelectedPkgId] = useState<PromoPackageId>('starter');
  const [paymentMethod, setPaymentMethod] = useState<'ad_credit' | 'flutterwave'>('ad_credit');
  const [currency, setCurrency] = useState<string>('USD');
  const [liveAdCreditUsd, setLiveAdCreditUsd] = useState<number>(target?.userAdCreditUsd || 0);
  const [headline, setHeadline] = useState(target?.title || '');
  const [ctaLabel, setCtaLabel] = useState(
    target?.mediaType === 'video' ? 'Watch Now' : 'View Post'
  );
  const [interestCategories, setInterestCategories] = useState<AdInterestCategory[]>([]);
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
      setInsufficientError(null);
      if (typeof target.userAdCreditUsd === 'number') {
        setLiveAdCreditUsd(target.userAdCreditUsd);
      }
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
            setLiveAdCreditUsd(data.adCreditUsd);
          }
        })
        .catch(() => {});
    }
  }, [open, target]);

  if (!target) return null;

  const selectedPkg = PROMO_PACKAGES[selectedPkgId];
  const currentCreditUsd = Number(Number(liveAdCreditUsd || 0).toFixed(2));
  const lacksCredit = paymentMethod === 'ad_credit' && currentCreditUsd + 0.001 < selectedPkg.priceUsd;
  const selectedFiatPrice = getPromoPackagePrice(selectedPkg, currency);
  const formattedSelectedPrice = formatAdCurrency(selectedFiatPrice, currency);
  const displayCreditInCurr = formatAdCurrency(
    convertUsdToAdCurrency(currentCreditUsd, currency),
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
    packageId: selectedPkg.id,
    budgetTier: selectedPkg.name,
    coinsSpent: 0,
    amountPaid: selectedPkg.priceUsd,
    currencyPaid: 'USD',
    paymentMethod,
    targetImpressions: selectedPkg.targetImpressions,
    durationHours: selectedPkg.durationHours,
    impressions: 0,
    uniqueClicks: 0,
    createdAt: new Date().toISOString(),
    expiresAt: null,
  };

  const handleLaunch = async () => {
    if (paymentMethod === 'ad_credit' && lacksCredit) {
      setInsufficientError({
        requiredUsd: selectedPkg.priceUsd,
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
            packageId: selectedPkg.id,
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
          }),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.paymentLink) {
          throw new Error(data?.error || 'Could not initialize Flutterwave ad payment.');
        }

        toast({
          title: 'Redirecting to Flutterwave...',
          description: 'Complete your Card, Bank Transfer, USSD, or Mobile Money payment to submit your ad for approval.',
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
          packageId: selectedPkg.id,
          paymentMethod: 'ad_credit',
          targetType: 'post',
          targetPostId: target.targetPostId,
          title: headline.trim() || target.title,
          description: target.description,
          mediaUrl: target.mediaUrl || '',
          mediaType: target.mediaType || 'image',
          ctaLabel,
          interestCategories,
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.status === 402 || data?.code === 'INSUFFICIENT_AD_CREDIT') {
        setInsufficientError({
          requiredUsd: data?.requiredUsd ?? selectedPkg.priceUsd,
          currentUsd: data?.currentUsd ?? currentCreditUsd,
        });
        return;
      }

      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not launch promotion.');
      }

      toast({
        title: 'Promotion Submitted for Review!',
        description: `Your ${selectedPkg.name} campaign ($${selectedPkg.priceUsd.toFixed(2)} Ads Credit) is pending safety approval (auto-refunded to Ads Credit if rejected).`,
      });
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
            Boost photo &amp; video posts to real, interested Lonkind users for genuine{' '}
            <strong className="text-foreground">Views, Likes, and Link Clicks</strong> — never paid
            followers. Pay with your <strong className="text-foreground">Ads Credit</strong> or
            direct Card/Bank checkout (Virtual Coins are strictly for gifting).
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

          {/* Promotion Packages */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              1. Choose Promotion Package
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {PROMO_PACKAGE_LIST.map((pkg) => {
                const active = selectedPkgId === pkg.id;
                const pkgFiat = getPromoPackagePrice(pkg, currency);
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => {
                      setSelectedPkgId(pkg.id);
                      setInsufficientError(null);
                    }}
                    className={cn(
                      'rounded-xl border p-3 text-left transition-all flex flex-col gap-1',
                      active
                        ? 'border-primary bg-primary/10 ring-1 ring-primary'
                        : 'border-border/70 hover:bg-muted/40'
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-extrabold text-foreground">{pkg.name}</span>
                      {pkg.badge && (
                        <Badge className="bg-amber-500/20 text-amber-600 dark:text-amber-300 text-[9px] px-1.5 py-0">
                          {pkg.badge}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm font-black text-emerald-500 flex items-center gap-1">
                      <CreditCard className="h-3.5 w-3.5" />
                      {formatAdCurrency(pkgFiat, currency)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {pkg.durationLabel} • {pkg.targetImpressions.toLocaleString()} views
                    </p>
                    <p className="text-[10px] text-muted-foreground/85 leading-snug">
                      {pkg.tagline}
                    </p>
                  </button>
                );
              })}
            </div>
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
                  <p className="font-bold text-foreground">Not enough Ads Credit for {selectedPkg.name}</p>
                  <p className="text-muted-foreground">
                    Required:{' '}
                    <strong>
                      {formatAdCurrency(
                        convertUsdToAdCurrency(insufficientError?.requiredUsd ?? selectedPkg.priceUsd, currency),
                        currency
                      )}
                    </strong>{' '}
                    (Balance: <strong>{displayCreditInCurr}</strong>). Top up Ads Credit or switch to{' '}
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
            disabled={isLaunching || lacksCredit || !headline.trim()}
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
                : 'Submitting Campaign...'
              : paymentMethod === 'flutterwave'
              ? `Pay ${formattedSelectedPrice} via Flutterwave`
              : `Launch ${selectedPkg.name} (${formattedSelectedPrice} Ads Credit)`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
