import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

const MAX_WRONG_ATTEMPTS = 5;

function hashEmailOtp(uid: string, email: string, code: string, salt: string): string {
  return crypto
    .createHash('sha256')
    .update(`${uid}:${email.toLowerCase()}:${code}:${salt}`)
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

/**
 * POST /api/auth/email-otp/verify
 * Verifies the user's 6-digit email verification code against the salted SHA-256 hash
 * stored in `email_otp_verifications/{uid}` and sets `emailVerified: true` on both
 * Firebase Auth (via Admin SDK) and Firestore `users/{uid}`.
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

    // Rate limit verification guesses (max 12 per 15 min)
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
    const cleanCode = String(body?.code || '').replace(/\D/g, '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return NextResponse.json(
        { error: 'Please enter the complete 6-digit verification code.' },
        { status: 400 }
      );
    }

    const otpRef = adminDb.collection('email_otp_verifications').doc(uid);
    const otpSnap = await otpRef.get();

    if (!otpSnap.exists) {
      return NextResponse.json(
        { error: 'No active verification code found. Please tap "Resend Code" to get a new one.' },
        { status: 400 }
      );
    }

    const data = otpSnap.data() || {};
    const expiresAtMs = Number(data.expiresAtMs || 0);
    const attempts = Number(data.attempts || 0);
    const storedEmail = String(data.email || '').toLowerCase();
    const storedHash = String(data.codeHash || '');
    const salt = String(data.salt || '');

    if (Date.now() > expiresAtMs) {
      await otpRef.delete().catch(() => {});
      return NextResponse.json(
        { error: 'This 6-digit code has expired. Please request a fresh verification code.' },
        { status: 400 }
      );
    }

    if (attempts >= MAX_WRONG_ATTEMPTS) {
      await otpRef.delete().catch(() => {});
      return NextResponse.json(
        { error: 'Too many incorrect attempts. Please request a new 6-digit verification code.' },
        { status: 429 }
      );
    }

    const expectedHash = hashEmailOtp(uid, storedEmail, cleanCode, salt);
    if (!timingSafeHexEqual(expectedHash, storedHash)) {
      const nextAttempts = attempts + 1;
      if (nextAttempts >= MAX_WRONG_ATTEMPTS) {
        await otpRef.delete().catch(() => {});
        return NextResponse.json(
          { error: 'Too many incorrect attempts. Please request a new 6-digit verification code.' },
          { status: 429 }
        );
      }
      await otpRef.update({ attempts: FieldValue.increment(1) }).catch(() => {});
      const remaining = MAX_WRONG_ATTEMPTS - nextAttempts;
      return NextResponse.json(
        {
          error: `Incorrect 6-digit code. Please check your email and try again (${remaining} ${
            remaining === 1 ? 'attempt' : 'attempts'
          } left).`,
        },
        { status: 400 }
      );
    }

    // Verified! Delete single-use OTP and mark official Firebase Auth + Firestore profile verified
    await Promise.all([
      otpRef.delete().catch(() => {}),
      adminAuth.updateUser(uid, { emailVerified: true }),
      adminDb.collection('users').doc(uid).set(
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
      email: storedEmail,
    });
  } catch (err: any) {
    console.error('[POST /api/auth/email-otp/verify] Error:', err);
    return NextResponse.json(
      { error: 'Something went wrong while verifying your code. Please try again.' },
      { status: 500 }
    );
  }
}
