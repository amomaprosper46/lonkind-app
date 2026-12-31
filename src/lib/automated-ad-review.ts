import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { z } from 'genkit';
import { ai } from '@/ai/genkit';
import { adminDb } from '@/lib/firebase-admin';
import { validateAdContentSafety } from '@/lib/age-and-ad-safety';
import {
  evaluateNigeriaArconPolicy,
  isSafeAdDestinationUrl,
  sanitizeArconVettingCode,
  type AdTargetRegion,
} from '@/lib/ads-schema';
import { executeFlutterwaveAdRefund } from '@/lib/ad-flutterwave-refund';
import { sendPushNotification } from '@/app/actions/sendNotification';
import { sendAdminAlertEmail } from '@/lib/admin-alert-email';

export type AutoAdDecision = 'auto_approved' | 'escalated_admin' | 'auto_rejected';

export interface AutomatedAdReviewResult {
  decision: AutoAdDecision;
  status: 'active' | 'pending_review' | 'rejected' | 'rejected_refund_needed';
  confidence: number;
  summary: string;
  refundedUsd?: number;
}

const AdReviewSchema = z.object({
  decision: z.enum(['auto_approved', 'escalated_admin', 'auto_rejected']),
  confidence: z.number().min(0).max(100),
  summary: z.string(),
});

const HIGH_RISK_AD_PATTERNS: { label: string; regex: RegExp }[] = [
  {
    label: 'violent, illegal, or weapon/drug promotion',
    regex: /\b(buy\s+(guns?|firearms?|cocaine|heroin|meth|weed|drugs?)|hitman|counterfeit\s+(money|notes|currency)|cloned\s+cards?|cc\s+dumps?|stolen\s+cards?)\b/i,
  },
  {
    label: 'phishing or credential harvesting',
    regex: /\b(verify\s+your\s+bank\s+pin|send\s+your\s+otp|share\s+your\s+bvn|hack\s+(any|whatsapp|instagram|facebook)\s+account)\b/i,
  },
  {
    label: 'hate speech or harassment',
    regex: /\b(kill\s+all\s+\w+|ethnic\s+cleansing|terrorist\s+recruit)\b/i,
  },
];

const BORDERLINE_ESCALATION_PATTERNS: RegExp[] = [
  /\b(crypto|forex|binary\s+options|betting|casino|gambling|loan\s+app|investment\s+plan|trading\s+signals?)\b/i,
  /\b(supplement|weight\s+loss|herbal\s+remedy|skin\s+bleach|political\s+campaign|vote\s+for)\b/i,
];

const HIGH_BUDGET_HUMAN_REVIEW_USD = 100;
const FALLBACK_AUTO_APPROVE_MAX_USD = 25;

interface AdEvaluationInput {
  title: string;
  description: string;
  ctaLabel: string;
  destinationUrl: string;
  mediaType: string;
  interestCategories: string[];
  budgetUsd: number;
  publisherStanding: string;
  publisherIsAdult: boolean;
  targetRegion?: AdTargetRegion;
  arconVettingNumber?: string | null;
  arconComplianceConfirmed?: boolean;
}

/**
 * Pure deterministic + Gemini AI evaluator for creator ads.
 * Exported separately so automated tests can verify policy rules directly.
 */
