import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import { consumeOtpGrant, sendSecurityAlertEmail } from '@/lib/email-otp-service';
import { validateLonkindPassword } from '@/lib/password-policy';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/password/reset
 * Completes Forgot Password recovery using a short-lived, single-use server grant
 * minted by `/api/auth/otp/verify` (`purpose: 'forgot_password'`).
 * Updates the password via Firebase Admin Auth, revokes active sessions, and sends
 * a branded password-change security notification via Resend.
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'auth/password/reset');
  if (!appCheck.ok) return appCheck.response;

  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  const rl = checkRateLimit({
    namespace: 'auth_password_reset_exec',
    key: clientIp,
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await req.json().catch(() => null);
    const grantToken = typeof body?.grantToken === 'string' ? body.grantToken.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword =
      typeof body?.confirmPassword === 'string' ? body.confirmPassword : newPassword;

    if (!grantToken) {
      return NextResponse.json(
        { error: 'Please verify your 6-digit recovery code first.' },
        { status: 401 }
      );
    }

    const pwCheck = validateLonkindPassword(newPassword);
    if (!pwCheck.valid || newPassword.length > 128) {
      return NextResponse.json(
        { error: pwCheck.error || 'Your new password must be between 8 and 128 characters.' },
        { status: 400 }
      );
    }

    if (newPassword !== confirmPassword) {
      return NextResponse.json(
        { error: 'Passwords do not match. Please re-enter your new password.' },
        { status: 400 }
      );
    }

    // Atomically consume single-use recovery grant (cannot be replayed)
    const grant = await consumeOtpGrant({
      grantToken,
      expectedPurpose: 'forgot_password',
    });

    if (!grant.ok) {
      return NextResponse.json({ error: grant.error }, { status: grant.status });
    }

    // Update password via Firebase Authentication Admin SDK & revoke existing refresh tokens
    await adminAuth.updateUser(grant.uid, {
      password: newPassword,
      emailVerified: true, // Verified inbox ownership during OTP recovery
    });
    await adminAuth.revokeRefreshTokens(grant.uid);

    const userSnap = await adminDb
      .collection('users')
      .doc(grant.uid)
      .get()
      .catch(() => null);
    const recipientName = String(userSnap?.data()?.name || '').trim();

    await Promise.all([
      adminDb
        .collection('users')
        .doc(grant.uid)
        .set(
          {
            emailVerified: true,
            passwordUpdatedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        )
        .catch(() => {}),
      writeSecurityAuditLog({
        action: 'password_reset_completed',
        actorUid: grant.uid,
        ipAddress: clientIp,
        userAgent,
        status: 'success',
        details: { method: 'email_otp_recovery', sessionsRevoked: true },
      }),
      sendSecurityAlertEmail({
        to: grant.email,
        type: 'password_changed',
        recipientName,
        detail: 'Password updated through Lonkind 6-digit email recovery. Active sessions were signed out.',
      }),
    ]);

    return NextResponse.json({
      success: true,
      message: 'Your password has been updated. Please sign in with your new password.',
    });
  } catch (err: any) {
    console.error('[POST /api/auth/password/reset] Error:', err?.message || 'unexpected_error');
    return NextResponse.json(
      { error: 'We could not update your password right now. Please try again.' },
      { status: 500 }
    );
  }
}
