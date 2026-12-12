'use client';

import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useUserSettings } from '@/lib/settings-schema';
import {
  DisplayMediaAndCacheGroupCard,
  PrivacyAndActivityGroupCard,
} from '@/components/social/personal-preferences-controls';
import { SettingsRowSkeleton } from '@/components/ui/skeletons';
import { useSettingsContext } from '../settings-context';

export default function PersonalPreferencesPage() {
  const { currentUser } = useSettingsContext();
  const { settings, isSaving, updateSettings } = useUserSettings(currentUser?.uid);

  if (!currentUser) {
    return <SettingsRowSkeleton count={4} />;
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-5 w-5 text-indigo-400" />
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
            Personal Settings, Display &amp; Media
          </h1>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          Privacy, activity status, dark mode, advanced media quality, and cache controls organized together.
        </p>
      </div>

      <PrivacyAndActivityGroupCard
        settings={settings}
        isSaving={isSaving}
        updateSettings={updateSettings}
      />

      <DisplayMediaAndCacheGroupCard
        settings={settings}
        isSaving={isSaving}
        updateSettings={updateSettings}
      />
    </div>
  );
}
