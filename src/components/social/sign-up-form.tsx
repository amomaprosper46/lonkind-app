'use client';

import React, { useEffect, useState } from 'react';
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
  Mail,
  CheckCircle2,
  Calendar,
  ShieldCheck,
  RefreshCw,
  LogOut,
  Eye,
  EyeOff,
  Users,
} from 'lucide-react';
import { auth, db, functions, getAppCheckHeaders } from '@/lib/firebase';
import {
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SixDigitOtpInput } from './six-digit-otp-input';
import { PhoneOtpVerificationScreen } from './phone-otp-verification-screen';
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

// Per-UID deduplication prevents double-sends when transitioning between SignUpForm and Phone OTP
const inFlightEmailLinkByUid = new Map<
  string,
  Promise<{ alreadyVerified?: boolean; skippedRecent?: boolean }>
>();
const recentEmailLinkSentAtByUid = new Map<string, number>();

export function getRemainingVerificationLinkCooldown(uid?: string | null): number {
  if (!uid) return 0;
  const sentAt = recentEmailLinkSentAtByUid.get(uid) || 0;
  if (!sentAt) return 0;
  const elapsedSec = Math.floor((Date.now() - sentAt) / 1000);
  return Math.max(0, 60 - elapsedSec);
}

/**
 * Calls our Firebase Cloud Function `sendResendVerificationEmail` (strictly via Resend API,
 * NEVER Firebase's default email sender) to send a branded Gmail verification link.
 * Falls back cleanly to `/api/auth/resend-verification-link` if callable is unavailable locally.
 */
export async function sendResendVerificationLink(
  user: FirebaseUser,
  options?: { displayName?: string; isAuto?: boolean }
): Promise<{ alreadyVerified?: boolean; skippedRecent?: boolean }> {
  const uid = user.uid;

  const existingPromise = inFlightEmailLinkByUid.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  if (options?.isAuto && getRemainingVerificationLinkCooldown(uid) > 5) {
    return { skippedRecent: true };
  }

  const runSend = (async () => {
    // 1. Primary path: Callable Cloud Function `sendResendVerificationEmail`
    if (functions) {
      try {
        const callable = httpsCallable<
          { displayName?: string },
          { success: boolean; alreadyVerified?: boolean; email?: string }
        >(functions, 'sendResendVerificationEmail');
        const result = await callable(
          options?.displayName ? { displayName: options.displayName } : {}
        );
        if (result.data?.success) {
          if (!result.data.alreadyVerified) {
            recentEmailLinkSentAtByUid.set(uid, Date.now());
          }
          return { alreadyVerified: Boolean(result.data.alreadyVerified) };
        }
      } catch (fnErr: any) {
        const code = String(fnErr?.code || '');
        // Surface explicit cooldown / rate-limit / auth errors directly without double-calling
        if (
          code === 'functions/resource-exhausted' ||
          code === 'functions/unauthenticated' ||
          code === 'functions/invalid-argument'
        ) {
          const msg = String(fnErr?.message || '');
          throw new Error(
            msg && !/firebase|firestore|functions\//i.test(msg)
              ? msg
              : safeErrorMessage(fnErr, 'Please wait a moment before requesting another link.')
          );
        }
        console.warn('[ResendVerifyLink] Falling back to API route:', fnErr?.code || fnErr?.message);
      }
    }

    // 2. Fallback path: Mirror Next.js Resend verification link API route
    const [token, appCheckHeaders] = await Promise.all([
      user.getIdToken(),
      getAppCheckHeaders(),
    ]);
    const res = await fetch('/api/auth/resend-verification-link', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...appCheckHeaders,
      },
      body: JSON.stringify({
        ...(options?.displayName ? { displayName: options.displayName } : {}),
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(
        data?.error || 'We could not send your verification link right now. Please try again.'
      );
    }
    if (!data.alreadyVerified) {
      recentEmailLinkSentAtByUid.set(uid, Date.now());
    }
    return { alreadyVerified: Boolean(data.alreadyVerified) };
  })();

  inFlightEmailLinkByUid.set(uid, runSend);
  try {
    return await runSend;
  } finally {
    inFlightEmailLinkByUid.delete(uid);
  }
}

// Per-UID deduplication for legacy 6-digit email OTP (used by Go Live modal in `pre-live-studio.tsx`)
const inFlightEmailOtpByUid = new Map<string, Promise<{ alreadyVerified?: boolean }>>();
const recentEmailOtpSentAtByUid = new Map<string, number>();

export function getRemainingEmailOtpCooldown(uid?: string | null): number {
  if (!uid) return 0;
  const sentAt = recentEmailOtpSentAtByUid.get(uid) || 0;
  if (!sentAt) return 0;
  const elapsedSec = Math.floor((Date.now() - sentAt) / 1000);
  return Math.max(0, 60 - elapsedSec);
}

/**
 * Sends a 6-digit email verification code via Lonkind's Resend backend API.
 * Preserved for compatibility with Go Live email verification modal (`pre-live-studio.tsx`).
 */
export async function sendReliableVerificationEmail(
  user: FirebaseUser,
  options?: { isAuto?: boolean }
): Promise<{ alreadyVerified?: boolean; skippedRecent?: boolean }> {
  const uid = user.uid;
  const existingPromise = inFlightEmailOtpByUid.get(uid);
  if (existingPromise) return existingPromise;
  if (options?.isAuto && getRemainingEmailOtpCooldown(uid) > 5) {
    return { skippedRecent: true };
  }

  const runSend = (async () => {
    const [token, appCheckHeaders] = await Promise.all([
      user.getIdToken(),
      getAppCheckHeaders(),
    ]);
    const res = await fetch('/api/auth/email-otp/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...appCheckHeaders,
      },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(
        data?.error || 'Could not send your verification code right now. Please try again.'
      );
    }
    if (!data.alreadyVerified) {
      recentEmailOtpSentAtByUid.set(uid, Date.now());
    }
    return { alreadyVerified: Boolean(data.alreadyVerified) };
  })();

  inFlightEmailOtpByUid.set(uid, runSend);
  try {
    return await runSend;
  } finally {
    inFlightEmailOtpByUid.delete(uid);
  }
}

