'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Crown,
  Sparkles,
  CheckCircle2,
  Coins,
  CreditCard,
  Loader2,
  ShieldCheck,
  Zap,
  Percent,
  BrainCircuit,
  Wallet,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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
  getProPlanPrice,
  PRO_CURRENCY_RATES_FROM_NGN,
  PRO_PLAN_LIST,
  PRO_PLANS,
  type ProPlanId,
} from '@/lib/pro-membership';
import { cn } from '@/lib/utils';

interface ProStatusResponse {
  isPro: boolean;
  tier: 'free' | 'pro' | 'super_admin';
  proPlan: ProPlanId | null;
  proExpiresAt: string | null;
  daysRemaining: number;
  payoutFeePercent: number;
  creatorKeepPercent: number;
  priorityPayoutQueue: boolean;
  userCoins: number;
  aiQuota: {
    dayKey: string;
    used: number;
    limit: number;
    remaining: number;
  };
}

export function ProMembershipView() {
  const [status, setStatus] = useState<ProStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<ProPlanId>('pro_annual');
  const [paymentMethod, setPaymentMethod] = useState<'coins' | 'flutterwave'>('coins');
  const [currency, setCurrency] = useState<string>('NGN');
  const [submitting, setSubmitting] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/pro/status', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      setStatus(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((u) => {
      if (u) loadStatus();
      else setLoading(false);
    });
    return () => unsub();
  }, [loadStatus]);

  const plan = PRO_PLANS[selectedPlan];
  const currMeta = PRO_CURRENCY_RATES_FROM_NGN[currency] || PRO_CURRENCY_RATES_FROM_NGN.NGN;
  const fiatPrice = getProPlanPrice(plan, currency);
  const userCoins = status?.userCoins ?? 0;
  const lacksCoins = paymentMethod === 'coins' && userCoins < plan.coins;

  const handleSubscribe = async () => {
    setSubmitting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast({
          variant: 'destructive',
          title: 'Sign In Required',
          description: 'Please sign in to activate Lonkind Pro.',
        });
        return;
      }

      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/pro/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          planId: selectedPlan,
          paymentMethod,
          currency,
        }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(data?.error || 'Could not complete Lonkind Pro checkout.');
      }

      if (paymentMethod === 'flutterwave' && data?.paymentLink) {
        toast({
          title: 'Redirecting to Flutterwave...',
          description: 'Complete your payment to unlock Lonkind Pro instantly.',
        });
        window.location.href = data.paymentLink;
        return;
      }

      toast({
        title: 'Lonkind Pro Activated!',
        description: data?.message || 'Welcome to Lonkind Pro.',
      });
      await loadStatus();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Subscription Failed',
        description: safeErrorMessage(err),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const aiUsedPct =
    status && status.aiQuota.limit > 0
      ? Math.min(100, Math.round((status.aiQuota.used / status.aiQuota.limit) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="rounded-2xl border border-indigo-500/35 bg-gradient-to-br from-indigo-500/15 via-purple-500/10 to-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <Badge className="bg-indigo-500/20 text-indigo-400 border-indigo-500/40 gap-1.5 font-bold">
              <Crown className="h-3.5 w-3.5" /> LONKIND PRO MEMBERSHIP
            </Badge>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Keep More Earnings. Unlock 10x Lonki AI.
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
              Upgrade to Lonkind Pro to lower your creator payout fee from 25% to{' '}
              <strong className="text-foreground">20%</strong> (keep 80% of every Diamond!), get{' '}
              <strong className="text-foreground">150 daily Lonki AI messages</strong>, priority payout
              review, and an official Pro Creator badge.
            </p>
          </div>
          {status?.isPro && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-right">
              <p className="text-xs font-extrabold text-emerald-400 flex items-center justify-end gap-1.5">
                <CheckCircle2 className="h-4 w-4" /> Pro Active
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {status.tier === 'super_admin'
                  ? 'Founder Unlimited Access'
                  : `${status.daysRemaining} day(s) remaining`}
              </p>
            </div>
          )}
        </div>

        {/* Live Lonki AI Daily Usage Meter */}
        {!loading && status && (
          <div className="rounded-xl border border-border/70 bg-background/70 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold flex items-center gap-1.5">
                <BrainCircuit className="h-4 w-4 text-indigo-400" />
                Today&apos;s Lonki AI Quota ({status.isPro ? 'Pro Tier' : 'Free Tier'})
              </span>
              <span className="font-extrabold">
                {status.aiQuota.used} / {status.aiQuota.limit.toLocaleString()} messages
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all"
                style={{ width: `${aiUsedPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Perks Comparison Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="rounded-2xl border-border/70">
          <CardContent className="p-4 space-y-1.5">
            <Percent className="h-5 w-5 text-emerald-500" />
            <h3 className="text-sm font-extrabold">20% Creator Payout Fee</h3>
            <p className="text-xs text-muted-foreground">
              Keep <strong>80%</strong> of your Diamond cashouts instead of 75% — Pro pays for itself
              fast for active creators.
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70">
          <CardContent className="p-4 space-y-1.5">
            <Sparkles className="h-5 w-5 text-indigo-400" />
            <h3 className="text-sm font-extrabold">150 Daily Lonki AI Chats</h3>
            <p className="text-xs text-muted-foreground">
              10x the Free daily cap (15/day) across Lonki Assistant &amp; Personal Vision AI with
              priority response speed.
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70">
          <CardContent className="p-4 space-y-1.5">
            <ShieldCheck className="h-5 w-5 text-amber-500" />
            <h3 className="text-sm font-extrabold">Verified Pro Badge &amp; Queue</h3>
            <p className="text-xs text-muted-foreground">
              Stand out with the Lonkind Pro Creator badge and get priority review on payouts and
              photo/video promotions.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Checkout Card */}
      <Card className="rounded-2xl border-border/70">
        <CardHeader>
          <CardTitle className="text-base font-extrabold flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-500" />
            {status?.isPro ? 'Extend Your Lonkind Pro Membership' : 'Choose Your Lonkind Pro Plan'}
          </CardTitle>
          <CardDescription className="text-xs">
            Pay instantly with your Lonkind Coins balance or via Flutterwave Card / Bank / USSD / MoMo.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Plan Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PRO_PLAN_LIST.map((p) => {
              const active = selectedPlan === p.id;
              const price = getProPlanPrice(p, currency);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPlan(p.id)}
                  className={cn(
                    'rounded-2xl border p-4 text-left transition-all space-y-1.5',
                    active
                      ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500'
                      : 'border-border/70 hover:bg-muted/40'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold">{p.name}</span>
                    {p.badge && (
                      <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/35 text-[10px]">
                        {p.badge}
                      </Badge>
                    )}
                  </div>
                  <p className="text-lg font-black text-foreground">
                    {paymentMethod === 'coins'
                      ? `${p.coins.toLocaleString()} Coins`
                      : `${currMeta.symbol}${price.toLocaleString()}`}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {p.durationDays} days • {p.savingsLabel || 'Flexible monthly access'}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Payment Method Toggle */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setPaymentMethod('coins')}
              className={cn(
                'rounded-xl border p-3 text-left flex items-center gap-2.5 transition-all',
                paymentMethod === 'coins'
                  ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500'
                  : 'border-border/70 hover:bg-muted/40'
              )}
            >
              <Coins className="h-4 w-4 text-amber-500 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-extrabold">Pay with Coins</p>
                <p className="text-[10px] text-muted-foreground truncate">
                  Balance: {userCoins.toLocaleString()} Coins
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('flutterwave')}
              className={cn(
                'rounded-xl border p-3 text-left flex items-center gap-2.5 transition-all',
                paymentMethod === 'flutterwave'
                  ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                  : 'border-border/70 hover:bg-muted/40'
              )}
            >
              <CreditCard className="h-4 w-4 text-emerald-500 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-extrabold">Card / Bank Transfer</p>
                <p className="text-[10px] text-muted-foreground truncate">
                  Flutterwave Multi-Currency
                </p>
              </div>
            </button>
          </div>

          {paymentMethod === 'flutterwave' && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">Billing Currency</span>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger className="h-8 w-28 text-xs rounded-lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(PRO_CURRENCY_RATES_FROM_NGN).map(([code, meta]) => (
                    <SelectItem key={code} value={code}>
                      {code} ({meta.symbol})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {lacksCoins && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                Need <strong>{plan.coins.toLocaleString()} Coins</strong> (you have{' '}
                <strong>{userCoins.toLocaleString()}</strong>) — switch to Card/Bank or top up Coins.
              </span>
              <Link href="/settings/wallet">
                <Button size="sm" variant="outline" className="rounded-xl h-8 gap-1.5 font-bold">
                  <Wallet className="h-3.5 w-3.5" /> Top Up Coins
                </Button>
              </Link>
            </div>
          )}

          <Button
            type="button"
            disabled={submitting || lacksCoins}
            onClick={handleSubscribe}
            className="w-full h-11 rounded-xl font-extrabold gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:opacity-95 text-white"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Crown className="h-4 w-4" />
            )}
            {submitting
              ? 'Processing...'
              : paymentMethod === 'coins'
              ? `Activate ${plan.name} (${plan.coins.toLocaleString()} Coins)`
              : `Pay ${currMeta.symbol}${fiatPrice.toLocaleString()} via Flutterwave`}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
