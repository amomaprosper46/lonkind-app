import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { calculateAgeFromDob, MINIMUM_PLATFORM_AGE } from '@/lib/age-and-ad-safety';
import {
  resolveMinimumPayoutDiamonds,
} from '@/lib/monetization-regions';
import { resolveProEntitlements } from '@/lib/pro-membership';
import { isPhoneVerificationLocked } from '@/lib/phone-verification-lock';
import { getUserSpendingSafeguards } from '@/lib/spending-safeguards';

export const dynamic = 'force-dynamic';

/**
 * GET /api/creator/eligibility
 * Returns transparent monetization & payout eligibility status and exact user-facing
 * reasons for any restriction, WITHOUT exposing internal fraud thresholds or formulas.
 */
export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    let decoded: any;
    try {
      decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }
    const uid = decoded.uid;

    const [userSnap, authRecord, safeguards] = await Promise.all([
      adminDb.collection('users').doc(uid).get(),
      adminAuth.getUser(uid).catch(() => null),
      getUserSpendingSafeguards(adminDb, uid),
    ]);

    if (!userSnap.exists) {
      return NextResponse.json({ error: 'Account profile not found.' }, { status: 404 });
    }

    const userData = userSnap.data()!;
    const isAdmin = userData.role === 'super_admin' || userData.role === 'admin' || userData.isAdmin === true;

    // 1. 18+ Adult Verification Status
    const rawDob = typeof userData.dateOfBirth === 'string' ? userData.dateOfBirth.trim() : '';
    const computedAge = rawDob
      ? calculateAgeFromDob(rawDob)
      : typeof userData.age === 'number'
      ? userData.age
      : null;
    const hasDobOnFile = Boolean(rawDob || typeof userData.age === 'number' || userData.isAdult === true);
    const isUnderage =
      !isAdmin &&
      (userData.isAdult === false || (computedAge !== null && computedAge < MINIMUM_PLATFORM_AGE));
    const isAdultVerified = isAdmin || (!isUnderage && hasDobOnFile);

    // 2. Email Verification Status
    const isEmailVerified = Boolean(
      isAdmin ||
        decoded.email_verified ||
        authRecord?.emailVerified ||
        userData.emailVerified ||
        userData.isVerified
    );

    // 3. Account Readiness (48-hour new account stabilization period)
    let createdMs = 0;
    if (userData.createdAt?.toDate) createdMs = userData.createdAt.toDate().getTime();
    else if (typeof userData.createdAt === 'number') createdMs = userData.createdAt;
    else if (authRecord?.metadata?.creationTime) createdMs = Date.parse(authRecord.metadata.creationTime);
    const accountAgeHours = createdMs > 0 ? (Date.now() - createdMs) / 3_600_000 : 720;
    const accountAgeReady = isAdmin || userData.isVerified === true || accountAgeHours >= 48;
    const hoursUntilPayoutReady = accountAgeReady ? 0 : Math.max(1, Math.ceil(48 - accountAgeHours));

    // 4. Account Standing (never disclose internal fraud/velocity thresholds!)
    const isBanned = userData.isBanned === true;
    const hasComplianceHold = Boolean(userData.fraudFlagged || userData.velocityFlagged);
    const accountStanding: 'good' | 'under_review' | 'restricted' = isBanned
      ? 'restricted'
      : hasComplianceHold
      ? 'under_review'
      : 'good';

    // 5. Phone status (reflects current phone verification lock policy truthfully)
    const phoneLocked = isPhoneVerificationLocked();
    const hasVerifiedPhone = Boolean(userData.phoneVerified && userData.phoneNumber);
    const hasVerifiedContact = isEmailVerified || hasVerifiedPhone;

    // 6. Pro & Payout Plan Info
    const pro = resolveProEntitlements(userData);
    const availableDiamonds = Math.max(0, Math.floor(Number(userData.diamonds || 0)));

    const restrictions: Array<{ id: string; title: string; reason: string; actionHint: string }> = [];
    if (isUnderage) {
      restrictions.push({
        id: 'age_18_plus',
        title: '18+ Adult Requirement',
        reason: 'Paid gifting, creator monetization, and withdrawals are restricted to adults aged 18 or older in accordance with financial and payment provider regulations.',
        actionHint: 'Monetization features will remain locked until eligibility requirements are met.',
      });
    } else if (!hasDobOnFile && !isAdmin) {
      restrictions.push({
        id: 'dob_confirmation',
        title: 'Date of Birth Confirmation Recommended',
        reason: 'Confirming your date of birth verifies 18+ eligibility for creator monetization and smoother payout reviews.',
        actionHint: 'Use the Date of Birth confirmation form below.',
      });
    }

    if (!hasVerifiedContact) {
      restrictions.push({
        id: 'email_verification',
        title: 'Email or Phone Verification Required',
        reason: 'A verified email address or verified mobile number is required for payout security alerts and withdrawals.',
        actionHint: 'Verify your email or phone number in Settings > Account & Security.',
      });
    }

    if (!accountAgeReady) {
      restrictions.push({
        id: 'account_readiness',
        title: 'New Account Stabilization Period',
        reason: `New accounts complete a brief 48-hour safety check before requesting their first withdrawal (${hoursUntilPayoutReady}h remaining).`,
        actionHint: 'You can keep earning Diamonds now and withdraw once the timer completes.',
      });
    }

    if (accountStanding === 'restricted') {
      restrictions.push({
        id: 'account_standing',
        title: 'Account Restricted',
        reason: 'Your account currently has a policy restriction that pauses monetization and withdrawals.',
        actionHint: 'Visit Help & Support to submit an appeal or review.',
      });
    } else if (accountStanding === 'under_review') {
      restrictions.push({
        id: 'account_review',
        title: 'Routine Compliance Review',
        reason: 'Your monetization activity is undergoing a routine compliance review. Payout requests may take longer while our team completes verification.',
        actionHint: 'No action needed unless Lonkind Support reaches out to your verified email.',
      });
    }

    const overallEligibleForGifting = !isUnderage && !isBanned;
    const overallEligibleForMonetization = !isUnderage && !isBanned && hasVerifiedContact;
    const overallEligibleForPayouts =
      !isUnderage && !isBanned && hasVerifiedContact && accountAgeReady;

    const verifiedAuthEmail = decoded.email || authRecord?.email || null;
    const effectiveMinDiamonds = resolveMinimumPayoutDiamonds(verifiedAuthEmail, hasVerifiedContact);

    return NextResponse.json({
      success: true,
      eligibility: {
        overallEligibleForGifting,
        overallEligibleForMonetization,
        overallEligibleForPayouts,
        checks: {
          adultVerified: isAdultVerified,
          isUnderage,
          hasDobOnFile,
          emailVerified: isEmailVerified,
          accountAgeReady,
          hoursUntilPayoutReady,
          accountStanding,
          phoneVerificationPaused: phoneLocked,
          phoneVerified: hasVerifiedPhone,
        },
        accountSummary: {
          isPro: pro.isPro,
          payoutFeePercent: Math.round(pro.payoutFeeRate * 100),
          creatorKeepPercent: Math.round(pro.creatorKeepRate * 100),
          minimumWithdrawalDiamonds: effectiveMinDiamonds,
          availableDiamonds,
          meetsMinimumWithdrawal: availableDiamonds >= effectiveMinDiamonds,
        },
        restrictions,
      },
      spendingSafeguards: {
        config: safeguards.config,
        spentTodayCoins: safeguards.spentTodayCoins,
        remainingTodayCoins:
          safeguards.config.dailyCoinLimit !== null
            ? Math.max(0, safeguards.config.dailyCoinLimit - safeguards.spentTodayCoins)
            : null,
      },
    });
  } catch (err: any) {
    console.error('[GET /api/creator/eligibility] Error:', err);
    return NextResponse.json(
      { error: 'Unable to evaluate monetization eligibility.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/creator/eligibility
 * Allows legacy accounts without DOB on file to confirm their date of birth once.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const dateOfBirth = String(body?.dateOfBirth || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      return NextResponse.json(
        { error: 'Please provide a valid date of birth (YYYY-MM-DD).' },
        { status: 400 }
      );
    }

    const age = calculateAgeFromDob(dateOfBirth);
    if (age === null || age < 13 || age > 120) {
      return NextResponse.json({ error: 'Please enter a valid date of birth.' }, { status: 400 });
    }

    const userRef = adminDb.collection('users').doc(uid);
    const snap = await userRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
    }
    const existing = snap.data()!;
    if (typeof existing.dateOfBirth === 'string' && existing.dateOfBirth.trim()) {
      return NextResponse.json(
        { error: 'Date of birth is already verified on this account. Contact support if a correction is required.' },
        { status: 409 }
      );
    }

    const isAdult = age >= MINIMUM_PLATFORM_AGE;
    await userRef.update({
      dateOfBirth,
      age,
      isAdult,
      dobConfirmedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      isAdult,
      message: isAdult
        ? 'Age verification saved. Your account meets the 18+ requirement for Lonkind monetization.'
        : 'Date of birth recorded. Paid gifting, monetization, and payouts remain restricted for users under 18.',
    });
  } catch (err: any) {
    console.error('[POST /api/creator/eligibility] Error:', err);
    return NextResponse.json({ error: 'Could not update age verification.' }, { status: 500 });
  }
}
