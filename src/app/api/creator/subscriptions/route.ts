import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { assertAdultUserForAction } from '@/lib/age-gate-server';
import { assertSpendingSafeguardsForCoins, recordDailyCoinSpend } from '@/lib/spending-safeguards';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';
import {
  buildIdempotencyKey,
  commitDoubleEntryJournalInTx,
  type DoubleEntryLeg,
} from '@/lib/ledger';
import {
  calculateCreatorSubscriptionSplit,
  CREATOR_SUB_DURATION_DAYS,
  CREATOR_SUB_MAX_COINS,
  CREATOR_SUB_MIN_COINS,
  sanitizePerksList,
} from '@/lib/creator-monetization';
import { resolveTimestampMs } from '@/lib/pro-membership';

export const dynamic = 'force-dynamic';

/**
 * GET /api/creator/subscriptions
 * - `?creatorUid=<uid>`: Returns a creator's VIP club tier & whether the signed-in user is subscribed.
 * - `?scope=mine`: Returns the signed-in user's own VIP tier config, subscriber stats, and active memberships.
 * - Default: Lists active Creator VIP Clubs available to join.
 */
export async function GET(req: NextRequest) {
  try {
    const scope = req.nextUrl.searchParams.get('scope') || '';
    const creatorUid = req.nextUrl.searchParams.get('creatorUid') || '';
    let viewerUid = '';
    const authHeader = req.headers.get('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
        viewerUid = decoded.uid;
      } catch {
        // Public browsing stays available
      }
    }

    if (scope === 'mine') {
      if (!viewerUid) {
        return NextResponse.json({ error: 'Please sign in to view your VIP subscriptions.' }, { status: 401 });
      }
      const [myTierSnap, mySubsSnap, myFansSnap] = await Promise.all([
        adminDb.collection('creator_vip_tiers').doc(viewerUid).get(),
        adminDb
          .collection('creator_subscriptions')
          .where('subscriberUid', '==', viewerUid)
          .limit(50)
          .get(),
        adminDb
          .collection('creator_subscriptions')
          .where('creatorUid', '==', viewerUid)
          .limit(100)
          .get(),
      ]);

      const nowMs = Date.now();
      const myMemberships = mySubsSnap.docs.map((d) => {
        const data = d.data();
        const expiresAtMs = resolveTimestampMs(data.expiresAt);
        return {
          id: d.id,
          creatorUid: data.creatorUid,
          creatorName: data.creatorName || 'Creator',
          creatorHandle: data.creatorHandle || 'creator',
          creatorAvatar: data.creatorAvatar || '',
          tierTitle: data.tierTitle || 'VIP Club',
          monthlyCoins: Number(data.monthlyCoins || 0),
          vipGroupId: data.vipGroupId || null,
          active: Boolean(expiresAtMs && expiresAtMs > nowMs),
          expiresAt: expiresAtMs ? new Date(expiresAtMs).toISOString() : null,
        };
      });

      const activeSubscribersCount = myFansSnap.docs.filter((d) => {
        const exp = resolveTimestampMs(d.data().expiresAt);
        return Boolean(exp && exp > nowMs);
      }).length;

      return NextResponse.json({
        myTier: myTierSnap.exists ? { creatorUid: viewerUid, ...myTierSnap.data() } : null,
        activeSubscribersCount,
        myMemberships,
      });
    }

    if (creatorUid) {
      const [tierSnap, subSnap] = await Promise.all([
        adminDb.collection('creator_vip_tiers').doc(creatorUid).get(),
        viewerUid
          ? adminDb.collection('creator_subscriptions').doc(`${creatorUid}_${viewerUid}`).get()
          : Promise.resolve(null),
      ]);
      const nowMs = Date.now();
      const subExpMs = subSnap?.exists ? resolveTimestampMs(subSnap.data()?.expiresAt) : null;
      return NextResponse.json({
        tier: tierSnap.exists ? { creatorUid, ...tierSnap.data() } : null,
        isSubscribed: Boolean(subExpMs && subExpMs > nowMs),
        expiresAt: subExpMs ? new Date(subExpMs).toISOString() : null,
      });
    }

    const tiersSnap = await adminDb
      .collection('creator_vip_tiers')
      .where('enabled', '==', true)
      .limit(30)
      .get();

    const tiers = tiersSnap.docs.map((d) => ({
      creatorUid: d.id,
      ...d.data(),
    }));

    return NextResponse.json({ tiers });
  } catch (err: any) {
    console.error('[GET /api/creator/subscriptions] Error:', err);
    return NextResponse.json({ error: 'Unable to load creator VIP subscriptions.' }, { status: 500 });
  }
}

