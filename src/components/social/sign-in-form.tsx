'use client';

import React, { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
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
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import { Eye, EyeOff, Loader2, Lock, Mail, Phone, Smartphone } from 'lucide-react';
import { isPhoneVerificationLocked } from '@/lib/phone-verification-lock';
import { auth } from '@/lib/firebase';
import {
  signInWithEmailAndPassword,
  signInWithCustomToken,
  signOut,
  type ConfirmationResult,
} from 'firebase/auth';
import { clearFirebaseRecaptcha, sendFirebasePhoneCode } from '@/lib/firebase-phone-client';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { countries } from '@/lib/countries';
import { OtpVerificationPanel } from './otp-verification-panel';
import { DeviceApprovalSignInDialog } from './device-approval-signin-dialog';

declare global {
  interface Window {
    confirmationResult?: ConfirmationResult;
  }
}

const emailSignInSchema = z.object({
  identifier: z
    .string()
    .trim()
    .email({ message: 'Please enter a valid email address.' }),
  password: z.string().min(1, { message: 'Password is required.' }),
});

type SignInFormProps = {
  onSignIn: () => void;
  onForgotPassword: () => void;
  onShowSignUp: () => void;
};

export function SignInForm({ onSignIn, onForgotPassword, onShowSignUp }: SignInFormProps) {
  const [authMethod, setAuthMethod] = useState<'email' | 'phone'>('email');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [deviceApprovalOpen, setDeviceApprovalOpen] = useState(false);

  // Phone sign-in state (kept cleanly inside the same card)
  const [countryCode, setCountryCode] = useState('+234');
  const [phoneInput, setPhoneInput] = useState('');
  const [deliveryChannel, setDeliveryChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [phoneStep, setPhoneStep] = useState<'enter_phone' | 'enter_code'>('enter_phone');
  const [phoneForOtp, setPhoneForOtp] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneNoAccount, setPhoneNoAccount] = useState(false);
  const firebaseConfirmRef = React.useRef<ConfirmationResult | null>(null);

  React.useEffect(() => {
    return () => {
      clearFirebaseRecaptcha('signin-phone-recaptcha');
    };
  }, []);

  const emailForm = useForm<z.infer<typeof emailSignInSchema>>({
    resolver: zodResolver(emailSignInSchema),
    defaultValues: { identifier: '', password: '' },
  });

  const handleEmailSubmit = async (data: z.infer<typeof emailSignInSchema>) => {
    setIsLoading(true);
    try {
      await signInWithEmailAndPassword(auth, data.identifier.trim(), data.password);
      toast({
        title: 'Signed In!',
        description: 'Welcome back to Lonkind!',
      });
      onSignIn();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Sign In Failed',
        description: safeErrorMessage(error, 'Please check your email and password and try again.'),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const buildNormalizedPhone = () => {
    let rawDigits = phoneInput.replace(/\D/g, '');
    if (rawDigits.startsWith('0')) {
      rawDigits = rawDigits.slice(1);
    }
    return `${countryCode}${rawDigits}`;
  };

  const dispatchPhoneOtp = async (targetPhone: string): Promise<boolean> => {
    setPhoneError(null);
    setPhoneNoAccount(false);
    setIsLoading(true);
    try {
      const res = await fetch('/api/sendchamp/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: targetPhone,
          channel: deliveryChannel,
          mode: deliveryChannel === 'sms' ? 'check_only' : 'signin',
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const resData = contentType.includes('application/json') ? await res.json().catch(() => ({})) : {};
      if (!res.ok || resData?.error) {
        if (res.status === 404 || resData?.code === 'ACCOUNT_NOT_FOUND') {
          setPhoneNoAccount(true);
          const notFoundMsg =
            resData?.error || 'No Lonkind account is registered with this phone number yet. Please Sign Up first.';
          setPhoneError(notFoundMsg);
          toast({
            variant: 'destructive',
            title: 'No Account Found',
            description: 'This phone number is not registered yet. Tap Sign Up to create your account.',
          });
          return false;
        }
        throw new Error(
          resData?.error || 'Could not send verification code. Please check your phone number and try again.'
        );
      }

      if (deliveryChannel === 'sms') {
        const confirmation = await sendFirebasePhoneCode({
          containerId: 'signin-phone-recaptcha',
          phoneE164: targetPhone,
        });
        firebaseConfirmRef.current = confirmation;
        setPhoneForOtp(targetPhone);
        setOtpCode('');
        setPhoneStep('enter_code');
        toast({
          title: 'Verification Code Sent',
          description: `We sent a 6-digit SMS verification code to ${targetPhone}.`,
        });
        return true;
      }

      firebaseConfirmRef.current = null;
      setPhoneForOtp(targetPhone);
      setOtpCode('');
      setPhoneStep('enter_code');
      toast({
        title: 'Verification Code Sent',
        description:
          resData?.message || `We sent a 6-digit verification code to ${targetPhone}.`,
      });
      return true;
    } catch (error: any) {
      firebaseConfirmRef.current = null;
      const msg = safeErrorMessage(
        error,
        'Could not send verification code. Please check your phone number and try again.'
      );
      setPhoneError(msg);
      toast({ variant: 'destructive', title: 'Could Not Send Code', description: msg });
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = phoneInput.replace(/\D/g, '');
    if (digits.length < 6) {
      setPhoneError('Please enter a valid mobile phone number.');
      return;
    }
    const fullPhone = buildNormalizedPhone();
    await dispatchPhoneOtp(fullPhone);
  };

  const handleVerifyPhoneCode = async (submittedCode: string) => {
    setPhoneError(null);
    setIsLoading(true);
    try {
      const activeConfirm = firebaseConfirmRef.current;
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
          phoneNumber: phoneForOtp,
          code: submittedCode,
          ...(activeConfirm ? { verifiedByFirebaseAuth: true } : {}),
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const resData = contentType.includes('application/json') ? await res.json().catch(() => ({})) : {};

      if (!res.ok || resData?.error || (!resData?.alreadySignedIn && !resData?.customToken)) {
        if (activeConfirm) {
          await signOut(auth).catch(() => {});
          firebaseConfirmRef.current = null;
        }
        if (res.status === 404 || resData?.code === 'ACCOUNT_NOT_FOUND') {
          setPhoneNoAccount(true);
        }
        throw new Error(resData?.error || 'Invalid or expired 6-digit code. Please try again.');
      }

      if (!resData?.alreadySignedIn && resData?.customToken) {
        await signInWithCustomToken(auth, resData.customToken);
      }
      firebaseConfirmRef.current = null;
      toast({
        title: 'Signed In!',
        description: 'Welcome back to Lonkind!',
      });
      onSignIn();
    } catch (error: any) {
      const msg = safeErrorMessage(error, 'The code you entered is invalid or expired. Please try again.');
      setPhoneError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const phoneLocked = isPhoneVerificationLocked();

  const switchMethod = (next: 'email' | 'phone') => {
    if (next === 'phone' && phoneLocked) return;
    if (next === authMethod) return;
    setAuthMethod(next);
    setPhoneError(null);
    setPhoneNoAccount(false);
    setPhoneStep('enter_phone');
    setOtpCode('');
  };

  return (
    <div className="space-y-4">
      <div id="signin-phone-recaptcha" />
      {/* Seamless In-Card Email / Phone Segmented Switcher */}
      <div
        role="tablist"
        aria-label="Sign in method"
        className="grid grid-cols-2 p-1 rounded-xl bg-muted/70 border border-border/60"
      >
        <button
          type="button"
          role="tab"
          aria-selected={authMethod === 'email'}
          onClick={() => switchMethod('email')}
          className={`flex items-center justify-center gap-1.5 h-9 rounded-lg text-xs font-bold transition-all active:scale-[0.98] ${
            authMethod === 'email'
              ? 'bg-background text-foreground shadow-sm border border-border/60'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Mail className="h-3.5 w-3.5" />
          Email
        </button>
        <button
          type="button"
          role="tab"
          disabled={phoneLocked}
          aria-selected={authMethod === 'phone'}
          title={phoneLocked ? 'Phone verification is temporarily locked' : 'Sign in with Phone'}
          onClick={() => switchMethod('phone')}
          className={`flex items-center justify-center gap-1.5 h-9 rounded-lg text-xs font-bold transition-all ${
            phoneLocked
              ? 'text-muted-foreground/60 cursor-not-allowed opacity-70'
              : authMethod === 'phone'
              ? 'bg-background text-foreground shadow-sm border border-border/60 active:scale-[0.98]'
              : 'text-muted-foreground hover:text-foreground active:scale-[0.98]'
          }`}
        >
          {phoneLocked ? <Lock className="h-3.5 w-3.5" /> : <Phone className="h-3.5 w-3.5" />}
          {phoneLocked ? 'Phone (Locked)' : 'Phone'}
        </button>
      </div>

      {authMethod === 'email' ? (
        <Form {...emailForm}>
          <form onSubmit={emailForm.handleSubmit(handleEmailSubmit)} className="space-y-3.5">
            <FormField
              control={emailForm.control}
              name="identifier"
              render={({ field }) => (
                <FormItem className="space-y-1">
                  <FormLabel className="text-xs font-semibold">Email Address</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      className="h-10"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="text-xs" />
                </FormItem>
              )}
            />
            <FormField
              control={emailForm.control}
              name="password"
              render={({ field }) => (
                <FormItem className="space-y-1">
                  <div className="flex justify-between items-center">
                    <FormLabel className="text-xs font-semibold">Password</FormLabel>
                    <button
                      type="button"
                      onClick={onForgotPassword}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Forgot Password?
                    </button>
                  </div>
                  <FormControl>
                    <div className="relative">
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        className="h-10 pr-10"
                        {...field}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground transition-colors"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </FormControl>
                  <FormMessage className="text-xs" />
                </FormItem>
              )}
            />
            <Button
              type="submit"
              className="w-full h-11 rounded-xl font-bold text-sm shadow-md active:scale-[0.98] transition-transform"
              disabled={isLoading}
            >
              {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isLoading ? 'Signing In...' : 'Sign In'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeviceApprovalOpen(true)}
              className="w-full h-10 rounded-xl font-semibold text-xs gap-2 border-indigo-500/35 hover:bg-indigo-500/10"
            >
              <Smartphone className="h-3.5 w-3.5 text-indigo-500" />
              Approve From Another Logged-In Device
            </Button>
          </form>
        </Form>
      ) : phoneStep === 'enter_code' ? (
        <OtpVerificationPanel
          title="Enter 6-Digit SMS Code"
          description={`Enter the 6-digit code sent via ${deliveryChannel === 'whatsapp' ? 'WhatsApp' : 'SMS'} to sign in to Lonkind.`}
          email={phoneForOtp}
          code={otpCode}
          onCodeChange={(val) => {
            setOtpCode(val);
            if (phoneError) setPhoneError(null);
          }}
          onVerify={handleVerifyPhoneCode}
          onResend={async () => {
            const ok = await dispatchPhoneOtp(phoneForOtp);
            return ok ? 60 : 0;
          }}
          isVerifying={isLoading}
          isResending={isLoading}
          errorMessage={phoneError}
          initialCooldownSeconds={60}
          expiresLabel="Code expires in 5 minutes"
          verifyButtonLabel="Verify & Sign In"
          backLabel="Change phone number"
          onBack={() => {
            setPhoneStep('enter_phone');
            setPhoneError(null);
            setOtpCode('');
          }}
          icon={<Phone className="h-7 w-7" />}
        />
      ) : (
        <form onSubmit={handlePhoneSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="signin-phone-input" className="text-xs font-semibold">
              Phone Number
            </Label>
            <div className="flex gap-2">
              <Select value={countryCode} onValueChange={setCountryCode}>
                <SelectTrigger className="w-[108px] h-10 text-xs shrink-0" aria-label="Country code">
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
                id="signin-phone-input"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="801 234 5678"
                value={phoneInput}
                onChange={(e) => {
                  setPhoneInput(e.target.value);
                  if (phoneError) setPhoneError(null);
                  if (phoneNoAccount) setPhoneNoAccount(false);
                }}
                className="h-10 flex-1"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground font-medium">Receive code via:</span>
            <div className="inline-flex rounded-lg border border-border/60 bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setDeliveryChannel('sms')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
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
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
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
            <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 space-y-2">
              <p className="text-xs font-medium text-destructive">{phoneError}</p>
              {phoneNoAccount && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={onShowSignUp}
                  className="w-full h-8 text-xs font-bold rounded-lg"
                >
                  No account? Go to Sign Up →
                </Button>
              )}
            </div>
          )}

          <Button
            type="submit"
            className="w-full h-11 rounded-xl font-bold text-sm shadow-md active:scale-[0.98] transition-transform"
            disabled={isLoading || phoneInput.replace(/\D/g, '').length < 6}
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isLoading ? 'Sending Code...' : 'Send 6-Digit Code'}
          </Button>
        </form>
      )}

      <p className="text-center text-sm text-muted-foreground pt-1">
        Don&apos;t have an account?{' '}
        <button
          type="button"
          onClick={onShowSignUp}
          className="font-semibold text-primary hover:underline"
        >
          Sign Up
        </button>
      </p>

      <DeviceApprovalSignInDialog
        open={deviceApprovalOpen}
        onOpenChange={setDeviceApprovalOpen}
        initialIdentifier={emailForm.getValues('identifier')}
        purpose="new_device_login"
        onSuccess={onSignIn}
      />
    </div>
  );
}
