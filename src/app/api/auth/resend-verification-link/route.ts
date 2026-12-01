import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';

export const dynamic = 'force-dynamic';

const COOLDOWN_MS = 55 * 1000;
const HOURLY_LIMIT = 6;
const WINDOW_MS = 60 * 60 * 1000;

function buildVerificationLinkHtml(verificationUrl: string, recipientName: string): string {
  const safeName = recipientName
    .replace(/[<>&"']/g, '')
    .trim()
    .slice(0, 60);
  const safeUrl = verificationUrl.replace(/"/g, '&quot;');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background-color:#0b0d12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e5e7eb;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background-color:#131722;border:1px solid #262c3d;border-radius:18px;padding:34px 28px;">
          <tr>
            <td align="center" style="padding-bottom:20px;">
              <div style="font-size:24px;font-weight:900;letter-spacing:-0.02em;color:#ffffff;">Lonkind</div>
              <div style="font-size:12px;color:#94a3b8;margin-top:4px;">Verify Your Gmail Account</div>
            </td>
          </tr>
          <tr>
            <td style="font-size:15px;line-height:1.65;color:#cbd5e1;padding-bottom:24px;">
              Hi${safeName ? ` ${safeName}` : ''},<br /><br />
              Welcome to <strong style="color:#ffffff;">Lonkind</strong>! Please confirm your Gmail address by clicking the button below so your account is fully verified and ready to go live, connect, and create.
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:4px 0 26px 0;">
              <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:linear-gradient(135deg,#4f46e5,#6366f1);color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;padding:14px 28px;border-radius:12px;box-shadow:0 6px 20px rgba(79,70,229,0.35);">
                Verify My Gmail Account
              </a>
            </td>
          </tr>
          <tr>
            <td style="font-size:12px;line-height:1.6;color:#94a3b8;padding-bottom:18px;word-break:break-all;">
              If the button does not open automatically, copy and paste this secure verification link into your browser:<br />
              <a href="${safeUrl}" style="color:#818cf8;text-decoration:underline;">${safeUrl}</a>
            </td>
          </tr>
          <tr>
            <td style="border-top:1px solid #262c3d;padding-top:16px;font-size:11px;color:#64748b;text-align:center;">
              If you did not create a Lonkind account, you can safely ignore this email.<br />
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

/**
 * POST /api/auth/resend-verification-link
 * Server-side mirror of `sendResendVerificationEmail` Cloud Function.
 * Generates an official verification link via Admin SDK and dispatches a branded
 * Lonkind HTML email strictly via Resend.
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'auth/resend-verification-link');
  if (!appCheck.ok) return appCheck.response;

  try {
    const authHeader = req.headers.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer) {
      return NextResponse.json(
        { error: 'Please sign in to send a verification email.' },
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
    const body = await req.json().catch(() => ({}));

    const [authUser, userSnap] = await Promise.all([
      adminAuth.getUser(uid),
      adminDb.collection('users').doc(uid).get().catch(() => null),
    ]);

    const recipientEmail = String(authUser.email || userSnap?.data()?.email || '')
      .trim()
      .toLowerCase();

    if (!recipientEmail || !recipientEmail.includes('@')) {
      return NextResponse.json(
        { error: 'No Gmail address is linked to this account.' },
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
        email: recipientEmail,
      });
    }

    const rateRef = adminDb.collection('email_verification_rate_limits').doc(uid);
    const nowMs = Date.now();
    const cutoffMs = nowMs - WINDOW_MS;

    const rateCheck = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(rateRef);
      const data = snap.exists ? snap.data() || {} : {};
      const lastSentAtMs = Number(data.lastSentAtMs || 0);
      if (lastSentAtMs > 0 && nowMs - lastSentAtMs < COOLDOWN_MS) {
        const waitSec = Math.max(1, Math.ceil((COOLDOWN_MS - (nowMs - lastSentAtMs)) / 1000));
        return { allowed: false as const, reason: 'cooldown' as const, waitSec };
      }

      const recent = Array.isArray(data.timestamps)
        ? (data.timestamps as number[]).filter((t) => typeof t === 'number' && t > cutoffMs)
        : [];
      if (recent.length >= HOURLY_LIMIT) {
        const oldest = Math.min(...recent);
        const waitMin = Math.max(1, Math.ceil((oldest + WINDOW_MS - nowMs) / 60000));
        return { allowed: false as const, reason: 'hourly' as const, waitMin };
      }

      tx.set(
        rateRef,
        {
          uid,
          email: recipientEmail,
          lastSentAtMs: nowMs,
          timestamps: [...recent, nowMs],
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return { allowed: true as const };
    });

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error:
            rateCheck.reason === 'cooldown'
              ? `Please wait ${rateCheck.waitSec} seconds before requesting another verification link.`
              : `You have reached the hourly limit for verification emails. Please try again in about ${rateCheck.waitMin} min.`,
        },
        { status: 429 }
      );
    }

    const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
    if (!resendApiKey) {
      await rateRef.set({ lastSentAtMs: 0 }, { merge: true }).catch(() => {});
      return NextResponse.json(
        { error: 'Verification email service is temporarily unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAtMs = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
    const verificationLink = `https://lonkind.com/verify-email?token=${encodeURIComponent(
      rawToken
    )}`;

    await adminDb.collection('email_link_verifications').doc(tokenHash).set({
      uid,
      email: recipientEmail,
      expiresAtMs,
      createdAt: FieldValue.serverTimestamp(),
    });

    const recipientName = String(
      body?.displayName || userSnap?.data()?.name || authUser.displayName || ''
    ).trim();
    const fromAddress = (
      process.env.RESEND_FROM_EMAIL || 'Lonkind <noreply@lonkind.com>'
    ).trim();

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [recipientEmail],
        subject: 'Verify Your Gmail Account — Lonkind',
        html: buildVerificationLinkHtml(verificationLink, recipientName),
        text: `Welcome to Lonkind! Please verify your Gmail address by opening this secure link:\n\n${verificationLink}\n\nThis link expires in 24 hours. If you did not create a Lonkind account, you can safely ignore this email.`,
      }),
    });

    if (!resendRes.ok) {
      await Promise.all([
        adminDb.collection('email_link_verifications').doc(tokenHash).delete().catch(() => {}),
        rateRef.set({ lastSentAtMs: 0 }, { merge: true }).catch(() => {}),
      ]);
      return NextResponse.json(
        {
          error:
            'We could not send your verification link right now. Please try again in a moment.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      alreadyVerified: false,
      email: recipientEmail,
    });
  } catch (err: any) {
    console.error('[POST /api/auth/resend-verification-link] Error:', err);
    return NextResponse.json(
      { error: 'We could not send your verification link right now. Please try again.' },
      { status: 500 }
    );
  }
}
