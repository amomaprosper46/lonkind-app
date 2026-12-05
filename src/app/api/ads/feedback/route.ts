import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * POST /api/ads/feedback
 * Logs user ad controls ("Hide this ad" negative feedback or "Report ad" to Admin review queue).
 * Security:
 * - Never trusts client-supplied `body.userId`; derives UID strictly from verified Firebase ID token.
 * - `action === 'report'` strictly requires a verified Firebase ID token to prevent anonymous spam flooding `ad_reports`.
 * - Both `hide` and `report` are sliding-window rate limited.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    let verifiedUid: string | null = null;

    if (authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.slice(7).trim();
      if (idToken) {
        try {
          const decoded = await adminAuth.verifyIdToken(idToken);
          verifiedUid = decoded.uid;
        } catch {
          return NextResponse.json(
            { error: 'Invalid or expired authentication token.' },
            { status: 401 }
          );
        }
      }
    }

    const body = await req.json().catch(() => null);
    const campaignId = String(body?.campaignId || '').trim();
    const action = body?.action === 'report' ? 'report' : 'hide';
    const reason = sanitizePlainText(
      String(body?.reason || (action === 'hide' ? 'User hid ad' : 'Inappropriate or misleading ad')),
      300
    );

    if (!campaignId) {
      return NextResponse.json({ error: 'Missing campaignId' }, { status: 400 });
    }

    const clientIp = getClientIp(req);

    if (action === 'report') {
      if (!verifiedUid) {
        return NextResponse.json(
          { error: 'Sign in required to report an advertisement.' },
          { status: 401 }
        );
      }

      const reportRl = checkRateLimit({
        namespace: 'ads_feedback_report',
        key: `${verifiedUid}:${clientIp}`,
        maxRequests: 10,
        windowMs: 10 * 60 * 1000,
      });
      if (!reportRl.allowed) {
        return rateLimitExceededResponse(reportRl.retryAfterSeconds);
      }
    } else {
      const hideRl = checkRateLimit({
        namespace: 'ads_feedback_hide',
        key: `${verifiedUid || 'guest'}:${clientIp}`,
        maxRequests: 25,
        windowMs: 60 * 1000,
      });
      if (!hideRl.allowed) {
        return rateLimitExceededResponse(hideRl.retryAfterSeconds);
      }
    }

    const userId = verifiedUid || 'guest';

    const campaignRef = adminDb.collection('ad_campaigns').doc(campaignId);
    const campSnap = await campaignRef.get();
    const campData = campSnap.exists ? campSnap.data() : null;

    if (action === 'hide') {
      await Promise.all([
        adminDb.collection('ad_feedback').add({
          campaignId,
          userId,
          action: 'hide',
          reason,
          createdAt: FieldValue.serverTimestamp(),
        }),
        campSnap.exists
          ? campaignRef.update({ hiddenCount: FieldValue.increment(1) }).catch(() => {})
          : Promise.resolve(),
      ]);
      return NextResponse.json({ success: true, action: 'hide' });
    }

    // Report ad directly into mow's Admin Dashboard review queue (`ad_reports`)
    const reportRef = adminDb.collection('ad_reports').doc();
    await Promise.all([
      reportRef.set({
        id: reportRef.id,
        campaignId,
        campaignTitle: campData?.title || 'Unknown Campaign',
        publisherHandle: campData?.publisherHandle || 'unknown',
        reportedByUid: userId,
        reason,
        status: 'pending',
        createdAt: FieldValue.serverTimestamp(),
      }),
      campSnap.exists
        ? campaignRef.update({ reportCount: FieldValue.increment(1) }).catch(() => {})
        : Promise.resolve(),
    ]);

    return NextResponse.json({ success: true, action: 'report', reportId: reportRef.id });
  } catch (err: any) {
    console.error('[POST /api/ads/feedback] Error:', err);
    return NextResponse.json({ error: 'Could not submit feedback.' }, { status: 500 });
  }
}
