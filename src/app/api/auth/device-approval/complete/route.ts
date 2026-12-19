import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
} from '@/lib/security-shield';
import {
  DEVICE_APPROVAL_MAX_CODE_ATTEMPTS,
  hashApprovalCode,
  hashPollSecret,
  safeHashEqual,
} from '@/lib/device-approval-server';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/device-approval/complete
 * Called by the new device to either:
 *  (a) poll whether the trusted device tapped "Approve Sign-In", OR
 *  (b) submit the 6-digit one-time code displayed on the trusted device.
 *
 * Atomically marks the request `consumed` and issues a single-use Firebase Custom Token.
 */
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const body = await req.json().catch(() => null);
    const requestId = String(body?.requestId || '').trim();
    const pollSecret = String(body?.pollSecret || '').trim();
    const submittedCode = String(body?.code || '').replace(/\D/g, '').trim();

    if (!requestId || !pollSecret) {
      return NextResponse.json({ error: 'Invalid approval session.' }, { status: 400 });
    }

    const rl = checkRateLimit({
      namespace: 'device_approval_complete',
      key: `${ip}:${requestId}`,
      maxRequests: 60,
      windowMs: 60 * 1000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const approvalRef = adminDb.collection('security_device_approvals').doc(requestId);
    const candidatePollHash = hashPollSecret(pollSecret);

    type CompleteOutcome =
      | { status: 'pending' | 'denied' | 'expired' | 'invalid_code' | 'locked'; remainingAttempts?: number }
      | { status: 'approved'; uid: string };

    const outcome: CompleteOutcome = await adminDb.runTransaction(async (tx): Promise<CompleteOutcome> => {
      const snap = await tx.get(approvalRef);
      if (!snap.exists) {
        // Decoy or non-existent request stays pending cleanly (prevents enumeration)
        return submittedCode ? { status: 'invalid_code', remainingAttempts: 0 } : { status: 'pending' };
      }

      const data = snap.data()!;
      if (!safeHashEqual(String(data.pollSecretHash || ''), candidatePollHash)) {
        throw new Error('INVALID_POLL_SECRET');
      }

      const uid = String(data.uid || '');
      const userPromptRef = adminDb
        .collection('users')
        .doc(uid)
        .collection('deviceApprovalRequests')
        .doc(requestId);

      if (data.status === 'denied') {
        return { status: 'denied' };
      }
      if (data.status === 'consumed') {
        return { status: 'expired' };
      }
      if (Date.now() > Number(data.expiresAtMs || 0)) {
        tx.update(approvalRef, { status: 'expired', updatedAt: FieldValue.serverTimestamp() });
        tx.set(
          userPromptRef,
          { status: 'expired', approvalCode: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
        return { status: 'expired' };
      }

      // Path A: Trusted device tapped "Approve Sign-In"
      if (data.status === 'approved') {
        tx.update(approvalRef, {
          status: 'consumed',
          consumedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(
          userPromptRef,
          {
            status: 'consumed',
            approvalCode: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return { status: 'approved', uid };
      }

      // Path B: User typed the 6-digit code shown on their trusted device
      if (submittedCode) {
        const attempts = Number(data.attempts || 0);
        if (attempts >= DEVICE_APPROVAL_MAX_CODE_ATTEMPTS) {
          tx.update(approvalRef, { status: 'denied', updatedAt: FieldValue.serverTimestamp() });
          tx.set(
            userPromptRef,
            { status: 'denied', approvalCode: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() },
            { merge: true }
          );
          return { status: 'locked', remainingAttempts: 0 };
        }

        const expectedHash = String(data.codeHash || '');
        const candidateCodeHash = hashApprovalCode({
          requestId,
          uid,
          salt: String(data.codeSalt || ''),
          code: submittedCode,
        });

        if (safeHashEqual(expectedHash, candidateCodeHash)) {
          tx.update(approvalRef, {
            status: 'consumed',
            approvedByCode: true,
            consumedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
          tx.set(
            userPromptRef,
            {
              status: 'consumed',
              approvalCode: FieldValue.delete(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
          return { status: 'approved', uid };
        }

        const nextAttempts = attempts + 1;
        const locked = nextAttempts >= DEVICE_APPROVAL_MAX_CODE_ATTEMPTS;
        tx.update(approvalRef, {
          attempts: nextAttempts,
          ...(locked ? { status: 'denied' } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (locked) {
          tx.set(
            userPromptRef,
            { status: 'denied', approvalCode: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() },
            { merge: true }
          );
        }
        return {
          status: locked ? 'locked' : 'invalid_code',
          remainingAttempts: Math.max(0, DEVICE_APPROVAL_MAX_CODE_ATTEMPTS - nextAttempts),
        };
      }

      return { status: 'pending' };
    });

    if (outcome.status === 'approved') {
      const customToken = await adminAuth.createCustomToken(outcome.uid);
      return NextResponse.json({
        status: 'approved',
        customToken,
      });
    }

    if (outcome.status === 'invalid_code') {
      return NextResponse.json(
        {
          status: 'invalid_code',
          error: `Incorrect 6-digit code. ${outcome.remainingAttempts ?? 0} attempt(s) left.`,
        },
        { status: 400 }
      );
    }

    if (outcome.status === 'locked') {
      return NextResponse.json(
        {
          status: 'locked',
          error: 'Too many wrong codes. This approval request was cancelled for your security.',
        },
        { status: 429 }
      );
    }

    return NextResponse.json({ status: outcome.status });
  } catch (err: any) {
    if (err?.message === 'INVALID_POLL_SECRET') {
      return NextResponse.json({ error: 'Invalid approval session.' }, { status: 403 });
    }
    console.error('[POST /api/auth/device-approval/complete] Error:', err);
    return NextResponse.json({ error: 'Unable to check approval status.' }, { status: 500 });
  }
}
