import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  verifyEmailOtpChallenge,
  VALID_OTP_PURPOSES,
  type EmailOtpPurpose,
} from '@/lib/email-otp-service';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

const PUBLIC_PURPOSES = new Set<EmailOtpPurpose>(['forgot_password', 'account_recovery']);

/**
 * POST /api/auth/otp/verify
 * Atomically verifies a 6-digit numerical OTP and returns a short-lived, single-use
 * server authorisation grant (or immediately verifies email ownership on registration).
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'auth/otp/verify');
  if (!appCheck.ok) return appCheck.response;

  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  try {
    const body = await req.json().catch(() => null);
    const purpose = String(body?.purpose || '').trim() as EmailOtpPurpose;
    const code = String(body?.code || '').trim();
    const requestId = typeof body?.requestId === 'string' ? body.requestId.trim() : undefined;

    if (!VALID_OTP_PURPOSES.has(purpose)) {
      return NextResponse.json(
        { error: 'Unsupported verification request type.' },
        { status: 400 }
      );
    }

    const ipLimit = checkRateLimit({
      namespace: `otp_verify_ip_${purpose}`,
      key: clientIp,
      maxRequests: 20,
      windowMs: 15 * 60 * 1000,
    });
    if (!ipLimit.allowed) {
      await writeSecurityAuditLog({
        action: 'rate_limit_exceeded',
        ipAddress: clientIp,
        userAgent,
        status: 'blocked',
        details: { endpoint: '/api/auth/otp/verify', purpose },
      });
      return rateLimitExceededResponse(ipLimit.retryAfterSeconds);
    }

    let uid = '';
    let email = '';

    if (PUBLIC_PURPOSES.has(purpose)) {
      email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!email || !email.includes('@')) {
        return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
      }
      try {
        const authUser = await adminAuth.getUserByEmail(email);
        uid = authUser.uid;
      } catch {
        // Anti-enumeration: identical invalid-code message when email does not exist
        return NextResponse.json(
          { error: 'Invalid or expired 6-digit code. Please check your email and try again.' },
          { status: 400 }
        );
      }
    } else {
      const authHeader = req.headers.get('authorization') || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!bearer) {
        return NextResponse.json(
          { error: 'Please sign in to verify your code.' },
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

      uid = String(decoded.uid || '');
      if (purpose === 'email_change') {
        email = typeof body?.newEmail === 'string' ? body.newEmail.trim().toLowerCase() : '';
      } else {
        const authUser = await adminAuth.getUser(uid);
        email = String(authUser.email || '').trim().toLowerCase();
      }
      if (!email) {
        return NextResponse.json(
          { error: 'No email address is linked to this verification request.' },
          { status: 400 }
        );
      }
    }

    const result = await verifyEmailOtpChallenge({
      uid,
      email,
      purpose,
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

    // Registration verification immediately marks Firebase Auth + Firestore profile verified server-side
    if (purpose === 'registration_verification') {
      await Promise.all([
        adminAuth.updateUser(result.uid, { emailVerified: true }),
        adminDb
          .collection('users')
          .doc(result.uid)
          .set(
            {
              emailVerified: true,
              emailVerifiedAt: FieldValue.serverTimestamp(),
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ),
      ]);
    }

    return NextResponse.json({
      success: true,
      verified: true,
      purpose: result.purpose,
      email: result.email,
      ...(purpose === 'registration_verification' ? { emailVerified: true } : {}),
      grantToken: result.grantToken,
      grantExpiresInSeconds: result.grantExpiresInSeconds,
    });
  } catch (err: any) {
    console.error('[POST /api/auth/otp/verify] Error:', err?.message || 'unexpected_error');
    return NextResponse.json(
      { error: 'Something went wrong while verifying your code. Please try again.' },
      { status: 500 }
    );
  }
}
