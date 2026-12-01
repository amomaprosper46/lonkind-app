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

const RECENT_AUTH_MAX_AGE_SECONDS = 15 * 60;

/**
 * POST /api/auth/password/change
 * Authenticated password change protected by recent Firebase reauthentication +
 * single-use 6-digit Email OTP grant (`purpose: 'password_change'`).
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'auth/password/change');
  if (!appCheck.ok) return appCheck.response;

  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  try {
    const authHeader = req.headers.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer) {
      return NextResponse.json({ error: 'Please sign in to change your password.' }, { status: 401 });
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
    const authTimeSec = Number(decoded.auth_time || 0);
    if (authTimeSec <= 0 || Math.floor(Date.now() / 1000) - authTimeSec > RECENT_AUTH_MAX_AGE_SECONDS) {
      return NextResponse.json(
        {
          error: 'Please confirm your current password before changing your password.',
          code: 'REAUTH_REQUIRED',
        },
        { status: 403 }
      );
    }

    const rl = checkRateLimit({
      namespace: 'auth_password_change',
      key: `${uid}:${clientIp}`,
      maxRequests: 6,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    const grantToken = typeof body?.grantToken === 'string' ? body.grantToken.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword =
      typeof body?.confirmPassword === 'string' ? body.confirmPassword : newPassword;

    const pwCheck = validateLonkindPassword(newPassword);
    if (!pwCheck.valid || newPassword.length > 128) {
      return NextResponse.json(
        { error: pwCheck.error || 'Your new password must be between 8 and 128 characters.' },
        { status: 400 }
      );
    }
    if (newPassword !== confirmPassword) {
      return NextResponse.json(
        { error: 'Passwords do not match. Please confirm your new password.' },
        { status: 400 }
      );
    }

    const grant = await consumeOtpGrant({
      grantToken,
      expectedPurpose: 'password_change',
      expectedUid: uid,
    });
    if (!grant.ok) {
      return NextResponse.json({ error: grant.error }, { status: grant.status });
    }

    await adminAuth.updateUser(uid, { password: newPassword });
    await adminAuth.revokeRefreshTokens(uid);

    const userSnap = await adminDb
      .collection('users')
      .doc(uid)
      .get()
      .catch(() => null);
    const recipientName = String(userSnap?.data()?.name || '').trim();

    await Promise.all([
      adminDb
        .collection('users')
        .doc(uid)
        .set(
          {
            passwordUpdatedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        )
        .catch(() => {}),
      writeSecurityAuditLog({
        action: 'password_reset_completed',
        actorUid: uid,
        ipAddress: clientIp,
        userAgent,
        status: 'success',
        details: { method: 'authenticated_otp_flow', sessionsRevoked: true },
      }),
      sendSecurityAlertEmail({
        to: grant.email,
        type: 'password_changed',
        recipientName,
        detail: 'Password updated from your Lonkind account security settings. Other sessions were signed out.',
      }),
    ]);

    return NextResponse.json({
      success: true,
      message: 'Your password has been updated cleanly. Please sign in again with your new password.',
    });
  } catch (err: any) {
    console.error('[POST /api/auth/password/change] Error:', err?.message || 'unexpected_error');
    return NextResponse.json(
      { error: 'We could not change your password right now. Please try again.' },
      { status: 500 }
    );
  }
}
