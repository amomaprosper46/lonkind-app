'use client';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { ArrowLeft, Compass, Cog, Home, MessageSquare, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CreatorMonetizationHub } from '@/components/social/creator-monetization-hub';

export default function CreatorMarketplacePage() {
  return (
    <div className="min-h-screen bg-background pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto px-4 py-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <Link href="/">
            <Button variant="ghost" size="sm" className="rounded-xl gap-1.5">
              <ArrowLeft className="h-4 w-4" /> Back to Lonkind
            </Button>
          </Link>
          <Link href="/settings/pro">
            <Button variant="outline" size="sm" className="rounded-xl text-xs font-bold">
              Lonkind Pro Membership →
            </Button>
          </Link>
        </div>

        <Suspense fallback={null}>
          <CreatorMonetizationHub />
        </Suspense>
      </div>

      {/* Matching 5-Item Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-background/95 backdrop-blur-xl border-t border-border/60 shadow-[0_-8px_30px_rgba(0,0,0,0.25)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 items-center max-w-md mx-auto px-2 h-16">
          <Link href="/?view=home" prefetch={true} className="flex items-center justify-center w-full" aria-label="Home">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.92] transition-transform select-none">
              <Home className="h-5 w-5" />
              <span className="text-[10px] leading-none tracking-tight font-medium truncate max-w-full px-0.5">Home</span>
            </div>
          </Link>
          <Link href="/?view=explore" prefetch={true} className="flex items-center justify-center w-full" aria-label="Explore">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.92] transition-transform select-none">
              <Compass className="h-5 w-5" />
              <span className="text-[10px] leading-none tracking-tight font-medium truncate max-w-full px-0.5">Explore</span>
            </div>
          </Link>
          <Link href="/?view=messages" prefetch={true} className="flex items-center justify-center w-full" aria-label="Messages">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.92] transition-transform select-none">
              <MessageSquare className="h-5 w-5" />
              <span className="text-[10px] leading-none tracking-tight font-medium truncate max-w-full px-0.5">Messages</span>
            </div>
          </Link>
          <Link href="/marketplace" prefetch={true} className="flex items-center justify-center w-full" aria-label="Marketplace">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-indigo-400 active:scale-[0.92] transition-transform select-none">
              <span className="absolute -top-1.5 w-6 h-0.5 rounded-full bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.8)]" />
              <Store className="h-5 w-5 scale-110" />
              <span className="text-[10px] leading-none tracking-tight font-bold text-indigo-400 truncate max-w-full px-0.5">Marketplace</span>
            </div>
          </Link>
          <Link href="/settings" prefetch={true} className="flex items-center justify-center w-full" aria-label="Settings">
            <div className="relative flex flex-col items-center justify-center gap-1 py-1.5 w-full rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.92] transition-transform select-none">
              <Cog className="h-5 w-5" />
              <span className="text-[10px] leading-none tracking-tight font-medium truncate max-w-full px-0.5">Settings</span>
            </div>
          </Link>
        </div>
      </nav>
    </div>
  );
}
