import { Firestore } from 'firebase-admin/firestore';
import {
  describePayoutStatus,
  DIAMOND_PAYOUT_RATE,
  getRegionByCurrency,
  type NormalizedPayoutStatus,
} from '@/lib/monetization-regions';
import { resolveProEntitlements } from '@/lib/pro-membership';

export type RevenueSourceKey =
  | 'live_gift'
  | 'post_tip'
  | 'vip_unlock'
  | 'vip_subscription'
  | 'marketplace';

export type AnalyticsGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface UnifiedEarningRow {
  id: string;
  source: RevenueSourceKey;
  sourceLabel: string;
  fromUserName: string;
  title: string;
  emoji: string;
  grossCoins: number;
  platformFeeCoins: number;
  diamondsEarned: number;
  grossFiat: number;
  netFiat: number;
  currency: string;
  status: 'available';
  createdAtMs: number;
  createdAt: string;
}

export interface UnifiedPayoutRow {
  id: string;
  reference: string;
  diamondAmount: number;
  grossAmount: number;
  platformFee: number;
  platformFeeRate: number;
  amount: number;
  currency: string;
  country: string;
  corridorMode: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  routingCodeMasked: string | null;
  accountName: string;
  gateway: string;
  rawStatus: string;
  status: NormalizedPayoutStatus;
  statusLabel: string;
  statusDescription: string;
  statusTone: 'amber' | 'sky' | 'emerald' | 'rose' | 'slate';
  failureReason: string | null;
  createdAtMs: number;
  createdAt: string;
}

export interface UnifiedPurchaseRow {
  id: string;
  type: string;
  coinsAdded: number;
  baseCoins: number;
  bonusCoins: number;
  amount: number;
  currency: string;
  gateway: string;
  description: string;
  status: string;
  createdAtMs: number;
  createdAt: string;
}

export interface ChartBucketPoint {
  bucketKey: string;
  label: string;
  diamonds: number;
  grossFiat: number;
  netFiat: number;
  count: number;
}

export interface SourceBreakdownItem {
  source: RevenueSourceKey;
  label: string;
  diamonds: number;
  netFiat: number;
  count: number;
  sharePercent: number;
}

export const REVENUE_SOURCE_LABELS: Record<RevenueSourceKey, string> = {
  live_gift: 'Live Stream Gifts',
  post_tip: 'Post & Profile Tips',
  vip_unlock: 'VIP Post Unlocks',
  vip_subscription: 'VIP Club Subscriptions',
  marketplace: 'Digital Marketplace',
};

export function toMillis(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.toDate === 'function') return val.toDate().getTime();
  if (typeof val._seconds === 'number') return val._seconds * 1000;
  return 0;
}

function classifyGiftSource(data: Record<string, any>): RevenueSourceKey {
  const explicit = String(data.revenueSource || '').toLowerCase();
  if (explicit === 'live_gift') return 'live_gift';
  if (explicit === 'vip_unlock') return 'vip_unlock';
  if (explicit === 'post_tip' || explicit === 'direct_gift') return 'post_tip';

  const giftName = String(data.giftName || '').toLowerCase();
  if (giftName.includes('vip post unlock')) return 'vip_unlock';
  if (data.streamId || data.spaceId || data.roomId) return 'live_gift';
  return 'post_tip';
}

function getIsoWeekKey(date: Date): { key: string; label: string } {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() - day + 1); // Monday start
  const key = utc.toISOString().slice(0, 10);
  const label = utc.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return { key, label };
}

/**
 * Aggregates verified earnings into Daily, Weekly, Monthly, or Yearly chart buckets.
 * Pure deterministic function over real Firestore records (zero simulated data).
 */
