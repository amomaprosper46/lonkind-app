import { NextRequest, NextResponse } from 'next/server';
import { adminDb as db } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';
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

/**
 * Sendchamp Live OTP Verification & Auth Custom Token Route
 */
export async function POST(req: NextRequest) {
  try {
    const { phoneNumber, code, name, isSignup, legalConsent, dob } = await req.json();

    if (!phoneNumber || !code) {
      return NextResponse.json({ error: 'Phone number and verification code are required.' }, { status: 400 });
    }

    const clientIp = getClientIp(req);
    const rl = checkRateLimit({
      namespace: 'auth_verify_otp',
      key: `${clientIp}:${String(phoneNumber).trim()}`,
      ...RATE_LIMIT_PRESETS.AUTH_BRUTE_FORCE,
    });
    if (!rl.allowed) {
      await writeSecurityAuditLog({
        action: 'failed_login_spike',
        ipAddress: clientIp,
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: '/api/sendchamp/verify-otp' },
      });
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    // Enforce Layer 1 Legal Consent Gate on phone signup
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
          { error: 'You must accept all Layer 1 legal, age, and community agreements before creating an account.' },
          { status: 400 }
        );
      }
      validatedConsent = {
        consentVersion: typeof legalConsent.consentVersion === 'string' ? legalConsent.consentVersion : CONSENT_VERSION,
        agreedAt: typeof legalConsent.agreedAt === 'string' ? legalConsent.agreedAt : new Date().toISOString(),
        termsAndPrivacyAccepted: true,
        ageVerified: true,
        realNameAndGuidelinesAccepted: true,
      };
    }

    // Enforce server-side Real-Name Validation when signing up or when a name is provided
    let validatedFormattedName: string | null = null;
    if (isSignup || (typeof name === 'string' && name.trim().length > 0)) {
      const nameCheck = validateRealFullName(typeof name === 'string' ? name : '');
      if (!nameCheck.valid) {
        return NextResponse.json({ error: nameCheck.error }, { status: 400 });
      }
      validatedFormattedName = nameCheck.formattedName;
    }

    const cleanPhone = phoneNumber.trim();
    const cleanCode = code.trim();

    const docId = cleanPhone.replace(/[^a-zA-Z0-9]/g, '_');
    
    // Check primary Sendchamp collection first
    let otpDocRef = db.collection('sendchamp_otp_verifications').doc(docId);
    let otpSnap = await otpDocRef.get();

    // Fallback to legacy collection if needed
    if (!otpSnap.exists) {
      otpDocRef = db.collection('twilio_otp_verifications').doc(docId);
      otpSnap = await otpDocRef.get();
    }

    if (!otpSnap.exists) {
      return NextResponse.json({ error: 'No verification code was requested for this phone number.' }, { status: 400 });
    }

    const otpData = otpSnap.data()!;

    if (otpData.expiresAt < Date.now()) {
      return NextResponse.json({ error: 'Verification code has expired. Please request a new code.' }, { status: 400 });
    }

    if (otpData.verified) {
      return NextResponse.json({ error: 'This verification code has already been used.' }, { status: 400 });
    }

    if (otpData.otpCode !== cleanCode) {
      await otpDocRef.update({ attempts: (otpData.attempts || 0) + 1 });
      return NextResponse.json({ error: 'Invalid verification code. Please check your SMS and try again.' }, { status: 400 });
    }

    // Mark as verified
    await otpDocRef.update({ verified: true });

    // Look up or create user in Firebase Auth by phone number
    let userRecord;
    try {
      userRecord = await admin.auth().getUserByPhoneNumber(cleanPhone);
      if (validatedFormattedName && userRecord.displayName !== validatedFormattedName) {
        userRecord = await admin.auth().updateUser(userRecord.uid, {
          displayName: validatedFormattedName,
        });
      }
    } catch (e: any) {
      // User doesn't exist yet, create user with phone number
      const initialDisplayName = validatedFormattedName || `User_${cleanPhone.slice(-4)}`;
      userRecord = await admin.auth().createUser({
        phoneNumber: cleanPhone,
        displayName: initialDisplayName,
      });
    }

    // Ensure user document exists in Firestore
    const userDocRef = db.collection('users').doc(userRecord.uid);
    const userSnap = await userDocRef.get();

    if (!userSnap.exists) {
      const finalName = validatedFormattedName || userRecord.displayName || `User_${cleanPhone.slice(-4)}`;
      const baseHandle = validatedFormattedName
        ? (validatedFormattedName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user') + '_' + userRecord.uid.slice(-4)
        : `user_${cleanPhone.slice(-4)}`;

      const cleanDob = typeof dob === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dob.trim()) ? dob.trim() : null;
      const computedAge = cleanDob ? calculateAgeFromDob(cleanDob) : null;
      if (isSignup && computedAge !== null && computedAge < 18) {
        return NextResponse.json(
          { error: 'Lonkind is an 18+ platform. You must be at least 18 years old to register.' },
          { status: 400 }
        );
      }

      const [birthYearStr, birthMonthStr, birthDayStr] = cleanDob ? cleanDob.split('-') : [];

      await userDocRef.set({
        uid: userRecord.uid,
        name: finalName,
        fullName: finalName,
        handle: baseHandle,
        phone: cleanPhone,
        phoneNumber: cleanPhone,
        phoneVerified: true,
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
        ...(validatedConsent ? { legalConsent: validatedConsent, onboardingLayerCompleted: 1 } : {}),
        createdAt: new Date().toISOString(),
      });
    } else if (!userSnap.data()?.phoneVerified) {
      await userDocRef
        .set(
          {
            phone: cleanPhone,
            phoneNumber: cleanPhone,
            phoneVerified: true,
            phoneVerifiedAt: new Date().toISOString(),
          },
          { merge: true }
        )
        .catch(() => {});
    }

    // Create Firebase custom auth token
    const customToken = await admin.auth().createCustomToken(userRecord.uid);

    return NextResponse.json({
      success: true,
      message: 'Phone number verified successfully!',
      customToken,
      uid: userRecord.uid,
      formattedName: validatedFormattedName || userRecord.displayName || undefined,
    });
  } catch (error: any) {
    console.error('Sendchamp Verify OTP Error:', error);
    return NextResponse.json({ error: error?.message || 'Verification failed.' }, { status: 500 });
  }
}
