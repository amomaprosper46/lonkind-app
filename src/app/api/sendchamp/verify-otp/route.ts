import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb as db } from '@/lib/firebase-admin';
import { normalizeToE164, verifyPhoneAuthOtp } from '@/services/otpFailoverRouter';
import {
  isPhoneVerificationLocked,
  PHONE_VERIFICATION_LOCKED_CODE,
  PHONE_VERIFICATION_LOCKED_MESSAGE,
} from '@/lib/phone-verification-lock';
import { validateRealFullName } from '@/lib/real-name-validation';
import { validateLegitEmail } from '@/lib/gmail-validation';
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
    const { phoneNumber, code, name, email, isSignup, legalConsent, dob, verifiedByFirebaseAuth } = body || {};
    const useFirebaseAuthToken = verifiedByFirebaseAuth === true;

    if (!phoneNumber || (!useFirebaseAuthToken && !code)) {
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

    let validatedSuggestedEmail: string | null = null;
    let validatedSuggestedCanonicalEmail: string | null = null;
    if (isSignup && typeof email === 'string' && email.trim().length > 0) {
      const emailCheck = validateLegitEmail(email.trim());
      if (!emailCheck.valid) {
        return NextResponse.json(
          { error: emailCheck.error || 'Please enter a valid email address or leave email blank.' },
          { status: 400 }
        );
      }
      validatedSuggestedEmail = emailCheck.normalizedEmail;
      validatedSuggestedCanonicalEmail = emailCheck.canonicalEmail || emailCheck.normalizedEmail;

      const [existingAuthByEmail, existingFirestoreByCanonical] = await Promise.all([
        adminAuth.getUserByEmail(validatedSuggestedEmail).catch(() => null),
        db
          .collection('users')
          .where('canonicalEmail', '==', validatedSuggestedCanonicalEmail)
          .limit(1)
          .get()
          .catch(() => null),
      ]);
      if (existingAuthByEmail || (existingFirestoreByCanonical && !existingFirestoreByCanonical.empty)) {
        return NextResponse.json(
          {
            error:
              'That suggested email is already linked to another Lonkind account. Leave email blank or use another email.',
            code: 'EMAIL_ALREADY_IN_USE',
          },
          { status: 409 }
        );
      }
    }

    let cleanPhone: string;
    let verifiedProvider = 'firebase';
    let userRecord;

    if (useFirebaseAuthToken) {
      const authHeader = req.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return NextResponse.json({ error: 'Authentication session required.' }, { status: 401 });
      }
      const normalized = normalizeToE164(String(phoneNumber));
      if (!normalized) {
        return NextResponse.json({ error: 'Please enter a valid mobile phone number.' }, { status: 400 });
      }
      let decoded;
      try {
        decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      } catch {
        return NextResponse.json({ error: 'Invalid or expired verification session.' }, { status: 401 });
      }
      if (!decoded.phone_number || decoded.phone_number !== normalized) {
        return NextResponse.json(
          { error: 'Verified phone number does not match this session.' },
          { status: 403 }
        );
      }
      cleanPhone = normalized;
      userRecord = await adminAuth.getUser(decoded.uid);
      if (isSignup && validatedFormattedName && userRecord.displayName !== validatedFormattedName) {
        userRecord = await adminAuth.updateUser(userRecord.uid, {
          displayName: validatedFormattedName,
        });
      }
    } else {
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

      cleanPhone = verifyResult.phoneE164;
      verifiedProvider = verifyResult.providerUsed;

      // Look up or create Firebase Auth user by E.164 phone number
      try {
        userRecord = await adminAuth.getUserByPhoneNumber(cleanPhone);
        if (validatedFormattedName && userRecord.displayName !== validatedFormattedName) {
          userRecord = await adminAuth.updateUser(userRecord.uid, {
            displayName: validatedFormattedName,
          });
        }
      } catch {
        if (!isSignup) {
          return NextResponse.json(
            {
              error: 'No Lonkind account is registered with this phone number yet. Please Sign Up first.',
              code: 'ACCOUNT_NOT_FOUND',
            },
            { status: 404 }
          );
        }
        const initialDisplayName = validatedFormattedName || `User_${cleanPhone.slice(-4)}`;
        userRecord = await adminAuth.createUser({
          phoneNumber: cleanPhone,
          displayName: initialDisplayName,
        });
      }
    }

    // Ensure Firestore user document & unique `phone_registry/{e164}` entry exist
    const userDocRef = db.collection('users').doc(userRecord.uid);
    const registryRef = db.collection('phone_registry').doc(cleanPhone);
    const [userSnap, registrySnap] = await Promise.all([userDocRef.get(), registryRef.get()]);

    if (registrySnap.exists && registrySnap.data()?.uid && registrySnap.data()?.uid !== userRecord.uid) {
      return NextResponse.json(
        { error: 'This phone number is already registered to another Lonkind account.' },
        { status: 409 }
      );
    }

    if (isSignup && userSnap.exists) {
      return NextResponse.json(
        { error: 'An account with this phone number already exists. Please Sign In instead.' },
        { status: 409 }
      );
    }

    if (!isSignup && !userSnap.exists) {
      const createdAtMs = Date.parse(userRecord.metadata?.creationTime || '');
      const isFreshOrphanShell =
        useFirebaseAuthToken &&
        !userRecord.email &&
        Number.isFinite(createdAtMs) &&
        Date.now() - createdAtMs < 5 * 60 * 1000;
      if (isFreshOrphanShell) {
        await adminAuth.deleteUser(userRecord.uid).catch(() => {});
      }
      return NextResponse.json(
        {
          error: 'No Lonkind account is registered with this phone number yet. Please Sign Up first.',
          code: 'ACCOUNT_NOT_FOUND',
        },
        { status: 404 }
      );
    }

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
        phoneVerificationProvider: verifiedProvider,
        phoneVerifiedAt: new Date().toISOString(),
        phoneVerificationRequired: false,
        signupMethod: 'phone',
        ...(validatedSuggestedEmail
          ? {
              email: validatedSuggestedEmail,
              canonicalEmail: validatedSuggestedCanonicalEmail,
              suggestedEmail: validatedSuggestedEmail,
              emailVerified: false,
            }
          : {}),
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
        avatarUrl: '',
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
            phoneVerificationProvider: verifiedProvider,
            phoneVerifiedAt: new Date().toISOString(),
          },
          { merge: true }
        )
        .catch(() => {});
    }

    if (isSignup && validatedSuggestedEmail && !userRecord.email) {
      await adminAuth
        .updateUser(userRecord.uid, { email: validatedSuggestedEmail })
        .catch(() => {});
    }

    if (!registrySnap.exists) {
      await registryRef
        .set({
          uid: userRecord.uid,
          phoneE164: cleanPhone,
          providerUsed: verifiedProvider,
          verifiedAt: FieldValue.serverTimestamp(),
        })
        .catch(() => {});
    }

    const customToken = useFirebaseAuthToken ? undefined : await adminAuth.createCustomToken(userRecord.uid);

    return NextResponse.json({
      success: true,
      message: 'Phone number verified successfully!',
      alreadySignedIn: useFirebaseAuthToken,
      ...(customToken ? { customToken } : {}),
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