export function buildEarningsChartSeries(params: {
  earnings: UnifiedEarningRow[];
  granularity: AnalyticsGranularity;
  nowMs?: number;
}): ChartBucketPoint[] {
  const { earnings, granularity } = params;
  const now = new Date(params.nowMs ?? Date.now());
  const buckets = new Map<string, ChartBucketPoint>();

  if (granularity === 'daily') {
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      buckets.set(key, { bucketKey: key, label, diamonds: 0, grossFiat: 0, netFiat: 0, count: 0 });
    }
  } else if (granularity === 'weekly') {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i * 7));
      const { key, label } = getIsoWeekKey(d);
      if (!buckets.has(key)) {
        buckets.set(key, { bucketKey: key, label: `Wk ${label}`, diamonds: 0, grossFiat: 0, netFiat: 0, count: 0 });
      }
    }
  } else if (granularity === 'monthly') {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
      buckets.set(key, { bucketKey: key, label, diamonds: 0, grossFiat: 0, netFiat: 0, count: 0 });
    }
  } else {
    // Yearly: last 4 years through current year
    const currentYear = now.getUTCFullYear();
    for (let y = currentYear - 3; y <= currentYear; y++) {
      const key = String(y);
      buckets.set(key, { bucketKey: key, label: key, diamonds: 0, grossFiat: 0, netFiat: 0, count: 0 });
    }
  }

  for (const row of earnings) {
    if (!row.createdAtMs) continue;
    const d = new Date(row.createdAtMs);
    let key = '';
    if (granularity === 'daily') {
      key = d.toISOString().slice(0, 10);
    } else if (granularity === 'weekly') {
      key = getIsoWeekKey(d).key;
    } else if (granularity === 'monthly') {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    } else {
      key = String(d.getUTCFullYear());
    }

    const existing = buckets.get(key);
    if (existing) {
      existing.diamonds += row.diamondsEarned;
      existing.grossFiat = Number((existing.grossFiat + row.grossFiat).toFixed(2));
      existing.netFiat = Number((existing.netFiat + row.netFiat).toFixed(2));
      existing.count += 1;
    } else if (granularity === 'yearly') {
      buckets.set(key, {
        bucketKey: key,
        label: key,
        diamonds: row.diamondsEarned,
        grossFiat: row.grossFiat,
        netFiat: row.netFiat,
        count: 1,
      });
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.bucketKey.localeCompare(b.bucketKey));
}

export interface LoadCreatorMonetizationParams {
  uid: string;
  currency?: string;
  granularity?: AnalyticsGranularity;
  sourceFilter?: string;
  startDateMs?: number | null;
  endDateMs?: number | null;
}

/**
 * Loads bounded, verified monetization datasets from Firestore and computes
 * KPI totals, chart series, source breakdown, unified earnings, payouts, and purchases.
 */
