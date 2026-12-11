import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import {
  getClientIp,
  writeSecurityAuditLog,
} from '@/lib/security-shield';
import {
  getInfobipWebhookSecret,
  INFOBIP_MAX_PAYLOAD_BYTES,
  parseAndValidateInfobipPayload,
  verifyInfobipHmacSignature,
} from '@/lib/infobip-webhook';

export const dynamic = 'force-dynamic';

function isFirestoreAlreadyExistsError(err: unknown): boolean {
  const code = (err as any)?.code;
  const msg = String((err as any)?.message || '');
  return code === 6 || code === 'already-exists' || msg.includes('ALREADY_EXISTS');
}

/**
 * POST /api/webhooks/infobip
 * Receives signed Infobip WhatsApp lifecycle & inbound webhooks:
 *   - Inbound messages (`inbound_message`)
 *   - Delivery reports (`delivery_report`)
 *   - Seen / Read receipts (`seen_status`)
 *   - Template updates (`template_update`)
 *   - Account registration (`account_registration`)
 *   - Account updates (`account_update`)
 *
 * Security:
 *   - Fails closed with 503 if `INFOBIP_WEBHOOK_SECRET` is missing
 *   - Verifies HMAC-SHA256 signature in constant time over raw request body
 *   - Enforces payload size limits & strict schema validation
 *   - Deduplicates retries atomically via Firestore `doc.create()`
 *   - Stores zero raw phone PII, OTP codes, or API credentials
 */
export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  try {
    const secret = getInfobipWebhookSecret();
    if (!secret) {
      console.error('[Infobip Webhook] Missing INFOBIP_WEBHOOK_SECRET in server environment.');
      return NextResponse.json(
        { error: 'Infobip webhook HMAC secret is not configured.' },
        { status: 503 }
      );
    }

    const contentLengthHeader = Number(req.headers.get('content-length') || 0);
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > INFOBIP_MAX_PAYLOAD_BYTES) {
      return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    }

    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > INFOBIP_MAX_PAYLOAD_BYTES) {
      return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    }

    const signatureHeader =
      req.headers.get('x-hub-signature') ||
      req.headers.get('x-hub-signature-256') ||
      req.headers.get('x-infobip-signature') ||
      '';

    const signatureValid = verifyInfobipHmacSignature({
      rawBody,
      signatureHeader,
      secret,
    });

    if (!signatureValid) {
      await writeSecurityAuditLog({
        action: 'webhook_signature_rejected',
        ipAddress: clientIp,
        userAgent,
        status: 'blocked',
        details: {
          endpoint: '/api/webhooks/infobip',
          hasSignatureHeader: Boolean(signatureHeader),
        },
      });
      return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Malformed JSON payload.' }, { status: 400 });
    }

    const validated = parseAndValidateInfobipPayload(parsedJson);
    if (!validated.valid) {
      return NextResponse.json(
        { error: validated.reason || 'Invalid Infobip webhook payload.' },
        { status: 400 }
      );
    }

    let processed = 0;
    let duplicates = 0;

    for (const evt of validated.events) {
      const docRef = adminDb.collection('infobip_webhook_events').doc(evt.dedupKey);
      try {
        await docRef.create({
          ...evt,
          provider: 'infobip',
          channel: 'whatsapp',
          receivedAt: FieldValue.serverTimestamp(),
        });
        processed += 1;
      } catch (err) {
        if (isFirestoreAlreadyExistsError(err)) {
          duplicates += 1;
          continue;
        }
        throw err;
      }

      // Log high-signal WhatsApp delivery rejections or template rejections for audit visibility
      const isNegativeDlr =
        evt.category === 'delivery_report' &&
        ['REJECTED', 'UNDELIVERED', 'EXPIRED'].includes((evt.statusGroup || '').toUpperCase());
      const isNegativeTemplate =
        evt.category === 'template_update' &&
        ['REJECTED', 'PAUSED', 'DISABLED', 'DELETED'].includes(
          (evt.templateStatus || '').toUpperCase()
        );

      if (isNegativeDlr || isNegativeTemplate) {
        await writeSecurityAuditLog({
          action: 'sms_provider_failover',
          ipAddress: clientIp,
          userAgent,
          status: 'failed',
          details: {
            provider: 'infobip_whatsapp',
            category: evt.category,
            eventName: evt.eventName,
            messageId: evt.messageId,
            templateName: evt.templateName,
            templateStatus: evt.templateStatus,
            errorName: evt.errorName,
          },
        });
      }
    }

    return NextResponse.json(
      {
        received: true,
        processed,
        duplicates,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[Infobip Webhook] Processing error:', error);
    return NextResponse.json(
      { error: 'Unable to process webhook event.' },
      { status: 500 }
    );
  }
}
