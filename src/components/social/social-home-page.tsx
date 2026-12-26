'use client';
import React, { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SignInForm } from '@/components/social/sign-in-form';
import { Loader2, WifiOff, AlertTriangle } from 'lucide-react';
import { auth, db, isFirebaseConfigValid } from '@/lib/firebase';
import { signOut, User, RecaptchaVerifier, updateProfile } from 'firebase/auth';
import { doc, getDoc, setDoc, collection, query, where, getDocs } from 'firebase/firestore';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { FeedCardSkeleton, ShimmerBlock } from '@/components/ui/skeletons';

const SocialDashboard = dynamic(() => import('./social-dashboard'), {
  loading: () => <AppShellBootSkeleton />,
  ssr: false,
});
const PresenceSystem = dynamic(() => import('./presence-system'), { ssr: false });
const SignUpForm = dynamic(
  () => import('@/components/social/sign-up-form').then((m) => m.SignUpForm),
  { ssr: false }
);
const EmailVerificationPendingScreen = dynamic(
  () => import('@/components/social/sign-up-form').then((m) => m.EmailVerificationPendingScreen),
  { ssr: false }
);
const ForgotPasswordOtpDialog = dynamic(
  () => import('@/components/social/forgot-password-otp-dialog').then((m) => m.ForgotPasswordOtpDialog),
  { ssr: false }
);
const LiveStreamView = dynamic(() => import('./live-stream-view'), { ssr: false });
const QuickStartGuide = dynamic(() => import('./quick-start-guide'), { ssr: false });
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { useLocalization } from '@/hooks/use-localization';
import { useAuthState } from 'react-firebase-hooks/auth';
import placeholderImages from '@/lib/placeholder-images.json';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import {
  captureReferralFromUrl,
  claimPendingReferralIfVerified,
} from '@/lib/referral-client';
import { validateRealFullName } from '@/lib/real-name-validation';

const VERIFIED_SESSION_UID_KEY = 'lonkind_verified_session_uid_v1';

/**
 * Native-app-style boot shell skeleton matching the real top bar, sidebar, feed, and mobile bottom nav.
 * Eliminates harsh blank-screen spinners and layout shift during auth/profile hydration.
 */
const AppShellBootSkeleton = () => (
  <div className="min-h-screen bg-background text-foreground flex flex-col">
    <header className="sticky top-0 z-40 h-14 sm:h-16 border-b border-border/60 bg-background/90 backdrop-blur-xl px-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-2.5">
        <Image
          src="/logo.png"
          alt="Lonkind"
          width={32}
          height={32}
          priority
          className="h-8 w-8 rounded-xl object-cover border border-cyan-400/30"
        />
        <span className="text-lg font-black tracking-tight">Lonkind</span>
      </div>
      <ShimmerBlock className="hidden sm:block h-9 w-64 rounded-full" />
      <div className="flex items-center gap-2.5">
        <ShimmerBlock className="h-8 w-8 rounded-full" />
        <ShimmerBlock className="h-8 w-8 rounded-full" />
      </div>
    </header>
    <div className="container max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6 grid grid-cols-12 gap-6 flex-1">
      <aside className="hidden md:flex md:col-span-3 flex-col gap-2.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <ShimmerBlock key={i} className="h-10 w-full rounded-xl" />
        ))}
      </aside>
      <main className="col-span-12 md:col-span-6 space-y-4">
        <FeedCardSkeleton withMedia={true} />
        <FeedCardSkeleton withMedia={false} />
      </main>
      <aside className="hidden lg:flex lg:col-span-3 flex-col gap-3">
        <ShimmerBlock className="h-44 w-full rounded-2xl" />
        <ShimmerBlock className="h-32 w-full rounded-2xl" />
      </aside>
    </div>
    <nav className="md:hidden fixed bottom-0 inset-x-0 h-16 border-t border-border/60 bg-background/95 backdrop-blur-xl px-4 flex items-center justify-around">
      {Array.from({ length: 5 }).map((_, i) => (
        <ShimmerBlock key={i} className="h-7 w-7 rounded-xl" />
      ))}
    </nav>
  </div>
);

