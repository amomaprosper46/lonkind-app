import { NextRequest, NextResponse } from 'next/server';
import { sendPhoneAuthOtp } from '@/services/otpFailoverRouter';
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
