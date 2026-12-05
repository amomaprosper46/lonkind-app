'use client';

import React from 'react';
import { format } from 'date-fns';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  AlertTriangle,
  Receipt,
  Building2,
  Info,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrencyAmount } from '@/lib/monetization-regions';
import type { UnifiedPayoutRow } from '@/lib/creator-analytics-server';

interface PayoutTrackerCardProps {
  payout: UnifiedPayoutRow;
  onViewReceipt: (payout: UnifiedPayoutRow) => void;
}

const TONE_CLASSES: Record<UnifiedPayoutRow['statusTone'], string> = {
  emerald: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  sky: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
  amber: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  rose: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
  slate: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
};

export function PayoutTrackerCard({ payout, onViewReceipt }: PayoutTrackerCardProps) {
  const formattedDate = payout.createdAtMs
    ? format(new Date(payout.createdAtMs), 'PPP p')
    : 'Recent';
  const isTerminalProblem =
    payout.status === 'failed' || payout.status === 'reversed' || payout.status === 'rejected';
  const stepIndex =
    payout.status === 'completed'
      ? 3
      : payout.status === 'processing'
      ? 2
      : 1;

  const StatusIcon =
    payout.status === 'completed'
      ? CheckCircle2
      : payout.status === 'processing'
      ? RefreshCw
      : isTerminalProblem
      ? AlertTriangle
      : Clock;

  return (
    <div className="rounded-xl border border-border/70 bg-card/60 p-4 space-y-3 hover:border-border transition-colors">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-extrabold tracking-tight">
              {formatCurrencyAmount(payout.amount, payout.currency)}
            </span>
            <Badge variant="outline" className={`text-[11px] font-semibold gap-1 ${TONE_CLASSES[payout.statusTone]}`}>
              <StatusIcon className="h-3 w-3" />
              {payout.statusLabel}
            </Badge>
            <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">
              {payout.gateway}
            </Badge>
          </div>

          <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="inline-flex items-center gap-1">
              <Building2 className="h-3 w-3" />
              {payout.bankName} ({payout.accountNumber || '••••'})
            </span>
            <span>•</span>
            <span>{payout.accountName}</span>
            <span>•</span>
            <span>{formattedDate}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            onClick={() => onViewReceipt(payout)}
          >
            <Receipt className="h-3.5 w-3.5" />
            Receipt
          </Button>
        </div>
      </div>

      {/* Transparent Fee & Deduction Breakdown */}
      <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 px-3 py-2 text-[11px] border border-border/40">
        <div>
          <span className="text-muted-foreground block">Diamonds Redeemed</span>
          <span className="font-bold">{payout.diamondAmount.toLocaleString()}</span>
        </div>
        <div>
          <span className="text-muted-foreground block">
            Platform Fee ({Math.round(payout.platformFeeRate * 100)}%)
          </span>
          <span className="font-bold text-amber-600 dark:text-amber-400">
            -{formatCurrencyAmount(payout.platformFee, payout.currency)}
          </span>
        </div>
        <div>
          <span className="text-muted-foreground block">Gross Value</span>
          <span className="font-bold">{formatCurrencyAmount(payout.grossAmount, payout.currency)}</span>
        </div>
      </div>

      {/* 3-Step Visual Lifecycle Progress (when not failed/reversed/rejected) */}
      {!isTerminalProblem && (
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          {[
            { num: 1, label: 'Pending Review' },
            { num: 2, label: 'Processing' },
            { num: 3, label: 'Completed' },
          ].map((s) => {
            const active = stepIndex >= s.num;
            return (
              <div key={s.num} className="space-y-1">
                <div
                  className={`h-1.5 rounded-full ${
                    active ? 'bg-emerald-500' : 'bg-muted'
                  }`}
                />
                <span className={active ? 'font-semibold text-foreground' : 'text-muted-foreground'}>
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Human-Readable Status / Failure Explanation */}
      <div
        className={`rounded-lg px-3 py-2 text-xs flex items-start gap-2 ${
          isTerminalProblem
            ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20'
            : 'bg-muted/30 text-muted-foreground'
        }`}
      >
        <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
        <span>{payout.statusDescription}</span>
      </div>
    </div>
  );
}
