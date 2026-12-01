import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import { verifyEmailOtpChallenge } from '@/lib/email-otp-service';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/email-otp/verify
 * Delegates to Lonkind's unified atomic OTP verifier (`registration_verification`)
 * and marks both Firebase Auth & Firestore profile verified server-side.
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'auth/email-otp/verify');
  if (!appCheck.ok) return appCheck.response;

  try {
    const authHeader = req.headers.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer) {
      return NextResponse.json(
        { error: 'Please sign in to verify your email code.' },
        { status: 401 }
      );
    }

    let decoded: any;
    try {
      decoded = await adminAuth.verifyIdToken(bearer);
    } catch {
      return NextResponse.json(
        { error: 'Your session has expired. Please sign in again.' },
        { status: 401 }
      );
    }

    const uid = String(decoded.uid || '');
    const clientIp = getClientIp(req);

    const rl = checkRateLimit({
      namespace: 'email_otp_verify',
      key: uid,
      maxRequests: 12,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) {
      await writeSecurityAuditLog({
        action: 'rate_limit_exceeded',
        actorUid: uid,
        ipAddress: clientIp,
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: 'auth/email-otp/verify' },
      });
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    const code = String(body?.code || '').trim();
    const requestId = typeof body?.requestId === 'string' ? body.requestId.trim() : undefined;

    const authUser = await adminAuth.getUser(uid);
    const email = String(authUser.email || '').trim().toLowerCase();
    if (!email) {
      return NextResponse.json(
        { error: 'No email address is linked to this account.' },
        { status: 400 }
      );
    }

    const result = await verifyEmailOtpChallenge({
      uid,
      email,
      purpose: 'registration_verification',
      code,
      requestId,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          code: result.code,
          ...(typeof result.attemptsRemaining === 'number'
            ? { attemptsRemaining: result.attemptsRemaining }
            : {}),
        },
        { status: result.status }
      );
    }

    await Promise.all([
      adminAuth.updateUser(uid, { emailVerified: true }),
      adminDb
        .collection('users')
        .doc(uid)
        .set(
          {
            emailVerified: true,
            emailVerifiedAt: FieldValue.serverTimestamp(),
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ),
    ]);

    return NextResponse.json({
      success: true,
      emailVerified: true,
      email: result.email,
      grantToken: result.grantToken,
    });
  } catch (err: any) {
    console.error('[POST /api/auth/email-otp/verify] Error:', err?.message || 'unexpected_error');
    return NextResponse.json(
      { error: 'Something went wrong while verifying your code. Please try again.' },
      { status: 500 }
    );
  }
}