declare global {
  interface Window {
    recaptchaVerifier?: RecaptchaVerifier;
  }
}

const OfflineIndicator = () => (
    <div className="fixed inset-0 z-[200] bg-background/80 backdrop-blur-sm flex flex-col items-center justify-center">
        <div className="text-center p-8 rounded-lg bg-card border shadow-xl">
            <WifiOff className="h-16 w-16 text-destructive mx-auto mb-4" />
            <h2 className="text-2xl font-bold">You are offline</h2>
            <p className="text-muted-foreground mt-2">
                An internet connection is required to use Lonkind.
            </p>
        </div>
    </div>
);

const FirebaseConfigError = () => (
  <div className="flex min-h-screen items-center justify-center bg-background p-4">
    <div className="w-full max-w-2xl p-8 rounded-lg bg-card border border-destructive shadow-xl text-center">
      <AlertTriangle className="h-16 w-16 text-destructive mx-auto mb-4" />
      <h1 className="text-2xl font-bold text-destructive">Configuration Error</h1>
      <p className="text-foreground mt-4">
        The application is not configured to connect to Firebase. This is usually because the necessary environment variables are missing from your hosting provider (e.g., Vercel).
      </p>
      <p className="text-muted-foreground mt-2">
        Please ensure you have set all the <strong>`NEXT_PUBLIC_FIREBASE_*`</strong> variables in your Vercel project settings.
      </p>
      <div className="mt-6 text-left bg-muted p-4 rounded-md text-sm">
        <h3 className="font-semibold">Action Required:</h3>
        <ol className="list-decimal list-inside mt-2 space-y-1">
          <li>Go to your Firebase Console &gt; Project Settings &gt; General tab.</li>
          <li>Find your Web App and copy the `firebaseConfig` values.</li>
          <li>Go to your Vercel Project &gt; Settings &gt; Environment Variables.</li>
          <li>Add each key from `firebaseConfig`, prefixed with `NEXT_PUBLIC_`. For example, `apiKey` becomes `NEXT_PUBLIC_FIREBASE_API_KEY`.</li>
          <li>Redeploy your application for the changes to take effect.</li>
        </ol>
      </div>
    </div>
  </div>
);


