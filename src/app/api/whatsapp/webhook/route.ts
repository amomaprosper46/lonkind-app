import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  getClientIp,
  verifyWebhookSignatureTimingSafe,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * GET /api/whatsapp/webhook
 * Meta WhatsApp Cloud API webhook verification handshake.
 * Callback URL to paste into Meta App Dashboard:
 *   https://lonkind.com/api/whatsapp/webhook
 */
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get('hub.mode') || '';
  const token = req.nextUrl.searchParams.get('hub.verify_token') || '';
  const challenge = req.nextUrl.searchParams.get('hub.challenge') || '';

  const expectedToken = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();
  if (!expectedToken) {
    return NextResponse.json(
      { error: 'WhatsApp webhook verify token is not configured.' },
      { status: 503 }
    );
  }

  if (
    mode === 'subscribe' &&
    challenge &&
    verifyWebhookSignatureTimingSafe(token, expectedToken)
  ) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  return NextResponse.json({ error: 'Webhook verification failed.' }, { status: 403 });
}

/**
 * POST /api/whatsapp/webhook
 * Receives WhatsApp delivery status callbacks (sent / delivered / read / failed).
 * Validates `X-Hub-Signature-256` whenever `WHATSAPP_APP_SECRET` is configured.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const appSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
  const ipAddress = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  if (appSecret) {
    const signatureHeader = (req.headers.get('x-hub-signature-256') || '').trim();
    const expectedSig = `sha256=${crypto
      .createHmac('sha256', appSecret)
      .update(rawBody, 'utf8')
      .digest('hex')}`;

    if (!verifyWebhookSignatureTimingSafe(signatureHeader, expectedSig)) {
      await writeSecurityAuditLog({
        action: 'webhook_signature_rejected',
        ipAddress,
        userAgent,
        status: 'blocked',
        details: { endpoint: '/api/whatsapp/webhook' },
      });
      return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
    }
  }

  try {
    const payload = JSON.parse(rawBody || '{}');
    const entries = Array.isArray(payload?.entry) ? payload.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const statuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
        for (const st of statuses) {
          if (st?.status === 'failed') {
            const firstErr = Array.isArray(st?.errors) ? st.errors[0] : null;
            await writeSecurityAuditLog({
              action: 'sms_provider_failover',
              ipAddress,
              userAgent,
              status: 'failed',
              details: {
                failedProvider: 'whatsapp',
                messageId: String(st?.id || ''),
                errorCode: firstErr?.code || null,
                error: String(firstErr?.title || firstErr?.message || 'WhatsApp delivery failed').slice(0, 200),
              },
            });
          }
        }
      }
    }
  } catch {
    // Acknowledge malformed webhook payloads gracefully after signature check
  }

  return NextResponse.json({ received: true }, { status: 200 });
}
