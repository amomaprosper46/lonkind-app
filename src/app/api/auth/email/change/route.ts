import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import { consumeOtpGrant, sendSecurityAlertEmail } from '@/lib/email-otp-service';
import { validateLegitEmail } from '@/lib/gmail-validation';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

const RECENT_AUTH_MAX_AGE_SECONDS = 15 * 60;

/**
 * POST /api/auth/email/change
 * Updates a user's email address after recent reauthentication + 6-digit OTP verification
 * of the new verified email inbox (`purpose: 'email_change'`).
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'auth/email/change');
  if (!appCheck.ok) return appCheck.response;

  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  try {
    const authHeader = req.headers.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer) {
      return NextResponse.json({ error: 'Please sign in to change your email address.' }, { status: 401 });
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
          error: 'Please confirm your current password before changing your email address.',
          code: 'REAUTH_REQUIRED',
        },
        { status: 403 }
      );
    }

    const rl = checkRateLimit({
      namespace: 'auth_email_change',
      key: `${uid}:${clientIp}`,
      maxRequests: 5,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    const grantToken = typeof body?.grantToken === 'string' ? body.grantToken.trim() : '';

    const grant = await consumeOtpGrant({
      grantToken,
      expectedPurpose: 'email_change',
      expectedUid: uid,
    });
    if (!grant.ok) {
      return NextResponse.json({ error: grant.error }, { status: grant.status });
    }

    const newEmailRaw = String(grant.pendingEmail || grant.email || '').trim().toLowerCase();
    const emailCheck = validateLegitEmail(newEmailRaw);
    if (!emailCheck.valid) {
      return NextResponse.json({ error: emailCheck.error }, { status: 400 });
    }

    const [authUser, userSnap] = await Promise.all([
      adminAuth.getUser(uid),
      adminDb.collection('users').doc(uid).get().catch(() => null),
    ]);
    const oldEmail = String(authUser.email || userSnap?.data()?.email || '')
      .trim()
      .toLowerCase();
    const recipientName = String(userSnap?.data()?.name || authUser.displayName || '').trim();

    await adminAuth.updateUser(uid, {
      email: emailCheck.normalizedEmail,
      emailVerified: true,
    });
    await adminAuth.revokeRefreshTokens(uid);

    await Promise.all([
      adminDb
        .collection('users')
        .doc(uid)
        .set(
          {
            email: emailCheck.normalizedEmail,
            canonicalEmail: emailCheck.canonicalEmail,
            emailVerified: true,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ),
      writeSecurityAuditLog({
        action: 'email_change_completed',
        actorUid: uid,
        ipAddress: clientIp,
        userAgent,
        status: 'success',
        details: { method: 'email_otp_verified', sessionsRevoked: true },
      }),
      sendSecurityAlertEmail({
        to: emailCheck.normalizedEmail,
        type: 'email_changed',
        recipientName,
        detail: `Your Lonkind primary email is now ${emailCheck.normalizedEmail}.`,
      }),
      ...(oldEmail && oldEmail !== emailCheck.normalizedEmail
        ? [
            sendSecurityAlertEmail({
              to: oldEmail,
              type: 'email_changed',
              recipientName,
              detail:
                'Your Lonkind account email was changed to a new verified email address. If you did not authorize this, contact support@lonkind.com immediately.',
            }),
          ]
        : []),
    ]);

    return NextResponse.json({
      success: true,
      email: emailCheck.normalizedEmail,
      message: 'Your email address has been updated. Please sign in with your new email.',
    });
  } catch (err: any) {
    console.error('[POST /api/auth/email/change] Error:', err?.message || 'unexpected_error');
    return NextResponse.json(
      { error: 'We could not update your email address right now. Please try again.' },
      { status: 500 }
    );
  }
}
