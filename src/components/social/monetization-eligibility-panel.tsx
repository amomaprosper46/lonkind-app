'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { auth } from '@/lib/firebase';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  Lock,
  Loader2,
  CalendarCheck,
  Sparkles,
} from 'lucide-react';

interface EligibilityPayload {
  eligibility: {
    overallEligibleForGifting: boolean;
    overallEligibleForMonetization: boolean;
    overallEligibleForPayouts: boolean;
    checks: {
      adultVerified: boolean;
      isUnderage: boolean;
      hasDobOnFile: boolean;
      emailVerified: boolean;
      accountAgeReady: boolean;
      hoursUntilPayoutReady: number;
      accountStanding: 'good' | 'under_review' | 'restricted';
      phoneVerificationPaused: boolean;
      phoneVerified: boolean;
    };
    accountSummary: {
      isPro: boolean;
      payoutFeePercent: number;
      creatorKeepPercent: number;
      minimumWithdrawalDiamonds: number;
      availableDiamonds: number;
      meetsMinimumWithdrawal: boolean;
    };
    restrictions: Array<{ id: string; title: string; reason: string; actionHint: string }>;
  };
  spendingSafeguards: {
    config: {
      dailyCoinLimit: number | null;
      confirmAboveCoins: number;
      spendingLocked: boolean;
    };
    spentTodayCoins: number;
    remainingTodayCoins: number | null;
  };
}

