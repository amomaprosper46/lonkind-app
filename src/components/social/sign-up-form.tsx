'use client';

import React, { useEffect, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import {
  Loader2,
  CheckCircle2,
  Calendar,
  ShieldCheck,
  Eye,
  EyeOff,
} from 'lucide-react';
import { auth, db } from '@/lib/firebase';
import {
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PhoneOtpVerificationScreen } from './phone-otp-verification-screen';
import { OtpVerificationPanel } from './otp-verification-panel';
import {
  OtpClientError,
  requestEmailOtp,
  verifyEmailOtp,
} from '@/lib/email-otp-client';
import {
  CONSENT_VERSION,
  DEFAULT_USER_SETTINGS,
  type LegalConsentRecord,
} from '@/lib/settings-schema';
import {
  MAX_FULL_NAME_LEN,
  realFullNameSchema,
  validateRealFullName,
} from '@/lib/real-name-validation';
import { strictGmailSchema, validateStrictGmail } from '@/lib/gmail-validation';
import { calculateAgeFromDob } from '@/lib/age-and-ad-safety';
import {
  lonkindPasswordSchema,
  validateLonkindPassword,
} from '@/lib/password-policy';

const MONTHS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));
const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 100 }, (_, i) => String(CURRENT_YEAR - i));

// Per-UID deduplication prevents double-sends across React StrictMode or screen transitions
const inFlightEmailOtpByUid = new Map<
  string,
  Promise<{ alreadyVerified?: boolean; skippedRecent?: boolean; requestId?: string; cooldownSeconds?: number }>
>();
const recentEmailOtpSentAtByUid = new Map<string, number>();
const latestRequestIdByUid = new Map<string, string>();

export function getRemainingEmailOtpCooldown(uid?: string | null): number {
  if (!uid) return 0;
  const sentAt = recentEmailOtpSentAtByUid.get(uid) || 0;
  if (!sentAt) return 0;
  const elapsedSec = Math.floor((Date.now() - sentAt) / 1000);
  return Math.max(0, 60 - elapsedSec);
}

/**
 * Sends a 6-digit numerical email verification OTP via Lonkind's unified Resend OTP backend.
 * Used during registration and Go Live email verification (`pre-live-studio.tsx`).
 */
export async function sendReliableVerificationEmail(
  user: FirebaseUser,
  options?: { isAuto?: boolean }
): Promise<{
  alreadyVerified?: boolean;
  skippedRecent?: boolean;
  requestId?: string;
  cooldownSeconds?: number;
}> {
  const uid = user.uid;
  const existingPromise = inFlightEmailOtpByUid.get(uid);
  if (existingPromise) return existingPromise;

  if (options?.isAuto && getRemainingEmailOtpCooldown(uid) > 5) {
    return {
      skippedRecent: true,
      requestId: latestRequestIdByUid.get(uid),
      cooldownSeconds: getRemainingEmailOtpCooldown(uid),
    };
  }

  const runSend = (async () => {
    const res = await requestEmailOtp({
      purpose: 'registration_verification',
      user,
    });
    if (!res.alreadyVerified) {
      recentEmailOtpSentAtByUid.set(uid, Date.now());
    }
    if (res.requestId) {
      latestRequestIdByUid.set(uid, res.requestId);
    }
    return {
      alreadyVerified: Boolean(res.alreadyVerified),
      requestId: res.requestId,
      cooldownSeconds: res.cooldownSeconds || 60,
    };
  })();

  inFlightEmailOtpByUid.set(uid, runSend);
  try {
    return await runSend;
  } finally {
    inFlightEmailOtpByUid.delete(uid);
  }
}

/**
 * Verifies a 6-digit numerical email verification OTP via backend Admin SDK and refreshes local auth state.
 */
export async function verifyEmailOtpCode(
  user: FirebaseUser,
  code: string,
  requestId?: string
): Promise<void> {
  const effectiveRequestId = requestId || latestRequestIdByUid.get(user.uid);
  await verifyEmailOtp({
    purpose: 'registration_verification',
    user,
    code,
    requestId: effectiveRequestId,
  });
  latestRequestIdByUid.delete(user.uid);
}

