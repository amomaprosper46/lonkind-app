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
  Lock,
  Mail,
  Phone,
  ArrowLeft,
  ArrowRight,
  User,
  KeyRound,
} from 'lucide-react';
import { isPhoneVerificationLocked } from '@/lib/phone-verification-lock';
import {
  captureReferralFromUrl,
  claimPendingReferralIfVerified,
} from '@/lib/referral-client';
import { auth, db } from '@/lib/firebase';
import {
  createUserWithEmailAndPassword,
  signInWithCustomToken,
  updateProfile,
  signOut,
  type ConfirmationResult,
  type User as FirebaseUser,
} from 'firebase/auth';
import { clearFirebaseRecaptcha, sendFirebasePhoneCode } from '@/lib/firebase-phone-client';
import { doc, setDoc } from 'firebase/firestore';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { countries } from '@/lib/countries';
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
import { legitEmailSchema, validateLegitEmail } from '@/lib/gmail-validation';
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
      const refClaim = await claimPendingReferralIfVerified().catch(() => ({
        claimed: false as const,
      }));
      toast({
        title: 'Email Verified!',
        description: refClaim.claimed
          ? `Your email is verified & you unlocked +${refClaim.inviteeXpAwarded || 100} Welcome XP from @${refClaim.referrerHandle}'s invite!`
          : 'Your email address has been verified securely.',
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
        description: 'We sent a fresh 6-digit verification code to your email via Lonkind.',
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
      title="Verify Your Email Address"
      description="Enter the 6-digit verification code we sent to your email inbox via Lonkind to confirm your account."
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
      verifyButtonLabel="Verify Email & Continue"
      backLabel={onSignOutAndBack ? 'Use a different email address' : undefined}
      onBack={onSignOutAndBack ? handleSignOutAndBack : undefined}
    />
  );
}

const signUpSchema = z.object({
  name: realFullNameSchema,
  email: z.string().optional().default(''),
  password: z.string().optional().default(''),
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

const SIGNUP_DRAFT_KEY = 'lk-signup-draft';

interface SignupDraftData {
  name?: string;
  email?: string;
  birthMonth?: string;
  birthDay?: string;
  birthYear?: string;
  resumeStep?: 'name' | 'age' | 'contact' | 'password' | 'terms';
}

function readSignupDraft(): SignupDraftData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SIGNUP_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SignupDraftData) : null;
  } catch {
    return null;
  }
}

function saveSignupDraft(draft: SignupDraftData) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SIGNUP_DRAFT_KEY, JSON.stringify(draft));
  } catch {}
}

function clearSignupDraft() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SIGNUP_DRAFT_KEY);
  } catch {}
}

