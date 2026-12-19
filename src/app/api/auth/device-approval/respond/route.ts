import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/device-approval/respond
 * Called by the already-signed-in trusted device to Approve or Deny a pending sign-in request.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    let decoded: { uid: string };
    try {
      decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const uid = decoded.uid;
    const rl = checkRateLimit({
      namespace: 'device_approval_respond',
      key: uid,
      maxRequests: 20,
      windowMs: 60 * 1000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    const requestId = String(body?.requestId || '').trim();
    const decision = body?.decision === 'approve' ? 'approved' : body?.decision === 'deny' ? 'denied' : null;

    if (!requestId || !decision) {
      return NextResponse.json({ error: 'Valid requestId and decision are required.' }, { status: 400 });
    }

    const approvalRef = adminDb.collection('security_device_approvals').doc(requestId);
    const userPromptRef = adminDb
      .collection('users')
      .doc(uid)
      .collection('deviceApprovalRequests')
      .doc(requestId);

    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(approvalRef);
      if (!snap.exists) {
        throw new Error('NOT_FOUND');
      }
      const data = snap.data()!;
      if (data.uid !== uid) {
        throw new Error('FORBIDDEN');
      }
      if (data.status !== 'pending') {
        throw new Error(`ALREADY_${String(data.status || '').toUpperCase()}`);
      }
      if (Date.now() > Number(data.expiresAtMs || 0)) {
        tx.update(approvalRef, { status: 'expired', updatedAt: FieldValue.serverTimestamp() });
        tx.set(userPromptRef, { status: 'expired', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        throw new Error('EXPIRED');
      }

      tx.update(approvalRef, {
        status: decision,
        respondedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(
        userPromptRef,
        {
          status: decision,
          approvalCode: FieldValue.delete(),
          respondedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    return NextResponse.json({
      success: true,
      requestId,
      status: decision,
    });
  } catch (err: any) {
    if (err?.message === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Approval request not found.' }, { status: 404 });
    }
    if (err?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Not authorized for this request.' }, { status: 403 });
    }
    if (err?.message === 'EXPIRED') {
      return NextResponse.json({ error: 'This sign-in request has expired.' }, { status: 410 });
    }
    if (typeof err?.message === 'string' && err.message.startsWith('ALREADY_')) {
      return NextResponse.json({ error: 'This request was already handled.' }, { status: 409 });
    }
    console.error('[POST /api/auth/device-approval/respond] Error:', err);
    return NextResponse.json({ error: 'Could not update approval request.' }, { status: 500 });
  }
}
