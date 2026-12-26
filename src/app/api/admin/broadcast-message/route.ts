import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { verifySuperAdminRequest } from '@/lib/admin-auth';
import { extractAuditRequestMeta } from '@/lib/admin-2fa';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  sanitizePlainText,
  writeSecurityAuditLog,
} from '@/lib/security-shield';
import { sendPushNotificationToToken } from '@/app/actions/sendNotification';

export const dynamic = 'force-dynamic';

const BroadcastRequestSchema = z.object({
  title: z.string().trim().min(2).max(120),
  message: z.string().trim().min(3).max(1500),
  deliveryMode: z.enum(['both', 'notification', 'dm']).optional().default('both'),
  sendPush: z.boolean().optional().default(true),
  presetKey: z.enum(['christmas', 'new_year', 'announcement', 'custom']).optional().default('custom'),
});

const BATCH_MAX_OPS = 360;
const USER_PAGE_SIZE = 250;

export async function GET(req: NextRequest) {
  const adminCheck = await verifySuperAdminRequest(req);
  if (!adminCheck.authorized) {
    return NextResponse.json({ error: adminCheck.error }, { status: adminCheck.status });
  }

  try {
    const [historySnap, usersCountSnap] = await Promise.all([
      adminDb
        .collection('admin_broadcasts')
        .orderBy('createdAt', 'desc')
        .limit(15)
        .get(),
      adminDb.collection('users').count().get(),
    ]);

    const broadcasts = historySnap.docs.map((docSnap) => {
      const d = docSnap.data() || {};
      const ts = d.createdAt as { toDate?: () => Date } | undefined;
      return {
        id: docSnap.id,
        title: String(d.title || ''),
        message: String(d.message || ''),
        presetKey: String(d.presetKey || 'custom'),
        deliveryMode: String(d.deliveryMode || 'both'),
        senderHandle: String(d.senderHandle || 'mow'),
        totalTargetedUsers: Number(d.totalTargetedUsers || 0),
        notificationsWritten: Number(d.notificationsWritten || 0),
        dmsWritten: Number(d.dmsWritten || 0),
        pushSucceeded: Number(d.pushSucceeded || 0),
        createdAtIso: ts && typeof ts.toDate === 'function' ? ts.toDate().toISOString() : null,
      };
    });

    return NextResponse.json({
      success: true,
      senderHandle: adminCheck.handle || 'mow',
      estimatedUsers: usersCountSnap.data().count,
      broadcasts,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to load broadcast history.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/broadcast-message
 * Enables verified Super-Admin (@mow) to deliver seasonal wishes (Christmas, New Year, etc.)
 * and platform announcements across DM threads, in-app notifications, and optional push alerts.
 */
export async function POST(req: NextRequest) {
  const adminCheck = await verifySuperAdminRequest(req);
  if (!adminCheck.authorized) {
    return NextResponse.json({ error: adminCheck.error }, { status: adminCheck.status });
  }

  const auditMeta = extractAuditRequestMeta(req);
  const rl = checkRateLimit({
    namespace: 'admin_broadcast_message',
    key: adminCheck.uid,
    ...RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = BroadcastRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please provide a valid title (2-120 chars) and message (3-1500 chars).' },
      { status: 400 }
    );
  }

  const cleanTitle = sanitizePlainText(parsed.data.title, 120);
  const cleanMessage = sanitizePlainText(parsed.data.message, 1500);
  if (cleanTitle.length < 2 || cleanMessage.length < 3) {
    return NextResponse.json({ error: 'Broadcast content cannot be empty.' }, { status: 400 });
  }

  const deliveryMode = parsed.data.deliveryMode;
  const includeDm = deliveryMode === 'both' || deliveryMode === 'dm';
  const includeNotification = deliveryMode === 'both' || deliveryMode === 'notification';
  const sendPush = parsed.data.sendPush;

  const senderUid = adminCheck.uid;
  const senderHandle = sanitizePlainText(adminCheck.handle || 'mow', 40).replace(/^@+/, '') || 'mow';
  const senderName =
    sanitizePlainText(adminCheck.userData?.name, 60) || 'Mow (Lonkind)';
  const senderAvatarUrl =
    typeof adminCheck.userData?.avatarUrl === 'string' ? adminCheck.userData.avatarUrl : '';

  const broadcastRef = adminDb.collection('admin_broadcasts').doc();
  const broadcastId = broadcastRef.id;
  const dmMessageText = `${cleanTitle}\n\n${cleanMessage}`;

  try {
    // Load existing 1-on-1 conversations with @mow once so we reuse existing DM threads cleanly.
    const existingConvoByTarget = new Map<string, string>();
    if (includeDm) {
      const existingSnap = await adminDb
        .collection('conversations')
        .where('participantUids', 'array-contains', senderUid)
        .get();
      for (const cDoc of existingSnap.docs) {
        const uids = cDoc.data()?.participantUids;
        if (Array.isArray(uids) && uids.length === 2) {
          const otherUid = uids.find((id) => typeof id === 'string' && id !== senderUid);
          if (otherUid && !existingConvoByTarget.has(otherUid)) {
            existingConvoByTarget.set(otherUid, cDoc.id);
          }
        }
      }
    }

    let totalTargetedUsers = 0;
    let notificationsWritten = 0;
    let dmsWritten = 0;
    const pushTargets: Array<{ uid: string; token: string }> = [];

    let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    let batch = adminDb.batch();
    let batchOps = 0;

    const flushBatchIfNeeded = async (force = false) => {
      if (batchOps === 0) return;
      if (force || batchOps >= BATCH_MAX_OPS) {
        await batch.commit();
        batch = adminDb.batch();
        batchOps = 0;
      }
    };

    while (true) {
      let pageQuery = adminDb
        .collection('users')
        .orderBy(FieldPath.documentId())
        .limit(USER_PAGE_SIZE);
      if (lastDoc) {
        pageQuery = pageQuery.startAfter(lastDoc);
      }

      const snap = await pageQuery.get();
      if (snap.empty) break;

      for (const userDoc of snap.docs) {
        const targetUid = userDoc.id;
        if (targetUid === senderUid) continue;
        const uData = userDoc.data() || {};
        if (
          uData.accountStatus === 'suspended' ||
          uData.accountStatus === 'banned' ||
          uData.isDeleted === true
        ) {
          continue;
        }

        totalTargetedUsers += 1;

        let targetConvoId: string | undefined;
        if (includeDm) {
          targetConvoId =
            existingConvoByTarget.get(targetUid) || `official_${senderUid}_${targetUid}`;
          const convoRef = adminDb.collection('conversations').doc(targetConvoId);
          const msgRef = convoRef.collection('messages').doc(`bcast_${broadcastId}`);

          const targetName = sanitizePlainText(uData.name, 60) || 'Lonkind Member';
          const targetAvatar = typeof uData.avatarUrl === 'string' ? uData.avatarUrl : '';

          if (!existingConvoByTarget.has(targetUid)) {
            batch.set(
              convoRef,
              {
                participantUids: [senderUid, targetUid],
                participants: [
                  { uid: senderUid, name: senderName, avatarUrl: senderAvatarUrl },
                  { uid: targetUid, name: targetName, avatarUrl: targetAvatar },
                ],
                isOfficialBroadcastThread: true,
                lastMessage: cleanTitle,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          } else {
            batch.set(
              convoRef,
              {
                lastMessage: cleanTitle,
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          }

          batch.set(msgRef, {
            senderId: senderUid,
            text: dmMessageText,
            type: 'text',
            isBroadcast: true,
            broadcastId,
            timestamp: FieldValue.serverTimestamp(),
          });

          batchOps += 2;
          dmsWritten += 1;
        }

        if (includeNotification) {
          const notifRef = adminDb
            .collection('users')
            .doc(targetUid)
            .collection('notifications')
            .doc(`bcast_${broadcastId}`);

          batch.set(notifRef, {
            type: 'admin_broadcast',
            title: cleanTitle,
            message: cleanMessage,
            broadcastId,
            fromUser: {
              uid: senderUid,
              name: senderName,
              handle: senderHandle,
              avatarUrl: senderAvatarUrl,
            },
            ...(targetConvoId ? { conversationId: targetConvoId } : {}),
            read: false,
            timestamp: FieldValue.serverTimestamp(),
          });

          batchOps += 1;
          notificationsWritten += 1;
        }

        if (sendPush && typeof uData.fcmToken === 'string' && uData.fcmToken.trim().length > 10) {
          pushTargets.push({ uid: targetUid, token: uData.fcmToken.trim() });
        }

        await flushBatchIfNeeded(false);
      }

      lastDoc = snap.docs[snap.docs.length - 1];
      if (snap.docs.length < USER_PAGE_SIZE) break;
    }

    await flushBatchIfNeeded(true);

    // Send push notifications in bounded concurrency chunks
    let pushSucceeded = 0;
    if (sendPush && pushTargets.length > 0) {
      const pushBody = cleanMessage.slice(0, 180);
      const CHUNK_SIZE = 15;
      for (let i = 0; i < pushTargets.length; i += CHUNK_SIZE) {
        const slice = pushTargets.slice(i, i + CHUNK_SIZE);
        const results = await Promise.allSettled(
          slice.map((item) =>
            sendPushNotificationToToken(item.token, `${cleanTitle} — Lonkind`, pushBody, {
              url: includeDm ? '/?view=messages' : '/',
              type: 'admin_broadcast',
              broadcastId,
            })
          )
        );
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value.success) {
            pushSucceeded += 1;
          }
        }
      }
    }

    await Promise.all([
      broadcastRef.set({
        broadcastId,
        title: cleanTitle,
        message: cleanMessage,
        presetKey: parsed.data.presetKey,
        deliveryMode,
        sendPush,
        senderUid,
        senderHandle,
        senderName,
        totalTargetedUsers,
        notificationsWritten,
        dmsWritten,
        pushAttempted: pushTargets.length,
        pushSucceeded,
        createdAt: FieldValue.serverTimestamp(),
      }),
      adminDb
        .collection('platform_settings')
        .doc('global_broadcast')
        .set(
          {
            broadcastId,
            title: cleanTitle,
            message: cleanMessage,
            senderHandle,
            senderName,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
      writeSecurityAuditLog({
        action: 'admin_platform_control',
        actorUid: senderUid,
        actorHandle: senderHandle,
        ...auditMeta,
        status: 'success',
        details: {
          controlAction: 'global_broadcast_message',
          broadcastId,
          presetKey: parsed.data.presetKey,
          deliveryMode,
          totalTargetedUsers,
          notificationsWritten,
          dmsWritten,
          pushSucceeded,
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      broadcastId,
      totalTargetedUsers,
      notificationsWritten,
      dmsWritten,
      pushAttempted: pushTargets.length,
      pushSucceeded,
    });
  } catch (err: any) {
    console.error('[admin/broadcast-message] Failed:', err);
    return NextResponse.json(
      { error: err?.message || 'Broadcast delivery failed.' },
      { status: 500 }
    );
  }
}
