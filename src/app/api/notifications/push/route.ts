import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { sendPushNotification } from '@/app/actions/sendNotification';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

const PushPayloadSchema = z.object({
  recipientUid: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(280),
  data: z.record(z.string().max(300)).optional(),
});

function sanitizeRelativeUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed.slice(0, 240);
}

/**
 * POST /api/notifications/push
 * Authenticated push dispatch wrapper replacing unauthenticated Server Actions.
 */
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  let senderUid = '';
  try {
    const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    senderUid = decoded.uid;
  } catch {
    return NextResponse.json({ error: 'Invalid or expired session.' }, { status: 401 });
  }

  const rl = checkRateLimit({
    namespace: 'client_push_notify',
    key: `${senderUid}:${getClientIp(req)}`,
    maxRequests: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const raw = await req.json().catch(() => null);
  const parsed = PushPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid notification payload.' }, { status: 400 });
  }

  const { recipientUid, title, body, data } = parsed.data;
  if (recipientUid === senderUid) {
    return NextResponse.json({ success: true });
  }

  const safeData: Record<string, string> = {};
  if (data) {
    for (const [k, v] of Object.entries(data)) {
      if (k === 'url') {
        safeData.url = sanitizeRelativeUrl(v);
      } else if (/^[a-zA-Z0-9_]{1,40}$/.test(k)) {
        safeData[k] = v;
      }
    }
  }
  safeData.senderUid = senderUid;

  const notifId =
    safeData.type === 'new_message'
      ? `msg_${senderUid}_${Date.now()}`
      : undefined;
  if (notifId) {
    safeData.notificationId = notifId;
    try {
      const senderSnap = await adminDb.collection('users').doc(senderUid).get();
      const senderData = senderSnap.exists ? senderSnap.data() || {} : {};
      await adminDb
        .collection('users')
        .doc(recipientUid)
        .collection('notifications')
        .doc(notifId)
        .set({
          type: 'new_message',
          fromUser: {
            uid: senderUid,
            name: String(senderData.name || title.replace(/\s+sent you a.*$/i, '') || 'Lonkind Member'),
            handle: String(senderData.handle || 'member'),
            avatarUrl: String(senderData.avatarUrl || ''),
          },
          conversationId: safeData.conversationId || [senderUid, recipientUid].sort().join('_'),
          messageSnippet: body.slice(0, 120),
          timestamp: FieldValue.serverTimestamp(),
          read: false,
        });
    } catch (err) {
      console.warn('[POST /api/notifications/push] Could not persist in-app message notification:', err);
    }
  }

  const result = await sendPushNotification(recipientUid, title, body, safeData);
  return NextResponse.json(result, { status: 200 });
}
