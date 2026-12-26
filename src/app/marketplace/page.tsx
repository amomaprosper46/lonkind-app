'use client';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { ArrowLeft, Compass, Cog, Home, MessageSquare, Store } from 'lucide-react';
import { HybridMarketplaceView } from '@/components/social/hybrid-marketplace-view';

export default function MarketplacePage() {
  return (
    <div className="min-h-screen bg-background pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto px-4 py-4 sm:py-6 space-y-4">
        {/* Clean, Dedicated Marketplace Header (No scattered Pro / VIP tabs) */}
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Lonkind</span>
          </Link>

          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <Cog className="h-3.5 w-3.5" />
            <span>Pro &amp; Creator Settings</span>
          </Link>
        </div>

        <div className="rounded-2xl border border-border/70 bg-gradient-to-r from-emerald-500/10 via-indigo-500/10 to-card p-4 sm:p-5 space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-emerald-500">
            <Store className="h-3.5 w-3.5" />
            <span>Lonkind Marketplace</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">
            Buy &amp; Sell on Lonkind Marketplace
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Discover local items and services via direct DM chat, or sell digital downloads and keep{' '}
            <strong className="text-foreground">90%</strong> in withdrawable Diamonds.
          </p>
        </div>

        <Suspense fallback={null}>
          <HybridMarketplaceView />
        </Suspense>
      </div>

      {/* Matching 5-Item Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-background/95 backdrop-blur-xl border-t border-border/60 shadow-[0_-8px_30px_rgba(0,0,0,0.25)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 items-center max-w-md mx-auto px-1 h-16">
          <Link href="/?view=home" prefetch={true} className="flex items-center justify-center w-full" aria-label="Home">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.92] transition-transform select-none">
              <Home className="h-5 w-5" />
              <span className="text-[10px] leading-tight tracking-tight font-medium whitespace-nowrap">Home</span>
            </div>
          </Link>
          <Link href="/?view=explore" prefetch={true} className="flex items-center justify-center w-full" aria-label="Explore">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.92] transition-transform select-none">
              <Compass className="h-5 w-5" />
              <span className="text-[10px] leading-tight tracking-tight font-medium whitespace-nowrap">Explore</span>
            </div>
          </Link>
          <Link href="/?view=messages" prefetch={true} className="flex items-center justify-center w-full" aria-label="Messages">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.92] transition-transform select-none">
              <MessageSquare className="h-5 w-5" />
              <span className="text-[10px] leading-tight tracking-tight font-medium whitespace-nowrap">Messages</span>
            </div>
          </Link>
          <Link href="/marketplace" prefetch={true} className="flex items-center justify-center w-full" aria-label="Market">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-indigo-400 active:scale-[0.92] transition-transform select-none">
              <span className="absolute -top-1.5 w-6 h-0.5 rounded-full bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.8)]" />
              <Store className="h-5 w-5 scale-110" />
              <span className="text-[10px] leading-tight tracking-tight font-bold text-indigo-400 whitespace-nowrap">Market</span>
            </div>
          </Link>
          <Link href="/settings" prefetch={true} className="flex items-center justify-center w-full" aria-label="Settings">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.92] transition-transform select-none">
              <Cog className="h-5 w-5" />
              <span className="text-[10px] leading-tight tracking-tight font-medium whitespace-nowrap">Settings</span>
            </div>
          </Link>
        </div>
      </nav>
    </div>
  );
}
