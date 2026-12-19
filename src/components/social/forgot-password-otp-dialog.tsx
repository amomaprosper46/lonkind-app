'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Smartphone,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import { LONKIND_PASSWORD_HINT, validateLonkindPassword } from '@/lib/password-policy';
import {
  completePasswordResetWithGrant,
  OtpClientError,
  requestEmailOtp,
  verifyEmailOtp,
} from '@/lib/email-otp-client';
import { OtpVerificationPanel } from './otp-verification-panel';
import { DeviceApprovalSignInDialog } from './device-approval-signin-dialog';

type Step = 'email' | 'otp' | 'password' | 'done';

export interface ForgotPasswordOtpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialEmail?: string;
}

/**
 * 3-step Forgot Password flow powered strictly by Lonkind 6-digit numerical OTPs via Resend.
 * Never sends password reset links.
 */
export function ForgotPasswordOtpDialog({
  open,
  onOpenChange,
  initialEmail = '',
}: ForgotPasswordOtpDialogProps) {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(initialEmail);
  const [requestId, setRequestId] = useState<string | undefined>(undefined);
  const [otpCode, setOtpCode] = useState('');
  const [grantToken, setGrantToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(60);

  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [deviceApprovalOpen, setDeviceApprovalOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setStep('email');
      setEmail(initialEmail || '');
      setRequestId(undefined);
      setOtpCode('');
      setGrantToken('');
      setNewPassword('');
      setConfirmPassword('');
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setCooldownSeconds(60);
      setIsSending(false);
      setIsVerifying(false);
      setIsResetting(false);
      setErrorMessage(null);
      setInfoMessage(null);
    } else if (initialEmail && !email) {
      setEmail(initialEmail);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialEmail]);

  const handleRequestCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMessage(null);
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    setIsSending(true);
    try {
      const res = await requestEmailOtp({
        purpose: 'forgot_password',
        email: trimmed,
      });
      setEmail(trimmed);
      setRequestId(res.requestId);
      setOtpCode('');
      setCooldownSeconds(res.cooldownSeconds || 60);
      setInfoMessage(
        res.message ||
          'If an account exists for that email address, we have sent a 6-digit verification code.'
      );
      setStep('otp');
    } catch (err: any) {
      const msg = safeErrorMessage(
        err,
        'We could not send a verification code right now. Please try again.'
      );
      setErrorMessage(msg);
      if (err instanceof OtpClientError && err.retryAfterSeconds) {
        setCooldownSeconds(err.retryAfterSeconds);
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleResendCode = async (): Promise<number | void> => {
    setErrorMessage(null);
    setIsSending(true);
    try {
      const res = await requestEmailOtp({
        purpose: 'forgot_password',
        email: email.trim().toLowerCase(),
      });
      setRequestId(res.requestId);
      setOtpCode('');
      toast({
        title: 'Verification Code Sent',
        description:
          res.message ||
          'If an account exists for that email address, a fresh 6-digit code has been sent.',
      });
      return res.cooldownSeconds || 60;
    } catch (err: any) {
      const msg = safeErrorMessage(
        err,
        'Could not resend your verification code right now. Please try again.'
      );
      setErrorMessage(msg);
      if (err instanceof OtpClientError && err.retryAfterSeconds) {
        return err.retryAfterSeconds;
      }
      return 0;
    } finally {
      setIsSending(false);
    }
  };

  const handleVerifyOtp = async (code: string) => {
    setErrorMessage(null);
    setIsVerifying(true);
    try {
      const res = await verifyEmailOtp({
        purpose: 'forgot_password',
        email: email.trim().toLowerCase(),
        code,
        requestId,
      });
      setGrantToken(res.grantToken);
      setStep('password');
    } catch (err: any) {
      setErrorMessage(
        safeErrorMessage(
          err,
          'Invalid or expired 6-digit verification code. Please check the code or request a new one.'
        )
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const pwCheck = validateLonkindPassword(newPassword);
    if (!pwCheck.valid) {
      setErrorMessage(pwCheck.error || LONKIND_PASSWORD_HINT);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please re-enter both fields.');
      return;
    }

    setIsResetting(true);
    try {
      await completePasswordResetWithGrant({
        grantToken,
        newPassword,
        confirmPassword,
      });
      setGrantToken('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('done');
      toast({
        title: 'Password Updated',
        description: 'You can now sign in with your new Lonkind password.',
      });
    } catch (err: any) {
      const msg = safeErrorMessage(
        err,
        'Could not update your password. Your verification session may have expired.'
      );
      setErrorMessage(msg);
      if (err instanceof OtpClientError && err.status === 400 && /expired|used/i.test(msg)) {
        setGrantToken('');
      }
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md rounded-2xl">
        {step === 'email' && (
          <form onSubmit={handleRequestCode} className="space-y-4">
            <DialogHeader className="text-left space-y-1.5">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <KeyRound className="h-5 w-5" />
                </div>
                <DialogTitle className="text-lg font-extrabold">Reset Your Password</DialogTitle>
              </div>
              <DialogDescription className="text-xs sm:text-sm">
                Enter the email address on your Lonkind account. We&apos;ll send a 6-digit
                verification code to confirm your identity.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 py-1">
              <Label htmlFor="forgot-password-email" className="text-xs font-semibold">
                Email Address
              </Label>
              <Input
                id="forgot-password-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="you@example.com"
                className="h-11 rounded-xl"
                autoFocus
              />
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-600 dark:text-rose-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <DialogFooter className="gap-2 sm:gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isSending}
                className="rounded-xl"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSending || !email.trim()}
                className="rounded-xl font-bold gap-2"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="h-4 w-4" />
                )}
                {isSending ? 'Sending Code...' : 'Send 6-Digit Code'}
              </Button>
            </DialogFooter>

            <div className="pt-2 border-t border-border/50">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDeviceApprovalOpen(true)}
                className="w-full h-9 rounded-xl text-xs font-semibold text-indigo-500 hover:text-indigo-400 hover:bg-indigo-500/10 gap-1.5"
              >
                <Smartphone className="h-3.5 w-3.5" />
                Already signed in on another phone? Approve via Lonkind notification
              </Button>
            </div>
          </form>
        )}

        {step === 'otp' && (
          <div className="pt-1">
            <DialogHeader className="sr-only">
              <DialogTitle>Enter 6-Digit Recovery Code</DialogTitle>
              <DialogDescription>
                Enter the 6-digit verification code sent to your email address.
              </DialogDescription>
            </DialogHeader>
            <OtpVerificationPanel
              title="Enter 6-Digit Recovery Code"
              description={
                infoMessage ||
                'If an account exists for that email address, enter the 6-digit code we sent to your inbox.'
              }
              email={email}
              code={otpCode}
              onCodeChange={(val) => {
                setOtpCode(val);
                if (errorMessage) setErrorMessage(null);
              }}
              onVerify={handleVerifyOtp}
              onResend={handleResendCode}
              isVerifying={isVerifying}
              isResending={isSending}
              errorMessage={errorMessage}
              initialCooldownSeconds={cooldownSeconds}
              expiresLabel="Code expires in 10 minutes • Never share this code"
              verifyButtonLabel="Verify Recovery Code"
              backLabel="Use a different email address"
              onBack={() => {
                setErrorMessage(null);
                setOtpCode('');
                setStep('email');
              }}
            />
          </div>
        )}

        {step === 'password' && (
          <form onSubmit={handleCompleteReset} className="space-y-4">
            <DialogHeader className="text-left space-y-1.5">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <Lock className="h-5 w-5" />
                </div>
                <DialogTitle className="text-lg font-extrabold">Create New Password</DialogTitle>
              </div>
              <DialogDescription className="text-xs sm:text-sm">
                Code verified! Choose a strong new password (8+ characters with an uppercase letter,
                lowercase letter, and number). All existing signed-in sessions will be signed out.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="reset-new-password" className="text-xs font-semibold">
                  New Password
                </Label>
                <div className="relative">
                  <Input
                    id="reset-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Minimum 8 characters"
                    className="h-11 pr-10 rounded-xl"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground"
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reset-confirm-password" className="text-xs font-semibold">
                  Confirm New Password
                </Label>
                <div className="relative">
                  <Input
                    id="reset-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Re-enter your new password"
                    className="h-11 pr-10 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground"
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-600 dark:text-rose-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <DialogFooter className="gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setErrorMessage(null);
                  setStep('email');
                }}
                disabled={isResetting}
                className="rounded-xl"
              >
                Start Over
              </Button>
              <Button
                type="submit"
                disabled={isResetting || newPassword.length < 8 || !confirmPassword}
                className="rounded-xl font-bold gap-2"
              >
                {isResetting && <Loader2 className="h-4 w-4 animate-spin" />}
                {isResetting ? 'Updating Password...' : 'Save New Password'}
              </Button>
            </DialogFooter>
          </form>
        )}

        {step === 'done' && (
          <div className="flex flex-col items-center text-center py-4 space-y-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div className="space-y-1.5">
              <DialogTitle className="text-xl font-extrabold">Password Updated</DialogTitle>
              <DialogDescription className="text-xs sm:text-sm max-w-sm">
                Your Lonkind password has been changed securely, previous sessions have been signed
                out, and a security alert was sent to your email.
              </DialogDescription>
            </div>
            <Button
              type="button"
              onClick={() => onOpenChange(false)}
              className="w-full h-11 rounded-xl font-bold"
            >
              Return to Sign In
            </Button>
          </div>
        )}
      </DialogContent>
      <DeviceApprovalSignInDialog
        open={deviceApprovalOpen}
        onOpenChange={setDeviceApprovalOpen}
        initialIdentifier={email}
        purpose="password_recovery"
        onSuccess={() => onOpenChange(false)}
      />
    </Dialog>
  );
}
