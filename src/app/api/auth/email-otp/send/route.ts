import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import { issueEmailOtpChallenge } from '@/lib/email-otp-service';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/email-otp/send
 * Delegates to Lonkind's unified keyed-HMAC 6-digit OTP engine (`registration_verification`).
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'auth/email-otp/send');
  if (!appCheck.ok) return appCheck.response;

  try {
    const authHeader = req.headers.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer) {
      return NextResponse.json(
        { error: 'Please sign in to request a verification code.' },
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
      namespace: 'email_otp_send',
      key: uid,
      maxRequests: 6,
      windowMs: 60 * 60 * 1000,
    });
    if (!rl.allowed) {
      await writeSecurityAuditLog({
        action: 'rate_limit_exceeded',
        actorUid: uid,
        ipAddress: clientIp,
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: 'auth/email-otp/send' },
      });
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const [authUser, userSnap] = await Promise.all([
      adminAuth.getUser(uid),
      adminDb.collection('users').doc(uid).get().catch(() => null),
    ]);

    const recipientEmail = String(authUser.email || userSnap?.data()?.email || '')
      .trim()
      .toLowerCase();
    if (!recipientEmail || !recipientEmail.includes('@')) {
      return NextResponse.json(
        { error: 'No email address is linked to this account.' },
        { status: 400 }
      );
    }

    if (authUser.emailVerified) {
      await adminDb
        .collection('users')
        .doc(uid)
        .set({ emailVerified: true, updatedAt: new Date().toISOString() }, { merge: true })
        .catch(() => {});
      return NextResponse.json({
        success: true,
        alreadyVerified: true,
        email: recipientEmail,
      });
    }

    const recipientName = String(userSnap?.data()?.name || authUser.displayName || '').trim();
    const issued = await issueEmailOtpChallenge({
      uid,
      email: recipientEmail,
      purpose: 'registration_verification',
      recipientName,
      ipAddress: clientIp,
    });

    if (!issued.ok) {
      return NextResponse.json(
        {
          error: issued.error,
          ...(issued.retryAfterSeconds ? { retryAfterSeconds: issued.retryAfterSeconds } : {}),
        },
        { status: issued.status }
      );
    }

    return NextResponse.json({
      success: true,
      email: recipientEmail,
      requestId: issued.requestId,
      expiresInSeconds: issued.expiresInSeconds,
      cooldownSeconds: issued.cooldownSeconds,
    });
  } catch (err: any) {
    console.error('[POST /api/auth/email-otp/send] Error:', err?.message || 'unexpected_error');
    return NextResponse.json(
      { error: 'Something went wrong while sending your verification code. Please try again.' },
      { status: 500 }
    );
  }
}
