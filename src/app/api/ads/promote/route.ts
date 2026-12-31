import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  calculateCustomAdPlan,
  hasPromotableMediaUrl,
  isLiveAdTarget,
  isSafeAdDestinationUrl,
  MAX_CUSTOM_AD_BUDGET_USD,
  MIN_CUSTOM_AD_BUDGET_USD,
  PROMO_PACKAGES,
  sanitizeAdInterestCategories,
  sanitizeArconVettingCode,
  type AdTargetRegion,
  type PromoPackageId,
} from '@/lib/ads-schema';
import { executeAutomatedAdReview } from '@/lib/automated-ad-review';
import { validateAdContentSafety } from '@/lib/age-and-ad-safety';
import { assertAdultUserForAction } from '@/lib/age-gate-server';
import { assertPhoneVerifiedForAction } from '@/lib/phone-verification-gate';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * POST /api/ads/promote
 * Self-serve Photo & Video Post Promotion launcher powered strictly by the user's
 * real-money Ads Credit balance (`users/{uid}.adCreditUsd`).
 * Virtual Coins are strictly reserved for creator gifting and are never accepted for ads.
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'ads/promote');
  if (!appCheck.ok) return appCheck.response;
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in to promote content.' }, { status: 401 });
    }

    let decodedToken: any;
    try {
      decodedToken = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const uid = decodedToken.uid as string;

    const rl = checkRateLimit({
      namespace: 'ads_promote',
      key: uid,
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const [ageGate, phoneGate] = await Promise.all([
      assertAdultUserForAction(uid, 'creating promoted ads'),
      assertPhoneVerifiedForAction(uid, 'launching promotions'),
    ]);
    if (!ageGate.allowed) {
      return NextResponse.json({ error: ageGate.error }, { status: 403 });
    }
    if (!phoneGate.allowed) {
      return NextResponse.json({ error: phoneGate.error, code: phoneGate.code }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    if (String(body.paymentMethod || '').toLowerCase() === 'coins') {
      return NextResponse.json(
        {
          error:
            'Virtual Coins are strictly for creator gifting. Please pay for ads using your Ads Credit balance or direct card/bank checkout.',
        },
        { status: 400 }
      );
    }

    // Support slider-based custom Ads Credit budget (600 views/$1, auto duration 1d/$2 max 14d),
    // with backward-compatible fallback for legacy packageId callers.
    const hasCustomBudget = body.budgetUsd !== undefined && body.budgetUsd !== null && body.budgetUsd !== '';
    let requiredUsd = 0;
    let targetImpressions = 0;
    let durationHours = 24;
    let resolvedPackageId = 'custom_slider';
    let resolvedBudgetTier = 'Custom';
    let resolvedPlanSummary: {
      id: string;
      name: string;
      priceUsd: number;
      targetImpressions: number;
      durationHours: number;
      durationLabel: string;
    };

    if (hasCustomBudget) {
      const rawBudget = Number(body.budgetUsd);
      if (
        !Number.isFinite(rawBudget) ||
        rawBudget < MIN_CUSTOM_AD_BUDGET_USD ||
        rawBudget > MAX_CUSTOM_AD_BUDGET_USD
      ) {
        return NextResponse.json(
          {
            error: `Ad budget must be between $${MIN_CUSTOM_AD_BUDGET_USD.toFixed(2)} and $${MAX_CUSTOM_AD_BUDGET_USD.toLocaleString()} USD.`,
          },
          { status: 400 }
        );
      }
      const plan = calculateCustomAdPlan(rawBudget);
      requiredUsd = plan.budgetUsd;
      targetImpressions = plan.targetImpressions;
      durationHours = plan.durationHours;
      resolvedPackageId = plan.packageId;
      resolvedBudgetTier = plan.budgetTier;
      resolvedPlanSummary = {
        id: plan.packageId,
        name: plan.budgetTier,
        priceUsd: plan.budgetUsd,
        targetImpressions: plan.targetImpressions,
        durationHours: plan.durationHours,
        durationLabel: plan.durationLabel,
      };
    } else {
      const packageId = String(body.packageId || '') as PromoPackageId;
      const pkg = PROMO_PACKAGES[packageId];
      if (!pkg) {
        return NextResponse.json({ error: 'Please select a valid ad budget.' }, { status: 400 });
      }
      requiredUsd = Number(pkg.priceUsd.toFixed(2));
      targetImpressions = pkg.targetImpressions;
      durationHours = pkg.durationHours;
      resolvedPackageId = pkg.id;
      resolvedBudgetTier = pkg.name;
      resolvedPlanSummary = {
        id: pkg.id,
        name: pkg.name,
        priceUsd: requiredUsd,
        targetImpressions: pkg.targetImpressions,
        durationHours: pkg.durationHours,
        durationLabel: pkg.durationLabel,
      };
    }

    if (isLiveAdTarget(body.targetType, body.destinationUrl)) {
      return NextResponse.json(
        { error: 'Promotions are only available for photo and video posts/ads, not live streams.' },
        { status: 400 }
      );
    }

    const targetType = 'post' as const;
    const title = sanitizePlainText(body.title, 120);
    const description = sanitizePlainText(body.description, 280);
    const targetRegion: AdTargetRegion =
      String(body.targetRegion || '').toLowerCase() === 'nigeria' ? 'nigeria' : 'global';
    const arconVettingNumber = sanitizeArconVettingCode(body.arconVettingNumber);
    const arconComplianceConfirmed =
      targetRegion === 'nigeria' ? Boolean(body.arconComplianceConfirmed) : true;
    if (targetRegion === 'nigeria' && !arconComplianceConfirmed) {
      return NextResponse.json(
        {
          error:
            'Please confirm Nigeria ARCON / Advertising Standards Panel (ASP) compliance and Sponsored disclosure before launching.',
        },
        { status: 400 }
      );
    }
    const mediaUrl = String(body.mediaUrl || '').trim();
    const thumbnailUrl = String(body.thumbnailUrl || mediaUrl).trim();
    const mediaType = body.mediaType === 'video' ? 'video' : 'image';
    if (!hasPromotableMediaUrl(mediaUrl)) {
      return NextResponse.json(
        { error: 'A photo or video is required to promote a post or ad.' },
        { status: 400 }
      );
    }
    const rawCta = sanitizePlainText(body.ctaLabel, 30);
    const ctaLabel =
      rawCta && rawCta.toLowerCase() !== 'join live'
        ? rawCta
        : mediaType === 'video'
        ? 'Watch Now'
        : 'View Post';
    const interestCategories = sanitizeAdInterestCategories(body.interestCategories);
    const targetPostId = String(body.targetPostId || '').trim() || null;
    const targetHostUid = null;
    const destinationUrl = targetPostId ? `/?post=${encodeURIComponent(targetPostId)}` : '/';

    if (!title || title.length < 2) {
      return NextResponse.json({ error: 'Please provide a short promotion headline.' }, { status: 400 });
    }
    if (!isSafeAdDestinationUrl(destinationUrl)) {
      return NextResponse.json({ error: 'Invalid destination URL.' }, { status: 400 });
    }

    const contentSafety = validateAdContentSafety(title, description, destinationUrl);
    if (!contentSafety.safe) {
      return NextResponse.json({ error: contentSafety.reason }, { status: 400 });
    }

    const userRef = adminDb.collection('users').doc(uid);
    const campaignRef = adminDb.collection('ad_campaigns').doc();
    const creditLedgerRef = adminDb.collection('ad_credit_ledger').doc(`spend_${campaignRef.id}`);
    const nowMs = Date.now();
    const expiresAt = Timestamp.fromMillis(nowMs + durationHours * 60 * 60 * 1000);

    let remainingAdCreditUsd = 0;

    await adminDb.runTransaction(async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists) {
        throw new Error('USER_NOT_FOUND');
      }

      const userData = userSnap.data()!;
      const currentCreditUsd = Number(Number(userData.adCreditUsd || 0).toFixed(2));

      if (currentCreditUsd + 0.001 < requiredUsd) {
        const err: any = new Error('INSUFFICIENT_AD_CREDIT');
        err.code = 'INSUFFICIENT_AD_CREDIT';
        err.currentUsd = currentCreditUsd;
        err.requiredUsd = requiredUsd;
        throw err;
      }

      remainingAdCreditUsd = Math.max(0, Number((currentCreditUsd - requiredUsd).toFixed(2)));

      // 1. Atomic Ads Credit deduction (never touches Virtual Coins or Creator Diamonds)
      tx.update(userRef, {
        adCreditUsd: remainingAdCreditUsd,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // 2. Submit promoted photo/video campaign to Admin review queue (`pending_review`)
      tx.set(campaignRef, {
        kind: 'user_promote',
        status: 'pending_review',
        paymentMethod: 'ad_credit',
        paymentStatus: 'paid',
        amountPaid: requiredUsd,
        currencyPaid: 'USD',
        targetAudience: '18+',
        interestCategories,
        targetRegion,
        arconVettingNumber,
        arconComplianceConfirmed,
        publisherUid: uid,
        publisherName: userData.name || 'Lonkind Creator',
        publisherHandle: userData.handle || userData.username || 'creator',
        publisherAvatar: userData.avatarUrl || '',
        publisherVerifiedAge: typeof userData.age === 'number' ? userData.age : null,
        publisherIsAdult: userData.isAdult !== false,
        publisherAccountStanding: userData.isBanned
          ? 'Suspended'
          : userData.fraudFlagged
          ? 'Flagged'
          : 'Good Standing',
        isOfficialBrand: false,
        title,
        description,
        mediaUrl,
        thumbnailUrl,
        mediaType,
        ctaLabel,
        destinationUrl,
        targetType,
        targetPostId,
        targetHostUid,
        placement: 'feed',
        packageId: resolvedPackageId,
        budgetTier: resolvedBudgetTier,
        budgetUsd: requiredUsd,
        coinsSpent: 0,
        targetImpressions,
        durationHours,
        impressions: 0,
        uniqueClicks: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        expiresAt,
      });

      if (targetPostId) {
        tx.set(
          adminDb.collection('posts').doc(targetPostId),
          {
            promotionStatus: 'pending_review',
            activeCampaignId: campaignRef.id,
          },
          { merge: true }
        );
      }

      // 3. Immutable Ads Credit Ledger debit entry
      tx.set(creditLedgerRef, {
        uid,
        type: 'ad_spend',
        amountUsd: -requiredUsd,
        balanceBeforeUsd: currentCreditUsd,
        balanceAfterUsd: remainingAdCreditUsd,
        amountPaid: requiredUsd,
        currencyPaid: 'USD',
        campaignId: campaignRef.id,
        reference: campaignRef.id,
        description: `Promoted ${mediaType === 'video' ? 'Video' : 'Photo'} Post (${resolvedBudgetTier} — ${targetImpressions.toLocaleString()} est. views)`,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    // 4. Execute Automated Creator Ad Approval (AI + Policy) immediately
    const review = await executeAutomatedAdReview(campaignRef.id);
    if (review.status === 'rejected' && typeof review.refundedUsd === 'number') {
      remainingAdCreditUsd = Number((remainingAdCreditUsd + review.refundedUsd).toFixed(2));
    }

    return NextResponse.json({
      success: true,
      campaignId: campaignRef.id,
      status: review.status,
      autoReviewDecision: review.decision,
      reviewSummary: review.summary,
      amountDeductedUsd: review.status === 'rejected' ? 0 : requiredUsd,
      remainingAdCreditUsd,
      package: resolvedPlanSummary,
    });
  } catch (err: any) {
    if (err?.code === 'INSUFFICIENT_AD_CREDIT') {
      return NextResponse.json(
        {
          error: `You need $${Number(err.requiredUsd).toFixed(2)} USD in Ads Credit for this package (current balance: $${Number(err.currentUsd).toFixed(2)} USD). Top up your Ads Credit or pay directly with Card/Bank.`,
          code: 'INSUFFICIENT_AD_CREDIT',
          requiredUsd: err.requiredUsd,
          currentUsd: err.currentUsd,
        },
        { status: 402 }
      );
    }
    if (err?.message === 'USER_NOT_FOUND') {
      return NextResponse.json({ error: 'User profile not found.' }, { status: 404 });
    }
    console.error('[POST /api/ads/promote] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Unable to launch promotion right now.' },
      { status: 500 }
    );
  }
}