export function SignUpForm({
  onSignUp,
  onShowSignIn,
  onSignupStart,
  onSignupAbort,
  onSignupComplete,
  signInHref = '/',
}: SignUpFormProps) {
  const initialDraftRef = useRef<SignupDraftData | null>(null);
  if (initialDraftRef.current === null && typeof window !== 'undefined') {
    initialDraftRef.current = readSignupDraft() || {};
  }
  const initialDraft = initialDraftRef.current || {};

  const phoneLocked = isPhoneVerificationLocked();
  const [signupMethod, setSignupMethod] = useState<'email' | 'phone'>(
    phoneLocked ? 'email' : 'phone'
  );
  const [wizardStep, setWizardStep] = useState<'name' | 'age' | 'contact' | 'password' | 'terms'>(
    initialDraft.resumeStep === 'contact' ? 'contact' : 'name'
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isCheckingEmail, setIsCheckingEmail] = useState(false);
  const [existingAccountEmail, setExistingAccountEmail] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [invitedByHandle, setInvitedByHandle] = useState('');

  React.useEffect(() => {
    const refHandle = captureReferralFromUrl();
    if (refHandle) {
      setInvitedByHandle(refHandle);
    }
  }, []);

  // Seamless in-card Phone Sign-Up state (primary signup method + optional suggested email)
  const [countryCode, setCountryCode] = useState('+234');
  const [phoneInput, setPhoneInput] = useState('');
  const [suggestedEmailInput, setSuggestedEmailInput] = useState('');
  const [suggestedEmailError, setSuggestedEmailError] = useState<string | null>(null);
  const [deliveryChannel, setDeliveryChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const firebasePhoneConfirmRef = useRef<ConfirmationResult | null>(null);

  useEffect(() => {
    return () => {
      clearFirebaseRecaptcha('signup-phone-recaptcha');
    };
  }, []);

  const [postSignupStep, setPostSignupStep] = useState<
    | { stage: 'email_otp'; email: string; codeSent: boolean; requestId?: string }
    | { stage: 'phone_signup_otp'; phone: string; formattedName: string; suggestedEmail?: string }
    | null
  >(null);

  // Date of Birth (18+ required) — hydrates from saved draft when returning from OTP
  const [birthMonth, setBirthMonth] = useState(initialDraft.birthMonth || '01');
  const [birthDay, setBirthDay] = useState(initialDraft.birthDay || '01');
  const [birthYear, setBirthYear] = useState(initialDraft.birthYear || '2000');

  const dobString = `${birthYear}-${birthMonth}-${birthDay}`;
  const calculatedAge = calculateAgeFromDob(dobString) ?? 0;
  const isUnderage = calculatedAge < 18;

  const form = useForm<z.infer<typeof signUpSchema>>({
    resolver: zodResolver(signUpSchema),
    mode: 'onTouched',
    defaultValues: {
      name: initialDraft.name || '',
      email: initialDraft.email || '',
      password: '',
      agreeTermsAndGuidelines: false,
    },
  });

  const wizardStepsOrder: Array<'name' | 'age' | 'contact' | 'password' | 'terms'> =
    signupMethod === 'phone'
      ? ['name', 'age', 'contact', 'terms']
      : ['name', 'age', 'contact', 'password', 'terms'];
  const currentStepIndex = Math.max(0, wizardStepsOrder.indexOf(wizardStep));
  const totalWizardSteps = wizardStepsOrder.length;

  const handleWizardBack = () => {
    if (currentStepIndex <= 0) return;
    setWizardStep(wizardStepsOrder[currentStepIndex - 1]);
  };

  const handleNextStep = async () => {
    if (wizardStep === 'name') {
      const rawName = form.getValues('name') || '';
      const check = validateRealFullName(rawName);
      if (!check.valid) {
        form.setError('name', {
          type: 'manual',
          message: check.error || 'Please enter your real First and Last Name.',
        });
        return;
      }
      form.clearErrors('name');
      setWizardStep('age');
      return;
    }

    if (wizardStep === 'age') {
      if (isUnderage) {
        toast({
          variant: 'destructive',
          title: '18+ Age Requirement',
          description: 'Lonkind is an 18+ platform. Please select a Date of Birth showing you are 18 or older.',
        });
        return;
      }
      setWizardStep('contact');
      return;
    }

    if (wizardStep === 'contact') {
      if (signupMethod === 'phone') {
        const cleanDigits = phoneInput.replace(/[^\d]/g, '').replace(/^0+/, '');
        if (cleanDigits.length < 7 || cleanDigits.length > 14) {
          setPhoneError('Please enter a valid mobile phone number.');
          return;
        }
        setPhoneError(null);

        const trimmedSuggestedEmail = suggestedEmailInput.trim();
        if (trimmedSuggestedEmail) {
          const emailCheck = validateLegitEmail(trimmedSuggestedEmail);
          if (!emailCheck.valid) {
            setExistingAccountEmail(null);
            setSuggestedEmailError(
              emailCheck.error || 'Please enter a valid email address or leave this field blank.'
            );
            return;
          }
          setIsCheckingEmail(true);
          setExistingAccountEmail(null);
          setSuggestedEmailError(null);
          try {
            const res = await fetch('/api/auth/validate-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: trimmedSuggestedEmail }),
            });
            const checkData = await res.json().catch(() => null);
            if (res.status === 409 || checkData?.code === 'EMAIL_ALREADY_IN_USE') {
              setExistingAccountEmail(trimmedSuggestedEmail);
              setSuggestedEmailError(
                'This email is already used by another account. Leave it blank or enter a different email.'
              );
              return;
            }
            if (!res.ok || (checkData && checkData.valid === false)) {
              setSuggestedEmailError(
                checkData?.error || 'Please enter a valid email address or leave this field blank.'
              );
              return;
            }
          } catch {
            // Final OTP verification also enforces server checks if offline/flaky
          } finally {
            setIsCheckingEmail(false);
          }
        } else {
          setSuggestedEmailError(null);
          setExistingAccountEmail(null);
        }

        setWizardStep('terms');
        return;
      }

      const rawEmail = (form.getValues('email') || '').trim();
      const emailCheck = validateLegitEmail(rawEmail);
      if (!emailCheck.valid) {
        setExistingAccountEmail(null);
        form.setError('email', {
          type: 'manual',
          message: emailCheck.error || 'Please enter a valid primary email address.',
        });
        return;
      }

      // Immediately verify on server whether this email already belongs to an existing account
      setIsCheckingEmail(true);
      setExistingAccountEmail(null);
      try {
        const res = await fetch('/api/auth/validate-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: rawEmail }),
        });
        const checkData = await res.json().catch(() => null);
        if (res.status === 409 || checkData?.code === 'EMAIL_ALREADY_IN_USE') {
          setExistingAccountEmail(rawEmail);
          form.setError('email', {
            type: 'manual',
            message: 'This email is already used to open a different account. Please log in instead.',
          });
          return;
        }
        if (!res.ok || (checkData && checkData.valid === false)) {
          form.setError('email', {
            type: 'manual',
            message: checkData?.error || 'Please enter a valid primary email address.',
          });
          return;
        }
      } catch {
        // If network hiccups, final submission still enforces server validation
      } finally {
        setIsCheckingEmail(false);
      }

      form.clearErrors('email');
      setExistingAccountEmail(null);
      setWizardStep('password');
      return;
    }

    if (wizardStep === 'password') {
      const rawPw = form.getValues('password') || '';
      const pwCheck = validateLonkindPassword(rawPw);
      if (!pwCheck.valid) {
        form.setError('password', {
          type: 'manual',
          message: pwCheck.error || 'Password must be 8+ characters with uppercase, lowercase, and a number.',
        });
        return;
      }
      form.clearErrors('password');
      setWizardStep('terms');
    }
  };

  const handleFormInvalid = (errors: Record<string, any>) => {
    if (errors.name) setWizardStep('name');
    else if (errors.email) setWizardStep('contact');
    else if (errors.password && signupMethod === 'email') setWizardStep('password');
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

    const formattedName = localName.formattedName;

    // PHONE SIGN-UP PATH (inline in the exact same card — zero page switch!)
    if (signupMethod === 'phone') {
      setPhoneError(null);
      let rawDigits = phoneInput.replace(/\D/g, '');
      if (rawDigits.startsWith('0')) rawDigits = rawDigits.slice(1);
      const fullPhone = `${countryCode}${rawDigits}`;
      if (!/^\+[1-9]\d{6,14}$/.test(fullPhone)) {
        const msg = 'Please enter a valid mobile phone number.';
        setPhoneError(msg);
        toast({ variant: 'destructive', title: 'Valid Phone Required', description: msg });
        return;
      }

      setIsLoading(true);
      onSignupStart?.();
      try {
        if (deliveryChannel === 'sms') {
          const confirmation = await sendFirebasePhoneCode({
            containerId: 'signup-phone-recaptcha',
            phoneE164: fullPhone,
          });
          firebasePhoneConfirmRef.current = confirmation;
          setPhoneOtpCode('');
          setPostSignupStep({
            stage: 'phone_signup_otp',
            phone: fullPhone,
            formattedName,
            suggestedEmail: suggestedEmailInput.trim() || undefined,
          });
          toast({
            title: '6-Digit Code Sent!',
            description: `We sent a 6-digit SMS verification code to ${fullPhone}.`,
          });
          return;
        }

        firebasePhoneConfirmRef.current = null;
        const res = await fetch('/api/sendchamp/send-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phoneNumber: fullPhone,
            channel: deliveryChannel,
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        const resData = contentType.includes('application/json') ? await res.json().catch(() => ({})) : {};
        if (!res.ok || resData?.error) {
          throw new Error(resData?.error || 'Could not send your 6-digit SMS verification code.');
        }

        setPhoneOtpCode('');
        setPostSignupStep({
          stage: 'phone_signup_otp',
          phone: fullPhone,
          formattedName,
          suggestedEmail: suggestedEmailInput.trim() || undefined,
        });
        toast({
          title: '6-Digit Code Sent!',
          description: resData?.message || `We sent a 6-digit verification code to ${fullPhone}.`,
        });
      } catch (err: any) {
        firebasePhoneConfirmRef.current = null;
        const msg = safeErrorMessage(
          err,
          'Could not send your 6-digit verification code. Please check your phone number and try again.'
        );
        setPhoneError(msg);
        toast({ variant: 'destructive', title: 'Could Not Send Code', description: msg });
        onSignupAbort?.();
      } finally {
        setIsLoading(false);
      }
      return;
    }

    // EMAIL SIGN-UP PATH
    const localEmail = validateLegitEmail(data.email || '');
    if (!localEmail.valid) {
      form.setError('email', {
        type: 'manual',
        message: localEmail.error || 'Please enter a valid email address.',
      });
      toast({
        variant: 'destructive',
        title: 'Valid Email Required',
        description: localEmail.error || 'Please enter a valid email address.',
      });
      return;
    }

    const pwCheck = validateLonkindPassword(data.password || '');
    if (!pwCheck.valid) {
      form.setError('password', {
        type: 'manual',
        message: pwCheck.error || 'Password must be at least 8 characters with uppercase, lowercase, and a number.',
      });
      toast({
        variant: 'destructive',
        title: 'Check Your Password',
        description: pwCheck.error || 'Please meet all password requirements.',
      });
      return;
    }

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
        data.password || ''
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
        setWizardStep('password');
      } else if (errCode === 'auth/email-already-in-use' || errCode === 'auth/invalid-email') {
        const msg =
          errCode === 'auth/email-already-in-use'
            ? 'This email is already used to open a different account. Please log in instead.'
            : friendlyMsg;
        if (errCode === 'auth/email-already-in-use') {
          setExistingAccountEmail(normalizedEmail);
        }
        form.setError('email', { type: 'manual', message: msg });
        setWizardStep('contact');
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
      phoneVerificationRequired: false,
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
      avatarUrl: '',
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
          'We sent a 6-digit verification code to your email via Lonkind. Enter it below to verify your account.',
      });
    } catch (emailErr: any) {
      console.error('[SignUp:ResendOtp] Verification code dispatch failed:', emailErr);
      toast({
        title: 'Account Created!',
        description:
          'Your account is ready! Tap "Resend 6-Digit Code" on the next screen to receive your verification code.',
      });
    }

    setIsLoading(false);

    // Save non-sensitive draft so tapping "Use a different Gmail address" returns straight to Step 3 (Email)
    saveSignupDraft({
      name: formattedName,
      email: normalizedEmail,
      birthMonth,
      birthDay,
      birthYear,
      resumeStep: 'contact',
    });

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

  const handleVerifyPhoneSignupOtp = async (submittedCode: string) => {
    if (postSignupStep?.stage !== 'phone_signup_otp') return;
    setPhoneError(null);
    setIsLoading(true);
    try {
      const legalConsent: LegalConsentRecord = {
        consentVersion: CONSENT_VERSION,
        agreedAt: new Date().toISOString(),
        termsAndPrivacyAccepted: true,
        ageVerified: true,
        realNameAndGuidelinesAccepted: true,
      };
      const activeConfirm = firebasePhoneConfirmRef.current;
      let idToken: string | null = null;
      if (activeConfirm) {
        await activeConfirm.confirm(submittedCode);
        idToken = (await auth.currentUser?.getIdToken(true)) || null;
      }

      const res = await fetch('/api/sendchamp/verify-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          phoneNumber: postSignupStep.phone,
          code: submittedCode,
          name: postSignupStep.formattedName,
          dob: dobString,
          isSignup: true,
          legalConsent,
          ...(postSignupStep.suggestedEmail ? { email: postSignupStep.suggestedEmail } : {}),
          ...(activeConfirm ? { verifiedByFirebaseAuth: true } : {}),
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const resData = contentType.includes('application/json') ? await res.json().catch(() => ({})) : {};
      if (!res.ok || resData?.error || (!resData?.alreadySignedIn && !resData?.customToken)) {
        if (activeConfirm) {
          await signOut(auth).catch(() => {});
          firebasePhoneConfirmRef.current = null;
        }
        throw new Error(resData?.error || 'Invalid or expired 6-digit verification code.');
      }

      if (!resData?.alreadySignedIn && resData?.customToken) {
        await signInWithCustomToken(auth, resData.customToken);
      }
      firebasePhoneConfirmRef.current = null;
      clearSignupDraft();
      const referralClaim = await claimPendingReferralIfVerified().catch(() => null);
      onSignupAbort?.();
      setPostSignupStep(null);
      toast({
        title: 'Welcome to Lonkind!',
        description:
          referralClaim?.claimed && referralClaim.inviteeXpAwarded
            ? `Phone verified! Plus +${referralClaim.inviteeXpAwarded} Welcome XP added from your invite.`
            : 'Your phone number is verified and your account is ready.',
      });
      onSignUp();
    } catch (err: any) {
      setPhoneError(
        safeErrorMessage(err, 'Invalid or expired 6-digit verification code. Please try again.')
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendPhoneSignupOtp = async (): Promise<number | void> => {
    if (postSignupStep?.stage !== 'phone_signup_otp') return 0;
    setPhoneError(null);
    setIsLoading(true);
    try {
      if (deliveryChannel === 'sms') {
        const confirmation = await sendFirebasePhoneCode({
          containerId: 'signup-phone-recaptcha',
          phoneE164: postSignupStep.phone,
        });
        firebasePhoneConfirmRef.current = confirmation;
        setPhoneOtpCode('');
        toast({
          title: 'New 6-Digit Code Sent',
          description: `We sent a fresh SMS code to ${postSignupStep.phone}.`,
        });
        return 60;
      }

      const res = await fetch('/api/sendchamp/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: postSignupStep.phone,
          channel: deliveryChannel,
        }),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok || resData?.error) {
        throw new Error(resData?.error || 'Could not resend your verification code.');
      }
      setPhoneOtpCode('');
      toast({
        title: 'New 6-Digit Code Sent',
        description: `We sent a fresh code to ${postSignupStep.phone}.`,
      });
      return 60;
    } catch (err: any) {
      setPhoneError(safeErrorMessage(err, 'Please wait a moment before requesting another code.'));
      return 0;
    } finally {
      setIsLoading(false);
    }
  };

  if (postSignupStep?.stage === 'email_otp') {
    return (
      <EmailVerificationPendingScreen
        email={postSignupStep.email}
        initialCodeSent={postSignupStep.codeSent}
        initialRequestId={postSignupStep.requestId}
        onVerified={() => {
          clearSignupDraft();
          setPostSignupStep(null);
          onSignUp();
        }}
        onSignOutAndBack={() => {
          setPostSignupStep(null);
          setWizardStep('contact');
        }}
      />
    );
  }

  if (postSignupStep?.stage === 'phone_signup_otp') {
    return (
      <>
        <div id="signup-phone-recaptcha" />
        <OtpVerificationPanel
          title="Verify Your Phone Number"
          description={`Enter the 6-digit code we sent via ${deliveryChannel === 'whatsapp' ? 'WhatsApp' : 'SMS'} to finish creating your Lonkind account.`}
          email={postSignupStep.phone}
          code={phoneOtpCode}
          onCodeChange={(val) => {
            setPhoneOtpCode(val);
            if (phoneError) setPhoneError(null);
          }}
          onVerify={handleVerifyPhoneSignupOtp}
          onResend={handleResendPhoneSignupOtp}
          isVerifying={isLoading}
          isResending={isLoading}
          errorMessage={phoneError}
          initialCooldownSeconds={60}
          expiresLabel="Code expires in 5 minutes"
          verifyButtonLabel="Verify & Create Account"
          backLabel="Edit phone number or switch to Email"
          onBack={() => {
            firebasePhoneConfirmRef.current = null;
            onSignupAbort?.();
            setPostSignupStep(null);
            setPhoneOtpCode('');
            setPhoneError(null);
          }}
          icon={<Phone className="h-7 w-7" />}
        />
      </>
    );
  }

  const watchedName = form.watch('name');
  const watchedEmail = form.watch('email');
  const namePreview = watchedName?.trim() ? validateRealFullName(watchedName) : null;

  return (
    <div className="space-y-4">
      <div id="signup-phone-recaptcha" />
      {invitedByHandle && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-300 font-semibold flex items-center justify-between gap-2">
          <span>Invited by @{invitedByHandle}</span>
          <span className="text-[11px] font-bold">+100 Welcome XP</span>
        </div>
      )}
      {/* Step Progress Header */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          {currentStepIndex > 0 ? (
            <button
              type="button"
              onClick={handleWizardBack}
              className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
          ) : (
            <span className="text-xs font-semibold text-primary">Create Lonkind Account</span>
          )}
          <span className="text-[11px] font-bold text-muted-foreground">
            Step {currentStepIndex + 1} of {totalWizardSteps}
          </span>
        </div>
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${totalWizardSteps}, minmax(0, 1fr))` }}>
          {wizardStepsOrder.map((stepKey, idx) => (
            <div
              key={stepKey}
              className={`h-1.5 rounded-full transition-colors ${
                idx <= currentStepIndex ? 'bg-primary' : 'bg-muted'
              }`}
            />
          ))}
        </div>
      </div>

      <Form {...form}>
        <form
          onSubmit={(e) => {
            if (wizardStep !== 'terms') {
              e.preventDefault();
              handleNextStep();
              return;
            }
            form.handleSubmit(handleCreateAccount, handleFormInvalid)(e);
          }}
          className="space-y-4"
        >
          {/* STEP 1: FULL NAME */}
          {wizardStep === 'name' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold tracking-tight flex items-center gap-2">
                  <User className="h-4 w-4 text-primary" />
                  What&apos;s your full name?
                </h2>
                <p className="text-xs text-muted-foreground">
                  Enter your real first and last name so friends and creators can recognize you.
                </p>
              </div>

              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel className="text-xs font-semibold">Full Name</FormLabel>
                    <FormControl>
                      <Input
                        autoFocus
                        placeholder="e.g., Jordan Taylor"
                        autoComplete="name"
                        maxLength={MAX_FULL_NAME_LEN}
                        className="h-11"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage className="text-xs" />
                    {namePreview?.valid && namePreview.formattedName !== field.value.trim() && (
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        <span>Will be saved as &ldquo;{namePreview.formattedName}&rdquo;</span>
                      </p>
                    )}
                  </FormItem>
                )}
              />

              <Button
                type="button"
                disabled={isCheckingEmail}
                onClick={handleNextStep}
                className="w-full h-11 rounded-xl font-bold text-sm gap-1.5 shadow-md active:scale-[0.98] transition-transform"
              >
                {isCheckingEmail ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking email...
                  </>
                ) : (
                  <>
                    Next
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          )}

          {/* STEP 2: AGE / DATE OF BIRTH */}
          {wizardStep === 'age' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold tracking-tight flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-primary" />
                  When&apos;s your birthday?
                </h2>
                <p className="text-xs text-muted-foreground">
                  Confirm your age to keep Lonkind safe. You must be at least 18 years old.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Date of Birth (18+ Required)</Label>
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
                    <SelectTrigger className="h-11 text-xs" aria-label="Birth month">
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
                    <SelectTrigger className="h-11 text-xs" aria-label="Birth day">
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
                    <SelectTrigger className="h-11 text-xs" aria-label="Birth year">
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

              <Button
                type="button"
                onClick={handleNextStep}
                disabled={isUnderage}
                className="w-full h-11 rounded-xl font-bold text-sm gap-1.5 shadow-md active:scale-[0.98] transition-transform"
              >
                Next
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          )}

          {/* STEP 3: EMAIL (WITH LOCKED "USE PHONE NUMBER" SWITCH OPTION BELOW) */}
          {wizardStep === 'contact' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold tracking-tight flex items-center gap-2">
                  {signupMethod === 'email' ? (
                    <Mail className="h-4 w-4 text-primary" />
                  ) : (
                    <Phone className="h-4 w-4 text-primary" />
                  )}
                  {signupMethod === 'email'
                    ? "What's your email address?"
                    : "What's your phone number?"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {signupMethod === 'email'
                    ? "We'll send a 6-digit verification code to confirm your email address."
                    : "We'll send a 6-digit code to confirm your mobile number."}
                </p>
              </div>

              {signupMethod === 'email' ? (
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem className="space-y-1.5">
                      <FormLabel className="text-xs font-semibold">Email Address</FormLabel>
                      <FormControl>
                        <Input
                          autoFocus
                          type="email"
                          placeholder="you@example.com"
                          autoComplete="email"
                          className="h-11"
                          {...field}
                          onChange={(e) => {
                            field.onChange(e);
                            if (existingAccountEmail) setExistingAccountEmail(null);
                          }}
                        />
                      </FormControl>
                      <p className="text-[11px] text-muted-foreground">
                        Use Gmail, Yahoo, Outlook, iCloud, or another active email (no disposable emails or + aliases).
                      </p>
                      <FormMessage className="text-xs" />

                      {existingAccountEmail && (
                        <div
                          role="alert"
                          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 mt-2"
                        >
                          <p className="text-xs font-bold text-foreground">
                            This email is already used to open a different account
                          </p>
                          <p className="text-[11px] text-muted-foreground leading-relaxed">
                            <strong className="text-foreground">{existingAccountEmail}</strong> is
                            already registered on Lonkind. Log in to your existing account or enter
                            a different Gmail address.
                          </p>
                          {onShowSignIn ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                clearSignupDraft();
                                onShowSignIn();
                              }}
                              className="w-full h-9 rounded-lg text-xs font-bold"
                            >
                              Log In to Existing Account
                            </Button>
                          ) : (
                            <Link
                              href={signInHref}
                              onClick={() => clearSignupDraft()}
                              className="block"
                            >
                              <Button
                                type="button"
                                size="sm"
                                className="w-full h-9 rounded-lg text-xs font-bold"
                              >
                                Log In to Existing Account
                              </Button>
                            </Link>
                          )}
                        </div>
                      )}
                    </FormItem>
                  )}
                />
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="signup-phone-input" className="text-xs font-semibold">
                    Phone Number
                  </Label>
                  <div className="flex gap-2">
                    <Select value={countryCode} onValueChange={setCountryCode}>
                      <SelectTrigger className="w-[108px] h-11 text-xs shrink-0" aria-label="Country code">
                        <SelectValue placeholder="Code" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64">
                        {countries.map((country) => (
                          <SelectItem key={`${country.code}-${country.dial_code}`} value={country.dial_code}>
                            {country.code} ({country.dial_code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      id="signup-phone-input"
                      autoFocus
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      placeholder="801 234 5678"
                      value={phoneInput}
                      onChange={(e) => {
                        setPhoneInput(e.target.value);
                        if (phoneError) setPhoneError(null);
                      }}
                      className="h-11 flex-1"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-muted-foreground">Send 6-digit code via:</span>
                    <div className="inline-flex rounded-lg border border-border/60 bg-muted/40 p-0.5">
                      <button
                        type="button"
                        onClick={() => setDeliveryChannel('sms')}
                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                          deliveryChannel === 'sms'
                            ? 'bg-background text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        SMS
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeliveryChannel('whatsapp')}
                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                          deliveryChannel === 'whatsapp'
                            ? 'bg-background text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        WhatsApp
                      </button>
                    </div>
                  </div>
                  {phoneError && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {phoneError}
                    </p>
                  )}

                  {/* Optional Suggested Email below Primary Phone Number */}
                  <div className="pt-2 space-y-1.5 border-t border-border/50">
                    <Label htmlFor="signup-suggested-email-input" className="text-xs font-semibold flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                      <span>Email address</span>
                      <span className="text-[11px] font-normal text-muted-foreground">(Optional)</span>
                    </Label>
                    <Input
                      id="signup-suggested-email-input"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com (optional)"
                      value={suggestedEmailInput}
                      onChange={(e) => {
                        setSuggestedEmailInput(e.target.value);
                        if (suggestedEmailError) setSuggestedEmailError(null);
                        if (existingAccountEmail) setExistingAccountEmail(null);
                      }}
                      className="h-11"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Suggest an email if you want your Welcome Email and account recovery sent there — or leave it blank.
                    </p>
                    {suggestedEmailError && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {suggestedEmailError}
                      </p>
                    )}
                    {existingAccountEmail && (
                      <div
                        role="alert"
                        className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 mt-1"
                      >
                        <p className="text-xs font-bold text-foreground">
                          This email is already linked to another account
                        </p>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          Clear the optional email field to continue with your phone number, or log in to{' '}
                          <strong className="text-foreground">{existingAccountEmail}</strong>.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <Button
                type="button"
                disabled={isCheckingEmail}
                onClick={handleNextStep}
                className="w-full h-11 rounded-xl font-bold text-sm gap-1.5 shadow-md active:scale-[0.98] transition-transform"
              >
                {isCheckingEmail ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking email...
                  </>
                ) : (
                  <>
                    Next
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>

              {/* Dedicated Switch Option Below Email: Use Phone Number (Locked for now) */}
              <div className="pt-1 space-y-1.5">
                {signupMethod === 'email' ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={phoneLocked}
                      onClick={() => {
                        if (phoneLocked) return;
                        setSignupMethod('phone');
                        form.clearErrors(['email', 'password']);
                        setPhoneError(null);
                      }}
                      className="w-full h-10 rounded-xl text-xs font-bold gap-2 border-border/70"
                    >
                      {phoneLocked ? (
                        <>
                          <Lock className="h-3.5 w-3.5 text-amber-500" />
                          <span>Use phone number instead</span>
                          <span className="ml-auto rounded-full bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[10px] font-bold text-amber-500">
                            Locked
                          </span>
                        </>
                      ) : (
                        <>
                          <Phone className="h-3.5 w-3.5" />
                          <span>Use phone number instead</span>
                        </>
                      )}
                    </Button>
                    {phoneLocked && (
                      <p className="text-[11px] text-center text-muted-foreground">
                        Phone sign-up is temporarily locked — please continue with Email.
                      </p>
                    )}
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSignupMethod('email');
                      setPhoneError(null);
                      setSuggestedEmailError(null);
                      setExistingAccountEmail(null);
                    }}
                    className="w-full h-10 rounded-xl text-xs font-bold gap-2"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>Use email address instead</span>
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: PASSWORD */}
          {wizardStep === 'password' && signupMethod === 'email' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold tracking-tight flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-primary" />
                  Create a password
                </h2>
                <p className="text-xs text-muted-foreground">
                  Choose a strong password to protect your Lonkind account and wallet.
                </p>
              </div>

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
                            autoFocus
                            type={showPassword ? 'text' : 'password'}
                            placeholder="8+ chars, uppercase, lowercase & number"
                            autoComplete="new-password"
                            className="h-11 pr-10"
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

              <Button
                type="button"
                disabled={isCheckingEmail}
                onClick={handleNextStep}
                className="w-full h-11 rounded-xl font-bold text-sm gap-1.5 shadow-md active:scale-[0.98] transition-transform"
              >
                {isCheckingEmail ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking email...
                  </>
                ) : (
                  <>
                    Next
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          )}

          {/* STEP 5: FINAL PAGE — TERMS, PRIVACY & YOUR RIGHTS */}
          {wizardStep === 'terms' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold tracking-tight flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  Terms, Privacy &amp; Your Rights
                </h2>
                <p className="text-xs text-muted-foreground">
                  Review your details and our community terms before creating your account.
                </p>
              </div>

              {/* Compact Review Summary with 1-Click Step Jump */}
              <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Name</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-foreground truncate">
                      {namePreview?.formattedName || watchedName}
                    </span>
                    <button
                      type="button"
                      onClick={() => setWizardStep('name')}
                      className="text-[11px] font-semibold text-primary hover:underline shrink-0"
                    >
                      Edit
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Age</span>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {calculatedAge} yrs (18+ ✓)
                    </span>
                    <button
                      type="button"
                      onClick={() => setWizardStep('age')}
                      className="text-[11px] font-semibold text-primary hover:underline shrink-0"
                    >
                      Edit
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">
                    {signupMethod === 'email' ? 'Email' : 'Phone'}
                  </span>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-foreground truncate">
                      {signupMethod === 'email' ? watchedEmail : `${countryCode} ${phoneInput}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setWizardStep('contact')}
                      className="text-[11px] font-semibold text-primary hover:underline shrink-0"
                    >
                      Edit
                    </button>
                  </div>
                </div>
                {signupMethod === 'phone' && suggestedEmailInput.trim() && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Email (Suggested)</span>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-bold text-foreground truncate">
                        {suggestedEmailInput.trim()}
                      </span>
                      <button
                        type="button"
                        onClick={() => setWizardStep('contact')}
                        className="text-[11px] font-semibold text-primary hover:underline shrink-0"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Key Rights & Platform Summary */}
              <div className="rounded-xl border border-border/60 bg-background/60 p-3 space-y-1.5 text-[11px] text-muted-foreground leading-relaxed">
                <p className="font-bold text-foreground text-xs">Your Rights on Lonkind</p>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong className="text-foreground">You own your content:</strong> You retain ownership of posts, videos, and streams you create.
                  </li>
                  <li>
                    <strong className="text-foreground">Privacy &amp; Deletion Rights:</strong> We never sell your personal data. You can export or permanently delete your account anytime in Settings.
                  </li>
                  <li>
                    <strong className="text-foreground">Authentic Community:</strong> 18+ real-name platform — zero follower-selling, spam, or harassment.
                  </li>
                </ul>
              </div>

              {/* Legal Consent Checkbox */}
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
                        ,{' '}
                        <Link
                          href="/refund-policy"
                          target="_blank"
                          className="underline text-primary hover:opacity-80"
                        >
                          Refund Policy
                        </Link>
                        , and{' '}
                        <Link
                          href="/rules"
                          target="_blank"
                          className="underline text-primary hover:opacity-80"
                        >
                          Community Guidelines
                        </Link>
                        , and{' '}
                        <Link
                          href="/settings/safety"
                          target="_blank"
                          className="underline text-primary hover:opacity-80"
                        >
                          Safety Rules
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
                className="w-full h-11 rounded-xl font-bold text-sm shadow-md active:scale-[0.98] transition-transform"
                disabled={isLoading || isUnderage}
              >
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isLoading
                  ? signupMethod === 'phone'
                    ? 'Sending 6-Digit Code...'
                    : 'Creating Account...'
                  : signupMethod === 'phone'
                  ? 'Agree & Send 6-Digit Code'
                  : 'Agree & Create Account'}
              </Button>
            </div>
          )}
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
