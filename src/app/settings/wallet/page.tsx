'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { Wallet, ShieldCheck } from 'lucide-react';
import { useSettingsContext } from '../settings-context';
import { WalletBalanceSkeleton } from '@/components/ui/skeletons';

const WalletView = dynamic(() => import('@/components/social/wallet-view'), {
  ssr: false,
  loading: () => <WalletBalanceSkeleton />,
});

export default function SettingsWalletPage() {
  const { currentUser } = useSettingsContext();
  if (!currentUser) return null;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border/60 bg-gradient-to-r from-slate-900/95 via-emerald-950/30 to-slate-900/95 p-5 shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Creator Monetization &amp; Finance
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2 mt-0.5 text-white">
              <Wallet className="h-5 w-5 text-emerald-400" />
              Creator Dashboard &amp; Wallet
            </h1>
            <p className="text-xs text-slate-300 mt-1">
              Verified earnings analytics, global payments, transparent payouts, downloadable statements, and spending safeguards.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Server-Verified Double-Entry Ledger
          </div>
        </div>
      </div>

      <WalletView currentUser={currentUser} />
    </div>
  );
}