export function MonetizationEligibilityPanel() {
  const [data, setData] = useState<EligibilityPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingSafeguards, setSavingSafeguards] = useState(false);
  const [savingDob, setSavingDob] = useState(false);
  const [dobInput, setDobInput] = useState('');

  // Editable safeguard form state
  const [dailyLimitInput, setDailyLimitInput] = useState('');
  const [confirmAboveInput, setConfirmAboveInput] = useState('1000');
  const [spendingLocked, setSpendingLocked] = useState(false);

  const fetchEligibility = useCallback(async () => {
    setLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/creator/eligibility', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load eligibility');
      setData(json);
      setDailyLimitInput(
        json.spendingSafeguards?.config?.dailyCoinLimit
          ? String(json.spendingSafeguards.config.dailyCoinLimit)
          : ''
      );
      setConfirmAboveInput(String(json.spendingSafeguards?.config?.confirmAboveCoins ?? 1000));
      setSpendingLocked(Boolean(json.spendingSafeguards?.config?.spendingLocked));
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Eligibility Load Error',
        description: err.message || 'Unable to load monetization eligibility.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchEligibility();
  }, [fetchEligibility]);

  const handleConfirmDob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dobInput) return;
    setSavingDob(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in again.');
      const res = await fetch('/api/creator/eligibility', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ dateOfBirth: dobInput }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not confirm date of birth.');
      toast({ title: 'Age Verification Updated', description: json.message });
      setDobInput('');
      await fetchEligibility();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Verification Error', description: err.message });
    } finally {
      setSavingDob(false);
    }
  };

  const handleSaveSafeguards = async () => {
    setSavingSafeguards(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in again.');
      const res = await fetch('/api/wallet/safeguards', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          dailyCoinLimit: dailyLimitInput.trim() ? Number(dailyLimitInput.trim()) : null,
          confirmAboveCoins: Number(confirmAboveInput || 1000),
          spendingLocked,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save spending safeguards.');
      toast({ title: 'Safeguards Saved', description: json.message });
      await fetchEligibility();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Update Failed', description: err.message });
    } finally {
      setSavingSafeguards(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="py-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking monetization eligibility &amp; protection status…
        </CardContent>
      </Card>
    );
  }

  if (!data) return null;

  const { eligibility, spendingSafeguards } = data;
  const { checks, accountSummary, restrictions } = eligibility;

  const checkRows = [
    {
      label: '18+ Adult Eligibility',
      passed: checks.adultVerified && !checks.isUnderage,
      warning: !checks.hasDobOnFile && !checks.isUnderage,
      detail: checks.isUnderage
        ? 'Paid gifting, creator monetization, and withdrawals require age 18+.'
        : checks.hasDobOnFile
        ? 'Confirmed 18+ adult account.'
        : 'Legacy account — confirm your date of birth below for full compliance.',
    },
    {
      label: 'Verified Email Address',
      passed: checks.emailVerified,
      warning: false,
      detail: checks.emailVerified
        ? 'Your email is verified for receipts, payout notices, and security alerts.'
        : 'Verify your email in Account Settings to unlock withdrawals and statements.',
    },
    {
      label: 'Account Readiness Window',
      passed: checks.accountAgeReady,
      warning: !checks.accountAgeReady,
      detail: checks.accountAgeReady
        ? 'Account satisfies the 48-hour new account stabilization period.'
        : `${checks.hoursUntilPayoutReady} hour(s) remaining before first withdrawal unlocks.`,
    },
    {
      label: 'Account Standing',
      passed: checks.accountStanding === 'good',
      warning: checks.accountStanding === 'under_review',
      detail:
        checks.accountStanding === 'good'
          ? 'Your account is in good standing with no active monetization restrictions.'
          : checks.accountStanding === 'under_review'
          ? 'Routine compliance review is active; withdrawals may require extra review time.'
          : 'Monetization is currently paused due to an active account restriction.',
    },
    {
      label: 'Payout Minimum & Fee Tier',
      passed: accountSummary.meetsMinimumWithdrawal,
      warning: !accountSummary.meetsMinimumWithdrawal,
      detail: `${accountSummary.availableDiamonds.toLocaleString()} / ${accountSummary.minimumWithdrawalDiamonds.toLocaleString()} Diamonds minimum • ${
        accountSummary.isPro ? 'Lonkind Pro' : 'Standard'
      } (${accountSummary.creatorKeepPercent}% creator keep / ${accountSummary.payoutFeePercent}% fee).`,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Feature Access Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {
            title: 'Paid Gifting & Tips',
            ok: eligibility.overallEligibleForGifting,
            desc: 'Send & receive Coins/Diamonds on posts and streams.',
          },
          {
            title: 'Creator Monetization',
            ok: eligibility.overallEligibleForMonetization,
            desc: 'Earn via VIP Unlocks, VIP Clubs, and Marketplace.',
          },
          {
            title: 'Creator Withdrawals',
            ok: eligibility.overallEligibleForPayouts,
            desc: 'Withdraw eligible Diamonds to verified payout accounts.',
          },
        ].map((cap) => (
          <Card key={cap.title} className="border-border/60">
            <CardContent className="p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold">{cap.title}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{cap.desc}</p>
              </div>
              <Badge
                variant="outline"
                className={
                  cap.ok
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 shrink-0'
                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30 shrink-0'
                }
              >
                {cap.ok ? 'Eligible' : 'Restricted'}
              </Badge>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Restrictions Banner (when applicable) */}
      {restrictions.length > 0 && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" />
              Action Needed / Restriction Details
            </CardTitle>
            <CardDescription className="text-xs">
              Why certain monetization features are restricted or awaiting confirmation:
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {restrictions.map((r) => (
              <div key={r.id} className="rounded-lg bg-background/80 border p-3 text-xs space-y-1">
                <p className="font-bold text-foreground">{r.title}</p>
                <p className="text-muted-foreground">{r.reason}</p>
                <p className="text-primary font-medium">{r.actionHint}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* One-Time DOB Confirmation for Legacy Accounts */}
      {!checks.hasDobOnFile && !checks.isUnderage && (
        <Card className="border-primary/40 bg-primary/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-primary" />
              Confirm Date of Birth (18+ Compliance)
            </CardTitle>
            <CardDescription className="text-xs">
              Confirm your date of birth once to verify 18+ eligibility for paid gifting, creator earnings, and withdrawals.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleConfirmDob} className="flex flex-col sm:flex-row gap-2 items-end">
              <div className="space-y-1 flex-1 w-full">
                <Label htmlFor="eligibility-dob" className="text-xs">
                  Date of Birth
                </Label>
                <Input
                  id="eligibility-dob"
                  type="date"
                  value={dobInput}
                  onChange={(e) => setDobInput(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" disabled={savingDob || !dobInput} className="w-full sm:w-auto">
                {savingDob && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                Save &amp; Verify Age
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Verification Checklist */}
        <Card className="border-border/60">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              Eligibility Checklist
            </CardTitle>
            <CardDescription className="text-xs">
              Compliance requirements aligned with payment provider and adult-only financial rules.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {checkRows.map((row) => (
              <div
                key={row.label}
                className="flex items-start gap-3 rounded-lg border border-border/60 p-3 bg-muted/20"
              >
                {row.passed ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                ) : row.warning ? (
                  <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <p className="text-xs font-bold">{row.label}</p>
                  <p className="text-[11px] text-muted-foreground">{row.detail}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Spending Safeguards & Unauthorized Transaction Protection */}
        <Card className="border-border/60">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Lock className="h-4 w-4 text-sky-500" />
              Spending Safeguards &amp; Protection
            </CardTitle>
            <CardDescription className="text-xs">
              Server-enforced controls to prevent accidental or unauthorized Coin spending.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg bg-muted/40 p-3 border border-border/50 flex items-center justify-between text-xs">
              <div>
                <p className="text-muted-foreground">Coins Spent Today (UTC)</p>
                <p className="text-base font-extrabold">
                  {spendingSafeguards.spentTodayCoins.toLocaleString()} Coins
                </p>
              </div>
              {spendingSafeguards.remainingTodayCoins !== null && (
                <div className="text-right">
                  <p className="text-muted-foreground">Remaining Today</p>
                  <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    {spendingSafeguards.remainingTodayCoins.toLocaleString()} Coins
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between rounded-lg border p-3 gap-3">
              <div className="space-y-0.5">
                <Label htmlFor="pause-coin-spend" className="text-xs font-bold">
                  Pause Outgoing Coin Spending
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Immediately blocks all outgoing gifts, VIP unlocks, subscriptions, and marketplace purchases until unlocked.
                </p>
              </div>
              <Switch
                id="pause-coin-spend"
                checked={spendingLocked}
                onCheckedChange={setSpendingLocked}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="daily-coin-cap" className="text-xs font-semibold">
                Optional Daily Coin Spending Cap
              </Label>
              <Input
                id="daily-coin-cap"
                type="number"
                min={100}
                max={10000000}
                placeholder="No daily cap (leave blank to disable)"
                value={dailyLimitInput}
                onChange={(e) => setDailyLimitInput(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Enforced server-side before any gift, tip, or digital purchase debits your wallet.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-above" className="text-xs font-semibold">
                Extra Confirmation Prompt Threshold (Coins)
              </Label>
              <Input
                id="confirm-above"
                type="number"
                min={50}
                max={1000000}
                value={confirmAboveInput}
                onChange={(e) => setConfirmAboveInput(e.target.value)}
              />
            </div>

            <Button
              type="button"
              onClick={handleSaveSafeguards}
              disabled={savingSafeguards}
              className="w-full"
            >
              {savingSafeguards ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
              ) : (
                <Sparkles className="h-4 w-4 mr-1.5" />
              )}
              Save Protection Settings
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
