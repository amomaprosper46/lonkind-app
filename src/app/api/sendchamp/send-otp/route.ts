import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { normalizeToE164, sendPhoneAuthOtp } from '@/services/otpFailoverRouter';
import {
  isPhoneVerificationLocked,
  PHONE_VERIFICATION_LOCKED_CODE,
  PHONE_VERIFICATION_LOCKED_MESSAGE,
} from '@/lib/phone-verification-lock';
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * POST /api/sendchamp/send-otp
 * Unified, HMAC-hashed, multi-provider automatic failover Phone OTP dispatcher
 * for Phone Sign In & Sign Up (SendChamp WhatsApp/SMS -> Termii / Twilio failover).
 * Never stores plaintext OTP codes in Firestore.
 */
export async function POST(req: NextRequest) {
  if (isPhoneVerificationLocked()) {
    return NextResponse.json(
      { success: false, error: PHONE_VERIFICATION_LOCKED_MESSAGE, code: PHONE_VERIFICATION_LOCKED_CODE },
      { status: 503 }
    );
  }
  try {
    const body = await req.json().catch(() => null);
    const phoneNumber = typeof body?.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
    const channel: 'sms' | 'whatsapp' = body?.channel === 'whatsapp' ? 'whatsapp' : 'sms';
    const mode: 'signin' | 'signup' | 'check_only' =
      body?.mode === 'signin'
        ? 'signin'
        : body?.mode === 'check_only'
        ? 'check_only'
        : 'signup';

    if (!phoneNumber) {
      return NextResponse.json({ error: 'Valid phone number is required.' }, { status: 400 });
    }

    const clientIp = getClientIp(req);
    const userAgent = req.headers.get('user-agent') || '';

    const rl = checkRateLimit({
      namespace: 'auth_send_otp',
      key: `${clientIp}:${phoneNumber}`,
      ...RATE_LIMIT_PRESETS.AUTH_BRUTE_FORCE,
    });
    if (!rl.allowed) {
      await writeSecurityAuditLog({
        action: 'failed_login_spike',
        ipAddress: clientIp,
        userAgent,
        status: 'blocked',
        details: { endpoint: '/api/sendchamp/send-otp' },
      });
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    // For Phone Sign-In, verify a Lonkind account actually exists before dispatching any OTP
    if (mode === 'signin' || mode === 'check_only') {
      const normalized = normalizeToE164(phoneNumber);
      if (!normalized) {
        return NextResponse.json({ error: 'Valid phone number with country code is required.' }, { status: 400 });
      }
      let hasRegisteredAccount = false;
      const registrySnap = await adminDb.collection('phone_registry').doc(normalized).get().catch(() => null);
      if (registrySnap?.exists && registrySnap.data()?.uid) {
        const userDoc = await adminDb.collection('users').doc(String(registrySnap.data()!.uid)).get().catch(() => null);
        hasRegisteredAccount = Boolean(userDoc?.exists);
      } else {
        try {
          const authUser = await adminAuth.getUserByPhoneNumber(normalized);
          const userDoc = await adminDb.collection('users').doc(authUser.uid).get().catch(() => null);
          hasRegisteredAccount = Boolean(userDoc?.exists);
        } catch {
          hasRegisteredAccount = false;
        }
      }

      if (!hasRegisteredAccount) {
        return NextResponse.json(
          {
            success: false,
            code: 'ACCOUNT_NOT_FOUND',
            error: 'No Lonkind account is registered with this phone number yet. Please Sign Up first.',
          },
          { status: 404 }
        );
      }

      if (mode === 'check_only') {
        return NextResponse.json({ success: true, exists: true, phoneE164: normalized });
      }
    }

    const result = await sendPhoneAuthOtp({
      rawPhone: phoneNumber,
      channel,
      ipAddress: clientIp,
      userAgent,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          success: false,
          error: result.error,
          ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
        },
        { status: result.status }
      );
    }

    const deliveryLabel = result.channelUsed === 'whatsapp' ? 'WhatsApp' : 'SMS';
    return NextResponse.json({
      success: true,
      message: `A 6-digit verification code has been sent to ${result.phoneE164} via ${deliveryLabel}.`,
      expiresInSeconds: result.expiresInSeconds,
      cooldownSeconds: result.cooldownSeconds,
    });
  } catch (error: any) {
    console.error('[PhoneAuth Send OTP Exception]:', error?.message || 'unknown');
    return NextResponse.json(
      { error: 'Could not send your verification code right now. Please try again.' },
      { status: 500 }
    );
  }
}
