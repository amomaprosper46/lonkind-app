'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Copy,
  Check,
  Printer,
  Receipt,
  ShieldCheck,
  Building2,
  Coins,
  Gem,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';

export interface ReceiptData {
  kind: 'purchase' | 'payout';
  reference: string;
  title: string;
  status: string;
  formattedDate: string;
  accountHolderName: string;
  accountHandle?: string;
  accountEmail?: string;
  currency: string;
  currencySymbol: string;
  gateway: string;
  // Purchase-specific
  coinsCredited?: number;
  baseCoins?: number;
  bonusCoins?: number;
  amountPaid?: number;
  description?: string;
  // Payout-specific
  diamondAmount?: number;
  grossAmount?: number;
  platformFee?: number;
  platformFeePercent?: number;
  netPayoutAmount?: number;
  bankName?: string;
  accountNumber?: string;
  beneficiaryName?: string;
}

interface TransactionReceiptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receipt: ReceiptData | null;
}

function maskAccountNumber(raw?: string): string {
  if (!raw) return '—';
  const clean = String(raw).trim();
  if (clean.length <= 4) return clean;
  return `${'•'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

function normalizeStatusBadge(rawStatus: string): {
  label: string;
  className: string;
  icon: 'ok' | 'pending' | 'fail';
} {
  const s = String(rawStatus || 'completed').toLowerCase();
  if (['success', 'successful', 'completed', 'paid', 'settled', 'approved'].includes(s)) {
    return {
      label: 'Completed',
      className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/35',
      icon: 'ok',
    };
  }
  if (['failed', 'rejected', 'cancelled', 'error'].includes(s)) {
    return {
      label: s.charAt(0).toUpperCase() + s.slice(1),
      className: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35',
      icon: 'fail',
    };
  }
  return {
    label: s === 'pending_review' ? 'Pending Review' : s === 'processing' ? 'Processing' : 'Pending',
    className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35',
    icon: 'pending',
  };
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function TransactionReceiptDialog({
  open,
  onOpenChange,
  receipt,
}: TransactionReceiptDialogProps) {
  const [copiedRef, setCopiedRef] = useState(false);

  if (!receipt) return null;

  const badge = normalizeStatusBadge(receipt.status);
  const sym = receipt.currencySymbol || '';
  const fmtMoney = (n?: number) =>
    `${sym}${Number(n || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} ${receipt.currency}`;

  const handleCopyRef = async () => {
    try {
      await navigator.clipboard.writeText(receipt.reference);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
      toast({ title: 'Receipt Reference Copied', description: receipt.reference });
    } catch {
      toast({ variant: 'destructive', title: 'Copy Failed', description: 'Could not copy reference.' });
    }
  };

  const handleCopySummary = async () => {
    const lines = [
      'LONKIND TECHNOLOGIES — OFFICIAL RECEIPT',
      `Type: ${receipt.title}`,
      `Status: ${badge.label}`,
      `Reference: ${receipt.reference}`,
      `Date: ${receipt.formattedDate || 'Recent'}`,
      `Account: ${receipt.accountHolderName}${receipt.accountHandle ? ` (@${receipt.accountHandle})` : ''}`,
      receipt.kind === 'payout'
        ? [
            `Diamonds Cashed Out: ${(receipt.diamondAmount || 0).toLocaleString()} Diamonds`,
            `Gross Value: ${fmtMoney(receipt.grossAmount)}`,
            `Platform Fee (${receipt.platformFeePercent ?? 25}%): -${fmtMoney(receipt.platformFee)}`,
            `Net Payout Sent: ${fmtMoney(receipt.netPayoutAmount)}`,
            receipt.bankName ? `Bank / Provider: ${receipt.bankName}` : null,
            receipt.accountNumber ? `Destination Account: ${maskAccountNumber(receipt.accountNumber)}` : null,
            receipt.beneficiaryName ? `Beneficiary: ${receipt.beneficiaryName}` : null,
          ]
            .filter(Boolean)
            .join('\n')
        : [
            receipt.coinsCredited
              ? `Coins Credited: ${receipt.coinsCredited > 0 ? '+' : ''}${receipt.coinsCredited.toLocaleString()} Coins`
              : null,
            receipt.bonusCoins ? `First-Time Bonus Included: +${receipt.bonusCoins.toLocaleString()} Coins` : null,
            receipt.amountPaid ? `Amount Paid: ${fmtMoney(receipt.amountPaid)}` : null,
            `Payment Rail: ${receipt.gateway}`,
          ]
            .filter(Boolean)
            .join('\n'),
      'Verified by Lonkind Double-Entry Ledger • https://lonkind.com',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast({ title: 'Receipt Copied!', description: 'Full formatted receipt copied to clipboard.' });
    } catch {
      toast({ variant: 'destructive', title: 'Copy Failed', description: 'Could not copy receipt.' });
    }
  };

  const handlePrintPdf = () => {
    const win = window.open('', '_blank', 'width=720,height=900');
    if (!win) {
      toast({
        variant: 'destructive',
        title: 'Popup Blocked',
        description: 'Allow popups for lonkind.com to print or save your receipt as PDF.',
      });
      return;
    }

    const rowsHtml =
      receipt.kind === 'payout'
        ? `
          <tr><td>Creator Account</td><td>${escapeHtml(receipt.accountHolderName)}${receipt.accountHandle ? ` (@${escapeHtml(receipt.accountHandle)})` : ''}</td></tr>
          <tr><td>Diamonds Converted</td><td>${(receipt.diamondAmount || 0).toLocaleString()} Diamonds</td></tr>
          <tr><td>Gross Withdrawal Value</td><td>${escapeHtml(fmtMoney(receipt.grossAmount))}</td></tr>
          <tr><td>Platform &amp; Gateway Fee (${receipt.platformFeePercent ?? 25}%)</td><td>-${escapeHtml(fmtMoney(receipt.platformFee))}</td></tr>
          <tr class="total"><td>Net Payout Amount</td><td>${escapeHtml(fmtMoney(receipt.netPayoutAmount))}</td></tr>
          ${receipt.bankName ? `<tr><td>Bank / Provider</td><td>${escapeHtml(receipt.bankName)}</td></tr>` : ''}
          ${receipt.beneficiaryName ? `<tr><td>Account Holder</td><td>${escapeHtml(receipt.beneficiaryName)}</td></tr>` : ''}
          ${receipt.accountNumber ? `<tr><td>Destination Account</td><td>${escapeHtml(maskAccountNumber(receipt.accountNumber))}</td></tr>` : ''}
          <tr><td>Disbursement Rail</td><td>${escapeHtml(receipt.gateway)}</td></tr>
        `
        : `
          <tr><td>Account Holder</td><td>${escapeHtml(receipt.accountHolderName)}${receipt.accountHandle ? ` (@${escapeHtml(receipt.accountHandle)})` : ''}</td></tr>
          ${receipt.description ? `<tr><td>Description</td><td>${escapeHtml(receipt.description)}</td></tr>` : ''}
          ${typeof receipt.baseCoins === 'number' && receipt.baseCoins > 0 ? `<tr><td>Base Coins</td><td>${receipt.baseCoins.toLocaleString()} Coins</td></tr>` : ''}
          ${typeof receipt.bonusCoins === 'number' && receipt.bonusCoins > 0 ? `<tr><td>Promotional Bonus (+20%)</td><td>+${receipt.bonusCoins.toLocaleString()} Coins</td></tr>` : ''}
          ${typeof receipt.coinsCredited === 'number' && receipt.coinsCredited !== 0 ? `<tr><td>Total Coins</td><td>${receipt.coinsCredited > 0 ? '+' : ''}${receipt.coinsCredited.toLocaleString()} Coins</td></tr>` : ''}
          ${receipt.amountPaid ? `<tr class="total"><td>Total Paid</td><td>${escapeHtml(fmtMoney(receipt.amountPaid))}</td></tr>` : ''}
          <tr><td>Payment Method</td><td>${escapeHtml(receipt.gateway)}</td></tr>
        `;

    win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Lonkind Receipt — ${escapeHtml(receipt.reference)}</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 32px; background: #f8fafc; }
      .sheet { max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 32px; }
      .brand { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 18px; margin-bottom: 20px; }
      .brand-left { display: flex; align-items: center; gap: 12px; }
      .brand-left img { width: 38px; height: 38px; border-radius: 10px; }
      .brand-title { font-size: 16px; font-weight: 800; letter-spacing: 0.02em; }
      .brand-sub { font-size: 11px; color: #64748b; }
      .status { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #ecfdf5; color: #059669; border: 1px solid #a7f3d0; }
      h1 { font-size: 20px; margin: 0 0 4px; }
      .meta { font-size: 12px; color: #64748b; margin-bottom: 20px; }
      table { width: 100%; border-collapse: collapse; font-size: 13px; }
      td { padding: 10px 0; border-bottom: 1px solid #f1f5f9; }
      td:first-child { color: #64748b; }
      td:last-child { text-align: right; font-weight: 600; color: #0f172a; }
      tr.total td { border-top: 2px solid #e2e8f0; border-bottom: none; padding-top: 14px; font-size: 15px; font-weight: 800; color: #059669; }
      .footer { margin-top: 24px; padding-top: 14px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #64748b; text-align: center; line-height: 1.5; }
      @media print { body { background: #ffffff; padding: 0; } .sheet { border: none; padding: 0; } }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="brand">
        <div class="brand-left">
          <img src="${window.location.origin}/logo.png" alt="Lonkind" />
          <div>
            <div class="brand-title">LONKIND TECHNOLOGIES</div>
            <div class="brand-sub">${receipt.kind === 'payout' ? 'Official Creator Payout Receipt' : 'Official Payment Receipt'}</div>
          </div>
        </div>
        <span class="status">${escapeHtml(badge.label)}</span>
      </div>
      <h1>${escapeHtml(receipt.title)}</h1>
      <div class="meta">Date: ${escapeHtml(receipt.formattedDate || 'Recent')} &nbsp;•&nbsp; Receipt Ref: ${escapeHtml(receipt.reference)}</div>
      <table>${rowsHtml}</table>
      <div class="footer">
        Lonkind Technologies (Registered under CAC, Nigeria) • https://lonkind.com<br/>
        Verified by Lonkind Double-Entry Ledger • Support: support@lonkind.com
      </div>
    </div>
    <script>window.onload = function(){ window.print(); };</script>
  </body>
</html>`);
    win.document.close();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto rounded-2xl p-0 overflow-hidden">
        {/* Top Branded Receipt Banner */}
        <div className="bg-gradient-to-br from-indigo-600/15 via-background to-emerald-500/10 border-b border-border/60 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="Lonkind" className="h-9 w-9 rounded-xl shadow-sm" />
              <div>
                <p className="text-xs font-black tracking-wider uppercase text-foreground">
                  Lonkind Technologies
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {receipt.kind === 'payout'
                    ? 'Official Creator Payout Receipt'
                    : 'Official Payment Receipt'}
                </p>
              </div>
            </div>
            <Badge variant="outline" className={`text-[10px] font-bold gap-1 ${badge.className}`}>
              {badge.icon === 'ok' ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : badge.icon === 'fail' ? (
                <AlertCircle className="h-3 w-3" />
              ) : (
                <Clock className="h-3 w-3" />
              )}
              {badge.label}
            </Badge>
          </div>

          <DialogHeader className="text-left space-y-0.5">
            <DialogTitle className="text-xl font-black tracking-tight flex items-center gap-2">
              {receipt.kind === 'payout' ? (
                <>
                  <Gem className="h-5 w-5 text-emerald-500 shrink-0" />
                  <span>{fmtMoney(receipt.netPayoutAmount)}</span>
                </>
              ) : receipt.coinsCredited ? (
                <>
                  <Coins className="h-5 w-5 text-amber-500 shrink-0" />
                  <span>
                    {receipt.coinsCredited > 0 ? '+' : ''}
                    {receipt.coinsCredited.toLocaleString()} Coins
                  </span>
                </>
              ) : (
                <>
                  <Receipt className="h-5 w-5 text-primary shrink-0" />
                  <span>{fmtMoney(receipt.amountPaid)}</span>
                </>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {receipt.title} • {receipt.formattedDate || 'Recent transaction'}
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Structured Financial Breakdown */}
        <div className="p-5 space-y-4">
          <div className="rounded-xl border border-border/70 bg-muted/25 divide-y divide-border/50 text-xs">
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
              <span className="text-muted-foreground">Receipt Ref</span>
              <button
                type="button"
                onClick={handleCopyRef}
                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-foreground hover:text-primary"
                title="Copy receipt reference"
              >
                <span className="max-w-[175px] truncate">{receipt.reference}</span>
                {copiedRef ? (
                  <Check className="h-3 w-3 text-emerald-500 shrink-0" />
                ) : (
                  <Copy className="h-3 w-3 text-muted-foreground shrink-0" />
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
              <span className="text-muted-foreground">Account Holder</span>
              <span className="font-semibold text-foreground text-right">
                {receipt.accountHolderName}
                {receipt.accountHandle ? ` (@${receipt.accountHandle})` : ''}
              </span>
            </div>

            {receipt.kind === 'payout' ? (
              <>
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-muted-foreground">Diamonds Converted</span>
                  <span className="font-semibold text-foreground">
                    {(receipt.diamondAmount || 0).toLocaleString()} Diamonds
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-muted-foreground">Gross Withdrawal Value</span>
                  <span className="font-semibold text-foreground">{fmtMoney(receipt.grossAmount)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-muted-foreground">
                    Platform &amp; Gateway Fee ({receipt.platformFeePercent ?? 25}%)
                  </span>
                  <span className="font-semibold text-rose-500">-{fmtMoney(receipt.platformFee)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-500/5">
                  <span className="font-bold text-foreground">Net Payout Amount</span>
                  <span className="font-black text-emerald-600 dark:text-emerald-400">
                    {fmtMoney(receipt.netPayoutAmount)}
                  </span>
                </div>
                {receipt.bankName && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <Building2 className="h-3.5 w-3.5" /> Bank / Provider
                    </span>
                    <span className="font-semibold text-foreground text-right">{receipt.bankName}</span>
                  </div>
                )}
                {receipt.beneficiaryName && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="text-muted-foreground">Beneficiary Name</span>
                    <span className="font-semibold text-foreground text-right">
                      {receipt.beneficiaryName}
                    </span>
                  </div>
                )}
                {receipt.accountNumber && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="text-muted-foreground">Destination Account</span>
                    <span className="font-mono font-semibold text-foreground">
                      {maskAccountNumber(receipt.accountNumber)}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <>
                {receipt.description && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="text-muted-foreground">Details</span>
                    <span className="font-semibold text-foreground text-right max-w-[210px]">
                      {receipt.description}
                    </span>
                  </div>
                )}
                {typeof receipt.baseCoins === 'number' && receipt.baseCoins > 0 && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="text-muted-foreground">Base Coins</span>
                    <span className="font-semibold text-foreground">
                      {receipt.baseCoins.toLocaleString()} Coins
                    </span>
                  </div>
                )}
                {typeof receipt.bonusCoins === 'number' && receipt.bonusCoins > 0 && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="text-muted-foreground">First-Time Bonus (+20%)</span>
                    <span className="font-semibold text-emerald-500">
                      +{receipt.bonusCoins.toLocaleString()} Coins
                    </span>
                  </div>
                )}
                {typeof receipt.amountPaid === 'number' && receipt.amountPaid > 0 && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-500/5">
                    <span className="font-bold text-foreground">Amount Paid</span>
                    <span className="font-black text-foreground">{fmtMoney(receipt.amountPaid)}</span>
                  </div>
                )}
              </>
            )}

            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
              <span className="text-muted-foreground">Payment Rail</span>
              <span className="font-semibold text-foreground capitalize">{receipt.gateway}</span>
            </div>
          </div>

          {/* Trust & Audit Footer */}
          <div className="rounded-xl bg-muted/35 border border-border/50 px-3 py-2.5 flex items-start gap-2 text-[11px] text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
            <span>
              Recorded in the Lonkind Double-Entry Ledger. For billing or payout inquiries, email{' '}
              <strong className="text-foreground">support@lonkind.com</strong> with your receipt ref.
            </span>
          </div>

          {/* Receipt Actions */}
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopySummary}
              className="rounded-xl h-9 font-bold gap-1.5"
            >
              <Copy className="h-3.5 w-3.5" /> Copy Receipt
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handlePrintPdf}
              className="rounded-xl h-9 font-bold gap-1.5"
            >
              <Printer className="h-3.5 w-3.5" /> Print / Save PDF
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
