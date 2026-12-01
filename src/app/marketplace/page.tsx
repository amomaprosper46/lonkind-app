'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CreatorMonetizationHub } from '@/components/social/creator-monetization-hub';

export default function CreatorMarketplacePage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-5xl mx-auto px-4 py-6 space-y-5">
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

        <CreatorMonetizationHub />
      </div>
    </div>
  );
}