/**
 * Verifies a 6-digit email verification code via backend Admin SDK and refreshes local auth state.
 */
export async function verifyEmailOtpCode(user: FirebaseUser, code: string): Promise<void> {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  if (cleanCode.length !== 6) {
    throw new Error('Please enter the complete 6-digit verification code.');
  }
  const [token, appCheckHeaders] = await Promise.all([
    user.getIdToken(),
    getAppCheckHeaders(),
  ]);
  const res = await fetch('/api/auth/email-otp/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...appCheckHeaders,
    },
    body: JSON.stringify({ code: cleanCode }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Invalid or expired verification code. Please try again.');
  }
  await user.reload().catch(() => {});
  await user.getIdToken(true).catch(() => {});
}

/**
 * Branded confirmation banner shown above the mandatory 6-digit Phone OTP step
 * right after signup, with a working 60-second cooldown "Resend Verification Link" button.
 */
export function GmailVerificationLinkBanner({
  email,
  initialLinkSent = true,
}: {
  email?: string | null;
  initialLinkSent?: boolean;
}) {
  const [isResending, setIsResending] = useState(false);
  const [isVerified, setIsVerified] = useState(Boolean(auth.currentUser?.emailVerified));
  const [cooldown, setCooldown] = useState(() => {
    const existing = getRemainingVerificationLinkCooldown(auth.currentUser?.uid);
    return initialLinkSent ? Math.max(60, existing) : existing;
  });

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResendLink = async () => {
    if (cooldown > 0 || isResending) return;
    const current = auth.currentUser;
    if (!current) {
      toast({
        variant: 'destructive',
        title: 'Session Required',
        description: 'Please sign in again to resend your verification link.',
      });
      return;
    }

    setIsResending(true);
    try {
      await current.reload().catch(() => {});
      if (current.emailVerified) {
        setIsVerified(true);
        toast({
          title: 'Gmail Already Verified',
          description: 'Your Gmail address is verified! Complete phone verification below to enter Lonkind.',
        });
        return;
      }

      const res = await sendResendVerificationLink(current);
      if (res.alreadyVerified) {
        setIsVerified(true);
        toast({
          title: 'Gmail Already Verified',
          description: 'Your Gmail address is verified! Complete phone verification below to enter Lonkind.',
        });
        return;
      }

      setCooldown(60);
      toast({
        title: 'Verification Link Sent',
        description: 'We sent a fresh verification link to your Gmail via Lonkind. Check your Inbox or Spam folder.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Could Not Resend Link',
        description: safeErrorMessage(
          err,
          'We could not resend your verification link right now. Please try again in a moment.'
        ),
      });
    } finally {
      setIsResending(false);
    }
  };

  if (isVerified) {
    return (
      <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-left space-y-1">
        <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Gmail Verified! Finish verifying your phone number below.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3.5 text-left space-y-2.5">
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-500 dark:text-indigo-300">
          <Mail className="h-4 w-4" />
        </div>
        <div className="space-y-1 min-w-0">
          <p className="text-xs sm:text-[13px] font-semibold leading-snug text-foreground">
            We sent a verification link to your Gmail via Lonkind! Check your Inbox and verify your
            phone number below.
          </p>
          {email && (
            <p className="text-[11px] font-mono text-muted-foreground truncate">{email}</p>
          )}
        </div>
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleResendLink}
        disabled={cooldown > 0 || isResending}
        className="w-full h-9 rounded-lg text-xs font-semibold gap-1.5 border-indigo-500/30 bg-background/70 hover:bg-background"
      >
        {isResending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <RefreshCw className="h-3.5 w-3.5" />
        )}
        {cooldown > 0
          ? `Resend Verification Link (${cooldown}s)`
          : 'Resend Verification Link'}
      </Button>
    </div>
  );
}

