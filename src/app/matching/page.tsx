'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import CreatorMatchingView from '@/components/social/creator-matching-view';

export default function CreatorMatchingPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-5xl mx-auto px-4 py-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <Link href="/">
            <Button variant="ghost" size="sm" className="rounded-xl gap-1.5">
              <ArrowLeft className="h-4 w-4" /> Back to Lonkind
            </Button>
          </Link>
          <Link href="/?view=live">
            <Button variant="outline" size="sm" className="rounded-xl text-xs font-bold">
              Live Studio →
            </Button>
          </Link>
        </div>

        <CreatorMatchingView />
      </div>
    </div>
  );
}
