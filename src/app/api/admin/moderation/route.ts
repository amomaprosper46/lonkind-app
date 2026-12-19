import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { verifySuperAdminRequest } from '@/lib/admin-auth';
import { sortReportsForAdmin } from '@/lib/safety-policy';
import { sanitizePlainText } from '@/lib/security-shield';

/**
 * GET: Fetch safety reports sorted with Child Safety / HIGH priority always on top,
 * followed by newest first. Reporter identities are anonymized for review rows.
 */
export async function GET(req: NextRequest) {
  const admin = await verifySuperAdminRequest(req);
  if (!admin.authorized) {
    return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
  }

  try {
    const [reportsSnap, appealsSnap] = await Promise.all([
      adminDb.collection('reports').limit(200).get(),
      adminDb
        .collection('appeals')
        .where('status', '==', 'pending')
        .limit(100)
        .get()
        .catch(() => ({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] })),
    ]);

    const rawReports = reportsSnap.docs.map((d) => {
      const data = d.data() || {};
      const createdTs = data.created_at || data.timestamp || null;
      const createdIso =
        createdTs && typeof createdTs.toDate === 'function'
          ? createdTs.toDate().toISOString()
          : typeof createdTs === 'string'
          ? createdTs
          : null;

      return {
        ...data,
        id: d.id,
        // Mask reporter PII in review list response
        reporterName: 'Anonymous',
        reporterHandle: 'anonymous',
        createdAtIso: createdIso,
        created_at: createdIso,
        timestamp: createdIso,
      };
    });

    const reports = sortReportsForAdmin(rawReports);
    const appeals = appealsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    return NextResponse.json({ reports, appeals });
  } catch (err: any) {
    console.error('[GET /api/admin/moderation] Error:', err);
    return NextResponse.json({ error: 'Could not load safety reports.' }, { status: 500 });
  }
}

/**
 * POST: Execute admin safety actions (`hide_content`, `delete_content`, `warn_user`,
 * `ban_user`, `restrict_account`, `dismiss`) cleanly on the server.
 */
export async function POST(req: NextRequest) {
  const admin = await verifySuperAdminRequest(req);
  if (!admin.authorized) {
    return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const reportId = String(body?.reportId || '').trim();
    const action = String(body?.action || '').trim();
    const note = sanitizePlainText(String(body?.note || ''), 300);

    if (
      !reportId ||
      !['hide_content', 'delete_content', 'warn_user', 'ban_user', 'restrict_account', 'dismiss'].includes(action)
    ) {
      return NextResponse.json({ error: 'Invalid moderation action parameters.' }, { status: 400 });
    }

    const reportRef = adminDb.collection('reports').doc(reportId);
    const reportSnap = await reportRef.get();
    if (!reportSnap.exists) {
      return NextResponse.json({ error: 'Report not found.' }, { status: 404 });
    }

    const report = reportSnap.data() || {};
    const targetType = String(report.targetType || report.content_type || 'post').toLowerCase();
    const targetId = String(report.targetId || report.content_id || '');
    const targetOwnerUid = String(report.targetOwnerUid || report.reported_user_id || '');
    const category = String(report.category || report.reportReason || 'Safety Violation');

    let nextStatus = 'resolved';
    let adminAction = `admin_${action}`;

    if (action === 'hide_content') {
      nextStatus = 'hidden';
      if (targetId && (targetType === 'post' || targetType === 'video')) {
        await adminDb
          .collection('posts')
          .doc(targetId)
          .update({
            isHidden: true,
            moderationStatus: 'hidden',
            moderationReason: category,
            updatedAt: FieldValue.serverTimestamp(),
          })
          .catch(() => {});
      } else if (targetId && (targetType === 'livestream' || targetType === 'live')) {
        const roomId = targetId.startsWith('live_') ? targetId : `live_${targetId}`;
        await Promise.all([
          adminDb
            .collection('live_streams')
            .doc(roomId)
            .set({ isHidden: true, active: false, status: 'ended', moderationStatus: 'hidden' }, { merge: true })
            .catch(() => {}),
          adminDb
            .collection('streams')
            .doc(roomId)
            .set({ isHidden: true, active: false, status: 'ended', moderationStatus: 'hidden' }, { merge: true })
            .catch(() => {}),
        ]);
      }
    } else if (action === 'delete_content') {
      if (targetId && (targetType === 'post' || targetType === 'video')) {
        await adminDb.collection('posts').doc(targetId).delete().catch(() => {});
      } else if (targetId && (targetType === 'livestream' || targetType === 'live')) {
        const roomId = targetId.startsWith('live_') ? targetId : `live_${targetId}`;
        await Promise.all([
          adminDb
            .collection('live_streams')
            .doc(roomId)
            .set({ isHidden: true, active: false, status: 'ended', deleted: true }, { merge: true })
            .catch(() => {}),
          adminDb
            .collection('streams')
            .doc(roomId)
            .set({ isHidden: true, active: false, status: 'ended', deleted: true }, { merge: true })
            .catch(() => {}),
        ]);
      }
    } else if (action === 'warn_user') {
      if (targetOwnerUid && targetOwnerUid !== 'unknown') {
        await Promise.all([
          adminDb
            .collection('users')
            .doc(targetOwnerUid)
            .update({
              safetyWarningCount: FieldValue.increment(1),
              lastSafetyWarningReason: note || category,
              updatedAt: FieldValue.serverTimestamp(),
            })
            .catch(() => {}),
          adminDb.collection('notifications').add({
            userId: targetOwnerUid,
            title: '⚠️ Safety Warning from Lonkind',
            message:
              note ||
              `Your content was reviewed under Lonkind Safety & Community Rules (${category}). Further violations may result in account suspension.`,
            type: 'moderation',
            read: false,
            timestamp: FieldValue.serverTimestamp(),
          }),
        ]);
      }
    } else if (action === 'ban_user') {
      if (targetOwnerUid && targetOwnerUid !== 'unknown') {
        await adminDb
          .collection('users')
          .doc(targetOwnerUid)
          .update({
            isBanned: true,
            accountStanding: 'banned',
            bannedReason: note || `Admin permanent ban following safety report: ${category}`,
            updatedAt: FieldValue.serverTimestamp(),
          })
          .catch(() => {});
      }
    } else if (action === 'restrict_account') {
      const restrictionExpires = new Date();
      restrictionExpires.setHours(restrictionExpires.getHours() + 168);
      if (targetOwnerUid && targetOwnerUid !== 'unknown') {
        await adminDb
          .collection('users')
          .doc(targetOwnerUid)
          .update({
            isRestricted: true,
            restrictionReason: note || `Admin restriction (7 days): ${category}`,
            restrictionExpiresAt: restrictionExpires,
            updatedAt: FieldValue.serverTimestamp(),
          })
          .catch(() => {});
      }
    } else if (action === 'dismiss') {
      nextStatus = 'resolved';
      adminAction = 'admin_dismissed';
    }

    await reportRef.update({
      status: nextStatus,
      actionTaken: adminAction,
      admin_action: adminAction,
      reviewed_at: FieldValue.serverTimestamp(),
      reviewed_by: admin.uid,
    });

    await adminDb.collection('moderationLogs').add({
      reportId,
      targetId,
      targetType,
      targetOwnerUid,
      adminUid: admin.uid,
      action: adminAction,
      note: note || '',
      timestamp: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      reportId,
      status: nextStatus,
      actionTaken: adminAction,
    });
  } catch (err: any) {
    console.error('[POST /api/admin/moderation] Error:', err);
    return NextResponse.json({ error: err?.message || 'Could not process moderation action.' }, { status: 500 });
  }
}
