'use client';
import React, { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  SignUpForm,
  EmailVerificationPendingScreen,
  GmailVerificationLinkBanner,
} from '@/components/social/sign-up-form';
import { PhoneOtpVerificationScreen } from '@/components/social/phone-otp-verification-screen';
import { SignInForm } from '@/components/social/sign-in-form';
import { Loader2, WifiOff, AlertTriangle } from 'lucide-react';
import SocialDashboard from './social-dashboard';
import { auth, db, isFirebaseConfigValid } from '@/lib/firebase';
import { onAuthStateChanged, signOut, User, sendPasswordResetEmail, RecaptchaVerifier, updateProfile, createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc, setDoc, collection, query, where, getDocs, onSnapshot } from 'firebase/firestore';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import PresenceSystem from './presence-system';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from '@/components/ui/dialog';

const LiveStreamView = dynamic(() => import('./live-stream-view'), { ssr: false });
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { addDummyFollowers } from '@/ai/flows/add-dummy-followers';
import { useLocalization } from '@/hooks/use-localization';
import QuickStartGuide from './quick-start-guide';
import { useAuthState } from 'react-firebase-hooks/auth';
import placeholderImages from '@/lib/placeholder-images.json';
import { safeErrorMessage } from '@/utils/safeErrorMessage';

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
        if (!name.trim()) {
            toast({ variant: 'destructive', title: 'Error', description: 'Please fill out your name.' });
            return;
        }
        
        setIsSaving(true);
        try {
            const usersRef = collection(db, 'users');
            let finalHandle = '';
            let isHandleUnique = false;
            const baseHandle = name.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');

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

            const avatarUrl = placeholderImages.avatar.url.replace('<seed>', name.charAt(0));

            try {
                const userDocRef = doc(db, "users", user.uid);
                await setDoc(userDocRef, {
                    uid: user.uid,
                    name: name.trim(),
                    handle: finalHandle,
                    avatarUrl: avatarUrl,
                    ...(user.email && { email: user.email.toLowerCase() }),
                    ...(user.phoneNumber && { phoneNumber: user.phoneNumber }),
                    bio: 'Hey there! I am using Lonkind.',
                    followersCount: 0,
                    followingCount: 0,
                    coins: 0,
                    diamonds: 0,
                });
            } catch (e: any) {
                console.error("Error during user setDoc:", e);
                throw new Error("User doc creation failed: " + e.message);
            }

            try {
                await updateProfile(user, { displayName: name.trim(), photoURL: avatarUrl });
            } catch (e: any) {
                console.error("Error during updateProfile:", e);
                throw new Error("Auth profile update failed: " + e.message);
            }

            toast({ title: 'Welcome to Lonkind!', description: `Your profile has been created with handle @${finalHandle}` });
            onProfileCreated();

        } catch (error: any) {
            console.error("Error creating profile:", error);
            toast({ variant: 'destructive', title: 'Error', description: error.message || 'Could not create your profile.' });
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
  const [needsPhoneVerification, setNeedsPhoneVerification] = React.useState(false);
  const [showTutorial, setShowTutorial] = React.useState(false);
  
  const [isResetDialogOpen, setIsResetDialogOpen] = React.useState(false);
  const [isResetLoading, setIsResetLoading] = React.useState(false);
  const [resetEmail, setResetEmail] = React.useState('');

  // Guest Live Stream Viewer State (for direct shared ?live=HOST_UID links)
  const [guestLiveHostUid, setGuestLiveHostUid] = React.useState<string | null>(null);
  const [isGuestAuthModalOpen, setIsGuestAuthModalOpen] = React.useState(false);
  const guestIdRef = React.useRef<string>(`guest_${Math.floor(100000 + Math.random() * 900000)}`);
  
  const recaptchaContainerRef = React.useRef<HTMLDivElement>(null);
  const { t, isLoading: isLoadingTranslations } = useLocalization();


  React.useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    if (typeof window !== 'undefined' && typeof window.navigator !== 'undefined') {
        setIsOnline(window.navigator.onLine);
    }

    // Check URL for shared live link (?live=HOST_UID or ?host=HOST_UID) or direct signup link (?mode=signup)
    if (typeof window !== 'undefined') {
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
      if (user) {
        setIsCheckingProfile(true);
        try {
          // Refresh Firebase Auth profile before checking emailVerified so freshly verified Gmail users never see stale false state
          if (user.email && !user.emailVerified) {
            await user.reload().catch(() => {});
          }
          if (cancelled) return;
          const latestEmailVerified = Boolean(auth.currentUser?.emailVerified ?? user.emailVerified);

          const userDocRef = doc(db, 'users', user.uid);
          let userDoc = await getDoc(userDocRef);

          // Brief retry if initial signup `setDoc` is still in flight right after `createUserWithEmailAndPassword`
          if (!userDoc.exists()) {
            await new Promise((resolve) => setTimeout(resolve, 600));
            if (cancelled) return;
            userDoc = await getDoc(userDocRef);
          }

          if (cancelled) return;

          if (userDoc.exists() && userDoc.data()?.isBanned) {
              toast({ variant: 'destructive', title: 'Account Banned', description: 'Your account has been permanently suspended.' });
              await signOut(auth);
              return;
          }

          if (!userDoc.exists()) {
            // Brand-new email signup still finishing write -> route smoothly into Phone OTP + Gmail link banner
            if (user.email && !latestEmailVerified) {
              setNeedsEmailVerification(false);
              setNeedsPhoneVerification(true);
              setIsNewUser(false);
            } else {
              setNeedsEmailVerification(false);
              setNeedsPhoneVerification(false);
              setIsNewUser(true);
            }
          } else {
            const uData = userDoc.data() || {};
            const isSuperAdminAccount =
              uData.role === 'super_admin' ||
              uData.isAdmin === true ||
              String(uData.handle || '').toLowerCase() === 'mow';
            const hasVerifiedEmail = Boolean(latestEmailVerified || uData.emailVerified === true);
            const hasVerifiedPhone = Boolean(uData.phoneVerified === true && uData.phoneNumber);
            if (latestEmailVerified && uData.emailVerified === false) {
              setDoc(userDocRef, { emailVerified: true, updatedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
            }
            // Route newly registered accounts into mandatory 6-digit Phone OTP (+ Gmail link banner)
            // Never block super-admin (`mow`) or legacy accounts
            if (uData.phoneVerificationRequired === true && !hasVerifiedPhone && !isSuperAdminAccount) {
              setNeedsEmailVerification(false);
              setNeedsPhoneVerification(true);
            } else if (user.email && !hasVerifiedEmail && !isSuperAdminAccount && uData.emailVerified === false && uData.phoneVerificationRequired !== true) {
              setNeedsEmailVerification(true);
              setNeedsPhoneVerification(false);
            } else {
              setNeedsEmailVerification(false);
              setNeedsPhoneVerification(false);
            }
            setIsNewUser(false);
          }
        } catch (error: any) {
          console.error("Error fetching user profile:", error);
          if (!cancelled) {
            toast({ variant: 'destructive', title: 'Connection Issue', description: safeErrorMessage(error) });
            setNeedsEmailVerification(false);
            setNeedsPhoneVerification(false);
            setIsNewUser(false);
          }
        } finally {
          if (!cancelled) {
            setCheckedUid(user.uid);
            setIsCheckingProfile(false);
          }
        }
      } else {
        setCheckedUid(null);
        setIsCheckingProfile(false);
        setNeedsEmailVerification(false);
        setNeedsPhoneVerification(false);
        setIsNewUser(false);
      }
    };
    checkIsNewUser();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleAuthSuccess = () => {
    setIsGuestAuthModalOpen(false);
  };
  
  const handleSignOut = async () => {
    await signOut(auth);
  };
  
    const handleSendResetEmail = async () => {
      if(!resetEmail) {
          toast({ variant: 'destructive', title: 'Email required', description: 'Please enter your email address.'});
          return;
      }
      setIsResetLoading(true);
      try {
          await sendPasswordResetEmail(auth, resetEmail); 
          toast({
              title: 'Password Reset Email Sent',
              description: 'Please check your inbox for a link to reset your password.'
          });
          setIsResetDialogOpen(false);
      } catch (error: any) {
          console.error(error);
          toast({
              variant: 'destructive',
              title: 'Failed to Send',
              description: 'Could not send reset email. Please check if the email is correct and try again.'
          });
      } finally {
          setIsResetLoading(false);
      }
  };

  const resetDialogOnOpenChange = (open: boolean) => {
    if (!open) {
        setResetEmail('');
    }
    setIsResetDialogOpen(open);
  };

  if (isLoading || isLoadingTranslations) {
    return (
        <div className="flex min-h-screen items-center justify-center bg-background">
            <Loader2 className="h-12 w-12 animate-spin text-primary" />
        </div>
    );
  }
  
  const AppContent = () => {
      if (user) {
        if (isCheckingProfile || checkedUid !== user.uid) {
            return (
              <div className="flex min-h-screen items-center justify-center bg-background">
                <Loader2 className="h-10 w-10 animate-spin text-primary" />
              </div>
            );
        }
        if (needsEmailVerification && user.email) {
            return (
              <div className="min-h-screen flex items-center justify-center bg-background p-4">
                <Card className="w-full max-w-md rounded-2xl border-border/70 shadow-xl">
                  <CardContent className="p-6">
                    <EmailVerificationPendingScreen
                      email={user.email}
                      onVerified={() => {
                        setNeedsEmailVerification(false);
                        setNeedsPhoneVerification(false);
                      }}
                      onSignOutAndBack={handleSignOut}
                    />
                  </CardContent>
                </Card>
              </div>
            );
        }
        if (needsPhoneVerification) {
            return (
              <div className="min-h-screen flex items-center justify-center bg-background p-4">
                <Card className="w-full max-w-md rounded-2xl border-border/70 shadow-xl">
                  <CardContent className="p-6 space-y-4">
                    {user.email && !user.emailVerified && (
                      <GmailVerificationLinkBanner
                        email={user.email}
                        initialLinkSent={true}
                      />
                    )}
                    <PhoneOtpVerificationScreen
                      onVerified={() => setNeedsPhoneVerification(false)}
                      onSignOutAndBack={handleSignOut}
                    />
                  </CardContent>
                </Card>
              </div>
            );
        }
        if (isNewUser) {
            return <WelcomeDialog user={user} onProfileCreated={() => {
                setIsNewUser(false);
                setShowTutorial(true);
            }} />;
        }
        if (showTutorial) {
            return <QuickStartGuide onFinish={() => setShowTutorial(false)} />;
        }
        return (
            <>
                <PresenceSystem />
                <SocialDashboard user={user} onSignOut={handleSignOut} />
            </>
        );
      }

      // If a visitor clicked a ?live=HOST_UID link or tapped "Watch Live as Guest", let them watch immediately!
      if (guestLiveHostUid) {
        return (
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
                  />
                )}
              </DialogContent>
            </Dialog>
          </>
        );
      }
      
      return (
         <>
          <div ref={recaptchaContainerRef}></div>
          <div className="flex flex-col min-h-screen bg-background text-foreground relative overflow-hidden">
              {/* Subtle Ambient Background Glow */}
              <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
                  <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[520px] h-[340px] rounded-full bg-indigo-500/10 blur-[120px]" />
                  <div className="absolute bottom-0 right-1/4 w-[380px] h-[260px] rounded-full bg-sky-500/5 blur-[100px]" />
              </div>

              {/* Direct Centered Sign In / Sign Up Entry View (Zero Splash Screen or Get Started Barrier) */}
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
                              {authView === 'signIn'
                                ? 'Sign in to continue to your live & creator community.'
                                : 'Create your Lonkind account in under a minute.'}
                          </p>
                      </div>

                      {/* Centered Auth Card */}
                      <Card className="w-full rounded-2xl border-border/70 bg-card/95 backdrop-blur-xl shadow-2xl">
                          {authView === 'signIn' ? (
                              <>
                                  <CardHeader className="pb-3 text-center">
                                      <CardTitle className="text-xl font-extrabold">Sign In</CardTitle>
                                      <CardDescription className="text-xs sm:text-sm">
                                          Enter your email and password to access Lonkind.
                                      </CardDescription>
                                  </CardHeader>
                                  <CardContent>
                                      <SignInForm 
                                        onSignIn={handleAuthSuccess} 
                                        onForgotPassword={() => setIsResetDialogOpen(true)} 
                                        onShowSignUp={() => router.push('/signup')}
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
                                        onSignUp={handleAuthSuccess} 
                                        onShowSignIn={() => setAuthView('signIn')} 
                                      />
                                  </CardContent>
                              </>
                          )}
                      </Card>
                  </div>
              </main>

              {/* Public Legal & SEO Footer (Accessible Without Login) */}
              <footer className="relative z-10 py-5 border-t border-border/60 bg-background/80 backdrop-blur-sm">
                  <div className="container max-w-4xl mx-auto px-4 flex flex-wrap justify-center items-center text-muted-foreground gap-x-4 gap-y-2 text-xs font-medium">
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
              </footer>
          </div>

          <Dialog open={isResetDialogOpen} onOpenChange={resetDialogOnOpenChange}>
              <DialogContent>
                  <DialogHeader>
                      <DialogTitle>Reset Your Password</DialogTitle>
                      <DialogDescription>
                          Enter your email address below. We'll send a link to your inbox to reset your password.
                      </DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4 py-4">
                      <div className="grid grid-cols-4 items-center gap-4">
                          <Label htmlFor="reset-email" className="text-right">
                              Email
                          </Label>
                          <Input 
                              id="reset-email" 
                              type="email"
                              value={resetEmail}
                              onChange={(e) => setResetEmail(e.target.value)}
                              placeholder="you@example.com"
                              className="col-span-3" 
                          />
                      </div>
                  </div>
                  <DialogFooter>
                      <DialogClose asChild>
                          <Button variant="outline">Cancel</Button>
                      </DialogClose>
                      <Button onClick={handleSendResetEmail} disabled={isResetLoading}>
                          {isResetLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          Send Reset Link
                      </Button>
                  </DialogFooter>
              </DialogContent>
          </Dialog>
        </>
      );
  }

  return (
    <>
        {!isOnline && <OfflineIndicator />}
        <AppContent />
    </>
  );
}

export default function SocialHomePage() {
  if (!isFirebaseConfigValid) {
    return <FirebaseConfigError />;
  }
  return <SocialHomePageInner />;
}
