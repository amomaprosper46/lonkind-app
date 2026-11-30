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

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const RESEND_COOLDOWN_MS = 55 * 1000; // ~60s resend cooldown (5s network grace)
const MAX_SENDS_PER_HOUR = 6;
const HOURLY_WINDOW_MS = 60 * 60 * 1000;

function hashEmailOtp(uid: string, email: string, code: string, salt: string): string {
  return crypto
    .createHash('sha256')
    .update(`${uid}:${email.toLowerCase()}:${code}:${salt}`)
    .digest('hex');
}

function buildVerificationEmailHtml(code: string, recipientName: string): string {
  const spacedCode = `${code.slice(0, 3)} ${code.slice(3)}`;
  const safeName = recipientName
    .replace(/[<>&"']/g, '')
    .trim()
    .slice(0, 60);

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background-color:#0b0d12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e5e7eb;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:460px;background-color:#131722;border:1px solid #262c3d;border-radius:16px;padding:32px 28px;">
          <tr>
            <td align="center" style="padding-bottom:18px;">
              <div style="font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">Lonkind</div>
              <div style="font-size:12px;color:#94a3b8;margin-top:4px;">Account Verification</div>
            </td>
          </tr>
          <tr>
            <td style="font-size:15px;line-height:1.6;color:#cbd5e1;padding-bottom:20px;">
              Hi${safeName ? ` ${safeName}` : ''},<br /><br />
              Use the 6-digit verification code below to verify your email address on <strong style="color:#ffffff;">Lonkind</strong>:
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:8px 0 24px 0;">
              <div style="display:inline-block;background-color:#1e1b4b;border:1px solid #4f46e5;border-radius:14px;padding:16px 28px;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">
                ${spacedCode}
              </div>
            </td>
          </tr>
          <tr>
            <td style="font-size:13px;line-height:1.6;color:#94a3b8;padding-bottom:16px;">
              This code expires in <strong style="color:#e2e8f0;">10 minutes</strong>. For your security, never share this code with anyone — Lonkind support will never ask for it.
            </td>
          </tr>
          <tr>
            <td style="border-top:1px solid #262c3d;padding-top:16px;font-size:11px;color:#64748b;text-align:center;">
              If you did not request this code, you can safely ignore this email.<br />
              &copy; 2026 Lonkind Technologies &bull; lonkind.com
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendViaResendApi(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ ok: boolean; status: number; message?: string; id?: string }> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      message: String(data?.message || data?.error || `HTTP ${res.status}`),
    };
  }
  return { ok: true, status: res.status, id: data?.id };
}

/**
 * POST /api/auth/email-otp/send
 * Generates a cryptographically secure 6-digit email verification code,
 * stores only its salted SHA-256 hash in server-only `email_otp_verifications/{uid}`,
 * and emails the code via Resend.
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

    // Rate limit per user (max 6 sends / hour)
    const rl = checkRateLimit({
      namespace: 'email_otp_send',
      key: uid,
      maxRequests: MAX_SENDS_PER_HOUR,
      windowMs: HOURLY_WINDOW_MS,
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

    const [authUser, userSnap, existingOtpSnap] = await Promise.all([
      adminAuth.getUser(uid),
      adminDb.collection('users').doc(uid).get().catch(() => null),
      adminDb.collection('email_otp_verifications').doc(uid).get().catch(() => null),
    ]);

    const recipientEmail = String(authUser.email || userSnap?.data()?.email || '').trim().toLowerCase();
    if (!recipientEmail || !recipientEmail.includes('@')) {
      return NextResponse.json(
        { error: 'No email address is linked to this account.' },
        { status: 400 }
      );
    }

    // Already verified — no need to send another email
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

    // Enforce 60s server-side resend cooldown
    const nowMs = Date.now();
    const existingData = existingOtpSnap?.exists ? existingOtpSnap.data() : null;
    const lastSentAtMs = Number(existingData?.lastSentAtMs || 0);
    if (lastSentAtMs > 0 && nowMs - lastSentAtMs < RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (nowMs - lastSentAtMs)) / 1000));
      return NextResponse.json(
        {
          error: `Please wait ${waitSec} seconds before requesting another verification code.`,
          retryAfterSeconds: waitSec,
        },
        { status: 429 }
      );
    }

    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    if (!apiKey) {
      console.error('[EmailOTP/send] Missing email delivery key in server env.');
      return NextResponse.json(
        { error: 'Email verification service is temporarily unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }

    // Generate cryptographically secure 6-digit code & salted SHA-256 hash
    const code = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const codeHash = hashEmailOtp(uid, recipientEmail, code, salt);

    const recipientName = String(
      userSnap?.data()?.name || authUser.displayName || ''
    ).trim();
    const primaryFrom = (process.env.RESEND_FROM_EMAIL || 'Lonkind <noreply@lonkind.com>').trim();
    const subject = `${code} is your Lonkind verification code`;
    const html = buildVerificationEmailHtml(code, recipientName);
    const text = `Your Lonkind verification code is ${code}. It expires in 10 minutes. Never share this code with anyone.`;

    let delivery = await sendViaResendApi({
      apiKey,
      from: primaryFrom,
      to: recipientEmail,
      subject,
      html,
      text,
    });

    // Graceful fallback to onboarding@resend.dev if custom domain DNS is not verified yet
    if (
      !delivery.ok &&
      primaryFrom !== 'Lonkind <onboarding@resend.dev>' &&
      (delivery.status === 403 || /domain|verify|not verified/i.test(delivery.message || ''))
    ) {
      console.warn(
        '[EmailOTP/send] Custom sender domain not yet verified in Resend; attempting fallback sender:',
        delivery.message
      );
      delivery = await sendViaResendApi({
        apiKey,
        from: 'Lonkind <onboarding@resend.dev>',
        to: recipientEmail,
        subject,
        html,
        text,
      });
    }

    if (!delivery.ok) {
      console.error('[EmailOTP/send] Email dispatch failed:', {
        status: delivery.status,
        message: delivery.message,
      });
      return NextResponse.json(
        {
          error:
            'We could not send your verification code right now. Please try again in a moment.',
        },
        { status: 502 }
      );
    }

    // Save hashed code only after successful email handoff
    await adminDb.collection('email_otp_verifications').doc(uid).set({
      uid,
      email: recipientEmail,
      codeHash,
      salt,
      attempts: 0,
      expiresAtMs: nowMs + OTP_EXPIRY_MS,
      lastSentAtMs: nowMs,
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      email: recipientEmail,
      expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
    });
  } catch (err: any) {
    console.error('[POST /api/auth/email-otp/send] Error:', err);
    return NextResponse.json(
      { error: 'Something went wrong while sending your verification code. Please try again.' },
      { status: 500 }
    );
  }
}