/**
 * Mandatory 6-Digit Email OTP Verification Screen.
 * Blocks full account access until server-side 6-digit OTP verification succeeds.
 */
export function EmailVerificationPendingScreen({
  email,
  onVerified,
  onSignOutAndBack,
  initialCodeSent = false,
  initialRequestId,
}: {
  email?: string | null;
  onVerified: () => void;
  onSignOutAndBack?: () => void;
  initialCodeSent?: boolean;
  initialRequestId?: string;
}) {
  const [code, setCode] = useState('');
  const [requestId, setRequestId] = useState<string | undefined>(
    initialRequestId || latestRequestIdByUid.get(auth.currentUser?.uid || '')
  );
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [initialCooldown, setInitialCooldown] = useState(() => {
    const existing = getRemainingEmailOtpCooldown(auth.currentUser?.uid);
    return initialCodeSent ? Math.max(60, existing) : existing;
  });
  const autoSentRef = useRef(false);

  // If a returning unverified user lands on this screen without a freshly sent code,
  // automatically send one 6-digit OTP on mount (deduplicated & cooldown-aware).
  useEffect(() => {
    if (initialCodeSent || autoSentRef.current) return;
    const current = auth.currentUser;
    if (!current || current.emailVerified) return;

    autoSentRef.current = true;
    setIsResending(true);
    sendReliableVerificationEmail(current, { isAuto: true })
      .then((res) => {
        if (res.alreadyVerified) {
          onVerified();
          return;
        }
        if (res.requestId) setRequestId(res.requestId);
        setInitialCooldown(res.cooldownSeconds || 60);
      })
      .catch((err) => {
        console.error('[EmailVerificationPendingScreen] Auto-send OTP failed:', err);
        if (err instanceof OtpClientError && err.retryAfterSeconds) {
          setInitialCooldown(err.retryAfterSeconds);
        } else {
          setErrorMessage(
            safeErrorMessage(
              err,
              'Could not send your 6-digit code automatically. Tap "Resend 6-Digit Code" below.'
            )
          );
        }
      })
      .finally(() => {
        setIsResending(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCodeSent]);

  const handleVerify = async (submittedCode: string) => {
    const current = auth.currentUser;
    if (!current) {
      setErrorMessage('Your session has expired. Please sign in again to verify your email.');
      return;
    }

    setErrorMessage(null);
    setIsVerifying(true);
    try {
      await verifyEmailOtpCode(current, submittedCode, requestId);
      toast({
        title: 'Gmail Verified!',
        description: 'Your email address has been verified securely.',
      });
      onVerified();
    } catch (err: any) {
      console.error('[EmailVerificationPendingScreen] OTP verify failed:', err);
      setErrorMessage(
        safeErrorMessage(
          err,
          'Invalid or expired 6-digit verification code. Please check your inbox or request a new code.'
        )
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleResend = async (): Promise<number | void> => {
    const current = auth.currentUser;
    if (!current) {
      setErrorMessage('Your session has expired. Please sign in again.');
      return 0;
    }

    setErrorMessage(null);
    setIsResending(true);
    try {
      const res = await sendReliableVerificationEmail(current);
      if (res.alreadyVerified) {
        onVerified();
        return 0;
      }
      if (res.requestId) setRequestId(res.requestId);
      setCode('');
      toast({
        title: '6-Digit Code Sent',
        description: 'We sent a fresh 6-digit verification code to your Gmail via Lonkind.',
      });
      return res.cooldownSeconds || 60;
    } catch (err: any) {
      console.error('[EmailVerificationPendingScreen] Resend OTP failed:', err);
      setErrorMessage(
        safeErrorMessage(
          err,
          'Could not resend your verification code right now. Please try again shortly.'
        )
      );
      if (err instanceof OtpClientError && err.retryAfterSeconds) {
        return err.retryAfterSeconds;
      }
      return 0;
    } finally {
      setIsResending(false);
    }
  };

  const handleSignOutAndBack = async () => {
    await signOut(auth).catch(() => {});
    onSignOutAndBack?.();
  };

  return (
    <OtpVerificationPanel
      title="Verify Your Gmail Address"
      description="Enter the 6-digit verification code we sent to your Gmail via Lonkind to confirm your account."
      email={email || auth.currentUser?.email}
      code={code}
      onCodeChange={(val) => {
        setCode(val);
        if (errorMessage) setErrorMessage(null);
      }}
      onVerify={handleVerify}
      onResend={handleResend}
      isVerifying={isVerifying}
      isResending={isResending}
      errorMessage={errorMessage}
      initialCooldownSeconds={initialCooldown}
      expiresLabel="Code expires in 10 minutes • Check Inbox or Spam"
      verifyButtonLabel="Verify Gmail & Continue"
      backLabel={onSignOutAndBack ? 'Use a different Gmail address' : undefined}
      onBack={onSignOutAndBack ? handleSignOutAndBack : undefined}
    />
  );
}

const signUpSchema = z.object({
  name: realFullNameSchema,
  email: strictGmailSchema,
  password: lonkindPasswordSchema,
  agreeTermsAndGuidelines: z.boolean().refine((v) => v === true, {
    message:
      'Please confirm you are 18+ and agree to Lonkind Terms, Privacy Policy & Community Guidelines.',
  }),
});

type SignUpFormProps = {
  onSignUp: () => void;
  onShowSignIn?: () => void;
  onSignupStart?: () => void;
  onSignupAbort?: () => void;
  onSignupComplete?: (result: { email: string; codeSent: boolean; requestId?: string }) => void;
  signInHref?: string;
};

export function SignUpForm({
  onSignUp,
  onShowSignIn,
  onSignupStart,
  onSignupAbort,
  onSignupComplete,
  signInHref = '/',
}: SignUpFormProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [postSignupStep, setPostSignupStep] = useState<
    | { stage: 'email_otp'; email: string; codeSent: boolean; requestId?: string }
    | { stage: 'phone_otp'; email: string }
    | null
  >(null);

  // Date of Birth (18+ required)
  const [birthMonth, setBirthMonth] = useState('01');
  const [birthDay, setBirthDay] = useState('01');
  const [birthYear, setBirthYear] = useState('2000');

  const dobString = `${birthYear}-${birthMonth}-${birthDay}`;
  const calculatedAge = calculateAgeFromDob(dobString) ?? 0;
  const isUnderage = calculatedAge < 18;

  const form = useForm<z.infer<typeof signUpSchema>>({
    resolver: zodResolver(signUpSchema),
    mode: 'onTouched',
    defaultValues: {
      name: '',
      email: '',
      password: '',
      agreeTermsAndGuidelines: false,
    },
  });

  const handleFormInvalid = (errors: Record<string, any>) => {
    const firstKey = Object.keys(errors)[0];
    const firstMsg =
      (firstKey && typeof errors[firstKey]?.message === 'string' && errors[firstKey].message) ||
      'Please review the highlighted fields before continuing.';
    toast({
      variant: 'destructive',
      title: 'Check Your Details',
      description: firstMsg,
    });
  };

  const handleCreateAccount = async (data: z.infer<typeof signUpSchema>) => {
    if (isUnderage) {
      toast({
        variant: 'destructive',
        title: '18+ Age Requirement',
        description:
          'Lonkind is an 18+ platform. Please enter a Date of Birth showing you are 18 or older.',
      });
      return;
    }

    const localName = validateRealFullName(data.name);
    if (!localName.valid || !localName.formattedName) {
      form.setError('name', {
        type: 'manual',
        message: localName.error || 'Please enter your real First and Last Name.',
      });
      toast({
        variant: 'destructive',
        title: 'Real Full Name Required',
        description: localName.error || 'Please enter your real First and Last Name.',
      });
      return;
    }

    const localEmail = validateStrictGmail(data.email);
    if (!localEmail.valid) {
      form.setError('email', {
        type: 'manual',
        message: localEmail.error || 'Please enter a valid @gmail.com address.',
      });
      toast({
        variant: 'destructive',
        title: 'Valid @gmail.com Required',
        description: localEmail.error || 'Please enter a valid @gmail.com address.',
      });
      return;
    }

    const formattedName = localName.formattedName;
    const normalizedEmail = localEmail.normalizedEmail;
    const canonicalEmail = localEmail.canonicalEmail || normalizedEmail;

    setIsLoading(true);
    onSignupStart?.();

    // Pre-check canonical Gmail uniqueness (non-blocking if network hiccups)
    try {
      const validateRes = await fetch('/api/auth/validate-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const validateData = await validateRes.json().catch(() => null);
      if (validateRes.status === 409 || (validateRes.status === 400 && validateData?.error)) {
        const msg =
          validateData?.error ||
          'An account with this Gmail address already exists. Please sign in instead.';
        form.setError('email', { type: 'manual', message: msg });
        toast({ variant: 'destructive', title: 'Gmail Unavailable', description: msg });
        onSignupAbort?.();
        setIsLoading(false);
        return;
      }
    } catch (validateErr) {
      console.error('[SignUp:PreCheck] Email validation check warning:', validateErr);
    }

    // STEP 1: Create Auth Account (isolated try/catch)
    let createdUser: FirebaseUser;
    try {
      const userCredential = await createUserWithEmailAndPassword(
        auth,
        normalizedEmail,
        data.password
      );
      createdUser = userCredential.user;
      await updateProfile(createdUser, { displayName: formattedName }).catch((pErr) => {
        console.error('[SignUp:UpdateProfile] Display name update warning:', pErr);
      });
    } catch (authErr: any) {
      console.error('[SignUp:Auth] Account creation failed:', authErr);
      const errCode = String(authErr?.code || '').toLowerCase();
      const friendlyMsg = safeErrorMessage(
        authErr,
        'We could not create your account right now. Please check your details and try again.'
      );
      if (
        errCode === 'auth/password-does-not-meet-requirements' ||
        errCode === 'auth/weak-password'
      ) {
        form.setError('password', { type: 'manual', message: friendlyMsg });
      } else if (errCode === 'auth/email-already-in-use' || errCode === 'auth/invalid-email') {
        form.setError('email', { type: 'manual', message: friendlyMsg });
      }
      toast({
        variant: 'destructive',
        title: 'Could Not Create Account',
        description: friendlyMsg,
      });
      onSignupAbort?.();
      setIsLoading(false);
      return;
    }

    // STEP 2: Save initial profile to `users/{uid}` matching `firestore.rules` (isolated try/catch)
    const legalConsent: LegalConsentRecord = {
      consentVersion: CONSENT_VERSION,
      agreedAt: new Date().toISOString(),
      termsAndPrivacyAccepted: true,
      ageVerified: true,
      realNameAndGuidelinesAccepted: true,
    };
    const baseHandle =
      (formattedName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user') +
      '_' +
      createdUser.uid.slice(-4);

    const initialUserPayload = {
      uid: createdUser.uid,
      name: formattedName,
      fullName: formattedName,
      handle: baseHandle,
      email: normalizedEmail,
      canonicalEmail,
      emailVerified: false,
      phoneVerified: false,
      phoneVerificationRequired: true,
      dob: dobString,
      dateOfBirth: dobString,
      age: calculatedAge,
      isAdult: true,
      birthMonth: parseInt(birthMonth, 10),
      birthDay: parseInt(birthDay, 10),
      birthYear: parseInt(birthYear, 10),
      role: 'user',
      coinBalance: 0,
      coins: 0,
      diamonds: 0,
      avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(createdUser.uid)}`,
      bio: 'Hey there! I am using Lonkind.',
      followersCount: 0,
      followingCount: 0,
      settings: DEFAULT_USER_SETTINGS,
      legalConsent,
      onboardingLayerCompleted: 1,
      createdAt: new Date().toISOString(),
    };

    try {
      await setDoc(doc(db, 'users', createdUser.uid), initialUserPayload);
    } catch (profileErr: any) {
      console.error('[SignUp:Profile] Initial Firestore profile write failed:', profileErr);
      try {
        await new Promise((r) => setTimeout(r, 400));
        await setDoc(doc(db, 'users', createdUser.uid), initialUserPayload);
      } catch (retryErr: any) {
        console.error('[SignUp:Profile] Profile write retry failed:', retryErr);
      }
    }

    // STEP 3: Send 6-digit verification OTP via Resend (isolated try/catch — never blocks account creation)
    let codeSent = false;
    let requestId: string | undefined;
    try {
      const otpRes = await sendReliableVerificationEmail(createdUser);
      codeSent = true;
      requestId = otpRes.requestId;
      toast({
        title: 'Account Created!',
        description:
          'We sent a 6-digit verification code to your Gmail via Lonkind. Enter it below to verify your account.',
      });
    } catch (emailErr: any) {
      console.error('[SignUp:ResendOtp] Verification code dispatch failed:', emailErr);
      toast({
        title: 'Account Created!',
        description:
          'Your account is ready! Tap "Resend 6-Digit Code" on the next screen to receive your Gmail code.',
      });
    }

    setIsLoading(false);

    // STEP 4: Require server-side 6-digit Gmail OTP verification BEFORE full account access
    if (onSignupComplete) {
      onSignupComplete({ email: normalizedEmail, codeSent, requestId });
    } else {
      setPostSignupStep({
        stage: 'email_otp',
        email: normalizedEmail,
        codeSent,
        requestId,
      });
    }
  };

  if (postSignupStep?.stage === 'email_otp') {
    return (
      <EmailVerificationPendingScreen
        email={postSignupStep.email}
        initialCodeSent={postSignupStep.codeSent}
        initialRequestId={postSignupStep.requestId}
        onVerified={() =>
          setPostSignupStep({
            stage: 'phone_otp',
            email: postSignupStep.email,
          })
        }
        onSignOutAndBack={() => {
          setPostSignupStep(null);
          onShowSignIn?.();
        }}
      />
    );
  }

  if (postSignupStep?.stage === 'phone_otp') {
    return (
      <PhoneOtpVerificationScreen
        onVerified={() => onSignUp()}
        onSignOutAndBack={() => {
          setPostSignupStep(null);
          onShowSignIn?.();
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(handleCreateAccount, handleFormInvalid)}
          className="space-y-3.5"
        >
          {/* 1. Full Name */}
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => {
              const preview = field.value?.trim() ? validateRealFullName(field.value) : null;
              return (
                <FormItem className="space-y-1">
                  <FormLabel className="text-xs font-semibold">Full Name</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g., Jordan Taylor"
                      autoComplete="name"
                      maxLength={MAX_FULL_NAME_LEN}
                      className="h-10"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="text-xs" />
                  {preview?.valid && preview.formattedName !== field.value.trim() && (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                      <span>Will be saved as &ldquo;{preview.formattedName}&rdquo;</span>
                    </p>
                  )}
                </FormItem>
              );
            }}
          />

          {/* 2. Gmail Address */}
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem className="space-y-1">
                <FormLabel className="text-xs font-semibold">Email Address (@gmail.com)</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    placeholder="yourname@gmail.com"
                    autoComplete="email"
                    className="h-10"
                    {...field}
                  />
                </FormControl>
                <p className="text-[11px] text-muted-foreground">
                  Must be a primary Google @gmail.com address (no disposable emails or + aliases).
                </p>
                <FormMessage className="text-xs" />
              </FormItem>
            )}
          />

          {/* 3. Date of Birth (18+ Check) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-primary" />
                Date of Birth (18+ Required)
              </Label>
              <span
                className={`text-[11px] font-bold ${
                  isUnderage ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {isUnderage ? `${calculatedAge} yrs (Must be 18+)` : `${calculatedAge} yrs ✓`}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Select value={birthMonth} onValueChange={setBirthMonth}>
                <SelectTrigger className="h-10 text-xs" aria-label="Birth month">
                  <SelectValue placeholder="Month" />
                </SelectTrigger>
                <SelectContent>
                  {MONTHS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={birthDay} onValueChange={setBirthDay}>
                <SelectTrigger className="h-10 text-xs" aria-label="Birth day">
                  <SelectValue placeholder="Day" />
                </SelectTrigger>
                <SelectContent>
                  {DAYS.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={birthYear} onValueChange={setBirthYear}>
                <SelectTrigger className="h-10 text-xs" aria-label="Birth year">
                  <SelectValue placeholder="Year" />
                </SelectTrigger>
                <SelectContent>
                  {YEARS.map((y) => (
                    <SelectItem key={y} value={y}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* 4. Password with Show/Hide Eye Toggle & Live Requirement Checklist */}
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => {
              const pwCheck = validateLonkindPassword(field.value || '');
              const items = [
                { ok: pwCheck.minLength, label: '8+ chars' },
                { ok: pwCheck.hasUppercase, label: 'Uppercase (A-Z)' },
                { ok: pwCheck.hasLowercase, label: 'Lowercase (a-z)' },
                { ok: pwCheck.hasNumber, label: 'Number (0-9)' },
              ];
              return (
                <FormItem className="space-y-1.5">
                  <FormLabel className="text-xs font-semibold">Password</FormLabel>
                  <FormControl>
                    <div className="relative">
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        placeholder="8+ chars, uppercase, lowercase & number"
                        autoComplete="new-password"
                        className="h-10 pr-10"
                        {...field}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground transition-colors"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </FormControl>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                    {items.map((item) => (
                      <span
                        key={item.label}
                        className={`text-[11px] flex items-center gap-1 transition-colors ${
                          item.ok
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-muted-foreground'
                        }`}
                      >
                        <CheckCircle2
                          className={`h-3 w-3 shrink-0 ${item.ok ? 'opacity-100' : 'opacity-35'}`}
                        />
                        {item.label}
                      </span>
                    ))}
                  </div>
                  <FormMessage className="text-xs" />
                </FormItem>
              );
            }}
          />

          {/* 5. Single Combined Terms, Privacy, 18+ & Real-Name Guidelines Checkbox */}
          <FormField
            control={form.control}
            name="agreeTermsAndGuidelines"
            render={({ field }) => (
              <FormItem className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1">
                <div className="flex items-start gap-2.5">
                  <FormControl>
                    <Checkbox
                      id="signup-agree-all"
                      checked={field.value}
                      onCheckedChange={(v) => field.onChange(Boolean(v))}
                      className="mt-0.5"
                    />
                  </FormControl>
                  <label
                    htmlFor="signup-agree-all"
                    className="text-xs leading-snug text-foreground cursor-pointer select-none"
                  >
                    <span className="font-semibold flex items-center gap-1 mb-0.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                      Terms, Privacy, 18+ &amp; Community Guidelines
                    </span>
                    I confirm I am at least <strong>18 years old</strong>, registering with my real
                    full name, and agree to Lonkind&apos;s{' '}
                    <Link
                      href="/terms"
                      target="_blank"
                      className="underline text-primary hover:opacity-80"
                    >
                      Terms of Service
                    </Link>
                    ,{' '}
                    <Link
                      href="/privacy"
                      target="_blank"
                      className="underline text-primary hover:opacity-80"
                    >
                      Privacy Policy
                    </Link>
                    , and{' '}
                    <Link
                      href="/rules"
                      target="_blank"
                      className="underline text-primary hover:opacity-80"
                    >
                      Community Guidelines
                    </Link>
                    .
                  </label>
                </div>
                <FormMessage className="text-xs" />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            className="w-full h-11 rounded-xl font-bold text-sm shadow-md"
            disabled={isLoading || isUnderage}
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isLoading ? 'Creating Account...' : 'Create Account'}
          </Button>
        </form>
      </Form>

      <p className="text-center text-sm text-muted-foreground pt-1">
        Already have an account?{' '}
        {onShowSignIn ? (
          <button
            type="button"
            onClick={onShowSignIn}
            className="font-semibold text-primary hover:underline"
          >
            Sign In
          </button>
        ) : (
          <Link href={signInHref} className="font-semibold text-primary hover:underline">
            Sign In
          </Link>
        )}
      </p>
    </div>
  );
}
