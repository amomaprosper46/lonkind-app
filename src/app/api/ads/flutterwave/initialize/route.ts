import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  AD_CURRENCY_RATES_FROM_NGN,
  calculateCustomAdPlan,
  convertUsdToAdCurrency,
  getPromoPackagePrice,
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

const FLW_SECRET_KEY = process.env.FLW_SECRET_KEY || process.env.FLUTTERWAVE_SECRET_KEY || '';
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com';

function resolveCanonicalOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  if (host.includes('localhost') || host.includes('127.0.0.1')) {
    return req.nextUrl.origin;
  }
  return APP_URL.replace(/\/$/, '');
}

/**
 * POST /api/ads/flutterwave/initialize
 * Initializes a direct Flutterwave checkout (Card, Bank Transfer, USSD, Mobile Money)
 * for a Lonkind Ad / Promotion with a unique `LONKIND_AD_` transaction reference,
 * completely isolated from coin purchases (`flw_tx_...` / `LONKIND_COIN_`).
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'ads/flutterwave/initialize');
  if (!appCheck.ok) return appCheck.response;
  try {
    if (!FLW_SECRET_KEY || FLW_SECRET_KEY.includes('xxxxxxx')) {
      return NextResponse.json(
        { error: 'Flutterwave Ad checkout is not configured (FLW_SECRET_KEY missing).' },
        { status: 503 }
      );
    }

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in to launch an ad.' }, { status: 401 });
    }

    let decoded: any;
    try {
      decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const uid = decoded.uid as string;
    const rl = checkRateLimit({
      namespace: 'ads_flw_init',
      key: uid,
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const [ageGate, phoneGate] = await Promise.all([
      assertAdultUserForAction(uid, 'purchasing promoted ads'),
      assertPhoneVerifiedForAction(uid, 'purchasing promoted ads'),
    ]);
    if (!ageGate.allowed) {
      return NextResponse.json({ error: ageGate.error }, { status: 403 });
    }
    if (!phoneGate.allowed) {
      return NextResponse.json({ error: phoneGate.error, code: phoneGate.code }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body) return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });

    const rawCurrency = String(body.currency || 'USD').trim().toUpperCase();
    const currency = /^[A-Z]{3}$/.test(rawCurrency) && AD_CURRENCY_RATES_FROM_NGN[rawCurrency]
      ? rawCurrency
      : 'USD';

    const hasCustomBudget = body.budgetUsd !== undefined && body.budgetUsd !== null && body.budgetUsd !== '';
    let resolvedPackageId = 'custom_slider';
    let resolvedBudgetTier = 'Custom';
    let resolvedTargetImpressions = 600;
    let resolvedDurationHours = 24;
    let resolvedBudgetUsd = MIN_CUSTOM_AD_BUDGET_USD;
    let expectedAmount = 0;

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
      resolvedPackageId = plan.packageId;
      resolvedBudgetTier = plan.budgetTier;
      resolvedTargetImpressions = plan.targetImpressions;
      resolvedDurationHours = plan.durationHours;
      resolvedBudgetUsd = plan.budgetUsd;
      expectedAmount = convertUsdToAdCurrency(plan.budgetUsd, currency);
    } else {
      const packageId = String(body.packageId || '') as PromoPackageId;
      const pkg = PROMO_PACKAGES[packageId];
      if (!pkg) {
        return NextResponse.json({ error: 'Please select a valid ad budget.' }, { status: 400 });
      }
      resolvedPackageId = pkg.id;
      resolvedBudgetTier = pkg.name;
      resolvedTargetImpressions = pkg.targetImpressions;
      resolvedDurationHours = pkg.durationHours;
      resolvedBudgetUsd = pkg.priceUsd;
      expectedAmount = Number(getPromoPackagePrice(pkg, currency));
    }

    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
      return NextResponse.json(
        { error: 'Invalid campaign budget amount.' },
        { status: 400 }
      );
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
    const destinationUrl = targetPostId
      ? `/?post=${encodeURIComponent(targetPostId)}`
      : '/';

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

    const userSnap = await adminDb.collection('users').doc(uid).get();
    const userData = userSnap.exists ? userSnap.data()! : {};
    const customerEmail = String(
      userData.email || decoded.email || body.customerEmail || ''
    ).trim();
    if (!customerEmail || !customerEmail.includes('@')) {
      return NextResponse.json(
        { error: 'Missing customer email. Please ensure your account has a valid email address.' },
        { status: 400 }
      );
    }
    const customerName =
      String(
        userData.fullName || userData.name || decoded.name || body.customerName || ''
      ).trim() || 'Lonkind Advertiser';
    const rawPhone = String(userData.phoneNumber || decoded.phone_number || '').trim();

    const campaignRef = adminDb.collection('ad_campaigns').doc();
    const txRef = `LONKIND_AD_${campaignRef.id}_${Date.now()}`;
    const origin = resolveCanonicalOrigin(req);
    const redirectUrl = `${origin}/api/ads/flutterwave/callback`;

    // Pre-flight validation of every mandatory Flutterwave v3 parameter
    if (!txRef || !txRef.startsWith('LONKIND_AD_')) {
      return NextResponse.json({ error: 'Invalid transaction reference.' }, { status: 400 });
    }
    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
      return NextResponse.json({ error: 'Invalid campaign budget amount.' }, { status: 400 });
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      return NextResponse.json({ error: 'Invalid currency code.' }, { status: 400 });
    }
    if (!redirectUrl.startsWith('http')) {
      return NextResponse.json({ error: 'Invalid redirect URL configuration.' }, { status: 400 });
    }

    // Save draft campaign as `awaiting_payment` before opening Flutterwave checkout
    await campaignRef.set({
      kind: 'user_promote',
      status: 'awaiting_payment',
      paymentMethod: 'flutterwave',
      paymentStatus: 'pending',
      flutterwaveTxRef: txRef,
      flutterwaveTransactionId: null,
      amountPaid: expectedAmount,
      currencyPaid: currency,
      targetAudience: '18+',
      interestCategories,
      targetRegion,
      arconVettingNumber,
      arconComplianceConfirmed,
      publisherUid: uid,
      publisherName: customerName,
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
      budgetUsd: resolvedBudgetUsd,
      coinsSpent: 0,
      targetImpressions: resolvedTargetImpressions,
      durationHours: resolvedDurationHours,
      impressions: 0,
      uniqueClicks: 0,
      blockedInvalidViews: 0,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + resolvedDurationHours * 60 * 60 * 1000),
    });

    // Choose currency-compatible payment options so Flutterwave never rejects unsupported channels
    const paymentOptions =
      currency === 'NGN'
        ? 'card,banktransfer,ussd'
        : currency === 'GHS' || currency === 'KES'
        ? 'card,mobilemoney'
        : 'card';

    const customerPayload: Record<string, string> = {
      email: customerEmail,
      name: customerName,
    };
    if (rawPhone) {
      customerPayload.phonenumber = rawPhone;
    }

    const flwPayload = {
      tx_ref: txRef,
      amount: expectedAmount,
      currency,
      payment_options: paymentOptions,
      redirect_url: redirectUrl,
      customer: customerPayload,
      meta: {
        purpose: 'lonkind_ad_promotion',
        campaignId: campaignRef.id,
        publisherUid: uid,
        packageId: resolvedPackageId,
      },
      customizations: {
        title: 'Lonkind Ad Promotion',
        description: 'Sponsored Campaign Checkout',
        logo: 'https://lonkind.com/logo.png',
      },
    };

    const flwRes = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${FLW_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(flwPayload),
    });

    const flwJson = await flwRes.json().catch(() => null);
    if (!flwRes.ok || flwJson?.status !== 'success' || !flwJson?.data?.link) {
      // Log sanitized payload keys & types (excluding secrets) for Cloud Functions diagnostics
      console.error('[Ad Flutterwave Init] Gateway rejected payload:', {
        httpStatus: flwRes.status,
        flwStatus: flwJson?.status,
        flwMessage: flwJson?.message,
        payloadKeys: Object.keys(flwPayload),
        hasTxRef: Boolean(flwPayload.tx_ref),
        amount: flwPayload.amount,
        currency: flwPayload.currency,
        paymentOptions: flwPayload.payment_options,
        hasRedirectUrl: Boolean(flwPayload.redirect_url),
        customerKeys: Object.keys(flwPayload.customer),
      });
      await campaignRef.delete().catch(() => {});
      return NextResponse.json(
        { error: flwJson?.message || 'Could not initialize Flutterwave Ad checkout.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      paymentLink: flwJson.data.link,
      txRef,
      campaignId: campaignRef.id,
      amount: expectedAmount,
      currency,
    });
  } catch (err: any) {
    console.error('[POST /api/ads/flutterwave/initialize] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Unable to start Flutterwave checkout.' },
      { status: 500 }
    );
  }
}
