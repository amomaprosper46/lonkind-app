import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb as db } from '@/lib/firebase-admin';
import { verifyPhoneAuthOtp } from '@/services/otpFailoverRouter';
import {
  isPhoneVerificationLocked,
  PHONE_VERIFICATION_LOCKED_CODE,
  PHONE_VERIFICATION_LOCKED_MESSAGE,
} from '@/lib/phone-verification-lock';
import { validateRealFullName } from '@/lib/real-name-validation';
import { calculateAgeFromDob } from '@/lib/age-and-ad-safety';
import {
  CONSENT_VERSION,
  DEFAULT_USER_SETTINGS_SERVER as DEFAULT_USER_SETTINGS,
} from '@/lib/settings-defaults';
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

/**
 * POST /api/sendchamp/verify-otp
 * Verifies a 6-digit Phone Sign In / Sign Up OTP via the atomic HMAC-hashed failover engine,
 * enforces 18+ DOB / real-name / Layer 1 legal consent on signups, claims `phone_registry/{e164}`,
 * and returns a Firebase Auth custom token.
 */
export async function POST(req: NextRequest) {
  if (isPhoneVerificationLocked()) {
    return NextResponse.json(
      { success: false, error: PHONE_VERIFICATION_LOCKED_MESSAGE, code: PHONE_VERIFICATION_LOCKED_CODE },
      { status: 503 }
    );
  }
  try {
    const body = await req.json().catch(() => null);
    const { phoneNumber, code, name, isSignup, legalConsent, dob } = body || {};

    if (!phoneNumber || !code) {
      return NextResponse.json(
        { error: 'Phone number and verification code are required.' },
        { status: 400 }
      );
    }

    const clientIp = getClientIp(req);
    const userAgent = req.headers.get('user-agent') || '';
    const rl = checkRateLimit({
      namespace: 'auth_verify_otp',
      key: `${clientIp}:${String(phoneNumber).trim()}`,
      ...RATE_LIMIT_PRESETS.AUTH_BRUTE_FORCE,
    });
    if (!rl.allowed) {
      await writeSecurityAuditLog({
        action: 'failed_login_spike',
        ipAddress: clientIp,
        userAgent,
        status: 'blocked',
        details: { endpoint: '/api/sendchamp/verify-otp' },
      });
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    // Validate signup consent, 18+ age, and real name BEFORE consuming the single-use OTP
    let validatedConsent: {
      consentVersion: string;
      agreedAt: string;
      termsAndPrivacyAccepted: boolean;
      ageVerified: boolean;
      realNameAndGuidelinesAccepted: boolean;
    } | null = null;

    if (isSignup) {
      if (
        !legalConsent ||
        legalConsent.termsAndPrivacyAccepted !== true ||
        legalConsent.ageVerified !== true ||
        legalConsent.realNameAndGuidelinesAccepted !== true
      ) {
        return NextResponse.json(
          {
            error:
              'You must confirm you are 18+ and accept Lonkind Terms, Privacy Policy, and Community Guidelines before creating an account.',
          },
          { status: 400 }
        );
      }
      validatedConsent = {
        consentVersion:
          typeof legalConsent.consentVersion === 'string'
            ? legalConsent.consentVersion
            : CONSENT_VERSION,
        agreedAt:
          typeof legalConsent.agreedAt === 'string'
            ? legalConsent.agreedAt
            : new Date().toISOString(),
        termsAndPrivacyAccepted: true,
        ageVerified: true,
        realNameAndGuidelinesAccepted: true,
      };
    }

    let validatedFormattedName: string | null = null;
    if (isSignup || (typeof name === 'string' && name.trim().length > 0)) {
      const nameCheck = validateRealFullName(typeof name === 'string' ? name : '');
      if (!nameCheck.valid) {
        return NextResponse.json({ error: nameCheck.error }, { status: 400 });
      }
      validatedFormattedName = nameCheck.formattedName;
    }

    const cleanDob =
      typeof dob === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dob.trim()) ? dob.trim() : null;
    const computedAge = cleanDob ? calculateAgeFromDob(cleanDob) : null;
    if (isSignup && computedAge !== null && computedAge < 18) {
      return NextResponse.json(
        { error: 'Lonkind is an 18+ platform. You must be at least 18 years old to register.' },
        { status: 400 }
      );
    }

    // Atomic HMAC-verified single-use OTP check (replay & race protected)
    const verifyResult = await verifyPhoneAuthOtp({
      rawPhone: String(phoneNumber),
      code: String(code),
    });

    if (!verifyResult.ok) {
      return NextResponse.json(
        {
          error: verifyResult.error,
          code: verifyResult.code,
          ...(typeof verifyResult.attemptsRemaining === 'number'
            ? { attemptsRemaining: verifyResult.attemptsRemaining }
            : {}),
        },
        { status: verifyResult.status }
      );
    }

    const cleanPhone = verifyResult.phoneE164;

    // Look up or create Firebase Auth user by E.164 phone number
    let userRecord;
    try {
      userRecord = await adminAuth.getUserByPhoneNumber(cleanPhone);
      if (validatedFormattedName && userRecord.displayName !== validatedFormattedName) {
        userRecord = await adminAuth.updateUser(userRecord.uid, {
          displayName: validatedFormattedName,
        });
      }
    } catch {
      const initialDisplayName = validatedFormattedName || `User_${cleanPhone.slice(-4)}`;
      userRecord = await adminAuth.createUser({
        phoneNumber: cleanPhone,
        displayName: initialDisplayName,
      });
    }

    // Ensure Firestore user document & unique `phone_registry/{e164}` entry exist
    const userDocRef = db.collection('users').doc(userRecord.uid);
    const registryRef = db.collection('phone_registry').doc(cleanPhone);
    const [userSnap, registrySnap] = await Promise.all([userDocRef.get(), registryRef.get()]);

    if (!userSnap.exists) {
      const finalName =
        validatedFormattedName || userRecord.displayName || `User_${cleanPhone.slice(-4)}`;
      const baseHandle = validatedFormattedName
        ? (validatedFormattedName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user') +
          '_' +
          userRecord.uid.slice(-4)
        : `user_${cleanPhone.slice(-4)}`;
      const [birthYearStr, birthMonthStr, birthDayStr] = cleanDob ? cleanDob.split('-') : [];

      await userDocRef.set({
        uid: userRecord.uid,
        name: finalName,
        fullName: finalName,
        handle: baseHandle,
        phone: cleanPhone,
        phoneNumber: cleanPhone,
        phoneVerified: true,
        phoneVerificationProvider: verifyResult.providerUsed,
        phoneVerifiedAt: new Date().toISOString(),
        phoneVerificationRequired: false,
        role: 'user',
        ...(cleanDob && computedAge !== null
          ? {
              dob: cleanDob,
              dateOfBirth: cleanDob,
              age: computedAge,
              isAdult: true,
              birthYear: parseInt(birthYearStr, 10),
              birthMonth: parseInt(birthMonthStr, 10),
              birthDay: parseInt(birthDayStr, 10),
            }
          : {}),
        avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(userRecord.uid)}`,
        isProfessional: false,
        bio: 'Hey there! I am using Lonkind.',
        followersCount: 0,
        followingCount: 0,
        balance: 0,
        coinBalance: 0,
        coins: 0,
        diamonds: 0,
        settings: DEFAULT_USER_SETTINGS,
        ...(validatedConsent
          ? { legalConsent: validatedConsent, onboardingLayerCompleted: 1 }
          : {}),
        createdAt: new Date().toISOString(),
      });
    } else if (!userSnap.data()?.phoneVerified) {
      await userDocRef
        .set(
          {
            phone: cleanPhone,
            phoneNumber: cleanPhone,
            phoneVerified: true,
            phoneVerificationProvider: verifyResult.providerUsed,
            phoneVerifiedAt: new Date().toISOString(),
          },
          { merge: true }
        )
        .catch(() => {});
    }

    if (!registrySnap.exists) {
      await registryRef
        .set({
          uid: userRecord.uid,
          phoneE164: cleanPhone,
          providerUsed: verifyResult.providerUsed,
          verifiedAt: FieldValue.serverTimestamp(),
        })
        .catch(() => {});
    }

    const customToken = await adminAuth.createCustomToken(userRecord.uid);

    return NextResponse.json({
      success: true,
      message: 'Phone number verified successfully!',
      customToken,
      uid: userRecord.uid,
      formattedName: validatedFormattedName || userRecord.displayName || undefined,
    });
  } catch (error: any) {
    console.error('[PhoneAuth Verify OTP Exception]:', error?.message || 'unknown');
    return NextResponse.json(
      { error: 'Verification failed. Please try again.' },
      { status: 500 }
    );
  }
}
