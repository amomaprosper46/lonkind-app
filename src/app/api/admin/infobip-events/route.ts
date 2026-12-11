import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifySuperAdminRequest } from '@/lib/admin-auth';
import { getInfobipWebhookSecret } from '@/lib/infobip-webhook';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/infobip-events
 * Super-Admin read-only feed of masked, OTP-redacted Infobip WhatsApp webhook events.
 */
export async function GET(req: NextRequest) {
  const authCheck = await verifySuperAdminRequest(req);
  if (!authCheck.authorized) {
    return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
  }

  try {
    const snap = await adminDb
      .collection('infobip_webhook_events')
      .orderBy('receivedAt', 'desc')
      .limit(30)
      .get();

    const summary = {
      total: 0,
      inbound_message: 0,
      delivery_report: 0,
      seen_status: 0,
      template_update: 0,
      account_registration: 0,
      account_update: 0,
    };

    const events = snap.docs.map((doc) => {
      const d = doc.data() || {};
      const cat = String(d.category || '') as keyof typeof summary;
      summary.total += 1;
      if (cat in summary && cat !== 'total') {
        summary[cat] += 1;
      }

      return {
        id: doc.id,
        category: d.category || 'unknown',
        eventName: d.eventName || '',
        messageId: d.messageId || null,
        senderMasked: d.senderMasked || null,
        recipientMasked: d.recipientMasked || null,
        statusGroup: d.statusGroup || null,
        statusName: d.statusName || null,
        errorName: d.errorName || null,
        templateName: d.templateName || null,
        templateStatus: d.templateStatus || null,
        accountStatus: d.accountStatus || null,
        qualityRating: d.qualityRating || null,
        redactedPreview: d.redactedPreview || null,
        occurredAt: d.occurredAt || null,
        receivedAt: d.receivedAt?.toDate?.()?.toISOString?.() || null,
      };
    });

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com').replace(/\/$/, '');

    return NextResponse.json({
      webhookUrl: `${appUrl}/api/webhooks/infobip`,
      hmacSecretConfigured: Boolean(getInfobipWebhookSecret()),
      summary,
      events,
    });
  } catch (error: any) {
    console.error('[GET /api/admin/infobip-events] Error:', error);
    return NextResponse.json(
      { error: 'Failed to load Infobip webhook events.' },
      { status: 500 }
    );
  }
}
