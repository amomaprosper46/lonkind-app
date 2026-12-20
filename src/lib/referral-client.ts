'use client';

import { auth } from '@/lib/firebase';
import { normalizeReferralHandle } from '@/lib/referrals';

const PENDING_REF_STORAGE_KEY = 'lonkind_pending_ref_v1';

export function captureReferralFromUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    const rawRef = params.get('ref') || params.get('invite') || '';
    const clean = normalizeReferralHandle(rawRef);
    if (clean) {
      window.localStorage.setItem(PENDING_REF_STORAGE_KEY, clean);
      return clean;
    }
    return window.localStorage.getItem(PENDING_REF_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function getPendingReferralHandle(): string {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeReferralHandle(window.localStorage.getItem(PENDING_REF_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export async function claimPendingReferralIfVerified(): Promise<{
  claimed: boolean;
  referrerHandle?: string;
  inviteeXpAwarded?: number;
}> {
  const pendingRef = getPendingReferralHandle();
  if (!pendingRef || !auth?.currentUser) return { claimed: false };

  try {
    const token = await auth.currentUser.getIdToken();
    if (!token) return { claimed: false };

    const res = await fetch('/api/referrals/claim', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ referrerHandle: pendingRef }),
    });

    if (res.ok) {
      const json = await res.json().catch(() => ({}));
      try {
        window.localStorage.removeItem(PENDING_REF_STORAGE_KEY);
      } catch {}
      return {
        claimed: true,
        referrerHandle: json.referrerHandle,
        inviteeXpAwarded: json.inviteeXpAwarded,
      };
    }

    // Clear permanently if terminal status (self-referral, already claimed, invalid handle)
    if (res.status === 400 || res.status === 404 || res.status === 409) {
      try {
        window.localStorage.removeItem(PENDING_REF_STORAGE_KEY);
      } catch {}
    }
  } catch {
    // Non-blocking retry on next load
  }

  return { claimed: false };
}
