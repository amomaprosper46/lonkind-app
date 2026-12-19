import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { sendAdminAlertEmail } from '@/lib/admin-alert-email';
import { FieldValue } from 'firebase-admin/firestore';
import { lonkindModeratorAiFlow } from '@/ai/flows/lonkind-moderator-ai';
import { isChildSafetyCategory, resolveReportPriority } from '@/lib/safety-policy';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';
import { z } from 'genkit';

const SubmitReportSchema = z.object({
  reporterUid: z.string().optional(),
  reporterName: z.string().default('Anonymous Community Member'),
  reporterHandle: z.string().default('anonymous'),
  targetType: z.enum(['post', 'video', 'comment', 'message', 'user', 'livestream']),
  targetId: z.string().min(1),
  targetOwnerUid: z.string().min(1),
  reportReason: z.string().min(1),
  reportDescription: z.string().optional(),
  targetContentSnippet: z.string().optional(),
  targetAuthorHandle: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    // 0. Enforce verified Firebase ID token — never trust body.reporterUid
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Authentication required to submit a report.' },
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
    const verifiedReporterUid = decodedToken.uid as string;

    const rl = checkRateLimit({
      namespace: 'moderation_submit_report',
      key: `${verifiedReporterUid}:${getClientIp(req)}`,
      maxRequests: 15,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json();
    const parseRes = SubmitReportSchema.safeParse(body);

    if (!parseRes.success) {
      return NextResponse.json(
        { error: 'Invalid reporting payload parameters provided.', details: parseRes.error.format() },
        { status: 400 }
      );
    }

    const data = {
      ...parseRes.data,
      reporterUid: verifiedReporterUid,
      reporterName: sanitizePlainText(parseRes.data.reporterName, 120) || 'Community Member',
      reporterHandle: sanitizePlainText(parseRes.data.reporterHandle, 64) || 'member',
      reportReason: sanitizePlainText(parseRes.data.reportReason, 120),
      reportDescription: sanitizePlainText(parseRes.data.reportDescription || '', 1000),
      targetContentSnippet: sanitizePlainText(parseRes.data.targetContentSnippet || '', 300),
      targetAuthorHandle: sanitizePlainText(parseRes.data.targetAuthorHandle || '', 64),
    };

    // 1. Never allow the same user to submit multiple reports for the exact same item
    const duplicateCheck = await adminDb
      .collection('reports')
      .where('reporterUid', '==', data.reporterUid)
      .where('targetId', '==', data.targetId)
      .limit(1)
      .get();

    if (!duplicateCheck.empty) {
      return NextResponse.json(
        { error: 'You have already submitted a report for this specific item or account.' },
        { status: 409 }
      );
    }

    // 2. Trust Score Calculation & Weight Determination
    const trustDocRef = adminDb.collection('trustscores').doc(data.reporterUid);
    const trustDoc = await trustDocRef.get();
    let trustScore = 100;

    if (!trustDoc.exists) {
      await trustDocRef.set({
        score: 100,
        reportsSubmitted: 1,
        correctReports: 0,
        falseReports: 0,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      trustScore = trustDoc.data()?.score || 100;
      await trustDocRef.update({
        reportsSubmitted: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // Determine weight multiplier based on trust score
    let reporterWeight = 1.0;
    if (trustScore >= 120) reporterWeight = 2.0;
    else if (trustScore >= 80) reporterWeight = 1.5;
    else if (trustScore < 40) reporterWeight = 0.5;

    // 3. Query existing unique reports for this target item and account
    const existingTargetReports = await adminDb
      .collection('reports')
      .where('targetId', '==', data.targetId)
      .get();

    let totalTargetWeight = reporterWeight;
    existingTargetReports.docs.forEach((docSnap) => {
      totalTargetWeight += docSnap.data().reporterTrustWeight || 1.0;
    });

    const existingAccountReports = await adminDb
      .collection('reports')
      .where('targetOwnerUid', '==', data.targetOwnerUid)
      .get();

    let totalAccountWeight = reporterWeight;
    existingAccountReports.docs.forEach((docSnap) => {
      totalAccountWeight += docSnap.data().reporterTrustWeight || 1.0;
    });

    // 4. Run Lonkind Moderator AI Engine (unless Child Safety fast-track mandates immediate escalation)
    const isChildSafety = isChildSafetyCategory(data.reportReason);
    const priority = resolveReportPriority(data.reportReason);

    const aiEvaluation = await lonkindModeratorAiFlow({
      targetType: data.targetType === 'video' ? 'post' : data.targetType,
      targetId: data.targetId,
      reportReason: data.reportReason,
      reportDescription: data.reportDescription,
      targetContentSnippet: data.targetContentSnippet,
      targetAuthorHandle: data.targetAuthorHandle,
      uniqueReportCount: existingTargetReports.size + 1,
      weightedReportScore: totalTargetWeight,
    });

    // 5. Apply Automated Moderation Threshold Enforcement Rules + Child Safety Fast-Track
    let finalStatus: 'pending' | 'hidden' | 'escalated' | 'ignored' = 'pending';
    let actionTaken: string | null = null;

    if (isChildSafety) {
      finalStatus = 'escalated';
      actionTaken = 'child_safety_fast_track_hidden';

      if (data.targetType === 'post' || data.targetType === 'video') {
        await adminDb
          .collection('posts')
          .doc(data.targetId)
          .update({
            isHidden: true,
            moderationStatus: 'hidden',
            moderationReason: 'Child Safety / Minor in danger',
            updatedAt: FieldValue.serverTimestamp(),
          })
          .catch((err) => console.warn('Could not soft-hide post/video for Child Safety:', err));
      } else if (data.targetType === 'livestream') {
        const cleanRoomId = data.targetId.startsWith('live_')
          ? data.targetId
          : `live_${data.targetId}`;
        await Promise.all([
          adminDb
            .collection('live_streams')
            .doc(cleanRoomId)
            .set(
              {
                isHidden: true,
                active: false,
                status: 'ended',
                moderationStatus: 'hidden',
                moderationReason: 'Child Safety / Minor in danger',
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            )
            .catch(() => {}),
          adminDb
            .collection('streams')
            .doc(cleanRoomId)
            .set(
              {
                isHidden: true,
                active: false,
                status: 'ended',
                moderationStatus: 'hidden',
                moderationReason: 'Child Safety / Minor in danger',
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            )
            .catch(() => {}),
        ]);
      }

      await adminDb.collection('moderationActions').add({
        targetId: data.targetId,
        targetType: data.targetType,
        ownerUid: data.targetOwnerUid,
        action: 'child_safety_fast_track_hidden',
        priority: 'HIGH',
        automated: true,
        reason: data.reportReason,
        aiConfidence: aiEvaluation.confidenceScore,
        explanation: aiEvaluation.explanation,
        timestamp: FieldValue.serverTimestamp(),
      });
    } else if (aiEvaluation.isObviouslyFakeOrDuplicate || aiEvaluation.recommendedAction === 'ignore') {
      finalStatus = 'ignored';
      actionTaken = 'ignored_by_ai';
    } else if (totalAccountWeight >= 10 || aiEvaluation.recommendedAction === 'restrict_account') {
      // Rule: If 10 different trusted users report the same account -> restrict posting temporarily & notify
      finalStatus = 'hidden';
      actionTaken = 'restrict_account_48h';

      // Set restriction on user profile (48 hours from now)
      const restrictionExpires = new Date();
      restrictionExpires.setHours(restrictionExpires.getHours() + 48);

      await adminDb.collection('users').doc(data.targetOwnerUid).update({
        isRestricted: true,
        restrictionReason: `Account temporarily restricted due to community reports: ${data.reportReason}`,
        restrictionExpiresAt: restrictionExpires,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Also hide the reported content if applicable
      if (data.targetType === 'post' || data.targetType === 'video') {
        await adminDb.collection('posts').doc(data.targetId).update({
          isHidden: true,
          moderationStatus: 'hidden',
          moderationReason: data.reportReason,
          updatedAt: FieldValue.serverTimestamp(),
        }).catch((err) => console.warn('Could not hide post:', err));
      }

      // Log moderation action
      await adminDb.collection('moderationActions').add({
        targetId: data.targetId,
        targetType: data.targetType,
        ownerUid: data.targetOwnerUid,
        action: 'restrict_account',
        automated: true,
        reason: data.reportReason,
        aiConfidence: aiEvaluation.confidenceScore,
        explanation: aiEvaluation.explanation,
        timestamp: FieldValue.serverTimestamp(),
      });

      // Notify user via system notification collection
      await adminDb.collection('notifications').add({
        userId: data.targetOwnerUid,
        title: '⚠️ Account Temporarily Restricted',
        message: 'Your account posting privileges have been restricted for 48 hours following multiple community safety reports. You may appeal this decision in your profile.',
        type: 'moderation',
        read: false,
        timestamp: FieldValue.serverTimestamp(),
      });
    } else if (totalTargetWeight >= 5 || aiEvaluation.recommendedAction === 'hide_content') {
      // Rule: If 5 different trusted users report the same content -> automatically hide content & notify
      finalStatus = 'hidden';
      actionTaken = 'hide_content';

      if (data.targetType === 'post' || data.targetType === 'video') {
        await adminDb.collection('posts').doc(data.targetId).update({
          isHidden: true,
          moderationStatus: 'hidden',
          moderationReason: data.reportReason,
          updatedAt: FieldValue.serverTimestamp(),
        }).catch((err) => console.warn('Could not hide post:', err));
      }

      await adminDb.collection('moderationActions').add({
        targetId: data.targetId,
        targetType: data.targetType,
        ownerUid: data.targetOwnerUid,
        action: 'hide_content',
        automated: true,
        reason: data.reportReason,
        aiConfidence: aiEvaluation.confidenceScore,
        explanation: aiEvaluation.explanation,
        timestamp: FieldValue.serverTimestamp(),
      });

      await adminDb.collection('notifications').add({
        userId: data.targetOwnerUid,
        title: '🙈 Content Hidden by Auto-Moderation',
        message: `Your recent ${data.targetType} was hidden from the global timeline after receiving multiple community trust reports. You can submit an appeal if you believe this was an error.`,
        type: 'moderation',
        read: false,
        timestamp: FieldValue.serverTimestamp(),
      });
    } else if (
      aiEvaluation.confidenceScore >= 80 ||
      aiEvaluation.recommendedAction === 'escalate' ||
      (aiEvaluation.confidenceScore >= 40 && aiEvaluation.confidenceScore <= 60) ||
      ['Hate Speech', 'Violence', 'Nudity', 'Scam/Fraud'].includes(data.reportReason)
    ) {
      // High risk, severe abuse, or AI uncertainty -> Escalate to Admin Moderation Dashboard
      finalStatus = 'escalated';
      actionTaken = 'escalated_to_admin';
    } else {
      // Rule: If only 1 person reports something -> save the report. Do nothing else.
      finalStatus = 'pending';
      actionTaken = 'saved_pending';
    }

    // 6. Save report record to Firestore (existing schema + additive safety fields)
    const newReportRef = adminDb.collection('reports').doc();
    await newReportRef.set({
      id: newReportRef.id,
      reporter_id: data.reporterUid,
      reported_user_id: data.targetOwnerUid,
      content_type:
        data.targetType === 'user'
          ? 'profile'
          : data.targetType === 'livestream'
          ? 'live'
          : data.targetType === 'message'
          ? 'chat'
          : data.targetType,
      content_id: data.targetId,
      category: data.reportReason,
      reason_text: data.reportDescription || '',
      priority,
      created_at: FieldValue.serverTimestamp(),
      reviewed_at: null,
      admin_action: actionTaken,
      reporterUid: data.reporterUid,
      reporterName: data.reporterName,
      reporterHandle: data.reporterHandle,
      targetType: data.targetType,
      targetId: data.targetId,
      targetOwnerUid: data.targetOwnerUid,
      reportReason: data.reportReason,
      reportDescription: data.reportDescription || '',
      targetContentSnippet: data.targetContentSnippet || '',
      targetAuthorHandle: data.targetAuthorHandle || '',
      reporterTrustWeight: reporterWeight,
      totalTargetWeight,
      totalAccountWeight,
      status: finalStatus,
      actionTaken,
      aiEvaluation,
      timestamp: FieldValue.serverTimestamp(),
    });

    // 7. Write to immutable Moderation Logs
    await adminDb.collection('moderationLogs').add({
      reportId: newReportRef.id,
      targetId: data.targetId,
      targetType: data.targetType,
      reporterUid: data.reporterUid,
      targetOwnerUid: data.targetOwnerUid,
      reason: data.reportReason,
      priority,
      aiConfidence: aiEvaluation.confidenceScore,
      recommendedAction: aiEvaluation.recommendedAction,
      finalStatus,
      actionTaken,
      timestamp: FieldValue.serverTimestamp(),
    });

    // 8. Email Lonkind admin immediately via Resend (urgent alert for Child Safety HIGH priority)
    await sendAdminAlertEmail({
      kind: 'user_report',
      subject: isChildSafety
        ? `[URGENT CHILD SAFETY — HIGH PRIORITY] ${data.targetType} reported — Soft-Hidden`
        : `[Lonkind Report] ${data.reportReason} (${data.targetType}) — ${finalStatus.toUpperCase()}`,
      headline: isChildSafety
        ? `🚨 URGENT Child Safety Report (Priority HIGH): ${data.targetType} automatically hidden`
        : `New ${data.targetType} report: ${data.reportReason}`,
      fields: [
        { label: 'Priority', value: priority },
        { label: 'Report ID', value: newReportRef.id },
        { label: 'Reporter', value: `${data.reporterName} (@${data.reporterHandle})` },
        { label: 'Target Type', value: data.targetType },
        { label: 'Target ID', value: data.targetId },
        { label: 'Reported User', value: data.targetAuthorHandle ? `@${data.targetAuthorHandle} (${data.targetOwnerUid})` : data.targetOwnerUid },
        { label: 'Status / Action', value: `${finalStatus} (${actionTaken})` },
        { label: 'AI Risk Score', value: `${aiEvaluation.confidenceScore}/100 (${aiEvaluation.recommendedAction})` },
      ],
      bodyText: [
        data.reportDescription ? `Reporter Details:\n${data.reportDescription}` : '',
        data.targetContentSnippet ? `Reported Content Snippet:\n"${data.targetContentSnippet}"` : '',
      ].filter(Boolean).join('\n\n') || `Reported for: ${data.reportReason}`,
      actionUrl: 'https://lonkind.com/admin',
      actionLabel: 'Review Report in Admin Dashboard',
    });

    return NextResponse.json({
      success: true,
      reportId: newReportRef.id,
      priority,
      status: finalStatus,
      actionTaken,
      aiEvaluation,
      message: 'Thank you. We have received your report. We review safety reports within 24 hours.',
    });
  } catch (error: any) {
    console.error('Submit report server error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to submit report due to server exception.' },
      { status: 500 }
    );
  }
}