export async function loadCreatorMonetizationSummary(
  db: Firestore,
  params: LoadCreatorMonetizationParams
) {
  const region = getRegionByCurrency(params.currency || 'NGN');
  const currency = region.currency;
  const diamondRate = DIAMOND_PAYOUT_RATE[currency] || DIAMOND_PAYOUT_RATE.NGN;
  const granularity: AnalyticsGranularity = params.granularity || 'daily';

  const [userSnap, giftsSnap, subsSnap, ordersSnap, payoutsSnap, purchasesSnap] = await Promise.all([
    db.collection('users').doc(params.uid).get(),
    db.collection('gifts').where('toUserId', '==', params.uid).limit(500).get(),
    db.collection('creator_subscriptions').where('creatorUid', '==', params.uid).limit(300).get(),
    db.collection('marketplace_orders').where('creatorUid', '==', params.uid).limit(300).get(),
    db.collection('payoutRequests').where('userId', '==', params.uid).limit(300).get(),
    db.collection('transactions').where('userId', '==', params.uid).limit(200).get(),
  ]);

  const userData = userSnap.exists ? userSnap.data() || {} : {};
  const proEntitlements = resolveProEntitlements(userData);
  const feeRate = proEntitlements.payoutFeeRate;
  const keepRate = proEntitlements.creatorKeepRate;

  const allEarnings: UnifiedEarningRow[] = [];

  // 1. Gifts, Live Stream Gifts & VIP Post Unlocks
  for (const doc of giftsSnap.docs) {
    const d = doc.data();
    const createdAtMs = toMillis(d.time || d.createdAt);
    const diamonds = Math.max(0, Math.floor(Number(d.diamonds ?? d.coins ?? 0)));
    if (diamonds <= 0) continue;
    const source = classifyGiftSource(d);
    const grossFiat = Number((diamonds * diamondRate).toFixed(2));
    const netFiat = Number((grossFiat * keepRate).toFixed(2));

    allEarnings.push({
      id: `gift_${doc.id}`,
      source,
      sourceLabel: REVENUE_SOURCE_LABELS[source],
      fromUserName: String(d.fromUserName || 'Supporter'),
      title: String(d.giftName || (source === 'live_gift' ? 'Live Gift' : 'Creator Tip')),
      emoji: String(d.giftEmoji || (source === 'vip_unlock' ? '🔓' : '🎁')),
      grossCoins: Math.max(diamonds, Math.floor(Number(d.coins ?? diamonds))),
      platformFeeCoins: 0,
      diamondsEarned: diamonds,
      grossFiat,
      netFiat,
      currency,
      status: 'available',
      createdAtMs,
      createdAt: createdAtMs ? new Date(createdAtMs).toISOString() : '',
    });
  }

  // 2. Creator VIP Club Subscriptions (80% Creator Diamonds / 20% Platform Split)
  for (const doc of subsSnap.docs) {
    const d = doc.data();
    const createdAtMs = toMillis(d.renewedAt || d.updatedAt || d.createdAt);
    const monthlyCoins = Math.max(0, Math.floor(Number(d.monthlyCoins || 0)));
    if (monthlyCoins <= 0) continue;
    const creatorDiamonds = Math.floor(monthlyCoins * 0.8);
    const platformFeeCoins = monthlyCoins - creatorDiamonds;
    const grossFiat = Number((creatorDiamonds * diamondRate).toFixed(2));
    const netFiat = Number((grossFiat * keepRate).toFixed(2));

    allEarnings.push({
      id: `sub_${doc.id}`,
      source: 'vip_subscription',
      sourceLabel: REVENUE_SOURCE_LABELS.vip_subscription,
      fromUserName: String(d.subscriberName || 'VIP Member'),
      title: String(d.tierTitle || 'VIP Club Membership'),
      emoji: '👑',
      grossCoins: monthlyCoins,
      platformFeeCoins,
      diamondsEarned: creatorDiamonds,
      grossFiat,
      netFiat,
      currency,
      status: 'available',
      createdAtMs,
      createdAt: createdAtMs ? new Date(createdAtMs).toISOString() : '',
    });
  }

  // 3. Creator Digital Marketplace Orders (90% Creator Diamonds / 10% Platform Split)
  for (const doc of ordersSnap.docs) {
    const d = doc.data();
    const createdAtMs = toMillis(d.createdAt);
    const priceCoins = Math.max(0, Math.floor(Number(d.priceCoins || 0)));
    const creatorDiamonds = Math.max(
      0,
      Math.floor(Number(d.creatorDiamonds ?? Math.floor(priceCoins * 0.9)))
    );
    if (creatorDiamonds <= 0) continue;
    const platformFeeCoins = Math.max(0, Math.floor(Number(d.platformFeeCoins ?? priceCoins - creatorDiamonds)));
    const grossFiat = Number((creatorDiamonds * diamondRate).toFixed(2));
    const netFiat = Number((grossFiat * keepRate).toFixed(2));

    allEarnings.push({
      id: `mkt_${doc.id}`,
      source: 'marketplace',
      sourceLabel: REVENUE_SOURCE_LABELS.marketplace,
      fromUserName: String(d.buyerName || 'Customer'),
      title: String(d.listingTitle || 'Digital Product'),
      emoji: '🛍️',
      grossCoins: priceCoins,
      platformFeeCoins,
      diamondsEarned: creatorDiamonds,
      grossFiat,
      netFiat,
      currency,
      status: 'available',
      createdAtMs,
      createdAt: createdAtMs ? new Date(createdAtMs).toISOString() : '',
    });
  }

  allEarnings.sort((a, b) => b.createdAtMs - a.createdAtMs);

  // 4. Payouts with normalized 5-state tracking
  const payouts: UnifiedPayoutRow[] = payoutsSnap.docs
    .map((doc) => {
      const d = doc.data();
      const createdAtMs = toMillis(d.createdAt || d.updatedAt);
      const failureReason = d.failureReason || d.rejectReason || null;
      const statusInfo = describePayoutStatus(d.status, failureReason);
      const payoutCurrency = String(d.currency || 'NGN').toUpperCase();
      const diamondAmount = Math.max(0, Math.floor(Number(d.diamondAmount || 0)));
      const amount = Number(d.amountPaid ?? d.amount ?? d.amountNaira ?? 0);
      const rateUsed = typeof d.platformFeeRate === 'number' ? d.platformFeeRate : feeRate;
      const grossAmount =
        typeof d.grossAmount === 'number'
          ? d.grossAmount
          : Number((diamondAmount * (DIAMOND_PAYOUT_RATE[payoutCurrency] || 15)).toFixed(2));
      const platformFee =
        typeof d.platformFee === 'number'
          ? d.platformFee
          : Number(Math.max(0, grossAmount - amount).toFixed(2));

      return {
        id: doc.id,
        reference: String(d.reference || doc.id),
        diamondAmount,
        grossAmount,
        platformFee,
        platformFeeRate: rateUsed,
        amount,
        currency: payoutCurrency,
        country: String(d.country || getRegionByCurrency(payoutCurrency).country),
        corridorMode: String(d.corridorMode || getRegionByCurrency(payoutCurrency).payoutMode),
        bankCode: String(d.bankCode || ''),
        bankName: String(d.bankName || d.bankCode || 'Bank Account'),
        accountNumber: String(d.accountNumber || ''),
        routingCodeMasked: d.routingCodeMasked ? String(d.routingCodeMasked) : null,
        accountName: String(d.accountName || ''),
        gateway: String(
          d.gateway ||
            d.payoutMethod ||
            (String(doc.id).startsWith('payout_ps_') ? 'paystack' : 'flutterwave')
        ),
        rawStatus: String(d.status || 'processing'),
        status: statusInfo.normalized,
        statusLabel: statusInfo.label,
        statusDescription: statusInfo.description,
        statusTone: statusInfo.tone,
        failureReason: failureReason ? String(failureReason) : null,
        createdAtMs,
        createdAt: createdAtMs ? new Date(createdAtMs).toISOString() : '',
      };
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  // 5. Purchases & Spend Transactions
  const purchases: UnifiedPurchaseRow[] = purchasesSnap.docs
    .map((doc) => {
      const d = doc.data();
      const createdAtMs = toMillis(d.time || d.createdAt);
      return {
        id: doc.id,
        type: String(d.type || 'coin_purchase'),
        coinsAdded: Number(d.coinsAdded ?? d.coins ?? 0),
        baseCoins: Number(d.baseCoins ?? d.coinsAdded ?? d.coins ?? 0),
        bonusCoins: Number(d.bonusCoins || 0),
        amount: Number(d.amount ?? d.amountNaira ?? 0),
        currency: String(d.currency || 'NGN').toUpperCase(),
        gateway: String(
          d.gateway ||
            d.provider ||
            (String(doc.id).startsWith('flw_tx_') ? 'flutterwave' : 'paystack')
        ),
        description: String(d.description || 'Coin Purchase'),
        status: String(d.status || 'pending'),
        createdAtMs,
        createdAt: createdAtMs ? new Date(createdAtMs).toISOString() : '',
      };
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  // ── Filter earnings for analytics view ────────────────────────────────────
  const sourceFilter =
    params.sourceFilter && params.sourceFilter !== 'all' ? params.sourceFilter : null;
  const filteredEarnings = allEarnings.filter((row) => {
    if (sourceFilter && row.source !== sourceFilter) return false;
    if (params.startDateMs && row.createdAtMs < params.startDateMs) return false;
    if (params.endDateMs && row.createdAtMs > params.endDateMs) return false;
    return true;
  });

  // ── Compute 100% Verified KPI Totals ──────────────────────────────────────
  const availableDiamonds = Math.max(0, Math.floor(Number(userData.diamonds || 0)));
  const availableCoins = Math.max(0, Math.floor(Number(userData.coins || 0)));
  const availableFiatGross = Number((availableDiamonds * diamondRate).toFixed(2));
  const availableFiatNet = Number((availableFiatGross * keepRate).toFixed(2));

  const pendingPayouts = payouts.filter(
    (p) => p.status === 'pending_review' || p.status === 'processing'
  );
  const pendingDiamonds = pendingPayouts.reduce((sum, p) => sum + p.diamondAmount, 0);
  const pendingFiatNet = Number((pendingDiamonds * diamondRate * keepRate).toFixed(2));

  const completedPayouts = payouts.filter((p) => p.status === 'completed');
  const completedPayoutsDiamonds = completedPayouts.reduce((sum, p) => sum + p.diamondAmount, 0);
  const completedPayoutsFiat = Number((completedPayoutsDiamonds * diamondRate * keepRate).toFixed(2));
  const totalFeesPaidFiat = Number((completedPayoutsDiamonds * diamondRate * feeRate).toFixed(2));

  const recordedEarningsDiamonds = allEarnings.reduce((sum, r) => sum + r.diamondsEarned, 0);
  const lifetimeDiamonds = Math.max(
    recordedEarningsDiamonds,
    availableDiamonds + pendingDiamonds + completedPayoutsDiamonds
  );
  const lifetimeFiatGross = Number((lifetimeDiamonds * diamondRate).toFixed(2));
  const lifetimeFiatNet = Number((lifetimeFiatGross * keepRate).toFixed(2));

  // ── Chart Series & Revenue Source Breakdown ───────────────────────────────
  const chartSeries = buildEarningsChartSeries({
    earnings: filteredEarnings,
    granularity,
  });

  const breakdownMap = new Map<RevenueSourceKey, { diamonds: number; netFiat: number; count: number }>();
  (Object.keys(REVENUE_SOURCE_LABELS) as RevenueSourceKey[]).forEach((k) => {
    breakdownMap.set(k, { diamonds: 0, netFiat: 0, count: 0 });
  });
  let filteredTotalDiamonds = 0;
  for (const row of filteredEarnings) {
    const slot = breakdownMap.get(row.source)!;
    slot.diamonds += row.diamondsEarned;
    slot.netFiat = Number((slot.netFiat + row.netFiat).toFixed(2));
    slot.count += 1;
    filteredTotalDiamonds += row.diamondsEarned;
  }

  const sourceBreakdown: SourceBreakdownItem[] = (
    Object.keys(REVENUE_SOURCE_LABELS) as RevenueSourceKey[]
  )
    .map((source) => {
      const slot = breakdownMap.get(source)!;
      return {
        source,
        label: REVENUE_SOURCE_LABELS[source],
        diamonds: slot.diamonds,
        netFiat: slot.netFiat,
        count: slot.count,
        sharePercent:
          filteredTotalDiamonds > 0
            ? Number(((slot.diamonds / filteredTotalDiamonds) * 100).toFixed(1))
            : 0,
      };
    })
    .sort((a, b) => b.diamonds - a.diamonds);

  return {
    currency,
    granularity,
    kpis: {
      availableCoins,
      availableDiamonds,
      availableFiatGross,
      availableFiatNet,
      pendingDiamonds,
      pendingFiatNet,
      pendingPayoutsCount: pendingPayouts.length,
      completedPayoutsDiamonds,
      completedPayoutsFiat,
      completedPayoutsCount: completedPayouts.length,
      lifetimeDiamonds,
      lifetimeFiatGross,
      lifetimeFiatNet,
      filteredDiamonds: filteredTotalDiamonds,
      filteredFiatNet: Number((filteredTotalDiamonds * diamondRate * keepRate).toFixed(2)),
      totalFeesPaidFiat,
      payoutFeeRate: feeRate,
      creatorKeepRate: keepRate,
      isPro: proEntitlements.isPro,
    },
    chartSeries,
    sourceBreakdown,
    earnings: filteredEarnings.slice(0, 150),
    payouts: payouts.slice(0, 100),
    purchases: purchases.slice(0, 100),
    hasMadeFirstPurchase:
      userData.hasMadeFirstPurchase === true ||
      purchases.some((p) => p.type === 'coin_purchase' && p.status === 'success'),
  };
}
