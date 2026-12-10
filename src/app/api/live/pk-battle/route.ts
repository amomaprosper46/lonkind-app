import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';
import {
  computePkPoints,
  determinePkWinner,
  isPkDoublePointsActive,
  type PkBattleState,
  type PkSide,
} from '@/lib/pk-battle';

export const dynamic = 'force-dynamic';

async function authenticateUid(req: NextRequest): Promise<string | null> {
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    return decoded.uid;
  } catch {
    return null;
  }
}

/**
 * POST /api/live/pk-battle
 * Real-time Firestore-synced 1v1 Live PK Battle controller.
 * Actions:
 *  - `start` (host only): Starts a synced 3m/5m PK battle on `streams/{streamId}.pkBattle`
 *  - `boost_2x` (host only): Activates the 2X Final-Minute Booster early
 *  - `end` (host only): Finalizes scores, records `winnerSide`, and marks inactive
 *  - `add_points` (authenticated gifter): Adds gift points (with 2X booster) to `host1` or `host2`
 */
export async function POST(req: NextRequest) {
  const uid = await authenticateUid(req);
  if (!uid) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const rl = checkRateLimit({
    namespace: 'live_pk_battle',
    key: uid,
    ...RATE_LIMIT_PRESETS.GIFT_COMBO_BURST,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const body = await req.json().catch(() => null);
  const action = String(body?.action || '').trim();
  const rawStreamId = String(body?.streamId || '').trim();
  if (!rawStreamId) {
    return NextResponse.json({ error: 'Missing streamId.' }, { status: 400 });
  }

  const cleanHostUid = rawStreamId.replace(/^live_/, '');
  const streamDocId = rawStreamId.startsWith('live_') ? rawStreamId : `live_${rawStreamId}`;
  const streamRef = adminDb.collection('streams').doc(streamDocId);

  try {
    if (action === 'start') {
      if (uid !== cleanHostUid) {
        return NextResponse.json({ error: 'Only the live host can start a PK Battle.' }, { status: 403 });
      }

      const durationSec = Number(body?.durationSec) === 300 ? 300 : 180;
      const nowMs = Date.now();
      const host1Name = sanitizePlainText(body?.host1Name, 40) || 'Host';
      const host1Avatar = typeof body?.host1Avatar === 'string' ? body.host1Avatar.slice(0, 500) : '';
      const host2Uid = sanitizePlainText(body?.host2Uid, 64) || 'open_challenger';
      const host2Name = sanitizePlainText(body?.host2Name, 40) || 'Challenger';
      const host2Avatar = typeof body?.host2Avatar === 'string' ? body.host2Avatar.slice(0, 500) : '';

      const pkBattle: PkBattleState = {
        active: true,
        battleId: `pk_${streamDocId}_${nowMs}`,
        host1Uid: cleanHostUid,
        host1Name,
        host1Avatar,
        host1Score: 0,
        host2Uid,
        host2Name,
        host2Avatar,
        host2Score: 0,
        durationSec,
        startedAtMs: nowMs,
        endsAtMs: nowMs + durationSec * 1000,
        boosterForced: false,
        winnerSide: null,
      };

      await streamRef.set(
        {
          hostUid: cleanHostUid,
          pkBattle,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return NextResponse.json({ success: true, pkBattle });
    }

    if (action === 'boost_2x') {
      if (uid !== cleanHostUid) {
        return NextResponse.json({ error: 'Only the live host can activate 2X Booster.' }, { status: 403 });
      }

      const updated = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(streamRef);
        const cur = snap.data()?.pkBattle as PkBattleState | undefined;
        if (!cur || !cur.active) return null;
        const next: PkBattleState = { ...cur, boosterForced: true };
        tx.set(streamRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return next;
      });

      if (!updated) {
        return NextResponse.json({ error: 'No active PK Battle.' }, { status: 409 });
      }
      return NextResponse.json({ success: true, pkBattle: updated });
    }

    if (action === 'end') {
      if (uid !== cleanHostUid) {
        return NextResponse.json({ error: 'Only the live host can end a PK Battle.' }, { status: 403 });
      }

      const finalized = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(streamRef);
        const cur = snap.data()?.pkBattle as PkBattleState | undefined;
        if (!cur) return null;
        const winnerSide = determinePkWinner(cur.host1Score, cur.host2Score);
        const next: PkBattleState = {
          ...cur,
          active: false,
          winnerSide,
        };
        tx.set(streamRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return next;
      });

      return NextResponse.json({ success: true, pkBattle: finalized });
    }

    if (action === 'add_points') {
      const side: PkSide = body?.side === 'host2' ? 'host2' : 'host1';
      const coins = Math.max(0, Math.min(5_000_000, Math.floor(Number(body?.coins) || 0)));
      if (coins <= 0) {
        return NextResponse.json({ error: 'Invalid coin amount.' }, { status: 400 });
      }

      const result = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(streamRef);
        const cur = snap.data()?.pkBattle as PkBattleState | undefined;
        if (!cur || !cur.active) return null;
        const nowMs = Date.now();
        if (nowMs >= cur.endsAtMs) {
          const winnerSide = determinePkWinner(cur.host1Score, cur.host2Score);
          const ended: PkBattleState = { ...cur, active: false, winnerSide };
          tx.set(streamRef, { pkBattle: ended, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
          return { pkBattle: ended, pointsAdded: 0 };
        }

        const doubleActive = isPkDoublePointsActive(cur, nowMs);
        const pointsAdded = computePkPoints(coins, doubleActive);
        const next: PkBattleState = {
          ...cur,
          host1Score: side === 'host1' ? cur.host1Score + pointsAdded : cur.host1Score,
          host2Score: side === 'host2' ? cur.host2Score + pointsAdded : cur.host2Score,
        };
        tx.set(streamRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return { pkBattle: next, pointsAdded };
      });

      if (!result) {
        return NextResponse.json({ success: true, pkBattle: null, pointsAdded: 0 });
      }
      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json({ error: 'Unsupported PK battle action.' }, { status: 400 });
  } catch (err) {
    console.error('[POST /api/live/pk-battle] Error:', err);
    return NextResponse.json({ error: 'Unable to update PK Battle.' }, { status: 500 });
  }
}
