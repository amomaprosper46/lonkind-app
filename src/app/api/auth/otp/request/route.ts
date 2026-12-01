import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  issueEmailOtpChallenge,
  VALID_OTP_PURPOSES,
  type EmailOtpPurpose,
} from '@/lib/email-otp-service';
import { validateStrictGmail } from '@/lib/gmail-validation';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

const PUBLIC_PURPOSES = new Set<EmailOtpPurpose>(['forgot_password', 'account_recovery']);
const RECENT_AUTH_MAX_AGE_SECONDS = 15 * 60; // 15 minutes reauthentication freshness for sensitive changes

function normalizeBasicEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isBasicEmailValid(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

/**
 * POST /api/auth/otp/request
 * Unified 6-digit Email OTP issuance endpoint delivered via Resend for all
 * Lonkind authentication & account security workflows.
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'auth/otp/request');
  if (!appCheck.ok) return appCheck.response;

  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  try {
    const body = await req.json().catch(() => null);
    const purpose = String(body?.purpose || '').trim() as EmailOtpPurpose;

    if (!VALID_OTP_PURPOSES.has(purpose)) {
      return NextResponse.json(
        { error: 'Unsupported verification request type.' },
        { status: 400 }
      );
    }

    // Per-IP abuse protection
    const ipLimit = checkRateLimit({
      namespace: `otp_req_ip_${purpose}`,
      key: clientIp,
      maxRequests: 15,
      windowMs: 15 * 60 * 1000,
    });
    if (!ipLimit.allowed) {
      await writeSecurityAuditLog({
        action: 'rate_limit_exceeded',
        ipAddress: clientIp,
        userAgent,
        status: 'blocked',
        details: { endpoint: '/api/auth/otp/request', purpose },
      });
      return rateLimitExceededResponse(ipLimit.retryAfterSeconds);
    }

    // =========================================================================
    // A. PUBLIC PURPOSES (`forgot_password`, `account_recovery`) — ANTI-ENUMERATION
    // =========================================================================
    if (PUBLIC_PURPOSES.has(purpose)) {
      const targetEmail = normalizeBasicEmail(body?.email);
      if (!isBasicEmailValid(targetEmail)) {
        return NextResponse.json(
          { error: 'Please enter a valid email address.' },
          { status: 400 }
        );
      }

      const emailLimit = checkRateLimit({
        namespace: `otp_req_pub_${purpose}`,
        key: `${clientIp}:${targetEmail}`,
        maxRequests: 5,
        windowMs: 15 * 60 * 1000,
      });
      if (!emailLimit.allowed) {
        return rateLimitExceededResponse(emailLimit.retryAfterSeconds);
      }

      const genericSuccessMessage =
        'If an account is associated with this email address, a 6-digit verification code has been sent.';

      let authUser: any = null;
      try {
        authUser = await adminAuth.getUserByEmail(targetEmail);
      } catch {
        // Account does not exist — perform subtle timing equalization and return identical response
        // so attackers cannot enumerate registered Lonkind email addresses.
        await new Promise((r) => setTimeout(r, 180 + crypto.randomInt(0, 140)));
        return NextResponse.json({
          success: true,
          requestId: crypto.randomUUID(),
          expiresInSeconds: 600,
          cooldownSeconds: 60,
          message: genericSuccessMessage,
        });
      }

      const userSnap = await adminDb
        .collection('users')
        .doc(authUser.uid)
        .get()
        .catch(() => null);
      const recipientName = String(userSnap?.data()?.name || authUser.displayName || '').trim();

      const issued = await issueEmailOtpChallenge({
        uid: authUser.uid,
        email: targetEmail,
        purpose,
        recipientName,
        ipAddress: clientIp,
      });

      if (!issued.ok) {
        if (issued.status === 429) {
          return NextResponse.json(
            { error: issued.error, retryAfterSeconds: issued.retryAfterSeconds },
            { status: 429 }
          );
        }
        return NextResponse.json({ error: issued.error }, { status: issued.status });
      }

      return NextResponse.json({
        success: true,
        requestId: issued.requestId,
        expiresInSeconds: issued.expiresInSeconds,
        cooldownSeconds: issued.cooldownSeconds,
        message: genericSuccessMessage,
      });
    }

    // =========================================================================
    // B. AUTHENTICATED PURPOSES (Requires Verified Firebase ID Token)
    // =========================================================================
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
    const authTimeSec = Number(decoded.auth_time || 0);
    const nowSec = Math.floor(Date.now() / 1000);

    // Require recent authentication (reauth within 15 min) for sensitive account mutations
    if (
      (purpose === 'password_change' ||
        purpose === 'email_change' ||
        purpose === 'sensitive_operation') &&
      (authTimeSec <= 0 || nowSec - authTimeSec > RECENT_AUTH_MAX_AGE_SECONDS)
    ) {
      return NextResponse.json(
        {
          error: 'Please confirm your current password before making this security change.',
          code: 'REAUTH_REQUIRED',
        },
        { status: 403 }
      );
    }

    const [authUser, userSnap] = await Promise.all([
      adminAuth.getUser(uid),
      adminDb.collection('users').doc(uid).get().catch(() => null),
    ]);

    const currentEmail = String(authUser.email || userSnap?.data()?.email || '')
      .trim()
      .toLowerCase();
    const recipientName = String(userSnap?.data()?.name || authUser.displayName || '').trim();

    if (purpose === 'registration_verification') {
      if (!currentEmail || !isBasicEmailValid(currentEmail)) {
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
          email: currentEmail,
        });
      }
    }

    // For `email_change`, validate the NEW @gmail.com address & ensure it is not already taken
    let destinationEmail = currentEmail;
    let pendingEmail: string | undefined;

    if (purpose === 'email_change') {
      const gmailCheck = validateStrictGmail(String(body?.newEmail || ''));
      if (!gmailCheck.valid) {
        return NextResponse.json({ error: gmailCheck.error }, { status: 400 });
      }
      if (gmailCheck.normalizedEmail === currentEmail) {
        return NextResponse.json(
          { error: 'Please enter a different @gmail.com address than your current email.' },
          { status: 400 }
        );
      }

      // Ensure new email (and canonical dot-variant) is not already in use
      const existingByCanonical = await adminDb
        .collection('users')
        .where('canonicalEmail', '==', gmailCheck.canonicalEmail)
        .limit(1)
        .get();
      const takenByOther = existingByCanonical.docs.some((d) => d.id !== uid);
      if (takenByOther) {
        return NextResponse.json(
          { error: 'That Gmail address is already associated with another Lonkind account.' },
          { status: 409 }
        );
      }
      try {
        const existingAuth = await adminAuth.getUserByEmail(gmailCheck.normalizedEmail);
        if (existingAuth.uid !== uid) {
          return NextResponse.json(
            { error: 'That Gmail address is already associated with another Lonkind account.' },
            { status: 409 }
          );
        }
      } catch {
        // Good — email is not taken in Firebase Auth
      }

      destinationEmail = gmailCheck.normalizedEmail;
      pendingEmail = gmailCheck.normalizedEmail;
    }

    if (!destinationEmail || !isBasicEmailValid(destinationEmail)) {
      return NextResponse.json(
        { error: 'No valid email address is available for verification.' },
        { status: 400 }
      );
    }

    const issued = await issueEmailOtpChallenge({
      uid,
      email: destinationEmail,
      purpose,
      recipientName,
      pendingEmail,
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
      requestId: issued.requestId,
      email: destinationEmail,
      expiresInSeconds: issued.expiresInSeconds,
      cooldownSeconds: issued.cooldownSeconds,
    });
  } catch (err: any) {
    console.error('[POST /api/auth/otp/request] Error:', err?.message || 'unexpected_error');
    return NextResponse.json(
      { error: 'Something went wrong while sending your verification code. Please try again.' },
      { status: 500 }
    );
  }
}