export async function evaluateAdCampaignPolicy(
  input: AdEvaluationInput,
  options?: { skipAi?: boolean }
): Promise<{ decision: AutoAdDecision; confidence: number; summary: string }> {
  // 1. Account standing & 18+ checks
  if (!input.publisherIsAdult) {
    return {
      decision: 'auto_rejected',
      confidence: 100,
      summary: 'Advertiser account does not meet Lonkind 18+ policy requirements.',
    };
  }
  if (input.publisherStanding === 'Suspended') {
    return {
      decision: 'auto_rejected',
      confidence: 100,
      summary: 'Suspended accounts cannot run promotions on Lonkind.',
    };
  }
  const arconCheck = evaluateNigeriaArconPolicy({
    targetRegion: input.targetRegion,
    arconVettingNumber: input.arconVettingNumber,
    arconComplianceConfirmed: input.arconComplianceConfirmed,
    ctaLabel: input.ctaLabel,
    budgetUsd: input.budgetUsd,
  });
  if (arconCheck.decision === 'auto_rejected') {
    return {
      decision: 'auto_rejected',
      confidence: 100,
      summary:
        arconCheck.summary ||
        'Nigeria-targeted promotions require ARCON / ASP compliance and Sponsored disclosure confirmation.',
    };
  }

  // 2. Destination URL & existing deterministic content safety rules
  if (!isSafeAdDestinationUrl(input.destinationUrl)) {
    return {
      decision: 'auto_rejected',
      confidence: 99,
      summary: 'Blocked unsafe or disallowed destination link.',
    };
  }

  const baseSafety = validateAdContentSafety(
    input.title,
    input.description,
    input.destinationUrl
  );
  if (!baseSafety.safe) {
    return {
      decision: 'auto_rejected',
      confidence: 98,
      summary: baseSafety.reason,
    };
  }

  const combinedText = `${input.title} ${input.description} ${input.ctaLabel}`.trim();
  for (const rule of HIGH_RISK_AD_PATTERNS) {
    if (rule.regex.test(combinedText)) {
      return {
        decision: 'auto_rejected',
        confidence: 97,
        summary: `Blocked by Lonkind Ad Safety Policy (${rule.label}).`,
      };
    }
  }

  // 3. Escalation guards: flagged accounts, high-value budgets, or regulated categories
  if (input.publisherStanding === 'Flagged') {
    return {
      decision: 'escalated_admin',
      confidence: 85,
      summary: 'Account is flagged for trust review; routed to Admin queue.',
    };
  }

  if (input.budgetUsd >= HIGH_BUDGET_HUMAN_REVIEW_USD) {
    return {
      decision: 'escalated_admin',
      confidence: 80,
      summary: `High-budget campaign ($${input.budgetUsd.toFixed(2)} USD) routed for quick Super-Admin verification.`,
    };
  }

  for (const borderline of BORDERLINE_ESCALATION_PATTERNS) {
    if (borderline.test(combinedText)) {
      return {
        decision: 'escalated_admin',
        confidence: 76,
        summary: 'Contains sensitive/regulated ad category (finance, betting, health, or politics); routed to Admin review.',
      };
    }
  }

  if (arconCheck.decision === 'escalated_admin') {
    return {
      decision: 'escalated_admin',
      confidence: 78,
      summary:
        arconCheck.summary ||
        'Nigeria-targeted commercial promotion without ARCON/ASP vetting certificate queued for compliance review.',
    };
  }

  // 4. Gemini AI Policy Verification
  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY
  );
  if (!options?.skipAi && hasGeminiKey) {
    try {
      const prompt = `
You are Lonkind Automated Ad Reviewer. Evaluate this user-submitted social media promotion for policy compliance.

AD DETAILS:
- Headline: "${input.title}"
- Description: "${input.description || '(none)'}"
- CTA Button: "${input.ctaLabel}"
- Media Type: ${input.mediaType}
- Interest Categories: ${input.interestCategories.join(', ') || 'General'}
- Budget: $${input.budgetUsd.toFixed(2)} USD

POLICY:
- Choose "auto_approved" (confidence 80-100) for normal creator posts, music, comedy, lifestyle, tech, business products, education, art, food, or entertainment that do NOT violate policy.
- Choose "auto_rejected" (confidence 85-100) ONLY for clear scams, fraud, nudity/NSFW, illegal goods, hate speech, violence, harassment, or fake follower selling.
- Choose "escalated_admin" if anything is ambiguous, borderline, misleading, or needs human judgment.

Return ONLY valid JSON:
{
  "decision": "auto_approved" | "escalated_admin" | "auto_rejected",
  "confidence": number,
  "summary": "1 concise sentence explaining the decision"
}
      `;

      const response = await ai.generate({
        model: 'googleai/gemini-3.5-flash-lite',
        prompt,
        output: { schema: AdReviewSchema },
      });

      const out = response.output;
      if (out) {
        if (out.decision === 'auto_approved' && out.confidence >= 80) {
          return {
            decision: 'auto_approved',
            confidence: Math.round(out.confidence),
            summary: out.summary || 'Passed automated Lonkind AI ad policy checks.',
          };
        }
        if (out.decision === 'auto_rejected' && out.confidence >= 85) {
          return {
            decision: 'auto_rejected',
            confidence: Math.round(out.confidence),
            summary: out.summary || 'Did not meet Lonkind advertising safety standards.',
          };
        }
        return {
          decision: 'escalated_admin',
          confidence: Math.round(out.confidence || 60),
          summary: out.summary || 'Flagged for quick Super-Admin review.',
        };
      }
    } catch (err) {
      console.warn('[AutomatedAdReview] AI review unavailable, applying deterministic policy fallback:', err);
    }
  }

  // 5. Safe deterministic fallback when AI is unavailable or skipped
  if (input.budgetUsd <= FALLBACK_AUTO_APPROVE_MAX_USD) {
    return {
      decision: 'auto_approved',
      confidence: 82,
      summary: 'Passed Lonkind automated policy & safety checks.',
    };
  }

  return {
    decision: 'escalated_admin',
    confidence: 65,
    summary: 'Queued for Super-Admin verification.',
  };
}

