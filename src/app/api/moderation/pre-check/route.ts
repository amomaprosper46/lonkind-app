import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';
import { evaluatePrePublishContent } from '@/lib/pre-publish-moderation';

export const dynamic = 'force-dynamic';

/**
 * POST /api/moderation/pre-check
 * Proactive Pre-Publish AI Content Moderation endpoint.
 * Called before publishing a post or comment to block clear scams, hate speech,
 * violence, or explicit solicitation and queue borderline items for review.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    let decoded: { uid: string };
    try {
      decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    } catch {
      return NextResponse.json({ error: 'Invalid or expired session.' }, { status: 401 });
    }

    const uid = decoded.uid;
    const rl = checkRateLimit({
      namespace: 'moderation_precheck',
      key: uid,
      maxRequests: 30,
      windowMs: 60 * 1000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
    }

    const contentType = body.contentType === 'comment' ? 'comment' : 'post';
    const text = sanitizePlainText(body.text, 4000);
    const hasMedia = Boolean(body.hasMedia);

    const verdict = await evaluatePrePublishContent({
      contentType,
      text,
      hasMedia,
    });

    if (verdict.action === 'block') {
      adminDb
        .collection('moderation_precheck_logs')
        .add({
          uid,
          contentType,
          action: 'block',
          category: verdict.category,
          confidence: verdict.confidence,
          reason: verdict.reason,
          snippet: text.slice(0, 240),
          source: verdict.source,
          createdAt: FieldValue.serverTimestamp(),
        })
        .catch(() => {});
    } else if (verdict.action === 'flag') {
      adminDb
        .collection('moderation_queue')
        .add({
          targetType: contentType,
          targetAuthorUid: uid,
          source: 'pre_publish_ai',
          status: 'pending_review',
          category: verdict.category,
          confidenceScore: verdict.confidence,
          aiExplanation: verdict.reason,
          targetContentSnippet: text.slice(0, 300),
          createdAt: FieldValue.serverTimestamp(),
        })
        .catch(() => {});
    }

    return NextResponse.json({
      allowed: verdict.allowed,
      action: verdict.action,
      flaggedForReview: verdict.action === 'flag',
      category: verdict.category,
      reason: verdict.reason,
      confidence: verdict.confidence,
    });
  } catch (err) {
    console.error('[POST /api/moderation/pre-check] Error:', err);
    // Fail open on unexpected infrastructure failure so legitimate users are never locked out
    return NextResponse.json({
      allowed: true,
      action: 'allow',
      flaggedForReview: false,
      category: 'safe',
      reason: 'Safety check bypassed due to transient error.',
    });
  }
}