const WelcomeDialog = ({ user, onProfileCreated }: { user: User, onProfileCreated: () => void }) => {
    const [name, setName] = React.useState(user.displayName || '');
    const [isSaving, setIsSaving] = React.useState(false);

    const handleSaveProfile = async () => {
        const nameCheck = validateRealFullName(name);
        if (!nameCheck.valid || !nameCheck.formattedName) {
            toast({
                variant: 'destructive',
                title: 'Full Name Required',
                description: nameCheck.error || 'Please enter your real First and Last Name.',
            });
            return;
        }
        const formattedName = nameCheck.formattedName;

        setIsSaving(true);
        try {
            const usersRef = collection(db, 'users');
            let finalHandle = '';
            let isHandleUnique = false;
            const baseHandle = formattedName.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '') || 'member';

            try {
                // Try up to 10 times to find a unique handle
                for (let i = 0; i < 10; i++) {
                    const handleCandidate = baseHandle + Math.floor(100 + Math.random() * 900); // 3 random digits
                    const q = query(usersRef, where('handle', '==', handleCandidate));
                    const handleDoc = await getDocs(q);
                    if (handleDoc.empty) {
                        finalHandle = handleCandidate;
                        isHandleUnique = true;
                        break;
                    }
                }
            } catch (e: any) {
                console.warn("Could not verify handle uniqueness (permission denied or network issue). Proceeding with generated handle.", e);
                // Fallback: just use a highly random handle to avoid collisions
                finalHandle = baseHandle + Math.floor(10000 + Math.random() * 90000); 
                isHandleUnique = true;
            }

            if (!isHandleUnique) {
                 toast({ variant: 'destructive', title: 'Could not create handle', description: 'Could not generate a unique handle. Please try again.' });
                 setIsSaving(false);
                 return;
            }

            const avatarUrl = placeholderImages.avatar.url.replace('<seed>', formattedName.charAt(0));

            try {
                const userDocRef = doc(db, "users", user.uid);
                const existingSnap = await getDoc(userDocRef).catch(() => null);
                if (existingSnap?.exists()) {
                    await setDoc(userDocRef, {
                        uid: user.uid,
                        name: formattedName,
                        fullName: formattedName,
                        handle: finalHandle,
                        avatarUrl: avatarUrl,
                        ...(user.email && { email: user.email.toLowerCase() }),
                        ...(user.phoneNumber && { phoneNumber: user.phoneNumber }),
                        bio: existingSnap.data()?.bio || 'Hey there! I am using Lonkind.',
                        updatedAt: new Date().toISOString(),
                    }, { merge: true });
                } else {
                    await setDoc(userDocRef, {
                        uid: user.uid,
                        name: formattedName,
                        fullName: formattedName,
                        handle: finalHandle,
                        avatarUrl: avatarUrl,
                        ...(user.email && { email: user.email.toLowerCase() }),
                        ...(user.phoneNumber && { phoneNumber: user.phoneNumber }),
                        bio: 'Hey there! I am using Lonkind.',
                        followersCount: 0,
                        followingCount: 0,
                        role: 'user',
                        coinBalance: 0,
                        coins: 0,
                        diamonds: 0,
                        isAdult: true,
                    });
                }
            } catch (e: any) {
                console.error("Error during user setDoc:", e);
                throw new Error(safeErrorMessage(e, 'Could not save your profile right now. Please try again.'));
            }

            try {
                await updateProfile(user, { displayName: formattedName, photoURL: avatarUrl });
            } catch (e: any) {
                console.error("Error during updateProfile:", e);
                throw new Error(safeErrorMessage(e, 'Could not finish setting up your profile right now.'));
            }

            toast({ title: 'Welcome to Lonkind!', description: `Your profile has been created with handle @${finalHandle}` });
            onProfileCreated();

        } catch (error: any) {
            console.error("Error creating profile:", error);
            toast({ variant: 'destructive', title: 'Error', description: safeErrorMessage(error, 'Could not create your profile.') });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Dialog open={true}>
            <DialogContent showCloseButton={false}>
                <DialogHeader>
                    <DialogTitle>Welcome to Lonkind!</DialogTitle>
                    <DialogDescription>Let's set up your profile. Please confirm your name.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                    <div>
                        <Label htmlFor="name">Display Name</Label>
                        <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your Name" />
                    </div>
                </div>
                <DialogFooter>
                    <Button onClick={handleSaveProfile} disabled={isSaving}>
                        {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Save and Continue
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};


function SocialHomePageInner() {
  const router = useRouter();
  const [user, isLoading, error] = useAuthState(auth as any);
  const [authView, setAuthView] = React.useState<'signIn' | 'signUp'>('signIn');
  const [isOnline, setIsOnline] = React.useState(true);
  const [isCheckingProfile, setIsCheckingProfile] = React.useState(false);
  const [checkedUid, setCheckedUid] = React.useState<string | null>(null);
  const [isNewUser, setIsNewUser] = React.useState(false);
  const [needsEmailVerification, setNeedsEmailVerification] = React.useState(false);
  const [showTutorial, setShowTutorial] = React.useState(false);
  
  const [isResetDialogOpen, setIsResetDialogOpen] = React.useState(false);

  // Guest Live Stream Viewer State (for direct shared ?live=HOST_UID links)
  const [guestLiveHostUid, setGuestLiveHostUid] = React.useState<string | null>(null);
  const [isGuestAuthModalOpen, setIsGuestAuthModalOpen] = React.useState(false);
  const guestIdRef = React.useRef<string>(`guest_${Math.floor(100000 + Math.random() * 900000)}`);
  const isSubmittingModalSignupRef = React.useRef(false);
  const [profileCheckTick, setProfileCheckTick] = React.useState(0);
  
  const recaptchaContainerRef = React.useRef<HTMLDivElement>(null);
  const { t } = useLocalization();


  React.useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    if (typeof window !== 'undefined' && typeof window.navigator !== 'undefined') {
        setIsOnline(window.navigator.onLine);
    }

    // Check URL for shared live link (?live=HOST_UID or ?host=HOST_UID) and referral invite (?ref=)
    if (typeof window !== 'undefined') {
      captureReferralFromUrl();
      const params = new URLSearchParams(window.location.search);
      const liveParam = params.get('live') || params.get('host');
      if (liveParam) {
        setGuestLiveHostUid(liveParam.replace(/^live_/, ''));
      }
      if (params.get('mode') === 'signup') {
        setAuthView('signUp');
      }
    }
    
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (!window.recaptchaVerifier && recaptchaContainerRef.current && auth) {
      try {
        window.recaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerRef.current, {
          size: 'invisible',
          callback: () => {},
        });
      } catch {
        // Ignore duplicate recaptcha render in React StrictMode
      }
    }
    
    return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
    };
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const checkIsNewUser = async () => {
      if (isSubmittingModalSignupRef.current) return;
      if (user) {
        // Fast-path: if this UID was already verified on this device,
        // mount SocialDashboard immediately while silently revalidating in the background.
        let hasWarmSession = false;
        try {
          hasWarmSession =
            typeof window !== 'undefined' &&
            (window.localStorage.getItem(VERIFIED_SESSION_UID_KEY) === user.uid ||
              window.sessionStorage.getItem(VERIFIED_SESSION_UID_KEY) === user.uid);
        } catch {
          hasWarmSession = false;
        }

        if (hasWarmSession) {
          setCheckedUid(user.uid);
          setIsCheckingProfile(false);
        } else {
          setIsCheckingProfile(true);
        }

        try {
          const userDocRef = doc(db, 'users', user.uid);
          // Run reload (only if needed) and Firestore lookup in parallel — never sequentially!
          const [, initialDoc] = await Promise.all([
            user.email && !user.emailVerified ? user.reload().catch(() => {}) : Promise.resolve(),
            getDoc(userDocRef),
          ]);
          if (cancelled) return;

          const latestEmailVerified = Boolean(auth.currentUser?.emailVerified ?? user.emailVerified);
          let userDoc = initialDoc;

          // Brief retry if initial signup/signin server write or sign-out is still in flight
          if (!userDoc.exists()) {
            await new Promise((resolve) => setTimeout(resolve, user.phoneNumber ? 1100 : 450));
            if (cancelled || !auth.currentUser) return;
            userDoc = await getDoc(userDocRef);
          }

          if (cancelled) return;

          if (userDoc.exists() && userDoc.data()?.isBanned) {
            try {
              window.localStorage.removeItem(VERIFIED_SESSION_UID_KEY);
              window.sessionStorage.removeItem(VERIFIED_SESSION_UID_KEY);
            } catch {}
            toast({
              variant: 'destructive',
              title: 'Account Banned',
              description: 'Your account has been permanently suspended.',
            });
            await signOut(auth);
            return;
          }

          if (!userDoc.exists()) {
            try {
              window.sessionStorage.removeItem(VERIFIED_SESSION_UID_KEY);
            } catch {}
            if (user.email && !latestEmailVerified) {
              setNeedsEmailVerification(true);
              setIsNewUser(false);
            } else {
              setNeedsEmailVerification(false);
              setIsNewUser(true);
            }
          } else {
            const uData = userDoc.data() || {};
            const isSuperAdminAccount =
              uData.role === 'super_admin' ||
              uData.isAdmin === true ||
              String(uData.handle || '').toLowerCase() === 'mow';
            const hasVerifiedEmail = Boolean(latestEmailVerified || uData.emailVerified === true);
            if (latestEmailVerified && uData.emailVerified === false) {
              setDoc(
                userDocRef,
                { emailVerified: true, updatedAt: new Date().toISOString() },
                { merge: true }
              ).catch(() => {});
            }

            // Enforce 6-digit Gmail OTP for newly registered unverified accounts only.
            // Phone verification is progressive (required only for creator payouts or via Settings).
            if (user.email && !hasVerifiedEmail && !isSuperAdminAccount && uData.emailVerified === false) {
              try {
                window.sessionStorage.removeItem(VERIFIED_SESSION_UID_KEY);
              } catch {}
              setNeedsEmailVerification(true);
              setIsNewUser(false);
            } else if (!uData.name || !uData.handle) {
              setNeedsEmailVerification(false);
              setIsNewUser(true);
            } else {
              setNeedsEmailVerification(false);
              try {
                window.localStorage.setItem(VERIFIED_SESSION_UID_KEY, user.uid);
                window.sessionStorage.setItem(VERIFIED_SESSION_UID_KEY, user.uid);
              } catch {}
              claimPendingReferralIfVerified().catch(() => {});
              setIsNewUser(false);
            }
          }
        } catch (error: any) {
          console.error('Error fetching user profile:', error);
          if (!cancelled) {
            toast({
              variant: 'destructive',
              title: 'Connection Issue',
              description: safeErrorMessage(error),
            });
            setNeedsEmailVerification(false);
            setIsNewUser(false);
          }
        } finally {
          if (!cancelled) {
            setCheckedUid(user.uid);
            setIsCheckingProfile(false);
          }
        }
      } else {
        try {
          window.sessionStorage.removeItem(VERIFIED_SESSION_UID_KEY);
        } catch {}
        setCheckedUid(null);
        setIsCheckingProfile(false);
        setNeedsEmailVerification(false);
        setIsNewUser(false);
      }
    };
    checkIsNewUser();
    return () => {
      cancelled = true;
    };
  }, [user, profileCheckTick]);

  const handleAuthSuccess = () => {
    setIsGuestAuthModalOpen(false);
    setProfileCheckTick((n) => n + 1);
  };

  const handleSignOut = async () => {
    try {
      window.localStorage.removeItem(VERIFIED_SESSION_UID_KEY);
      window.sessionStorage.removeItem(VERIFIED_SESSION_UID_KEY);
    } catch {}
    await signOut(auth);
  };

  // Always wait for Firebase Auth persistence hydration before ever rendering the Sign-In screen
  // so logged-in users NEVER see a Sign-In flash or feel logged out after an update/deploy.
  if (isLoading) {
    return <AppShellBootSkeleton />;
  }

  let mainContent: ReactNode;

  if (user) {
    if (isCheckingProfile || checkedUid !== user.uid) {
      mainContent = <AppShellBootSkeleton />;
    } else if (needsEmailVerification && user.email) {
      mainContent = (
        <div className="min-h-screen flex items-center justify-center bg-background p-4">
          <Card className="w-full max-w-md rounded-2xl border-border/70 shadow-xl">
            <CardContent className="p-6">
              <EmailVerificationPendingScreen
                email={user.email}
                onVerified={() => {
                  setNeedsEmailVerification(false);
                  try {
                    window.sessionStorage.removeItem('lk-signup-draft');
                    window.sessionStorage.setItem(VERIFIED_SESSION_UID_KEY, user.uid);
                  } catch {}
                }}
                onSignOutAndBack={async () => {
                  try {
                    const raw = window.sessionStorage.getItem('lk-signup-draft');
                    const prev = raw ? JSON.parse(raw) : {};
                    window.sessionStorage.setItem(
                      'lk-signup-draft',
                      JSON.stringify({
                        ...prev,
                        email: user.email || prev.email || '',
                        resumeStep: 'contact',
                      })
                    );
                  } catch {}
                  setAuthView('signUp');
                  await handleSignOut();
                }}
              />
            </CardContent>
          </Card>
        </div>
      );
    } else if (isNewUser) {
      mainContent = (
        <WelcomeDialog
          user={user}
          onProfileCreated={() => {
            setIsNewUser(false);
            setShowTutorial(true);
          }}
        />
      );
    } else if (showTutorial) {
      mainContent = <QuickStartGuide onFinish={() => setShowTutorial(false)} />;
    } else {
      mainContent = (
        <>
          <PresenceSystem />
          <SocialDashboard user={user} onSignOut={handleSignOut} />
        </>
      );
    }
  } else if (guestLiveHostUid) {
    // If a visitor clicked a ?live=HOST_UID link or tapped "Watch Live as Guest", let them watch immediately!
    mainContent = (
      <>
        <div ref={recaptchaContainerRef}></div>
        <div className="fixed inset-0 z-50 bg-black flex flex-col">
          <LiveStreamView
            hostUid={guestLiveHostUid}
            userId={guestIdRef.current}
            userName="Guest Viewer"
            isHost={false}
            isGuest={true}
            onLeave={() => {
              setGuestLiveHostUid(null);
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.delete('live');
                url.searchParams.delete('host');
                window.history.replaceState({}, '', url.toString());
              }
            }}
            onRequireAuth={() => {
              setAuthView('signUp');
              setIsGuestAuthModalOpen(true);
            }}
          />
        </div>

        <Dialog open={isGuestAuthModalOpen} onOpenChange={setIsGuestAuthModalOpen}>
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-xl font-extrabold">
                <span>{authView === 'signUp' ? 'Join Lonkind' : t('sign_in_header')}</span>
              </DialogTitle>
              <DialogDescription>
                {authView === 'signUp'
                  ? 'Create your account to chat live, connect with creators, and send virtual gifts!'
                  : t('sign_in_desc')}
              </DialogDescription>
            </DialogHeader>
            {authView === 'signIn' ? (
              <SignInForm
                onSignIn={handleAuthSuccess}
                onForgotPassword={() => {
                  setIsGuestAuthModalOpen(false);
                  setIsResetDialogOpen(true);
                }}
                onShowSignUp={() => setAuthView('signUp')}
              />
            ) : (
              <SignUpForm
                onSignUp={handleAuthSuccess}
                onShowSignIn={() => setAuthView('signIn')}
                onSignupStart={() => {
                  isSubmittingModalSignupRef.current = true;
                }}
                onSignupAbort={() => {
                  isSubmittingModalSignupRef.current = false;
                }}
                onSignupComplete={() => {
                  isSubmittingModalSignupRef.current = false;
                  setIsGuestAuthModalOpen(false);
                  setNeedsEmailVerification(true);
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      </>
    );
  } else {
    mainContent = (
      <>
        <div ref={recaptchaContainerRef}></div>
        <div className="flex flex-col min-h-screen bg-background text-foreground relative overflow-hidden">
          {/* Subtle Ambient Background Glow */}
          <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
            <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[520px] h-[340px] rounded-full bg-indigo-500/10 blur-[120px]" />
            <div className="absolute bottom-0 right-1/4 w-[380px] h-[260px] rounded-full bg-sky-500/5 blur-[100px]" />
          </div>

          {/* Direct Centered Sign In / Sign Up Entry View (Requires Auth Before Feed Access) */}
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
                  <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
                    Lonkind — Live Creators, Voice Social &amp; Communities
                  </h1>
                </Link>
                <p className="text-sm text-muted-foreground max-w-sm">
                  {authView === 'signIn'
                    ? 'Sign in to Lonkind to go live with PK battles & Q&A, send voice notes, join communities, and unlock 75% creator gift share.'
                    : 'Create your Lonkind account in under a minute for live rooms, voice chat, AI creator tools, and communities.'}
                </p>
              </div>

              {/* Centered Auth Card */}
              <Card className="w-full rounded-2xl border-border/70 bg-card/95 backdrop-blur-xl shadow-2xl">
                {authView === 'signIn' ? (
                  <>
                    <CardHeader className="pb-3 text-center">
                      <CardTitle className="text-xl font-extrabold">Sign In</CardTitle>
                      <CardDescription className="text-xs sm:text-sm">
                        Sign in with your email or phone number to access Lonkind.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <SignInForm
                        onSignIn={handleAuthSuccess}
                        onForgotPassword={() => setIsResetDialogOpen(true)}
                        onShowSignUp={() => {
                          const refParam =
                            typeof window !== 'undefined'
                              ? new URLSearchParams(window.location.search).get('ref')
                              : null;
                          router.push(refParam ? `/signup?ref=${encodeURIComponent(refParam)}` : '/signup');
                        }}
                      />
                    </CardContent>
                  </>
                ) : (
                  <>
                    <CardHeader className="pb-3 text-center">
                      <CardTitle className="text-xl font-extrabold">Create an Account</CardTitle>
                      <CardDescription className="text-xs sm:text-sm">
                        Join Lonkind — your all-in-one global social media platform.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <SignUpForm
                        onSignUp={handleAuthSuccess}
                        onShowSignIn={() => setAuthView('signIn')}
                        onSignupStart={() => {
                          isSubmittingModalSignupRef.current = true;
                        }}
                        onSignupAbort={() => {
                          isSubmittingModalSignupRef.current = false;
                        }}
                        onSignupComplete={() => {
                          isSubmittingModalSignupRef.current = false;
                          setNeedsEmailVerification(true);
                        }}
                      />
                    </CardContent>
                  </>
                )}
              </Card>
            </div>
          </main>

          {/* Public Legal & SEO Footer (Accessible Without Login) */}
          <footer className="relative z-10 py-5 border-t border-border/60 bg-background/80 backdrop-blur-sm">
            <div className="container max-w-4xl mx-auto px-4 flex flex-col items-center gap-2.5 text-xs font-medium text-muted-foreground">
              <div className="flex flex-wrap justify-center items-center gap-x-4 gap-y-1.5">
                <Link href="/creators" className="text-foreground/90 hover:text-primary hover:underline transition-colors">Creators</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/live" className="text-foreground/90 hover:text-primary hover:underline transition-colors">Live</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/communities" className="text-foreground/90 hover:text-primary hover:underline transition-colors">Communities</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/ai" className="text-foreground/90 hover:text-primary hover:underline transition-colors">Lonkind AI</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/posts" className="text-foreground/90 hover:text-primary hover:underline transition-colors">Popular Posts</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/download" className="text-primary font-semibold hover:underline transition-colors">Download App</Link>
              </div>
              <div className="flex flex-wrap justify-center items-center gap-x-4 gap-y-1.5">
                <p>&copy; 2026 Lonkind Technologies. All rights reserved.</p>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/about" className="hover:text-primary hover:underline transition-colors">About</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/privacy" className="hover:text-primary hover:underline transition-colors">Privacy Policy</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/terms" className="hover:text-primary hover:underline transition-colors">Terms of Service</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/refund-policy" className="hover:text-primary hover:underline transition-colors">Virtual Coins, Gifts, Ads &amp; Refund Policy</Link>
                <span className="hidden sm:inline opacity-50">•</span>
                <Link href="/contact" className="hover:text-primary hover:underline transition-colors">Contact</Link>
              </div>
            </div>
          </footer>
        </div>
      </>
    );
  }

  return (
    <>
      {!isOnline && <OfflineIndicator />}
      {mainContent}
      <ForgotPasswordOtpDialog
        open={isResetDialogOpen}
        onOpenChange={setIsResetDialogOpen}
      />
    </>
  );
}

export default function SocialHomePage() {
  if (!isFirebaseConfigValid) {
    return <FirebaseConfigError />;
  }
  return <SocialHomePageInner />;
}