/**
 * POST /api/creator/subscriptions
 * - `action: 'configure_tier'`: Creator enables/updates their monthly VIP Club pricing & perks.
 * - `action: 'subscribe'`: Fan subscribes to a creator's VIP Club (30 days) via ACID Double-Entry Ledger
 *   (80% Creator Diamonds / 20% Lonkind Platform Revenue).
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'creator/subscriptions');
  if (!appCheck.ok) return appCheck.response;

  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 });
    }
    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const rl = checkRateLimit({
      namespace: 'creator_subs',
      key: uid,
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const body = await req.json().catch(() => null);
    if (!body) return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });

    const action = String(body.action || '');

    if (action === 'configure_tier') {
      const creatorAgeGate = await assertAdultUserForAction(uid, 'creator monetization');
      if (!creatorAgeGate.allowed) {
        return NextResponse.json({ error: creatorAgeGate.error }, { status: 403 });
      }
      const enabled = body.enabled !== false;
      const monthlyCoins = Math.floor(Number(body.monthlyCoins || 0));
      if (monthlyCoins < CREATOR_SUB_MIN_COINS || monthlyCoins > CREATOR_SUB_MAX_COINS) {
        return NextResponse.json(
          {
            error: `Monthly VIP price must be between ${CREATOR_SUB_MIN_COINS.toLocaleString()} and ${CREATOR_SUB_MAX_COINS.toLocaleString()} Coins.`,
          },
          { status: 400 }
        );
      }

      const title = sanitizePlainText(body.title, 60) || 'VIP Inner Circle';
      const description = sanitizePlainText(body.description, 240);
      const perks = sanitizePerksList(body.perks);
      const vipGroupId = sanitizePlainText(body.vipGroupId, 80) || null;

      const userSnap = await adminDb.collection('users').doc(uid).get();
      const userData = userSnap.exists ? userSnap.data()! : {};

      await adminDb
        .collection('creator_vip_tiers')
        .doc(uid)
        .set(
          {
            creatorUid: uid,
            creatorName: userData.name || 'Creator',
            creatorHandle: userData.handle || userData.username || 'creator',
            creatorAvatar: userData.avatarUrl || '',
            enabled,
            monthlyCoins,
            title,
            description,
            perks: perks.length > 0 ? perks : ['Exclusive VIP posts & updates', 'Priority replies & VIP badge'],
            vipGroupId,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

      return NextResponse.json({
        success: true,
        message: enabled
          ? `Your VIP Club "${title}" is live at ${monthlyCoins.toLocaleString()} Coins/month (you keep 80% as Diamonds!).`
          : 'Your VIP Club has been paused.',
      });
    }

    if (action === 'subscribe') {
      const creatorUid = String(body.creatorUid || '').trim();
      if (!creatorUid) {
        return NextResponse.json({ error: 'Creator ID is required.' }, { status: 400 });
      }
      if (creatorUid === uid) {
        return NextResponse.json({ error: 'You cannot subscribe to your own VIP Club.' }, { status: 400 });
      }

      const [fanAgeGate, creatorAgeGate, preTierSnap] = await Promise.all([
        assertAdultUserForAction(uid, 'paid creator subscriptions'),
        assertAdultUserForAction(creatorUid, 'creator monetization'),
        adminDb.collection('creator_vip_tiers').doc(creatorUid).get(),
      ]);
      if (!fanAgeGate.allowed) {
        return NextResponse.json({ error: fanAgeGate.error }, { status: 403 });
      }
      if (!creatorAgeGate.allowed) {
        return NextResponse.json({ error: 'This creator account is not eligible for monetization.' }, { status: 403 });
      }
      if (preTierSnap.exists && preTierSnap.data()?.enabled === true) {
        const spendGuard = await assertSpendingSafeguardsForCoins(
          adminDb,
          uid,
          Number(preTierSnap.data()?.monthlyCoins || 0)
        );
        if (!spendGuard.allowed) {
          return NextResponse.json({ error: spendGuard.error, code: spendGuard.code }, { status: 403 });
        }
      }

      const tierRef = adminDb.collection('creator_vip_tiers').doc(creatorUid);
      const fanRef = adminDb.collection('users').doc(uid);
      const creatorRef = adminDb.collection('users').doc(creatorUid);
      const subRef = adminDb.collection('creator_subscriptions').doc(`${creatorUid}_${uid}`);
      const txRef = adminDb.collection('transactions').doc();
      const nowMs = Date.now();

      let remainingCoins = 0;
      let nextExpiryMs = nowMs;
      let splitSummary = { totalCoins: 0, platformFeeCoins: 0, creatorDiamonds: 0 };

      await adminDb.runTransaction(async (tx) => {
        const [tierSnap, fanSnap, creatorSnap, existingSubSnap] = await Promise.all([
          tx.get(tierRef),
          tx.get(fanRef),
          tx.get(creatorRef),
          tx.get(subRef),
        ]);

        if (!tierSnap.exists || tierSnap.data()?.enabled !== true) {
          throw new Error('TIER_NOT_AVAILABLE');
        }
        if (!fanSnap.exists || !creatorSnap.exists) {
          throw new Error('ACCOUNT_NOT_FOUND');
        }

        const tierData = tierSnap.data()!;
        const split = calculateCreatorSubscriptionSplit(Number(tierData.monthlyCoins || 0));
        splitSummary = split;

        const fanCoinsBefore = Math.floor(Number(fanSnap.data()?.coins || 0));
        if (fanCoinsBefore < split.totalCoins) {
          const err: any = new Error('INSUFFICIENT_COINS');
          err.code = 'INSUFFICIENT_COINS';
          err.requiredCoins = split.totalCoins;
          err.currentCoins = fanCoinsBefore;
          throw err;
        }
        remainingCoins = fanCoinsBefore - split.totalCoins;

        const creatorDiamondsBefore = Number(creatorSnap.data()?.diamonds || 0);
        const creatorDiamondsAfter = creatorDiamondsBefore + split.creatorDiamonds;

        const existingExpMs = existingSubSnap.exists
          ? resolveTimestampMs(existingSubSnap.data()?.expiresAt)
          : null;
        const baseMs = existingExpMs && existingExpMs > nowMs ? existingExpMs : nowMs;
        nextExpiryMs = baseMs + CREATOR_SUB_DURATION_DAYS * 24 * 60 * 60 * 1000;
        const expiresTs = Timestamp.fromMillis(nextExpiryMs);

        const legs: DoubleEntryLeg[] = [
          {
            accountId: uid,
            accountKind: 'USER',
            asset: 'COINS',
            direction: 'DEBIT',
            amount: split.totalCoins,
            balanceBefore: fanCoinsBefore,
            balanceAfter: remainingCoins,
          },
          {
            accountId: 'LONKIND_CREATOR_SUB_FEE_COINS',
            accountKind: 'SYSTEM_TREASURY',
            asset: 'COINS',
            direction: 'CREDIT',
            amount: split.platformFeeCoins,
            balanceBefore: 0,
            balanceAfter: split.platformFeeCoins,
          },
          {
            accountId: 'LONKIND_TREASURY_COINS',
            accountKind: 'SYSTEM_TREASURY',
            asset: 'COINS',
            direction: 'CREDIT',
            amount: split.creatorDiamonds,
            balanceBefore: 0,
            balanceAfter: split.creatorDiamonds,
          },
          {
            accountId: 'LONKIND_TREASURY_DIAMONDS',
            accountKind: 'SYSTEM_TREASURY',
            asset: 'DIAMONDS',
            direction: 'DEBIT',
            amount: split.creatorDiamonds,
            balanceBefore: split.creatorDiamonds,
            balanceAfter: 0,
          },
          {
            accountId: creatorUid,
            accountKind: 'USER',
            asset: 'DIAMONDS',
            direction: 'CREDIT',
            amount: split.creatorDiamonds,
            balanceBefore: creatorDiamondsBefore,
            balanceAfter: creatorDiamondsAfter,
          },
        ];

        commitDoubleEntryJournalInTx(adminDb, tx, {
          journalType: 'CREATOR_SUBSCRIPTION',
          idempotencyKey: buildIdempotencyKey('creator_sub', uid, creatorUid, txRef.id),
          reference: txRef.id,
          actorUid: uid,
          description: `VIP Club subscription to @${tierData.creatorHandle || creatorUid} (${split.totalCoins} Coins: ${split.creatorDiamonds} Creator Diamonds / ${split.platformFeeCoins} Platform Fee)`,
          legs,
          metadata: {
            creatorUid,
            subscriberUid: uid,
            ...split,
          },
        });

        tx.update(fanRef, {
          coins: remainingCoins,
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.update(creatorRef, {
          diamonds: creatorDiamondsAfter,
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.set(
          subRef,
          {
            creatorUid,
            creatorName: tierData.creatorName || creatorSnap.data()?.name || 'Creator',
            creatorHandle: tierData.creatorHandle || creatorSnap.data()?.handle || 'creator',
            creatorAvatar: tierData.creatorAvatar || creatorSnap.data()?.avatarUrl || '',
            subscriberUid: uid,
            subscriberName: fanSnap.data()?.name || 'Member',
            tierTitle: tierData.title || 'VIP Club',
            monthlyCoins: split.totalCoins,
            vipGroupId: tierData.vipGroupId || null,
            status: 'active',
            expiresAt: expiresTs,
            renewedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

        // Auto-add subscriber to creator's VIP Group if configured
        if (tierData.vipGroupId) {
          tx.set(
            adminDb.collection('groups').doc(String(tierData.vipGroupId)),
            {
              members: FieldValue.arrayUnion(uid),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }

        tx.set(txRef, {
          userId: uid,
          creatorUid,
          type: 'creator_subscription',
          status: 'completed',
          coins: -split.totalCoins,
          creatorDiamonds: split.creatorDiamonds,
          platformFeeCoins: split.platformFeeCoins,
          description: `Joined ${tierData.creatorName || 'Creator'}'s ${tierData.title || 'VIP Club'} (30 days)`,
          time: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });

        // Notify creator
        tx.set(creatorRef.collection('notifications').doc(), {
          type: 'vip_subscriber',
          senderId: uid,
          senderName: fanSnap.data()?.name || 'A member',
          message: `joined your VIP Club (+${split.creatorDiamonds.toLocaleString()} Diamonds)!`,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      if (splitSummary.totalCoins > 0) {
        void recordDailyCoinSpend(adminDb, uid, splitSummary.totalCoins);
      }

      return NextResponse.json({
        success: true,
        remainingCoins,
        expiresAt: new Date(nextExpiryMs).toISOString(),
        split: splitSummary,
        message: 'VIP Club membership activated for 30 days!',
      });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err: any) {
    if (err?.code === 'INSUFFICIENT_COINS') {
      return NextResponse.json(
        {
          error: `You need ${err.requiredCoins.toLocaleString()} Coins (current balance: ${err.currentCoins.toLocaleString()} Coins).`,
          code: 'INSUFFICIENT_COINS',
        },
        { status: 402 }
      );
    }
    if (err?.message === 'TIER_NOT_AVAILABLE') {
      return NextResponse.json({ error: 'This creator does not have an active VIP Club right now.' }, { status: 404 });
    }
    console.error('[POST /api/creator/subscriptions] Error:', err);
    return NextResponse.json({ error: 'Unable to process VIP subscription.' }, { status: 500 });
  }
}
