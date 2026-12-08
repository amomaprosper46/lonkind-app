import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminAuth } from '@/lib/firebase-admin';

/**
 * POST /api/live/clean-room
 * Server-side authoritative end-stream & room cleanup.
 * When `endStream: true` is passed, atomically marks `live_streams/{roomId}` and
 * `streams/{roomId}` as `status: 'ended'` and resets `users/{hostUid}.isLive = false`
 * BEFORE wiping chat, co-host requests, and stale viewers so every viewer's screen
 * cuts cleanly even if the host closes their tab or loses connection.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const idToken = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(idToken);
    const uid = decoded.uid;

    const body = await req.json();
    const { roomId, endStream = false } = body;

    if (!roomId || typeof roomId !== 'string') {
      return NextResponse.json({ error: 'Missing roomId' }, { status: 400 });
    }

    // Verify caller is the host of this stream room (roomId is `live_<hostUid>`)
    const expectedRoomId = `live_${uid}`;
    let resolvedHostUid = roomId.replace(/^live_/, '') || uid;
    if (roomId !== expectedRoomId && decoded.email !== 'admin@lonkind.com') {
      const roomSnap = await adminDb.collection('live_streams').doc(roomId).get();
      if (roomSnap.exists && roomSnap.data()?.hostUid !== uid) {
        return NextResponse.json({ error: 'Forbidden: Only the stream host can clean this room' }, { status: 403 });
      }
      if (roomSnap.exists && roomSnap.data()?.hostUid) {
        resolvedHostUid = String(roomSnap.data()!.hostUid);
      }
    }

    const roomRef = adminDb.collection('live_streams').doc(roomId);
    const streamRef = adminDb.collection('streams').doc(roomId);
    const hostUserRef = adminDb.collection('users').doc(resolvedHostUid);

    // 1. If host is ending the live broadcast, mark ended IMMEDIATELY so every viewer disconnects right away
    if (endStream) {
      await Promise.all([
        roomRef.set(
          {
            status: 'ended',
            pinnedComment: null,
            treasureChest: null,
            viewerCount: 0,
            endedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        streamRef.set(
          {
            status: 'ended',
            pinnedProduct: null,
            activeGuests: [],
            endedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        hostUserRef.set(
          {
            isLive: false,
            liveRoomId: null,
          },
          { merge: true }
        ),
      ]);
    }

    const [chatSnap, cohostSnap, viewersSnap] = await Promise.all([
      roomRef.collection('chat').limit(400).get(),
      roomRef.collection('cohost_requests').limit(100).get(),
      endStream ? roomRef.collection('viewers').limit(200).get() : Promise.resolve(null),
    ]);

    const batch = adminDb.batch();
    let deletedCount = 0;

    chatSnap.docs.forEach((docSnap) => {
      batch.delete(docSnap.ref);
      deletedCount++;
    });

    cohostSnap.docs.forEach((docSnap) => {
      batch.delete(docSnap.ref);
      deletedCount++;
    });

    if (viewersSnap) {
      viewersSnap.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref);
        deletedCount++;
      });
    }

    if (deletedCount > 0) {
      await batch.commit();
    }

    return NextResponse.json({
      success: true,
      ended: Boolean(endStream),
      deletedCount,
    });
  } catch (error: any) {
    console.error('Error cleaning live stream room on server:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to clean live room' },
      { status: 500 }
    );
  }
}
