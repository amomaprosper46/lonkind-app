'use client';

import React from 'react';
import { CreatorVipClubsView } from '@/components/social/creator-monetization-hub';

export default function SettingsCreatorVipPage() {
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-black tracking-tight">Creator VIP Clubs</h1>
        <p className="text-xs sm:text-sm text-muted-foreground">
          Launch your monthly VIP Club (keep 80% in withdrawable Diamonds) or manage your fan memberships.
        </p>
      </div>
      <CreatorVipClubsView />
    </div>
  );
}
