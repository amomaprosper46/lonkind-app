'use client';

import React, { useState } from 'react';
import { Award, Lock, CheckCircle2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { resolveProfileBadges, type BadgeProfileInput } from '@/lib/profile-badges';
import { cn } from '@/lib/utils';

export function ProfileBadgesBar({
  profile,
  postCount,
  isCurrentUser,
}: {
  profile: BadgeProfileInput;
  postCount?: number;
  isCurrentUser?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const allBadges = resolveProfileBadges(profile, postCount);
  const earnedBadges = allBadges.filter((b) => b.earned);

  if (earnedBadges.length === 0 && !isCurrentUser) {
    return null;
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-center md:justify-start gap-1.5 pt-1">
        {earnedBadges.map((badge) => (
          <button
            key={badge.id}
            type="button"
            onClick={() => setOpen(true)}
            title={badge.description}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-transform hover:scale-105',
              badge.toneClass
            )}
          >
            <span>{badge.emoji}</span>
            <span>{badge.label}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/50 px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <Award className="h-3 w-3" />
          <span>
            {isCurrentUser
              ? `Badges (${earnedBadges.length}/${allBadges.length})`
              : 'All Badges'}
          </span>
        </button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Award className="h-5 w-5 text-primary" />
              Profile Badges &amp; Achievements
            </DialogTitle>
            <DialogDescription className="text-xs">
              {isCurrentUser
                ? 'Track earned badges and unlock new milestones across Lonkind.'
                : 'Verified achievements and milestones earned on Lonkind.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 py-2">
            {allBadges
              .filter((b) => isCurrentUser || b.earned)
              .map((badge) => (
                <div
                  key={badge.id}
                  className={cn(
                    'rounded-xl border p-3 space-y-1.5 transition-colors',
                    badge.earned
                      ? 'bg-card border-border/80'
                      : 'bg-muted/30 border-border/40 opacity-75'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold',
                        badge.earned ? badge.toneClass : 'bg-muted text-muted-foreground border-border'
                      )}
                    >
                      <span>{badge.emoji}</span>
                      <span>{badge.label}</span>
                    </span>
                    {badge.earned ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Lock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground leading-snug">
                    {badge.earned ? badge.description : badge.howToEarn}
                  </p>
                  {!badge.earned && badge.progressText && (
                    <p className="text-[10px] font-semibold text-primary">
                      Progress: {badge.progressText}
                    </p>
                  )}
                </div>
              ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
