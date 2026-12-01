'use client';

import React, { useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import {
  Check,
  Loader2,
  Sparkles,
  UserPlus,
  Users,
  X,
  ArrowRight,
} from 'lucide-react';
import { db } from '@/lib/firebase';
import { EXPLORE_TOPICS, type ExploreTopicId } from '@/lib/recommendation-engine';
import { recommendationTracker } from '@/lib/recommendation-tracker';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { toast } from '@/hooks/use-toast';
import type { CurrentUser, SuggestedUser } from './social-dashboard';

const DAY1_KEY_PREFIX = 'lk-day1-v1:';

export function isDayOneOnboardingDismissedLocally(uid?: string | null): boolean {
  if (!uid || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(`${DAY1_KEY_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

function markDayOneOnboardingDismissedLocally(uid: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${DAY1_KEY_PREFIX}${uid}`, '1');
  } catch {
    // Ignore storage quota errors
  }
}

const SELECTABLE_TOPICS = EXPLORE_TOPICS.filter((t) => t.id !== 'all');

export interface DayOneOnboardingCardProps {
  currentUser: CurrentUser;
  suggestions: SuggestedUser[];
  sentRequests: Set<string>;
  onAddFriend: (targetUser: SuggestedUser) => Promise<void> | void;
  onComplete: () => void;
}

/**
 * Fast, non-blocking 15-second Day-1 Interest & Creator Picker shown once at the top
 * of the Home Feed for brand-new accounts to personalize their feed immediately.
 */
export function DayOneOnboardingCard({
  currentUser,
  suggestions,
  sentRequests,
  onAddFriend,
  onComplete,
}: DayOneOnboardingCardProps) {
  const [step, setStep] = useState<'topics' | 'creators'>('topics');
  const [selectedTopics, setSelectedTopics] = useState<ExploreTopicId[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  const toggleTopic = (id: ExploreTopicId) => {
    setSelectedTopics((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const persistCompletion = async (topics: ExploreTopicId[]) => {
    setIsSaving(true);
    markDayOneOnboardingDismissedLocally(currentUser.uid);
    try {
      if (topics.length > 0) {
        await recommendationTracker.updatePreferences(currentUser.uid, {
          explicitTopics: topics,
          personalizationEnabled: true,
        });
      }
      await setDoc(
        doc(db, 'users', currentUser.uid),
        {
          ...(topics.length > 0 ? { interests: topics } : {}),
          onboardingPersonalizationDone: true,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {});
    } finally {
      setIsSaving(false);
      onComplete();
    }
  };

  const handleTopicsNext = async () => {
    if (suggestions.length > 0) {
      // Persist selected topics immediately in background and show optional 1-tap creators
      if (selectedTopics.length > 0) {
        recommendationTracker
          .updatePreferences(currentUser.uid, {
            explicitTopics: selectedTopics,
            personalizationEnabled: true,
          })
          .catch(() => {});
      }
      setStep('creators');
    } else {
      await persistCompletion(selectedTopics);
      if (selectedTopics.length > 0) {
        toast({
          title: 'Feed Personalized!',
          description: 'Your Lonkind feed & Explore tabs are tuned to your interests.',
        });
      }
    }
  };

  const handleFinish = async () => {
    await persistCompletion(selectedTopics);
    toast({
      title: 'You’re All Set!',
      description: 'Your Lonkind feed is personalized and ready.',
    });
  };

  const handleSkip = async () => {
    await persistCompletion([]);
  };

  return (
    <Card className="rounded-2xl border-indigo-500/30 bg-gradient-to-br from-indigo-500/[0.08] via-card to-cyan-500/[0.05] shadow-sm overflow-hidden lonkind-view-enter">
      <CardContent className="p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-500 dark:text-indigo-400">
              <Sparkles className="h-3.5 w-3.5" />
              {step === 'topics' ? 'Step 1 of 2 • Personalize Lonkind' : 'Step 2 of 2 • Discover People'}
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-foreground leading-tight">
              {step === 'topics'
                ? 'What are you into?'
                : 'Connect with creators & friends'}
            </h3>
            <p className="text-xs text-muted-foreground">
              {step === 'topics'
                ? 'Pick a few topics so your Home Feed and Explore tab match your vibe from Day 1.'
                : 'Tap Connect on anyone you want to follow — you can always change this later.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSkip}
            disabled={isSaving}
            aria-label="Dismiss onboarding card"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {step === 'topics' ? (
          <>
            <div className="flex flex-wrap gap-2">
              {SELECTABLE_TOPICS.map((topic) => {
                const active = selectedTopics.includes(topic.id);
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => toggleTopic(topic.id)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all active:scale-[0.95] ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm shadow-indigo-500/25'
                        : 'bg-background/80 text-foreground border-border/70 hover:border-indigo-400/60 hover:bg-accent/60'
                    }`}
                  >
                    {active && <Check className="h-3 w-3 shrink-0" />}
                    {topic.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleSkip}
                disabled={isSaving}
                className="text-xs text-muted-foreground"
              >
                Skip for now
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleTopicsNext}
                disabled={isSaving || selectedTopics.length === 0}
                className="rounded-xl font-bold gap-1.5 px-4"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <>
                    Continue ({selectedTopics.length})
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-2">
              {suggestions.slice(0, 5).map((person) => {
                const isSent = sentRequests.has(person.uid);
                return (
                  <div
                    key={person.uid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar className="h-9 w-9 border border-border/60 shrink-0">
                        <AvatarImage src={person.avatarUrl} alt={person.name} />
                        <AvatarFallback className="text-xs font-bold">
                          {(person.name || 'U').charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{person.name}</p>
                        <p className="text-[11px] text-muted-foreground truncate">@{person.handle}</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={isSent ? 'secondary' : 'outline'}
                      disabled={isSent}
                      onClick={() => onAddFriend(person)}
                      className="h-8 rounded-lg text-xs font-semibold gap-1 shrink-0"
                    >
                      {isSent ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                          Sent
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-3.5 w-3.5" />
                          Connect
                        </>
                      )}
                    </Button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep('topics')}
                disabled={isSaving}
                className="text-xs text-muted-foreground"
              >
                Back to Topics
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleFinish}
                disabled={isSaving}
                className="rounded-xl font-bold gap-1.5 px-4"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Users className="h-3.5 w-3.5" />
                )}
                Finish &amp; Explore
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
