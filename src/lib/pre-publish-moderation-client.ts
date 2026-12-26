'use client';

import { auth } from '@/lib/firebase';

export interface PrePublishSafetyClientResult {
  allowed: boolean;
  flaggedForReview: boolean;
  category?: string;
  reason?: string;
}

/**
 * Calls `/api/moderation/pre-check` before publishing a post or comment.
 * Fails open on network errors so normal posting is never broken offline/on hiccups,
 * while strictly blocking responses where `allowed === false`.
 */
export async function runPrePublishSafetyCheck(
  contentType: 'post' | 'comment',
  text: string,
  hasMedia = false
): Promise<PrePublishSafetyClientResult> {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return { allowed: true, flaggedForReview: false };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;

  try {
    const token = await auth?.currentUser?.getIdToken();
    if (!token) {
      return { allowed: true, flaggedForReview: false };
    }

    const res = await fetch('/api/moderation/pre-check', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ contentType, text: trimmed, hasMedia }),
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!res.ok) {
      return { allowed: true, flaggedForReview: false };
    }

    const data = await res.json().catch(() => null);
    if (!data) {
      return { allowed: true, flaggedForReview: false };
    }

    return {
      allowed: data.allowed !== false,
      flaggedForReview: Boolean(data.flaggedForReview),
      category: data.category,
      reason: data.reason,
    };
  } catch {
    return { allowed: true, flaggedForReview: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