/**
 * Reusable Gmail Verification Pending Screen (kept exported for returning unverified accounts).
 */
export function EmailVerificationPendingScreen({
  email,
  onVerified,
  onSignOutAndBack,
  initialCodeSent = false,
}: {
  email?: string | null;
  onVerified: () => void;
  onSignOutAndBack?: () => void;
  initialCodeSent?: boolean;
}) {
  const [isChecking, setIsChecking] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(() => {
    const existing = getRemainingVerificationLinkCooldown(auth.currentUser?.uid);
    return initialCodeSent ? Math.max(60, existing) : existing;
  });

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleCheckVerified = async () => {
    const current = auth.currentUser;
    if (!current) return;
    setIsChecking(true);
    try {
      await current.reload();
      if (current.emailVerified) {
        await current.getIdToken(true).catch(() => {});
        toast({
          title: 'Gmail Verified!',
          description: 'Welcome to Lonkind! Your email address is confirmed.',
        });
        onVerified();
      } else {
        toast({
          variant: 'destructive',
          title: 'Not Verified Yet',
          description:
            'Please click the "Verify My Gmail Account" button in the email from Lonkind, then tap refresh.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Verification Check Failed',
        description: safeErrorMessage(err),
      });
    } finally {
      setIsChecking(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || isResending) return;
    const current = auth.currentUser;
    if (!current) return;
    setIsResending(true);
    try {
      const res = await sendResendVerificationLink(current);
      if (res.alreadyVerified) {
        onVerified();
        return;
      }
      setCooldown(60);
      toast({
        title: 'Verification Link Sent',
        description: 'Check your Gmail Inbox or Spam folder and click "Verify My Gmail Account".',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Could Not Resend Link',
        description: safeErrorMessage(err),
      });
    } finally {
      setIsResending(false);
    }
  };

  const handleBack = async () => {
    await signOut(auth).catch(() => {});
    onSignOutAndBack?.();
  };

  return (
    <div className="flex flex-col items-center justify-center py-4 space-y-5 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-500">
        <Mail className="h-8 w-8" />
      </div>

      <div className="space-y-2 max-w-sm mx-auto">
        <h3 className="text-xl font-extrabold text-foreground">Check Your Gmail Inbox</h3>
        <p className="text-sm text-muted-foreground leading-relaxed">
          We sent a verification link to your Gmail via <strong className="text-foreground">Lonkind</strong>.
          Click <strong className="text-foreground">&ldquo;Verify My Gmail Account&rdquo;</strong> in
          your email, then continue below.
        </p>
        {email && (
          <p className="text-xs font-mono bg-muted/60 rounded-lg px-3 py-1.5 inline-block text-foreground">
            {email}
          </p>
        )}
      </div>

      <div className="space-y-2.5 w-full max-w-sm pt-1">
        <Button
          type="button"
          className="w-full h-11 rounded-xl font-bold gap-2"
          onClick={handleCheckVerified}
          disabled={isChecking}
        >
          {isChecking ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          {isChecking ? 'Checking Status...' : "I've Verified — Continue"}
        </Button>

        <Button
          type="button"
          variant="outline"
          className="w-full h-10 rounded-xl font-semibold gap-2"
          onClick={handleResend}
          disabled={cooldown > 0 || isResending}
        >
          {isResending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          {cooldown > 0
            ? `Resend Verification Link (${cooldown}s)`
            : 'Resend Verification Link'}
        </Button>

        {onSignOutAndBack && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleBack}
            className="w-full text-xs text-muted-foreground gap-1.5"
          >
            <LogOut className="h-3.5 w-3.5" />
            Use a different Gmail address
          </Button>
        )}
      </div>
    </div>
  );
}

const signUpSchema = z.object({
  name: realFullNameSchema,
  email: strictGmailSchema,
  password: z.string().min(8, { message: 'Password must be at least 8 characters.' }),
  consentTermsAndAge: z.boolean().refine((v) => v === true, {
    message: 'Please accept the Terms of Service, Privacy Policy, and 18+ Age Confirmation.',
  }),
  consentRealNameAndGuidelines: z.boolean().refine((v) => v === true, {
    message:
      'Please confirm your genuine real name and agree to our Anti-Manipulation Community Guidelines.',
  }),
});

type SignUpFormProps = {
  onSignUp: () => void;
  onShowSignIn?: () => void;
  signInHref?: string;
};

export function SignUpForm({ onSignUp, onShowSignIn, signInHref = '/' }: SignUpFormProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [postSignupEmail, setPostSignupEmail] = useState<string | null>(null);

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
      consentTermsAndAge: false,
      consentRealNameAndGuidelines: false,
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
        description: 'Lonkind is an 18+ platform. Please enter a Date of Birth showing you are 18 or older.',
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
    try {
      // 1. Pre-check canonical Gmail uniqueness (prevents dot-variant duplicates before Auth creation)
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
          setIsLoading(false);
          return;
        }
      } catch {
        // Non-blocking if validation probe had a transient network hiccup; Auth still enforces uniqueness
      }

      // 2. Create Auth account & update display name
      const userCredential = await createUserWithEmailAndPassword(
        auth,
        normalizedEmail,
        data.password
      );
      const user = userCredential.user;
      await updateProfile(user, { displayName: formattedName }).catch(() => {});

      // 3. Save initial profile cleanly to `users/{uid}` matching `firestore.rules`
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
        user.uid.slice(-4);

      const initialUserPayload = {
        uid: user.uid,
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
        avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(user.uid)}`,
        bio: 'Hey there! I am using Lonkind.',
        followersCount: 0,
        followingCount: 0,
        settings: DEFAULT_USER_SETTINGS,
        legalConsent,
        onboardingLayerCompleted: 1,
        createdAt: new Date().toISOString(),
      };

      await setDoc(doc(db, 'users', user.uid), initialUserPayload);

      // 4. Send branded verification link strictly via Resend (`sendResendVerificationEmail`)
      try {
        await sendResendVerificationLink(user, { displayName: formattedName });
        toast({
          title: 'Account Created!',
          description:
            'We sent a verification link to your Gmail via Lonkind! Check your Inbox and verify your phone number below.',
        });
      } catch (emailErr: any) {
        console.error('[SignUp] Resend verification link dispatch failed:', emailErr);
        toast({
          variant: 'destructive',
          title: 'Account Created — Resend Link Below',
          description: safeErrorMessage(
            emailErr,
            'Your account is created! Tap "Resend Verification Link" below if the email did not arrive.'
          ),
        });
      }

      // 5. Transition smoothly into mandatory 6-digit Phone OTP step with Gmail confirmation banner
      setPostSignupEmail(normalizedEmail);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could Not Create Account',
        description: safeErrorMessage(
          error,
          'We could not complete your registration right now. Please check your details and try again.'
        ),
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (postSignupEmail) {
    return (
      <div className="space-y-4">
        <GmailVerificationLinkBanner email={postSignupEmail} initialLinkSent={true} />
        <PhoneOtpVerificationScreen
          onVerified={() => onSignUp()}
          onSignOutAndBack={() => {
            setPostSignupEmail(null);
            onShowSignIn?.();
          }}
        />
      </div>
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

          {/* 4. Password with Show/Hide Eye Toggle */}
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem className="space-y-1">
                <FormLabel className="text-xs font-semibold">Password</FormLabel>
                <FormControl>
                  <div className="relative">
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Minimum 8 characters"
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
                <FormMessage className="text-xs" />
              </FormItem>
            )}
          />

          {/* 5. Mandatory Consent Checkboxes */}
          <div className="space-y-2.5 pt-0.5">
            <FormField
              control={form.control}
              name="consentTermsAndAge"
              render={({ field }) => (
                <FormItem className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1">
                  <div className="flex items-start gap-2.5">
                    <FormControl>
                      <Checkbox
                        id="signup-consent-terms-age"
                        checked={field.value}
                        onCheckedChange={(v) => field.onChange(Boolean(v))}
                        className="mt-0.5"
                      />
                    </FormControl>
                    <label
                      htmlFor="signup-consent-terms-age"
                      className="text-xs leading-snug text-foreground cursor-pointer select-none"
                    >
                      <span className="font-semibold flex items-center gap-1 mb-0.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                        Terms, Privacy &amp; 18+ Age Confirmation
                      </span>
                      I confirm that I am at least <strong>18 years old</strong> and agree to
                      Lonkind&apos;s{' '}
                      <Link
                        href="/terms"
                        target="_blank"
                        className="underline text-primary hover:opacity-80"
                      >
                        Terms of Service
                      </Link>{' '}
                      and{' '}
                      <Link
                        href="/privacy"
                        target="_blank"
                        className="underline text-primary hover:opacity-80"
                      >
                        Privacy Policy
                      </Link>
                      .
                    </label>
                  </div>
                  <FormMessage className="text-xs" />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="consentRealNameAndGuidelines"
              render={({ field }) => (
                <FormItem className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1">
                  <div className="flex items-start gap-2.5">
                    <FormControl>
                      <Checkbox
                        id="signup-consent-guidelines"
                        checked={field.value}
                        onCheckedChange={(v) => field.onChange(Boolean(v))}
                        className="mt-0.5"
                      />
                    </FormControl>
                    <label
                      htmlFor="signup-consent-guidelines"
                      className="text-xs leading-snug text-foreground cursor-pointer select-none"
                    >
                      <span className="font-semibold flex items-center gap-1 mb-0.5">
                        <Users className="h-3.5 w-3.5 text-primary shrink-0" />
                        Genuine Real-Name &amp; Anti-Manipulation Guidelines
                      </span>
                      I confirm I am registering with my genuine full name and agree to
                      Lonkind&apos;s{' '}
                      <Link
                        href="/rules"
                        target="_blank"
                        className="underline text-primary hover:opacity-80"
                      >
                        Community Guidelines
                      </Link>{' '}
                      (strictly zero fake accounts, bots, or third-party follower manipulation).
                    </label>
                  </div>
                  <FormMessage className="text-xs" />
                </FormItem>
              )}
            />
          </div>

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
