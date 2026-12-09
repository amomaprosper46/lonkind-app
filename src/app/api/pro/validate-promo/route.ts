import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/security-shield';
import {
  getProPlanPrice,
  PRO_CURRENCY_RATES_FROM_USD,
  PRO_PLANS,
  type ProPlanId,
} from '@/lib/pro-membership';
import {
  buildPromoRedemptionDocId,
  calculateProPromoDiscount,
  lookupProPromoCode,
} from '@/lib/promo-codes';

export const dynamic = 'force-dynamic';

/**
 * POST /api/pro/validate-promo
 * Validates a Lonkind Pro promo code (e.g. LAUNCHPACT30) for the authenticated user
 * and confirms they have not already redeemed it (strictly 1 use per account).
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in to apply a promo code.' }, { status: 401 });
    }

    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const rl = checkRateLimit({
      namespace: 'pro_validate_promo',
      key: uid,
      ...RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const promo = lookupProPromoCode(body.promoCode);
    if (!promo) {
      return NextResponse.json(
        { error: 'Invalid or expired promo code. Please check the spelling and try again.' },
        { status: 404 }
      );
    }

    const planId = String(body.planId || 'pro_monthly') as ProPlanId;
    const plan = PRO_PLANS[planId] || PRO_PLANS.pro_monthly;
    const rawCurrency = String(body.currency || 'USD').trim().toUpperCase();
    const currency =
      /^[A-Z]{3}$/.test(rawCurrency) && PRO_CURRENCY_RATES_FROM_USD[rawCurrency]
        ? rawCurrency
        : 'USD';

    if (promo.onePerUser) {
      const redemptionId = buildPromoRedemptionDocId(promo.code, uid);
      const redemptionSnap = await adminDb.collection('promo_redemptions').doc(redemptionId).get();
      if (redemptionSnap.exists) {
        return NextResponse.json(
          {
            error: `You have already redeemed ${promo.code} on this account (limit: 1 use per founder/member).`,
            alreadyRedeemed: true,
          },
          { status: 409 }
        );
      }
    }

    const baseAmount = getProPlanPrice(plan, currency);
    const pricing = calculateProPromoDiscount(baseAmount, currency, promo);

    return NextResponse.json({
      valid: true,
      code: promo.code,
      label: promo.label,
      partner: promo.partner,
      currency,
      planId: plan.id,
      ...pricing,
    });
  } catch (err) {
    console.error('[POST /api/pro/validate-promo] Error:', err);
    return NextResponse.json(
      { error: 'Unable to validate promo code right now.' },
      { status: 500 }
    );
  }
}
