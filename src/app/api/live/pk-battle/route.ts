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
  determinePkWinner,
  type PkBattleState,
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

function getOpponentStreamRef(host2Uid: string | undefined, host1StreamId: string) {
  const cleanOpp = String(host2Uid || '').replace(/^live_/, '').trim();
  if (!cleanOpp || cleanOpp === 'open_challenger') return null;
  const oppStreamId = `live_${cleanOpp}`;
  if (oppStreamId === host1StreamId) return null;
  return adminDb.collection('streams').doc(oppStreamId);
}

/**
 * GET /api/live/pk-battle
 * Returns currently active live hosts eligible for a 1v1 Live PK Battle challenge.
 */
export async function GET(req: NextRequest) {
  const uid = await authenticateUid(req);
  if (!uid) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  try {
    const snap = await adminDb
      .collection('streams')
      .where('status', '==', 'active')
      .limit(20)
      .get();

    const liveHosts: Array<{ uid: string; name: string; avatarUrl: string; title: string }> = [];
    for (const docSnap of snap.docs) {
      const d = docSnap.data() || {};
      const hostUid = String(d.hostUid || docSnap.id.replace(/^live_/, '')).trim();
      if (!hostUid || hostUid === uid) continue;
      liveHosts.push({
        uid: hostUid,
        name: String(d.hostName || 'Live Creator'),
        avatarUrl: String(d.hostAvatar || ''),
        title: String(d.title || 'Live Stream'),
      });
      if (liveHosts.length >= 12) break;
    }

    return NextResponse.json({ success: true, liveHosts });
  } catch (err) {
    console.error('[GET /api/live/pk-battle] Error:', err);
    return NextResponse.json({ error: 'Could not load active live hosts.' }, { status: 500 });
  }
}

/**
 * POST /api/live/pk-battle
 * Real-time Firestore-synced 1v1 Live PK Battle controller.
 * Actions:
 *  - `start` (host only): Starts a synced 3m/5m PK battle across both hosts' stream docs
 *  - `boost_2x` (host only): Activates the 2X Final-Minute Booster early
 *  - `end` (host only): Finalizes scores, records `winnerSide`, and marks inactive
 *  - `set_penalty` (host only): Syncs the losing dare selected from the Penalty Spin Wheel
 * Note: `add_points` from client requests is permanently blocked; PK points are awarded
 *       atomically inside verified gift transactions (`/api/gift-coins` & `/api/streams/send-gift`).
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

  if (action === 'add_points') {
    return NextResponse.json(
      { error: 'PK battle points are awarded automatically by verified gift transactions.' },
      { status: 403 }
    );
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
        penaltyText: null,
      };

      const oppRef = getOpponentStreamRef(host2Uid, streamDocId);
      const writes: Promise<unknown>[] = [
        streamRef.set(
          {
            hostUid: cleanHostUid,
            pkBattle,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
      ];
      if (oppRef) {
        const oppSnap = await oppRef.get().catch(() => null);
        if (oppSnap?.exists && oppSnap.data()?.status === 'active') {
          writes.push(
            oppRef.set(
              {
                pkBattle,
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            )
          );
        }
      }
      await Promise.all(writes);

      return NextResponse.json({ success: true, pkBattle });
    }

    if (action === 'boost_2x') {
      const updated = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(streamRef);
        const cur = snap.data()?.pkBattle as PkBattleState | undefined;
        if (!cur || !cur.active) return null;
        if (uid !== cur.host1Uid && uid !== cur.host2Uid) {
          throw new Error('PK_HOST_ONLY');
        }
        const next: PkBattleState = { ...cur, boosterForced: true };
        const oppRef = getOpponentStreamRef(cur.host2Uid, streamDocId);
        const oppSnap = oppRef ? await tx.get(oppRef) : null;
        tx.set(streamRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        if (oppRef && oppSnap?.exists && oppSnap.data()?.status === 'active') {
          tx.set(oppRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        }
        return next;
      });

      if (!updated) {
        return NextResponse.json({ error: 'No active PK Battle.' }, { status: 409 });
      }
      return NextResponse.json({ success: true, pkBattle: updated });
    }

    if (action === 'set_penalty') {
      const penaltyText = sanitizePlainText(body?.penaltyText, 160);
      if (!penaltyText) {
        return NextResponse.json({ error: 'Missing penaltyText.' }, { status: 400 });
      }
      const updated = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(streamRef);
        const cur = snap.data()?.pkBattle as PkBattleState | undefined;
        if (!cur) return null;
        if (uid !== cur.host1Uid && uid !== cur.host2Uid) {
          throw new Error('PK_HOST_ONLY');
        }
        const next: PkBattleState = { ...cur, penaltyText };
        const oppRef = getOpponentStreamRef(cur.host2Uid, streamDocId);
        const oppSnap = oppRef ? await tx.get(oppRef) : null;
        tx.set(streamRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        if (oppRef && oppSnap?.exists && oppSnap.data()?.status === 'active') {
          tx.set(oppRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        }
        return next;
      });
      return NextResponse.json({ success: true, pkBattle: updated });
    }

    if (action === 'end') {
      const finalized = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(streamRef);
        const cur = snap.data()?.pkBattle as PkBattleState | undefined;
        if (!cur) return null;
        if (uid !== cleanHostUid && uid !== cur.host1Uid && uid !== cur.host2Uid) {
          throw new Error('PK_HOST_ONLY');
        }
        const winnerSide = determinePkWinner(cur.host1Score, cur.host2Score);
        const next: PkBattleState = {
          ...cur,
          active: false,
          winnerSide,
        };
        const oppRef = getOpponentStreamRef(cur.host2Uid, streamDocId);
        const oppSnap = oppRef ? await tx.get(oppRef) : null;
        tx.set(streamRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        if (oppRef && oppSnap?.exists && oppSnap.data()?.status === 'active') {
          tx.set(oppRef, { pkBattle: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        }
        return next;
      });

      return NextResponse.json({ success: true, pkBattle: finalized });
    }

    return NextResponse.json({ error: 'Unsupported PK battle action.' }, { status: 400 });
  } catch (err: any) {
    if (err?.message === 'PK_HOST_ONLY') {
      return NextResponse.json({ error: 'Only battle hosts can manage this PK round.' }, { status: 403 });
    }
    console.error('[POST /api/live/pk-battle] Error:', err);
    return NextResponse.json({ error: 'Unable to update PK Battle.' }, { status: 500 });
  }
}
