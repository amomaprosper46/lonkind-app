'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Crown,
  Check,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
  Sparkles,
  Percent,
  BrainCircuit,
  Globe,
  Lock,
  ArrowRight,
  Tag,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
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
  formatProCurrencyAmount,
  getProPlanPrice,
  PRO_CURRENCY_RATES_FROM_USD,
  PRO_PLAN_LIST,
  PRO_PLANS,
  type ProPlanId,
} from '@/lib/pro-membership';
import {
  calculateProPromoDiscount,
  lookupProPromoCode,
  normalizePromoCode,
} from '@/lib/promo-codes';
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
  const [selectedPlan, setSelectedPlan] = useState<ProPlanId>('pro_monthly');
  const [currency, setCurrency] = useState<string>('USD');
  const [submitting, setSubmitting] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    label: string;
    discountPercent: number;
  } | null>(null);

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

  const handleApplyPromo = useCallback(
    async (overrideCode?: string, silent = false) => {
      const codeToCheck = normalizePromoCode(overrideCode ?? promoInput);
      if (!codeToCheck) {
        setPromoError('Please enter a promo code.');
        return;
      }
      setApplyingPromo(true);
      setPromoError(null);
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) {
          setPromoError('Please sign in first to apply your promo code.');
          return;
        }
        const res = await fetch('/api/pro/validate-promo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            promoCode: codeToCheck,
            planId: selectedPlan,
            currency,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.valid) {
          setAppliedPromo(null);
          setPromoError(data?.error || 'Invalid or already used promo code.');
          return;
        }
        setPromoInput(data.code);
        setAppliedPromo({
          code: data.code,
          label: data.label,
          discountPercent: Number(data.discountPercent || 0),
        });
        if (!silent) {
          toast({
            title: `${data.code} Applied!`,
            description: `${data.discountPercent}% OFF unlocked for your checkout (1-time founder perk).`,
          });
        }
      } catch {
        setPromoError('Could not verify promo code right now. Please try again.');
      } finally {
        setApplyingPromo(false);
      }
    },
    [promoInput, selectedPlan, currency]
  );

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((u) => {
      if (u) {
        loadStatus();
        // Auto-apply Launchpact share links like /settings/pro?promo=LAUNCHPACT30
        if (typeof window !== 'undefined') {
          const urlCode = new URLSearchParams(window.location.search).get('promo') ||
            new URLSearchParams(window.location.search).get('code');
          if (urlCode) {
            const clean = normalizePromoCode(urlCode);
            if (clean) {
              setPromoInput(clean);
              void handleApplyPromo(clean, true);
            }
          }
        }
      } else {
        setLoading(false);
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadStatus]);

  const activePlan = PRO_PLANS[selectedPlan];
  const activePrice = getProPlanPrice(activePlan, currency);
  const formattedOriginalPrice = formatProCurrencyAmount(activePrice, currency);
  const promoConfig = appliedPromo ? lookupProPromoCode(appliedPromo.code) : null;
  const discountBreakdown = promoConfig
    ? calculateProPromoDiscount(activePrice, currency, promoConfig)
    : null;
  const finalCheckoutAmount = discountBreakdown ? discountBreakdown.finalAmount : activePrice;
  const formattedPrice = formatProCurrencyAmount(finalCheckoutAmount, currency);
  const formattedSavings = discountBreakdown
    ? formatProCurrencyAmount(discountBreakdown.discountAmount, currency)
    : null;

  const handleSubscribe = async () => {
    setSubmitting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast({
          variant: 'destructive',
          title: 'Sign In Required',
          description: 'Please sign in to subscribe to Lonkind Pro.',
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
          currency,
          promoCode: appliedPromo?.code || undefined,
        }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.paymentLink) {
        throw new Error(data?.error || 'Could not initialize Lonkind Pro checkout.');
      }

      toast({
        title: 'Opening Secure Checkout...',
        description: `Complete your ${formattedPrice} (${currency}) payment to activate ${activePlan.name}.`,
      });
      window.location.href = data.paymentLink;
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Checkout Unavailable',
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
    <div className="space-y-6 pb-8">
      {/* Native Top Header + Currency Selector */}
      <section className="rounded-3xl border border-border/70 bg-card/80 backdrop-blur-xl p-6 sm:p-8 space-y-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-bold tracking-wide text-indigo-400">
            <Crown className="h-3.5 w-3.5" />
            LONKIND PRO
          </div>

          <div className="flex items-center gap-2">
            {status?.isPro && (
              <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 rounded-full px-3 py-1 text-[11px] font-bold gap-1">
                <CheckCircle2 className="h-3 w-3" />
                {status.tier === 'super_admin'
                  ? 'Founder Unlimited'
                  : `Active • ${status.daysRemaining}d left`}
              </Badge>
            )}
            <div className="flex items-center gap-1.5 rounded-full border border-border/70 bg-background/80 px-2.5 py-1">
              <Globe className="h-3.5 w-3.5 text-muted-foreground" />
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger className="h-6 border-0 bg-transparent px-1 text-xs font-bold focus:ring-0 w-[76px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(PRO_CURRENCY_RATES_FROM_USD).map(([code, meta]) => (
                    <SelectItem key={code} value={code} className="text-xs font-semibold">
                      {code} ({meta.symbol.trim()})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <div className="space-y-2 max-w-2xl">
          <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground leading-tight">
            Built for Serious Creators.
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Lower your creator payout fee from 25% to{' '}
            <span className="font-semibold text-foreground">20% (keep 80%)</span>, unlock up to{' '}
            <span className="font-semibold text-foreground">500 daily Lonki AI chats</span>, earn
            your official Pro badge, and get priority review on payouts and ad campaigns.
          </p>
        </div>

        {/* Live Lonki AI Usage Pill */}
        {!loading && status && (
          <div className="rounded-2xl border border-border/60 bg-background/70 px-4 py-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-muted-foreground flex items-center gap-1.5">
                <BrainCircuit className="h-4 w-4 text-indigo-400" />
                Today&apos;s Lonki AI Usage ({status.isPro ? 'Pro' : 'Standard'})
              </span>
              <span className="font-bold text-foreground tabular-nums">
                {status.aiQuota.used} / {status.aiQuota.limit.toLocaleString()}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-sky-400 transition-all"
                style={{ width: `${aiUsedPct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Native Plan Selector Grid (Weekly • Monthly • Pro Studio $350 • Annual $828) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-extrabold tracking-tight text-foreground">
            Choose Your Plan ({currency})
          </h2>
          <span className="text-[11px] text-muted-foreground">
            Direct card, bank transfer &amp; mobile money
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {PRO_PLAN_LIST.map((plan) => {
            const isSelected = selectedPlan === plan.id;
            const amount = getProPlanPrice(plan, currency);
            const displayPrice = formatProCurrencyAmount(amount, currency);
            const dailyEquivalent = formatProCurrencyAmount(
              Number((amount / plan.durationDays).toFixed(currency === 'NGN' || currency === 'KES' ? 0 : 2)),
              currency
            );

            return (
              <button
                key={plan.id}
                type="button"
                onClick={() => setSelectedPlan(plan.id)}
                className={cn(
                  'group relative rounded-2xl border p-5 text-left transition-all duration-150 active:scale-[0.99] flex flex-col justify-between gap-4',
                  isSelected
                    ? 'border-indigo-500 bg-indigo-500/[0.08] ring-1 ring-indigo-500 shadow-sm'
                    : 'border-border/70 bg-card/60 hover:bg-card hover:border-border'
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'h-4 w-4 rounded-full border flex items-center justify-center transition-colors',
                          isSelected
                            ? 'border-indigo-500 bg-indigo-500 text-white'
                            : 'border-muted-foreground/40'
                        )}
                      >
                        {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                      </span>
                      <span className="text-sm font-extrabold text-foreground">{plan.name}</span>
                    </div>
                    {plan.badge && (
                      <Badge
                        className={cn(
                          'rounded-full text-[10px] font-bold px-2.5 py-0.5 border',
                          plan.id === 'pro_elite'
                            ? 'bg-amber-500/15 text-amber-500 border-amber-500/35'
                            : plan.id === 'pro_annual'
                            ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35'
                            : 'bg-indigo-500/15 text-indigo-400 border-indigo-500/35'
                        )}
                      >
                        {plan.badge}
                      </Badge>
                    )}
                  </div>

                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl sm:text-3xl font-black tracking-tight text-foreground tabular-nums">
                        {displayPrice}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        / {plan.billingLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      ~{dailyEquivalent}/day • {plan.tagline}
                    </p>
                  </div>
                </div>

                <ul className="space-y-1.5 pt-3 border-t border-border/50">
                  {plan.highlights.map((item) => (
                    <li
                      key={item}
                      className="text-xs text-muted-foreground flex items-center gap-2"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>
      </section>

      {/* Native Sticky-Style Checkout Action Card */}
      <section className="rounded-3xl border border-border/70 bg-card/85 p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Selected Membership</p>
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="text-base font-extrabold text-foreground">
                {activePlan.name} ({activePlan.billingLabel}) — {formattedPrice} {currency}
              </p>
              {discountBreakdown && (
                <span className="text-xs font-semibold text-muted-foreground line-through">
                  {formattedOriginalPrice}
                </span>
              )}
            </div>
            {appliedPromo && formattedSavings && (
              <p className="text-[11px] font-bold text-emerald-500 mt-0.5">
                {appliedPromo.code} applied ({appliedPromo.discountPercent}% OFF • You save {formattedSavings})
              </p>
            )}
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-500">
            <ShieldCheck className="h-4 w-4" />
            Instant activation after payment
          </div>
        </div>

        {/* Promo / Launchpact Founder Code Box */}
        <div className="rounded-2xl border border-border/60 bg-background/70 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-indigo-400" />
              Promo Code
            </span>
            <span className="text-[10px] text-muted-foreground">
              1 redemption per account
            </span>
          </div>

          {appliedPromo ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2">
              <div className="min-w-0">
                <p className="text-xs font-black text-emerald-500 truncate">
                  {appliedPromo.code} • {appliedPromo.discountPercent}% OFF
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {appliedPromo.label}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => {
                  setAppliedPromo(null);
                  setPromoInput('');
                  setPromoError(null);
                }}
                aria-label="Remove promo code"
                className="h-7 w-7 rounded-full text-muted-foreground hover:text-foreground shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Input
                value={promoInput}
                onChange={(e) => {
                  setPromoInput(e.target.value.toUpperCase());
                  if (promoError) setPromoError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleApplyPromo();
                  }
                }}
                placeholder="Enter promo code (e.g. LAUNCHPACT30)"
                className="h-10 rounded-xl text-xs font-bold uppercase tracking-wider"
              />
              <Button
                type="button"
                variant="outline"
                disabled={applyingPromo || !promoInput.trim()}
                onClick={() => void handleApplyPromo()}
                className="h-10 px-4 rounded-xl text-xs font-extrabold shrink-0"
              >
                {applyingPromo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Apply'}
              </Button>
            </div>
          )}

          {promoError && (
            <p className="text-[11px] font-semibold text-rose-500">{promoError}</p>
          )}
        </div>

        <Button
          type="button"
          disabled={submitting}
          onClick={handleSubscribe}
          className="w-full h-12 rounded-2xl font-extrabold text-sm gap-2 bg-indigo-600 hover:bg-indigo-500 text-white shadow-md active:scale-[0.99] transition-all"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Connecting to Flutterwave...
            </>
          ) : (
            <>
              <CreditCard className="h-4 w-4" />
              {status?.isPro ? `Extend with ${activePlan.name}` : `Subscribe to ${activePlan.name}`} •{' '}
              {formattedPrice}
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3 w-3 text-emerald-500" />
            Secured by Flutterwave (PCI-DSS Level 1 • Card, Bank, USSD, Mobile Money)
          </span>
          <span>Virtual Coins are reserved strictly for creator gifting.</span>
        </div>
      </section>

      {/* Clean Free vs Pro Feature Matrix */}
      <section className="rounded-3xl border border-border/70 bg-card/60 overflow-hidden">
        <div className="px-5 py-4 border-b border-border/60">
          <h3 className="text-sm font-extrabold text-foreground">What&apos;s Included</h3>
        </div>
        <div className="divide-y divide-border/50 text-xs">
          {[
            {
              icon: <Percent className="h-4 w-4 text-emerald-500" />,
              label: 'Creator Payout Fee',
              free: '25% fee (keep 75%)',
              pro: '20% fee (keep 80%)',
            },
            {
              icon: <Sparkles className="h-4 w-4 text-indigo-400" />,
              label: 'Daily Lonki AI Quota',
              free: '15 messages / day',
              pro: '150 – 500 messages / day',
            },
            {
              icon: <ShieldCheck className="h-4 w-4 text-amber-500" />,
              label: 'Badge & Review Queue',
              free: 'Standard review',
              pro: 'Pro Creator badge + Priority queue',
            },
          ].map((row) => (
            <div
              key={row.label}
              className="grid grid-cols-3 items-center gap-2 px-5 py-3.5"
            >
              <div className="font-semibold text-foreground flex items-center gap-2">
                {row.icon}
                <span>{row.label}</span>
              </div>
              <div className="text-muted-foreground text-center">{row.free}</div>
              <div className="font-bold text-emerald-500 text-right">{row.pro}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
