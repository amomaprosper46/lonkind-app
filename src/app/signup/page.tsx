'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthState } from 'react-firebase-hooks/auth';
import { doc, getDoc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth, db, isFirebaseConfigValid } from '@/lib/firebase';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  SignUpForm,
  GmailVerificationLinkBanner,
} from '@/components/social/sign-up-form';
import { PhoneOtpVerificationScreen } from '@/components/social/phone-otp-verification-screen';

export default function SignUpPage() {
  const router = useRouter();
  const [user, authLoading] = useAuthState(auth as any);
  const [checkingUser, setCheckingUser] = useState(false);
  const [needsPhoneStep, setNeedsPhoneStep] = useState(false);
  const [initialLinkSent, setInitialLinkSent] = useState(true);
  const [signupEmail, setSignupEmail] = useState<string | null>(null);
  const isSubmittingSignupRef = useRef(false);

  useEffect(() => {
    if (!isFirebaseConfigValid || authLoading) return;
    // Never unmount SignUpForm while createUser + setDoc + Resend link are actively running!
    if (isSubmittingSignupRef.current) return;

    if (!user) {
      setNeedsPhoneStep(false);
      setCheckingUser(false);
      return;
    }

    let cancelled = false;
    setCheckingUser(true);

    const checkUserOnboardingState = async () => {
      try {
        const userDocRef = doc(db, 'users', user.uid);
        let snap = await getDoc(userDocRef);

        if (!snap.exists()) {
          await new Promise((r) => setTimeout(r, 500));
          if (cancelled) return;
          snap = await getDoc(userDocRef);
        }

        if (cancelled) return;

        if (!snap.exists()) {
          setNeedsPhoneStep(true);
          return;
        }

        const data = snap.data() || {};
        const isSuperAdmin =
          data.role === 'super_admin' ||
          data.isAdmin === true ||
          String(data.handle || '').toLowerCase() === 'mow';
        const hasVerifiedPhone = Boolean(data.phoneVerified === true && data.phoneNumber);

        if (data.phoneVerificationRequired === true && !hasVerifiedPhone && !isSuperAdmin) {
          setNeedsPhoneStep(true);
        } else {
          router.replace('/');
        }
      } catch (err) {
        console.error('[SignUpPage] Onboarding check failed:', err);
        if (!cancelled) {
          setNeedsPhoneStep(true);
        }
      } finally {
        if (!cancelled) {
          setCheckingUser(false);
        }
      }
    };

    checkUserOnboardingState();
    return () => {
      cancelled = true;
    };
  }, [authLoading, router, user]);

  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground relative overflow-hidden">
      {/* Subtle Ambient Background Glow (Matching Sign In Page) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[520px] h-[340px] rounded-full bg-indigo-500/10 blur-[120px]" />
        <div className="absolute bottom-0 right-1/4 w-[380px] h-[260px] rounded-full bg-sky-500/5 blur-[100px]" />
      </div>

      {/* Centered Sign Up Card */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-10 sm:py-12">
        <div className="w-full max-w-md space-y-6">
          {/* Lonkind Brand Header */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            <Link href="/" className="inline-flex flex-col items-center gap-2 group">
              <Image
                src="/logo.png"
                alt="Lonkind Logo"
                width={56}
                height={56}
                priority
                className="h-14 w-14 rounded-2xl object-cover border border-cyan-400/40 shadow-lg shadow-indigo-500/20 group-hover:scale-105 transition-transform duration-200"
              />
              <span className="text-2xl font-black tracking-tight text-foreground">
                Lonkind
              </span>
            </Link>
            <p className="text-sm text-muted-foreground">
              {needsPhoneStep
                ? 'Complete your 6-digit phone verification to unlock Lonkind.'
                : 'Create your Lonkind account in under a minute.'}
            </p>
          </div>

          <Card className="w-full rounded-2xl border-border/70 bg-card/95 backdrop-blur-xl shadow-2xl">
            {!isSubmittingSignupRef.current && (authLoading || checkingUser) ? (
              <CardContent className="py-16 flex flex-col items-center justify-center gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-xs text-muted-foreground">Preparing your account...</p>
              </CardContent>
            ) : !isSubmittingSignupRef.current && user && needsPhoneStep ? (
              <>
                <CardHeader className="pb-2 text-center">
                  <CardTitle className="text-xl font-extrabold">Verify Your Account</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">
                    Confirm your Gmail link and enter your phone number below.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <GmailVerificationLinkBanner
                    email={signupEmail || user.email}
                    initialLinkSent={initialLinkSent}
                  />
                  <PhoneOtpVerificationScreen
                    onVerified={() => {
                      setNeedsPhoneStep(false);
                      router.replace('/');
                    }}
                    onSignOutAndBack={async () => {
                      await signOut(auth).catch(() => {});
                      setNeedsPhoneStep(false);
                      setSignupEmail(null);
                    }}
                  />
                </CardContent>
              </>
            ) : (
              <>
                <CardHeader className="pb-3 text-center">
                  <CardTitle className="text-xl font-extrabold">Create an Account</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">
                    Join Lonkind — 18+ global live &amp; creator community.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <SignUpForm
                    signInHref="/"
                    onSignupStart={() => {
                      isSubmittingSignupRef.current = true;
                    }}
                    onSignupAbort={() => {
                      isSubmittingSignupRef.current = false;
                    }}
                    onSignupComplete={({ email, linkSent }) => {
                      isSubmittingSignupRef.current = false;
                      setSignupEmail(email);
                      setInitialLinkSent(linkSent);
                      setNeedsPhoneStep(true);
                    }}
                    onSignUp={() => router.replace('/')}
                  />
                </CardContent>
              </>
            )}
          </Card>
        </div>
      </main>

      {/* Public Legal & SEO Footer (Exact Match to Sign In Page) */}
      <footer className="relative z-10 py-5 border-t border-border/60 bg-background/80 backdrop-blur-sm">
        <div className="container max-w-4xl mx-auto px-4 flex flex-wrap justify-center items-center text-muted-foreground gap-x-4 gap-y-2 text-xs font-medium">
          <p>&copy; 2026 Lonkind Technologies. All rights reserved.</p>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/about" className="hover:text-primary hover:underline transition-colors">
            About
          </Link>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/privacy" className="hover:text-primary hover:underline transition-colors">
            Privacy Policy
          </Link>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/terms" className="hover:text-primary hover:underline transition-colors">
            Terms of Service
          </Link>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link
            href="/refund-policy"
            className="hover:text-primary hover:underline transition-colors"
          >
            Virtual Coins, Gifts, Ads &amp; Refund Policy
          </Link>
          <span className="hidden sm:inline opacity-50">•</span>
          <Link href="/contact" className="hover:text-primary hover:underline transition-colors">
            Contact
          </Link>
        </div>
      </footer>
    </div>
  );
}
