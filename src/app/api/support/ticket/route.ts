import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { sendAdminAlertEmail } from '@/lib/admin-alert-email';
import { sendSupportAutoReplyEmail } from '@/lib/support-autoresponder';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/security-shield';

const TicketPayloadSchema = z.object({
  email: z.string().email('Please provide a valid email address.'),
  category: z.string().min(2).max(60).optional(),
  subject: z.string().min(4, 'Subject must be at least 4 characters.').max(140),
  message: z.string().min(15, 'Message must be at least 15 characters.').max(3000),
});

/**
 * POST /api/support/ticket
 * Persists a Help & Support ticket to Firestore `support_tickets` with status: 'OPEN'.
 * Works for both authenticated Lonkind members and signed-out public visitors.
 */
export async function POST(req: NextRequest) {
  try {
    const ipRl = checkRateLimit({
      namespace: 'support_ticket_ip',
      key: getClientIp(req),
      maxRequests: 5,
      windowMs: 10 * 60 * 1000,
    });
    if (!ipRl.allowed) {
      return rateLimitExceededResponse(ipRl.retryAfterSeconds);
    }

    const raw = await req.json().catch(() => null);
    const parsed = TicketPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Please complete all fields accurately.', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    let userId: string | null = null;
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        userId = decoded.uid;
      } catch {
        // Proceed as public visitor ticket if token expired
      }
    }

    const cleanEmail = parsed.data.email.trim().toLowerCase();
    const cleanCategory = parsed.data.category || 'General Support';
    const cleanSubject = parsed.data.subject.trim();
    const cleanMessage = parsed.data.message.trim();

    const docRef = await adminDb.collection('support_tickets').add({
      userId: userId || 'guest',
      email: cleanEmail,
      category: cleanCategory,
      subject: cleanSubject,
      message: cleanMessage,
      status: 'OPEN',
      source: 'settings_support_hub',
      createdAt: FieldValue.serverTimestamp(),
    });

    const [, autoReplyResult] = await Promise.all([
      sendAdminAlertEmail({
        kind: 'support_ticket',
        subject: `[Lonkind Support] ${cleanCategory}: ${cleanSubject}`,
        headline: cleanSubject,
        replyTo: cleanEmail,
        fields: [
          { label: 'Ticket ID', value: docRef.id },
          { label: 'From Email', value: cleanEmail },
          { label: 'Category', value: cleanCategory },
          { label: 'User ID', value: userId || 'Public Visitor (Signed Out)' },
        ],
        bodyText: cleanMessage,
        actionUrl: 'https://lonkind.com/?view=admin',
        actionLabel: 'Open Lonkind Admin Dashboard',
      }),
      sendSupportAutoReplyEmail({
        toEmail: cleanEmail,
        ticketId: docRef.id,
        category: cleanCategory,
      }),
    ]);

    return NextResponse.json({
      success: true,
      ticketId: docRef.id,
      status: 'OPEN',
      autoReplySent: autoReplyResult.sent,
      awayMode: autoReplyResult.awayMode,
    });
  } catch (err) {
    console.error('[POST /api/support/ticket] Error:', err);
    return NextResponse.json(
      { error: 'Unable to submit your support ticket right now. Please try again shortly in Lonkind Support.' },
      { status: 500 }
    );
  }
}
