'use client';

import { postAuthedJson } from '@/lib/authed-fetch';

const STORAGE_PREFIX = 'lonkind_viewed_posts_v1_';
const MAX_LOCAL_HISTORY = 500;

const inMemoryViewedKeys = new Set<string>();

function readLocalViewedIds(uid: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v) => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveLocalViewedId(uid: string, postId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = Array.from(readLocalViewedIds(uid)).filter((id) => id !== postId);
    existing.push(postId);
    const trimmed = existing.slice(-MAX_LOCAL_HISTORY);
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Records at most ONE unique view per signed-in user per post (excluding the post author).
 * Uses persistent per-user storage + server Firestore `unique_views/{uid}` transaction
 * so revisiting or refreshing a post never increments view counts multiple times.
 */
export function submitUniquePostView(params: {
  uid?: string | null;
  authorUid?: string | null;
  postId?: string | null;
  isGuest?: boolean;
  onCounted?: () => void;
}): void {
  const { uid, authorUid, postId, isGuest, onCounted } = params;
  if (!uid || !postId || isGuest) return;
  if (authorUid && authorUid === uid) return;

  const sessionKey = `${uid}:${postId}`;
  if (inMemoryViewedKeys.has(sessionKey)) return;

  const localViewed = readLocalViewedIds(uid);
  if (localViewed.has(postId)) {
    inMemoryViewedKeys.add(sessionKey);
    return;
  }

  inMemoryViewedKeys.add(sessionKey);

  void postAuthedJson<{
    success?: boolean;
    counted?: boolean;
    skippedDuplicateView?: boolean;
    skippedAuthorView?: boolean;
  }>('/api/engagement', { action: 'view', postId })
    .then((res) => {
      if (!res.ok || !res.data) {
        inMemoryViewedKeys.delete(sessionKey);
        return;
      }
      if (res.data.counted === true || res.data.skippedDuplicateView === true) {
        saveLocalViewedId(uid, postId);
      }
      if (res.data.counted === true) {
        onCounted?.();
      }
    })
    .catch(() => {
      inMemoryViewedKeys.delete(sessionKey);
    });
}
