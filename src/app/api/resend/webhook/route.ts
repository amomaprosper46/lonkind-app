import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { getClientIp, writeSecurityAuditLog } from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

const MAX_TIMESTAMP_DRIFT_SECONDS = 300; // 5-minute replay protection window

/**
 * Verifies Resend's Svix HMAC-SHA256 webhook signature (`svix-id`, `svix-timestamp`, `svix-signature`)
 * using constant-time comparison and a 5-minute replay window.
 */
function verifyResendSvixSignature(params: {
  rawBody: string;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
  webhookSecret: string;
}): boolean {
  const { rawBody, svixId, svixTimestamp, svixSignature, webhookSecret } = params;
  if (!svixId || !svixTimestamp || !svixSignature || !webhookSecret) {
    return false;
  }

  const tsNum = Number(svixTimestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > MAX_TIMESTAMP_DRIFT_SECONDS) {
    return false;
  }

  const cleanSecret = webhookSecret.trim().replace(/^whsec_/, '');
  let secretBytes: Buffer;
  try {
    secretBytes = Buffer.from(cleanSecret, 'base64');
  } catch {
    return false;
  }
  if (secretBytes.length === 0) return false;

  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedSig = crypto
    .createHmac('sha256', secretBytes)
    .update(signedContent, 'utf8')
    .digest('base64');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  const candidates = svixSignature
    .split(/\s+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    const [version, sig] = candidate.split(',', 2);
    if (version !== 'v1' || !sig) continue;
    const actualBuf = Buffer.from(sig, 'utf8');
    if (actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return true;
    }
  }

  return false;
}

/**
 * POST /api/resend/webhook
 * Receives signed Resend email lifecycle webhooks (`email.sent`, `email.delivered`,
 * `email.delivery_delayed`, `email.bounced`, `email.complained`, etc.) and records
 * idempotent delivery telemetry in `email_delivery_events/{svixId}` + bounce/complaint alerts.
 */
export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  try {
    const webhookSecret = (process.env.RESEND_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) {
      console.error('[Resend Webhook] Missing RESEND_WEBHOOK_SECRET in server environment.');
      return NextResponse.json(
        { error: 'Webhook verification secret is not configured.' },
        { status: 503 }
      );
    }

    const rawBody = await req.text();
    const svixId = req.headers.get('svix-id') || '';
    const svixTimestamp = req.headers.get('svix-timestamp') || '';
    const svixSignature = req.headers.get('svix-signature') || '';

    const isValid = verifyResendSvixSignature({
      rawBody,
      svixId,
      svixTimestamp,
      svixSignature,
      webhookSecret,
    });

    if (!isValid) {
      await writeSecurityAuditLog({
        action: 'webhook_signature_rejected',
        ipAddress: clientIp,
        userAgent,
        status: 'blocked',
        details: {
          endpoint: '/api/resend/webhook',
          hasHeaders: Boolean(svixId && svixTimestamp && svixSignature),
        },
      }).catch(() => {});

      return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
    }

    let event: any;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
    }

    const eventType = String(event?.type || 'unknown');
    const data = event?.data || {};
    const emailId = String(data?.email_id || '');
    const recipients = Array.isArray(data?.to)
      ? data.to.map((r: any) => String(r).toLowerCase()).slice(0, 10)
      : typeof data?.to === 'string'
      ? [data.to.toLowerCase()]
      : [];
    const subject = typeof data?.subject === 'string' ? data.subject.slice(0, 160) : '';
    const bounceReason =
      typeof data?.bounce?.message === 'string'
        ? data.bounce.message.slice(0, 240)
        : typeof data?.reason === 'string'
        ? data.reason.slice(0, 240)
        : null;

    const docId = svixId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `evt_${Date.now()}`;
    await adminDb
      .collection('email_delivery_events')
      .doc(docId)
      .set(
        {
          svixId,
          eventType,
          emailId,
          to: recipients,
          from: typeof data?.from === 'string' ? data.from : '',
          subject,
          bounceReason,
          eventCreatedAt: typeof event?.created_at === 'string' ? event.created_at : null,
          receivedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

    // Log bounces & spam complaints to immutable security audit logs for super-admin visibility
    if (eventType === 'email.bounced' || eventType === 'email.complained') {
      await writeSecurityAuditLog({
        action: 'email_delivery_alert',
        ipAddress: clientIp,
        userAgent,
        status: 'failed',
        details: {
          endpoint: '/api/resend/webhook',
          eventType,
          emailId,
          to: recipients[0] || '',
          bounceReason,
        },
      }).catch(() => {});
    }

    return NextResponse.json({ received: true, eventType, id: docId });
  } catch (err: any) {
    console.error('[POST /api/resend/webhook] Error:', err);
    return NextResponse.json({ error: 'Webhook processing error.' }, { status: 500 });
  }
}
