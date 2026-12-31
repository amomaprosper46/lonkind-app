import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { assertAdultUserForAction } from '@/lib/age-gate-server';
import { assertSpendingSafeguardsForCoins, recordDailyCoinSpend } from '@/lib/spending-safeguards';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  buildIdempotencyKey,
  commitDoubleEntryJournalInTx,
  DoubleEntryLeg,
} from '@/lib/ledger';
import {
  computePkPoints,
  determinePkWinner,
  isPkDoublePointsActive,
  type PkBattleState,
  type PkSide,
} from '@/lib/pk-battle';
import {
  checkRateLimit,
  parseStrictPositiveInt,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';

const SendStreamGiftSchema = z.object({
  streamId: z.string().min(1),
  hostUid: z.string().min(1),
  giftId: z.string().min(1),
  giftName: z.string().min(1).max(60),
  giftEmoji: z.string().min(1).max(12),
  price: z.number().int().positive(),
  quantity: z.number().int().min(1).max(50).default(1),
  comboCount: z.number().int().min(1).max(999).default(1),
  idempotencyKey: z.string().trim().optional(),
  pkTeam: z.enum(['host1', 'host2']).optional(),
});

/**
 * POST /api/streams/send-gift
 * Executes an idempotent, ACID Double-Entry Ledger Firestore Transaction that:
 *  1. Validates 18+ age compliance and user spending safeguards
 *  2. Verifies sender Coin balance (`coins >= price`) inside the transaction
 *  3. Deducts exact `price` from sender and credits exact `price` Diamonds to host
 *  4. Commits balanced double-entry ledger legs + unified `gifts` record (`revenueSource: 'live_gift'`)
 *  5. Logs `streams/{streamId}/gifts`, advances `streamGoal`, and updates `live_streams/{streamId}/contributors`
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'streams/send-gift');
  if (!appCheck.ok) return appCheck.response;
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: Sign in to send gifts.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const senderUid = decoded.uid;

    // Rate limit: supports rapid x50+ live combo gifting without false 429 blocks
    const rl = checkRateLimit({
      namespace: 'send_gift',
      key: senderUid,
      ...RATE_LIMIT_PRESETS.GIFT_COMBO_BURST,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const raw = await req.json().catch(() => null);
    const parsed = SendStreamGiftSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid gift request payload.', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { streamId, hostUid, giftId, giftEmoji, quantity, comboCount, idempotencyKey: clientKey, pkTeam } = parsed.data;
    const unitPrice = parseStrictPositiveInt(parsed.data.price, 10_000_000);
    const safeQuantity = parseStrictPositiveInt(quantity, 50);
    if (unitPrice === null || safeQuantity === null) {
      return NextResponse.json(
        { error: 'Gift price and quantity (1-50) must be strict positive integers.' },
        { status: 400 }
      );
    }
    const totalCoins = parseStrictPositiveInt(unitPrice * safeQuantity, 500_000_000);
    if (totalCoins === null) {
      return NextResponse.json(
        { error: 'Gift total exceeds maximum single transaction limit.' },
        { status: 400 }
      );
    }
    const giftName = sanitizePlainText(parsed.data.giftName, 60) || 'Gift';
    const cleanHostUid = hostUid.replace(/^live_/, '');

    if (senderUid === cleanHostUid || streamId === `live_${senderUid}`) {
      return NextResponse.json(
        { error: 'Live stream hosts cannot send gifts or tip themselves.' },
        { status: 400 }
      );
    }

    // Enforce 18+ age gate on both sender and recipient + user spending safeguards
    const [senderAgeGate, hostAgeGate, spendGuard] = await Promise.all([
      assertAdultUserForAction(senderUid, 'sending virtual gifts'),
      assertAdultUserForAction(cleanHostUid, 'receiving virtual gifts'),
      assertSpendingSafeguardsForCoins(adminDb, senderUid, totalCoins),
    ]);
    if (!senderAgeGate.allowed) {
      return NextResponse.json({ error: senderAgeGate.error }, { status: 403 });
    }
    if (!hostAgeGate.allowed) {
      return NextResponse.json(
        { error: 'This creator account is not eligible to receive paid gifts.' },
        { status: 403 }
      );
    }
    if (!spendGuard.allowed) {
      return NextResponse.json({ error: spendGuard.error, code: spendGuard.code }, { status: 403 });
    }

    const dedupBucket = Math.floor(Date.now() / 2000);
    const effectiveIdempotencyKey = clientKey
      ? buildIdempotencyKey('stream_gift', senderUid, clientKey)
      : buildIdempotencyKey('stream_gift_window', senderUid, cleanHostUid, streamId, giftId, totalCoins, comboCount, dedupBucket);

    const idempotencyRef = adminDb.collection('ledger_idempotency').doc(effectiveIdempotencyKey);
    const senderRef = adminDb.collection('users').doc(senderUid);
    const hostRef = adminDb.collection('users').doc(cleanHostUid);
    const streamRef = adminDb.collection('streams').doc(streamId);
    const liveStreamRef = adminDb.collection('live_streams').doc(streamId);
    const giftEventRef = streamRef.collection('gifts').doc();
    const unifiedGiftRef = adminDb.collection('gifts').doc(giftEventRef.id);

    const txResult = await adminDb.runTransaction(async (tx) => {
      const legacyCohostRef = liveStreamRef.collection('cohost_requests').doc(senderUid);
      const [idemSnap, senderSnap, hostSnap, streamSnap, legacyCohostSnap] = await Promise.all([
        tx.get(idempotencyRef),
        tx.get(senderRef),
        tx.get(hostRef),
        tx.get(streamRef),
        tx.get(legacyCohostRef),
      ]);

      if (idemSnap.exists) {
        return {
          alreadyProcessed: true,
          giftEventId: idemSnap.data()?.reference || giftEventRef.id,
          remainingCoins: Number(senderSnap.data()?.coins || 0),
          senderHandle: String(senderSnap.data()?.handle || 'supporter'),
          senderName: String(senderSnap.data()?.name || 'Supporter'),
        };
      }

      const streamDocData = streamSnap.exists ? streamSnap.data() || {} : {};
      const actualStreamHostUid = String(streamDocData.hostUid || streamDocData.hostId || '').replace(/^live_/, '');
      if (actualStreamHostUid && actualStreamHostUid === senderUid) {
        throw {
          code: 'HOST_SELF_GIFT_FORBIDDEN',
          message: 'Live stream hosts cannot send gifts or tip themselves.',
        };
      }

      // Restrict active co-hosts from sending gifts to themselves on their live broadcast
      const activeGuests: any[] = Array.isArray(streamDocData.activeGuests) ? streamDocData.activeGuests : [];
      const isStageCoHost =
        activeGuests.some((g) => g?.userId === senderUid) ||
        (legacyCohostSnap.exists && legacyCohostSnap.data()?.status === 'accepted');
      if (isStageCoHost) {
        throw {
          code: 'COHOST_SELF_GIFT_FORBIDDEN',
          message: 'Live stream co-hosts cannot send gifts to themselves while on stage.',
        };
      }

      // Compute atomic PK Battle score advancement inside the verified gift transaction
      let nextPkBattle: PkBattleState | null = null;
      let oppPkStreamRef: FirebaseFirestore.DocumentReference | null = null;
      const curPk = streamDocData.pkBattle as PkBattleState | undefined;
      if (curPk?.active) {
        const nowMs = Date.now();
        if (nowMs >= curPk.endsAtMs) {
          nextPkBattle = {
            ...curPk,
            active: false,
            winnerSide: determinePkWinner(curPk.host1Score, curPk.host2Score),
          };
        } else {
          const side: PkSide = pkTeam === 'host2' ? 'host2' : 'host1';
          const pts = computePkPoints(totalCoins, isPkDoublePointsActive(curPk, nowMs));
          nextPkBattle = {
            ...curPk,
            host1Score: side === 'host1' ? curPk.host1Score + pts : curPk.host1Score,
            host2Score: side === 'host2' ? curPk.host2Score + pts : curPk.host2Score,
          };
        }
        const oppUid = String(curPk.host2Uid || '').replace(/^live_/, '').trim();
        if (oppUid && oppUid !== 'open_challenger' && `live_${oppUid}` !== streamId) {
          const candRef = adminDb.collection('streams').doc(`live_${oppUid}`);
          const oppSnap = await tx.get(candRef);
          if (oppSnap.exists && oppSnap.data()?.status === 'active') {
            oppPkStreamRef = candRef;
          }
        }
      }

      if (!senderSnap.exists) {
        throw { code: 'USER_NOT_FOUND', message: 'Sender wallet profile not found.' };
      }

      const senderData = senderSnap.data() || {};
      const hostData = hostSnap.exists ? hostSnap.data() || {} : {};
      const currentCoins = Number(senderData.coins || 0);

      if (currentCoins < totalCoins) {
        throw {
          code: 'INSUFFICIENT_FUNDS',
          currentCoins,
          requiredCoins: totalCoins,
          message: `Insufficient coins. You have ${currentCoins.toLocaleString()} Coins, but ${giftName} x${safeQuantity} costs ${totalCoins.toLocaleString()} Coins.`,
        };
      }

      const senderName = senderData.name || decoded.name || 'Supporter';
      const senderHandle = senderData.handle || senderName.toLowerCase().replace(/\s+/g, '_');
      const senderAvatar = senderData.avatarUrl || '';
      const remainingCoins = currentCoins - totalCoins;

      const hostDiamondsBefore = Number(hostData.diamonds || 0);
      const hostDiamondsAfter = hostDiamondsBefore + totalCoins;

      const legs: DoubleEntryLeg[] = [
        {
          accountId: senderUid,
          accountKind: 'USER',
          asset: 'COINS',
          direction: 'DEBIT',
          amount: totalCoins,
          balanceBefore: currentCoins,
          balanceAfter: remainingCoins,
        },
        {
          accountId: 'LONKIND_TREASURY_COINS',
          accountKind: 'SYSTEM_TREASURY',
          asset: 'COINS',
          direction: 'CREDIT',
          amount: totalCoins,
          balanceBefore: 0,
          balanceAfter: totalCoins,
        },
        {
          accountId: 'LONKIND_TREASURY_DIAMONDS',
          accountKind: 'SYSTEM_TREASURY',
          asset: 'DIAMONDS',
          direction: 'DEBIT',
          amount: totalCoins,
          balanceBefore: totalCoins,
          balanceAfter: 0,
        },
        {
          accountId: cleanHostUid,
          accountKind: 'USER',
          asset: 'DIAMONDS',
          direction: 'CREDIT',
          amount: totalCoins,
          balanceBefore: hostDiamondsBefore,
          balanceAfter: hostDiamondsAfter,
        },
      ];

      const { journalId } = commitDoubleEntryJournalInTx(adminDb, tx, {
        journalType: 'GIFT_TRANSFER',
        idempotencyKey: effectiveIdempotencyKey,
        reference: giftEventRef.id,
        actorUid: senderUid,
        description: `Live stream gift ${giftName} x${safeQuantity} (${totalCoins} L) in ${streamId} to ${cleanHostUid}`,
        legs,
        metadata: {
          streamId,
          hostUid: cleanHostUid,
          giftId,
          giftName,
          unitPrice,
          quantity: safeQuantity,
          comboCount,
          revenueSource: 'live_gift',
        },
      });

      // 1. Deduct exact balance from sender Wallet
      tx.update(senderRef, {
        coins: remainingCoins,
        lifetimeTipsGiven: Number(senderData.lifetimeTipsGiven || 0) + totalCoins,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // 2. Credit exact balance to stream host's Wallet earnings
      if (hostSnap.exists) {
        tx.update(hostRef, {
          diamonds: hostDiamondsAfter,
          lifetimeTipsReceived: Number(hostData.lifetimeTipsReceived || 0) + totalCoins,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      // 3. Log gift event in `streams/{streamId}/gifts` (for live stream overlay)
      tx.set(giftEventRef, {
        id: giftEventRef.id,
        journalId,
        streamId,
        senderUid,
        senderName,
        senderHandle,
        senderAvatar,
        hostUid: cleanHostUid,
        giftId,
        giftName,
        giftEmoji,
        price: unitPrice,
        quantity: safeQuantity,
        totalCoins,
        comboCount: Math.max(comboCount, safeQuantity),
        isHighValue: unitPrice >= 1000 || totalCoins >= 1000,
        createdAt: FieldValue.serverTimestamp(),
        createdAtMs: Date.now(),
      });

      // 4. Write canonical earnings record to `gifts` so live stream gifts appear in Creator Dashboard & Statements
      tx.set(unifiedGiftRef, {
        id: giftEventRef.id,
        journalId,
        fromUserId: senderUid,
        fromUserName: senderName,
        toUserId: cleanHostUid,
        toUserName: hostData.name || 'Creator',
        coins: totalCoins,
        diamonds: totalCoins,
        unitPrice,
        quantity: safeQuantity,
        revenueSource: 'live_gift',
        streamId,
        giftId,
        giftName,
        giftEmoji,
        comboCount: Math.max(comboCount, safeQuantity),
        time: FieldValue.serverTimestamp(),
      });

      // 5. Advance `streams/{streamId}.streamGoal.currentAmount` & atomic PK score
      const streamData = streamSnap.exists ? streamSnap.data() || {} : {};
      const currentGoal = streamData.streamGoal;
      const streamPatch: Record<string, unknown> = {
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (currentGoal && currentGoal.type === 'COINS') {
        streamPatch.streamGoal = {
          ...currentGoal,
          currentAmount: Number(currentGoal.currentAmount || 0) + totalCoins,
        };
      }
      if (nextPkBattle) {
        streamPatch.pkBattle = nextPkBattle;
      }
      tx.set(streamRef, streamPatch, { merge: true });
      if (oppPkStreamRef && nextPkBattle) {
        tx.set(
          oppPkStreamRef,
          { pkBattle: nextPkBattle, updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
      }

      // 6. Mirror live contributor leaderboard on `live_streams/{streamId}`
      tx.set(
        liveStreamRef.collection('contributors').doc(senderUid),
        {
          uid: senderUid,
          name: senderName,
          avatarUrl: senderAvatar,
          totalCoins: FieldValue.increment(totalCoins),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return {
        alreadyProcessed: false,
        giftEventId: giftEventRef.id,
        journalId,
        remainingCoins,
        quantity: safeQuantity,
        totalCoins,
        senderHandle,
        senderName,
      };
    });

    if (!txResult.alreadyProcessed) {
      void recordDailyCoinSpend(adminDb, senderUid, totalCoins);
    }

    return NextResponse.json({
      success: true,
      ...txResult,
    });
  } catch (err: any) {
    if (err?.code === 'HOST_SELF_GIFT_FORBIDDEN' || err?.code === 'COHOST_SELF_GIFT_FORBIDDEN') {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    if (err?.code === 'INSUFFICIENT_FUNDS') {
      return NextResponse.json(
        {
          error: err.message,
          insufficientFunds: true,
          currentCoins: err.currentCoins,
          requiredCoins: err.requiredCoins,
        },
        { status: 402 }
      );
    }
    console.error('[POST /api/streams/send-gift] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Could not process virtual gift transaction.' },
      { status: 500 }
    );
  }
}
