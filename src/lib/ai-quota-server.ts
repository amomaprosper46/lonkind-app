import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { getUtcDayKey, resolveProEntitlements } from '@/lib/pro-membership';

export interface DailyAiQuotaResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  isPro: boolean;
  tier: 'free' | 'pro' | 'super_admin';
  error?: string;
}

/**
 * Atomically checks and increments a signed-in user's daily Lonki AI usage counter
 * in Firestore (`ai_daily_quotas/{uid}_{YYYY-MM-DD}`).
 * Protects Gemini API spend while rewarding Lonkind Pro members with 10x daily quota.
 */
export async function consumeDailyLonkiAiQuota(
  uid: string,
  feature:
    | 'assistant'
    | 'personal_ai'
    | 'tool_ideas'
    | 'tool_translate_text'
    | 'tool_translate_image'
): Promise<DailyAiQuotaResult> {
  const dayKey = getUtcDayKey();
  const userRef = adminDb.collection('users').doc(uid);
  const quotaRef = adminDb.collection('ai_daily_quotas').doc(`${uid}_${dayKey}`);

  return adminDb.runTransaction(async (tx) => {
    const [userSnap, quotaSnap] = await Promise.all([tx.get(userRef), tx.get(quotaRef)]);
    const entitlements = resolveProEntitlements(userSnap.exists ? userSnap.data() : null);
    const currentUsed = quotaSnap.exists ? Number(quotaSnap.data()?.count || 0) : 0;

    if (currentUsed >= entitlements.dailyAiLimit) {
      return {
        allowed: false,
        used: currentUsed,
        limit: entitlements.dailyAiLimit,
        remaining: 0,
        isPro: entitlements.isPro,
        tier: entitlements.tier,
        error: entitlements.isPro
          ? `You have reached today's Lonkind Pro AI limit (${entitlements.dailyAiLimit}/${entitlements.dailyAiLimit}). Your quota resets at midnight UTC.`
          : `You have used all ${entitlements.dailyAiLimit} free Lonki AI messages for today. Upgrade to Lonkind Pro for 150 daily AI messages and lower creator payout fees!`,
      };
    }

    const nextUsed = currentUsed + 1;
    tx.set(
      quotaRef,
      {
        uid,
        dayKey,
        count: nextUsed,
        tier: entitlements.tier,
        lastFeature: feature,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return {
      allowed: true,
      used: nextUsed,
      limit: entitlements.dailyAiLimit,
      remaining: Math.max(0, entitlements.dailyAiLimit - nextUsed),
      isPro: entitlements.isPro,
      tier: entitlements.tier,
    };
  });
}

export async function readDailyLonkiAiUsage(uid: string): Promise<{ used: number; dayKey: string }> {
  const dayKey = getUtcDayKey();
  const snap = await adminDb.collection('ai_daily_quotas').doc(`${uid}_${dayKey}`).get();
  return {
    used: snap.exists ? Number(snap.data()?.count || 0) : 0,
    dayKey,
  };
}