/**
 * Executes automated AI + policy approval on a newly paid campaign (`pending_review`).
 * - auto_approved: activates campaign immediately, starts duration timer, notifies creator.
 * - auto_rejected: atomically refunds Ads Credit (or runs Flutterwave refund) & notifies creator.
 * - escalated_admin: leaves in `pending_review` with AI notes attached for `@mow`.
 */
export async function executeAutomatedAdReview(
  campaignId: string
): Promise<AutomatedAdReviewResult> {
  const campRef = adminDb.collection('ad_campaigns').doc(campaignId);
  const initialSnap = await campRef.get();
  if (!initialSnap.exists) {
    return {
      decision: 'escalated_admin',
      status: 'pending_review',
      confidence: 0,
      summary: 'Campaign not found.',
    };
  }

  const camp = initialSnap.data()!;
  if (camp.status !== 'pending_review' && camp.status !== 'pending_approval') {
    return {
      decision: (camp.autoReviewDecision as AutoAdDecision) || 'escalated_admin',
      status: camp.status || 'pending_review',
      confidence: Number(camp.autoReviewConfidence || 0),
      summary: String(camp.autoReviewSummary || 'Campaign already processed.'),
    };
  }

  const budgetUsd =
    camp.currencyPaid === 'USD'
      ? Number(camp.amountPaid || 0)
      : Number(camp.budgetUsd || camp.amountPaid || 0);

  const evaluation = await evaluateAdCampaignPolicy({
    title: String(camp.title || ''),
    description: String(camp.description || ''),
    ctaLabel: String(camp.ctaLabel || ''),
    destinationUrl: String(camp.destinationUrl || '/'),
    mediaType: String(camp.mediaType || 'image'),
    interestCategories: Array.isArray(camp.interestCategories) ? camp.interestCategories : [],
    budgetUsd,
    publisherStanding: String(camp.publisherAccountStanding || 'Good Standing'),
    publisherIsAdult: camp.publisherIsAdult !== false,
    targetRegion: camp.targetRegion === 'nigeria' ? 'nigeria' : 'global',
    arconVettingNumber: sanitizeArconVettingCode(camp.arconVettingNumber),
    arconComplianceConfirmed:
      camp.targetRegion === 'nigeria' ? Boolean(camp.arconComplianceConfirmed) : true,
  });

  const publisherUid = String(camp.publisherUid || '');
  const campaignTitle = String(camp.title || 'Your promotion');

  // --- CASE 1: AUTO-APPROVE ---
  if (evaluation.decision === 'auto_approved') {
    const durationHours = Number(camp.durationHours || 24);
    const expiresAt = Timestamp.fromMillis(Date.now() + durationHours * 60 * 60 * 1000);

    await adminDb.runTransaction(async (tx) => {
      const fresh = await tx.get(campRef);
      if (!fresh.exists) return;
      const freshStatus = fresh.data()?.status;
      if (freshStatus !== 'pending_review' && freshStatus !== 'pending_approval') return;

      tx.update(campRef, {
        status: 'active',
        approvedByAdminUid: 'lonkind_auto_review_ai',
        approvedAt: FieldValue.serverTimestamp(),
        expiresAt,
        autoReviewDecision: 'auto_approved',
        autoReviewConfidence: evaluation.confidence,
        autoReviewSummary: evaluation.summary,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (camp.targetType === 'post' && camp.targetPostId) {
        tx.set(
          adminDb.collection('posts').doc(String(camp.targetPostId)),
          {
            promotionStatus: 'active',
            activeCampaignId: campaignId,
          },
          { merge: true }
        );
      }

      if (publisherUid) {
        const notifRef = adminDb
          .collection('users')
          .doc(publisherUid)
          .collection('notifications')
          .doc();
        tx.set(notifRef, {
          type: 'ad_approved',
          title: 'Your Ad Is Live!',
          message: `Your promotion "${campaignTitle}" passed automated safety review and is now live on Lonkind.`,
          campaignId,
          read: false,
          timestamp: FieldValue.serverTimestamp(),
        });
      }
    });

    if (publisherUid) {
      sendPushNotification(
        publisherUid,
        'Your Ad Is Live!',
        `"${campaignTitle}" passed automated review and is now running.`,
        { url: '/settings/promotions', type: 'ad_approved' }
      ).catch(() => {});
    }

    return {
      decision: 'auto_approved',
      status: 'active',
      confidence: evaluation.confidence,
      summary: evaluation.summary,
    };
  }

  // --- CASE 2: ESCALATE TO SUPER-ADMIN ---
  if (evaluation.decision === 'escalated_admin') {
    await campRef.update({
      autoReviewDecision: 'escalated_admin',
      autoReviewConfidence: evaluation.confidence,
      autoReviewSummary: evaluation.summary,
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Notify Super-Admin by email so escalated high-budget or regulated ads are reviewed promptly
    sendAdminAlertEmail({
      kind: 'ad_review_escalated',
      subject: `[Lonkind Ads] Approval Needed: "${campaignTitle.slice(0, 60)}" ($${budgetUsd.toFixed(2)})`,
      headline: `Promoted Ad Escalated for Super-Admin Review`,
      fields: [
        { label: 'Campaign ID', value: campaignId },
        { label: 'Advertiser', value: `${camp.publisherName || 'Creator'} (@${camp.publisherHandle || 'creator'})` },
        { label: 'Budget', value: `$${budgetUsd.toFixed(2)} USD (${camp.paymentMethod || 'ad_credit'})` },
        { label: 'AI Confidence', value: `${evaluation.confidence}%` },
        { label: 'Headline', value: campaignTitle },
      ],
      bodyText: `${evaluation.summary}\n\nDescription: ${String(camp.description || '(none)').slice(0, 300)}`,
      actionUrl: 'https://lonkind.com/admin',
      actionLabel: 'Review & Approve/Reject in Admin Console',
    }).catch(() => {});

    return {
      decision: 'escalated_admin',
      status: 'pending_review',
      confidence: evaluation.confidence,
      summary: evaluation.summary,
    };
  }

  // --- CASE 3: AUTO-REJECT + INSTANT REFUND ---
  const refundId = `ad_refund_${campaignId}`;
  const idemRef = adminDb.collection('ad_refund_idempotency').doc(refundId);
  const isAdCreditPaid = camp.paymentMethod === 'ad_credit';
  const isFlutterwavePaid = camp.paymentMethod === 'flutterwave';

  if (isAdCreditPaid) {
    const refundUsd = Number(Number(camp.amountPaid || 0).toFixed(2));
    await adminDb.runTransaction(async (tx) => {
      const [freshCamp, idemSnap] = await Promise.all([tx.get(campRef), tx.get(idemRef)]);
      if (!freshCamp.exists || idemSnap.exists) return;
      const freshStatus = freshCamp.data()?.status;
      if (freshStatus !== 'pending_review' && freshStatus !== 'pending_approval') return;

      if (publisherUid && refundUsd > 0) {
        const userRef = adminDb.collection('users').doc(publisherUid);
        const userSnap = await tx.get(userRef);
        if (userSnap.exists) {
          const prevCredit = Number(Number(userSnap.data()?.adCreditUsd || 0).toFixed(2));
          const nextCredit = Number((prevCredit + refundUsd).toFixed(2));
          tx.update(userRef, {
            adCreditUsd: nextCredit,
            updatedAt: FieldValue.serverTimestamp(),
          });
          tx.set(adminDb.collection('ad_credit_ledger').doc(refundId), {
            uid: publisherUid,
            type: 'ad_refund',
            amountUsd: refundUsd,
            balanceBeforeUsd: prevCredit,
            balanceAfterUsd: nextCredit,
            amountPaid: refundUsd,
            currencyPaid: 'USD',
            campaignId,
            reference: refundId,
            description: `Ad auto-rejected (${evaluation.summary}) — $${refundUsd.toFixed(2)} USD Ads Credit refunded`,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      }

      tx.set(idemRef, {
        refundId,
        campaignId,
        publisherUid,
        paymentMethod: 'ad_credit',
        amountRefundedUsd: refundUsd,
        reason: evaluation.summary,
        processedBy: 'lonkind_auto_review_ai',
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.update(campRef, {
        status: 'rejected',
        refundStatus: 'refunded',
        rejectionReason: evaluation.summary,
        refundId,
        rejectedByAdminUid: 'lonkind_auto_review_ai',
        rejectedAt: FieldValue.serverTimestamp(),
        autoReviewDecision: 'auto_rejected',
        autoReviewConfidence: evaluation.confidence,
        autoReviewSummary: evaluation.summary,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (camp.targetType === 'post' && camp.targetPostId) {
        tx.set(
          adminDb.collection('posts').doc(String(camp.targetPostId)),
          { promotionStatus: 'rejected' },
          { merge: true }
        );
      }

      if (publisherUid) {
        const notifRef = adminDb
          .collection('users')
          .doc(publisherUid)
          .collection('notifications')
          .doc();
        tx.set(notifRef, {
          type: 'ad_rejected',
          title: 'Ad Not Approved — Ads Credit Refunded',
          message: `Your promotion "${campaignTitle}" was not approved (${evaluation.summary}). $${refundUsd.toFixed(2)} USD has been refunded to your Ads Credit balance.`,
          campaignId,
          refundId,
          reason: evaluation.summary,
          read: false,
          timestamp: FieldValue.serverTimestamp(),
        });
      }
    });

    if (publisherUid) {
      sendPushNotification(
        publisherUid,
        'Ad Not Approved — Credit Refunded',
        `$${refundUsd.toFixed(2)} USD was returned to your Ads Credit balance.`,
        { url: '/settings/promotions', type: 'ad_rejected' }
      ).catch(() => {});
    }

    return {
      decision: 'auto_rejected',
      status: 'rejected',
      confidence: evaluation.confidence,
      summary: evaluation.summary,
      refundedUsd: refundUsd,
    };
  }

  if (isFlutterwavePaid && camp.flutterwaveTransactionId && camp.flutterwaveTxRef) {
    const flwResult = await executeFlutterwaveAdRefund({
      flutterwaveTransactionId: String(camp.flutterwaveTransactionId),
      txRef: String(camp.flutterwaveTxRef),
      amount: Number(camp.amountPaid || 0),
      reason: evaluation.summary,
    });

    const finalStatus = flwResult.ok ? 'rejected' : 'rejected_refund_needed';
    await campRef.update({
      status: finalStatus,
      paymentStatus: flwResult.ok ? 'refunded' : 'refund_needed',
      refundStatus: flwResult.ok ? 'refunded' : 'manual_refund_required',
      flutterwaveRefundId: flwResult.ok ? flwResult.flutterwaveRefundId : null,
      rejectionReason: evaluation.summary,
      rejectedByAdminUid: 'lonkind_auto_review_ai',
      rejectedAt: FieldValue.serverTimestamp(),
      autoReviewDecision: 'auto_rejected',
      autoReviewConfidence: evaluation.confidence,
      autoReviewSummary: evaluation.summary,
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (camp.targetType === 'post' && camp.targetPostId) {
      await adminDb
        .collection('posts')
        .doc(String(camp.targetPostId))
        .set({ promotionStatus: 'rejected' }, { merge: true });
    }

    if (publisherUid) {
      await adminDb
        .collection('users')
        .doc(publisherUid)
        .collection('notifications')
        .add({
          type: 'ad_rejected',
          title: flwResult.ok
            ? 'Ad Not Approved — Refund Processed'
            : 'Ad Not Approved — Refund Queued',
          message: flwResult.ok
            ? `Your ad "${campaignTitle}" was not approved (${evaluation.summary}). Your payment has been refunded via Flutterwave.`
            : `Your ad "${campaignTitle}" was not approved (${evaluation.summary}). Your refund has been queued for processing.`,
          campaignId,
          reason: evaluation.summary,
          read: false,
          timestamp: FieldValue.serverTimestamp(),
        });
    }

    return {
      decision: 'auto_rejected',
      status: finalStatus,
      confidence: evaluation.confidence,
      summary: evaluation.summary,
    };
  }

  // Fallback: leave for admin if unknown payment method
  await campRef.update({
    autoReviewDecision: 'escalated_admin',
    autoReviewConfidence: evaluation.confidence,
    autoReviewSummary: evaluation.summary,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return {
    decision: 'escalated_admin',
    status: 'pending_review',
    confidence: evaluation.confidence,
    summary: evaluation.summary,
  };
}
