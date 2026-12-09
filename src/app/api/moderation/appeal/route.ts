import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { sendAdminAlertEmail } from '@/lib/admin-alert-email';
import { FieldValue } from 'firebase-admin/firestore';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';
import { z } from 'genkit';

const AppealSchema = z.object({
  userId: z.string().optional(),
  userName: z.string().default('Unknown User'),
  userHandle: z.string().default('unknown'),
  targetId: z.string().min(1),
  targetType: z.enum(['post', 'comment', 'message', 'user', 'livestream']),
  appealReason: z.string().min(1),
  actionId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    // Enforce verified Firebase ID token — never trust body.userId
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Authentication required to submit an appeal.' },
        { status: 401 }
      );
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      return NextResponse.json({ error: 'Missing authentication token.' }, { status: 401 });
    }

    let decodedToken: any;
    try {
      decodedToken = await adminAuth.verifyIdToken(idToken);
    } catch {
      return NextResponse.json(
        { error: 'Invalid or expired authentication token.' },
        { status: 401 }
      );
    }
    const verifiedUid = decodedToken.uid as string;

    const rl = checkRateLimit({
      namespace: 'moderation_appeal',
      key: `${verifiedUid}:${getClientIp(req)}`,
      maxRequests: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json();
    const parseRes = AppealSchema.safeParse(body);

    if (!parseRes.success) {
      return NextResponse.json(
        { error: 'Invalid appeal parameters provided.', details: parseRes.error.format() },
        { status: 400 }
      );
    }

    const data = {
      ...parseRes.data,
      userId: verifiedUid,
      userName: sanitizePlainText(parseRes.data.userName, 120) || 'Community Member',
      userHandle: sanitizePlainText(parseRes.data.userHandle, 64) || 'member',
      appealReason: sanitizePlainText(parseRes.data.appealReason, 1000),
    };

    // Check if there is already a pending appeal for this item/user
    const existingAppeal = await adminDb
      .collection('appeals')
      .where('userId', '==', data.userId)
      .where('targetId', '==', data.targetId)
      .where('status', '==', 'pending')
      .limit(1)
      .get();

    if (!existingAppeal.empty) {
      return NextResponse.json(
        { error: 'You already have a pending appeal under review for this item.' },
        { status: 409 }
      );
    }

    const appealRef = adminDb.collection('appeals').doc();
    await appealRef.set({
      userId: data.userId,
      userName: data.userName,
      userHandle: data.userHandle,
      targetId: data.targetId,
      targetType: data.targetType,
      appealReason: data.appealReason,
      actionId: data.actionId || null,
      status: 'pending', // pending | approved | rejected
      timestamp: FieldValue.serverTimestamp(),
    });

    // Write to moderation Logs
    await adminDb.collection('moderationLogs').add({
      appealId: appealRef.id,
      targetId: data.targetId,
      targetType: data.targetType,
      targetOwnerUid: data.userId,
      action: 'appeal_submitted',
      reason: data.appealReason,
      timestamp: FieldValue.serverTimestamp(),
    });

    // Notify Lonkind admin immediately via Resend
    await sendAdminAlertEmail({
      kind: 'moderation_appeal',
      subject: `[Lonkind Appeal] @${data.userHandle} appealed ${data.targetType} moderation`,
      headline: `Moderation appeal from ${data.userName} (@${data.userHandle})`,
      fields: [
        { label: 'Appeal ID', value: appealRef.id },
        { label: 'User', value: `${data.userName} (@${data.userHandle} / ${data.userId})` },
        { label: 'Target Type', value: data.targetType },
        { label: 'Target ID', value: data.targetId },
      ],
      bodyText: data.appealReason,
      actionUrl: 'https://lonkind.com/?view=admin',
      actionLabel: 'Review Appeal in Admin Dashboard',
    });

    return NextResponse.json({
      success: true,
      appealId: appealRef.id,
      message: 'Your appeal has been submitted successfully to the Lonkind Moderation Team.',
    });
  } catch (error: any) {
    console.error('Submit appeal error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to submit appeal.' },
      { status: 500 }
    );
  }
}
