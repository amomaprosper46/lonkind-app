import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifySuperAdminRequest } from '@/lib/admin-auth';
import {
  dispatchDirectWhatsAppOtp,
  getWhatsAppGatewayStatus,
} from '@/lib/whatsapp-otp-gateway';
import { normalizeToE164 } from '@/services/otpFailoverRouter';
import { getClientIp, writeSecurityAuditLog } from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/whatsapp-test
 * Super-admin status check for the Direct WhatsApp OTP Gateway.
 */
export async function GET(req: NextRequest) {
  const authCheck = await verifySuperAdminRequest(req);
  if (!authCheck.authorized) {
    return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
  }

  return NextResponse.json({
    whatsapp: getWhatsAppGatewayStatus(),
    phoneVerificationEnabled: process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION === 'true',
  });
}

/**
 * POST /api/admin/whatsapp-test
 * Super-admin live delivery test for Direct WhatsApp API before unlocking Phone Verification.
 */
export async function POST(req: NextRequest) {
  const authCheck = await verifySuperAdminRequest(req);
  if (!authCheck.authorized) {
    return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
  }

  const body = await req.json().catch(() => null);
  const phoneE164 = normalizeToE164(String(body?.phone || ''));
  if (!phoneE164) {
    return NextResponse.json(
      { error: 'Please enter a valid international phone number (e.g., +2348012345678).' },
      { status: 400 }
    );
  }

  const testCode = String(crypto.randomInt(100000, 1000000));
  const result = await dispatchDirectWhatsAppOtp({
    phoneE164,
    otpCode: testCode,
    ttlMinutes: 5,
    customMessage: `Lonkind WhatsApp API Test: Your sample verification code is ${testCode}. Gateway is live!`,
  });

  await writeSecurityAuditLog({
    action: 'admin_platform_control',
    actorUid: authCheck.uid,
    actorHandle: authCheck.handle,
    ipAddress: getClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
    status: result.ok ? 'success' : 'failed',
    details: {
      control: 'whatsapp_test_send',
      mode: result.mode,
      ...(result.ok ? { messageId: result.messageId || null } : { error: result.error }),
    },
  });

  if (!result.ok) {
    return NextResponse.json(
      { success: false, mode: result.mode, error: result.error },
      { status: 502 }
    );
  }

  return NextResponse.json({
    success: true,
    mode: result.mode,
    phoneE164,
    messageId: result.messageId || null,
    message: `Test WhatsApp message dispatched to ${phoneE164}.`,
  });
}
