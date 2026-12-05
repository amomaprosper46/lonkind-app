import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
} from '@/lib/security-shield';

/**
 * POST /api/streams/guest-leave
 * Called via `navigator.sendBeacon` or `fetch` when a co-host guest leaves the stage,
 * disconnects, or closes their browser tab. Atomically removes them from
 * `streams/{streamId}.activeGuests` and clears their guest request document.
 *
 * Security:
 * - Verifies Firebase ID token from `Authorization: Bearer <token>` OR JSON body `idToken` (for sendBeacon).
 * - Permits removal ONLY if the caller is the leaving guest themselves, the stream host, or a super_admin.
 */
export async function POST(req: NextRequest) {
  try {
    const rawText = await req.text();
    let parsed: Record<string, any> = {};
    try {
      parsed = JSON.parse(rawText || '{}');
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const authHeader = req.headers.get('Authorization') || '';
    const headerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const bodyToken = typeof parsed.idToken === 'string' ? parsed.idToken.trim() : '';
    const idToken = headerToken || bodyToken;

    if (!idToken) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    let decodedToken: any;
    try {
      decodedToken = await adminAuth.verifyIdToken(idToken);
    } catch {
      return NextResponse.json(
        { error: 'Invalid or expired authentication token.' },
        { status: 401 }
      );
    }
    const callerUid = decodedToken.uid as string;

    const rl = checkRateLimit({
      namespace: 'stream_guest_leave',
      key: `${callerUid}:${getClientIp(req)}`,
      maxRequests: 30,
      windowMs: 60 * 1000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const streamId = typeof parsed.streamId === 'string' ? parsed.streamId.trim() : '';
    const userId = typeof parsed.userId === 'string' ? parsed.userId.trim() : callerUid;

    if (!streamId || !userId) {
      return NextResponse.json({ error: 'Missing streamId or userId' }, { status: 400 });
    }

    const streamRef = adminDb.collection('streams').doc(streamId);
    const liveStreamRef = adminDb.collection('live_streams').doc(streamId);
    const reqRef = streamRef.collection('guest_requests').doc(userId);
    const legacyCohostRef = liveStreamRef.collection('cohost_requests').doc(userId);

    const txOutcome = await adminDb.runTransaction(async (tx) => {
      const [snap, liveSnap] = await Promise.all([tx.get(streamRef), tx.get(liveStreamRef)]);
      const streamData = snap.exists ? (snap.data() as Record<string, any>) : null;
      const liveData = liveSnap.exists ? (liveSnap.data() as Record<string, any>) : null;
      const isSelf = callerUid === userId;
      const isStreamHost =
        streamId === `live_${callerUid}` ||
        streamData?.hostUid === callerUid ||
        streamData?.hostId === callerUid ||
        liveData?.hostUid === callerUid ||
        liveData?.hostId === callerUid;

      if (!isSelf && !isStreamHost) {
        const callerSnap = await tx.get(adminDb.collection('users').doc(callerUid));
        const isSuperAdmin =
          (callerSnap.exists && callerSnap.data()?.role === 'super_admin') ||
          decodedToken.role === 'super_admin';
        if (!isSuperAdmin) {
          return { forbidden: true };
        }
      }

      if (snap.exists) {
        const currentGuests = Array.isArray(streamData?.activeGuests) ? streamData!.activeGuests : [];
        const filtered = currentGuests.filter((g: any) => g?.userId !== userId);
        tx.set(
          streamRef,
          {
            activeGuests: filtered,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
      tx.delete(reqRef);
      tx.delete(legacyCohostRef);
      return { forbidden: false };
    });

    if (txOutcome.forbidden) {
      return NextResponse.json(
        { error: 'Forbidden: You may only remove yourself or guests from your own stream.' },
        { status: 403 }
      );
    }

    return NextResponse.json({ success: true, removedUserId: userId });
  } catch (err) {
    console.error('[POST /api/streams/guest-leave] Error:', err);
    return NextResponse.json({ error: 'Failed to clean up disconnected guest.' }, { status: 500 });
  }
}
