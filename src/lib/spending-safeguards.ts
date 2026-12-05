import { FieldValue, Firestore } from 'firebase-admin/firestore';

export interface SpendingSafeguardsConfig {
  /** Optional user-defined daily Coin spending cap (`null` = disabled) */
  dailyCoinLimit: number | null;
  /** Require explicit confirmation dialog in UI above this Coin amount (default: 1000) */
  confirmAboveCoins: number;
  /** Lock all outgoing paid coin spending temporarily */
  spendingLocked: boolean;
  updatedAt?: string | null;
}

export const DEFAULT_SPENDING_SAFEGUARDS: SpendingSafeguardsConfig = {
  dailyCoinLimit: null,
  confirmAboveCoins: 1000,
  spendingLocked: false,
  updatedAt: null,
};

export function getUtcDateBucket(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10); // YYYY-MM-DD
}

export interface SpendingCheckResult {
  allowed: boolean;
  error?: string;
  code?: 'SPENDING_LOCKED' | 'DAILY_SPEND_LIMIT_EXCEEDED';
  dailyLimit?: number | null;
  spentToday?: number;
  remainingToday?: number | null;
}

/**
 * Pure validator for user-configured spending safeguards.
 */
export function evaluateSpendingSafeguard(params: {
  config: SpendingSafeguardsConfig;
  spentTodayCoins: number;
  requestedCoins: number;
}): SpendingCheckResult {
  const { config, spentTodayCoins, requestedCoins } = params;
  const safeSpent = Math.max(0, Math.floor(Number(spentTodayCoins || 0)));
  const safeReq = Math.max(0, Math.floor(Number(requestedCoins || 0)));

  if (config.spendingLocked) {
    return {
      allowed: false,
      code: 'SPENDING_LOCKED',
      error:
        'Coin spending is currently paused in your Spending Safeguards. Unlock it in Wallet > Eligibility & Protection to continue.',
      dailyLimit: config.dailyCoinLimit,
      spentToday: safeSpent,
      remainingToday: 0,
    };
  }

  if (
    typeof config.dailyCoinLimit === 'number' &&
    Number.isFinite(config.dailyCoinLimit) &&
    config.dailyCoinLimit > 0
  ) {
    const remaining = Math.max(0, config.dailyCoinLimit - safeSpent);
    if (safeSpent + safeReq > config.dailyCoinLimit) {
      return {
        allowed: false,
        code: 'DAILY_SPEND_LIMIT_EXCEEDED',
        error: `This transaction (${safeReq.toLocaleString()} Coins) exceeds your daily spending safeguard (${config.dailyCoinLimit.toLocaleString()} Coins/day; ${remaining.toLocaleString()} Coins remaining today).`,
        dailyLimit: config.dailyCoinLimit,
        spentToday: safeSpent,
        remainingToday: remaining,
      };
    }
    return {
      allowed: true,
      dailyLimit: config.dailyCoinLimit,
      spentToday: safeSpent,
      remainingToday: remaining - safeReq,
    };
  }

  return {
    allowed: true,
    dailyLimit: null,
    spentToday: safeSpent,
    remainingToday: null,
  };
}

/**
 * Reads the user's spending safeguards and current UTC-day coin expenditure.
 */
export async function getUserSpendingSafeguards(
  db: Firestore,
  uid: string
): Promise<{ config: SpendingSafeguardsConfig; spentTodayCoins: number; dateBucket: string }> {
  const dateBucket = getUtcDateBucket();
  const [configSnap, trackerSnap] = await Promise.all([
    db.collection('users').doc(uid).collection('settings').doc('spending_safeguards').get(),
    db.collection('users').doc(uid).collection('private').doc('daily_spend_tracker').get(),
  ]);

  const rawCfg = configSnap.exists ? configSnap.data() || {} : {};
  const config: SpendingSafeguardsConfig = {
    dailyCoinLimit:
      typeof rawCfg.dailyCoinLimit === 'number' && rawCfg.dailyCoinLimit > 0
        ? Math.floor(rawCfg.dailyCoinLimit)
        : null,
    confirmAboveCoins:
      typeof rawCfg.confirmAboveCoins === 'number' && rawCfg.confirmAboveCoins >= 50
        ? Math.floor(rawCfg.confirmAboveCoins)
        : DEFAULT_SPENDING_SAFEGUARDS.confirmAboveCoins,
    spendingLocked: rawCfg.spendingLocked === true,
    updatedAt: rawCfg.updatedAt?.toDate?.()?.toISOString?.() || null,
  };

  const rawTracker = trackerSnap.exists ? trackerSnap.data() || {} : {};
  const spentTodayCoins =
    rawTracker.dateBucket === dateBucket ? Math.max(0, Math.floor(Number(rawTracker.coinsSpent || 0))) : 0;

  return { config, spentTodayCoins, dateBucket };
}

/**
 * Enforces user-configured spending safeguards before a coin debit executes.
 */
export async function assertSpendingSafeguardsForCoins(
  db: Firestore,
  uid: string,
  requestedCoins: number
): Promise<SpendingCheckResult> {
  try {
    const { config, spentTodayCoins } = await getUserSpendingSafeguards(db, uid);
    return evaluateSpendingSafeguard({ config, spentTodayCoins, requestedCoins });
  } catch (err) {
    console.warn('[SpendingSafeguards] Check warning:', err);
    return { allowed: true };
  }
}

/**
 * Records completed coin spend in the user's daily tracker (best-effort atomic increment).
 */
export async function recordDailyCoinSpend(
  db: Firestore,
  uid: string,
  coinsSpent: number
): Promise<void> {
  const safeCoins = Math.floor(Number(coinsSpent || 0));
  if (!uid || safeCoins <= 0) return;

  const dateBucket = getUtcDateBucket();
  const trackerRef = db.collection('users').doc(uid).collection('private').doc('daily_spend_tracker');

  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(trackerRef);
      const data = snap.exists ? snap.data() || {} : {};
      const prev = data.dateBucket === dateBucket ? Math.max(0, Math.floor(Number(data.coinsSpent || 0))) : 0;
      tx.set(
        trackerRef,
        {
          dateBucket,
          coinsSpent: prev + safeCoins,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });
  } catch (err) {
    console.warn('[SpendingSafeguards] Failed to update daily spend tracker:', err);
  }
}
