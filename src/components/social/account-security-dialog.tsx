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
  ShieldCheck,
} from 'lucide-react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signOut,
} from 'firebase/auth';
import { auth } from '@/lib/firebase';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import { validateStrictGmail } from '@/lib/gmail-validation';
import { LONKIND_PASSWORD_HINT, validateLonkindPassword } from '@/lib/password-policy';
import {
  completeEmailChangeWithGrant,
  completePasswordChangeWithGrant,
  OtpClientError,
  requestEmailOtp,
  verifyEmailOtp,
} from '@/lib/email-otp-client';
import { OtpVerificationPanel } from './otp-verification-panel';

export interface AccountSecurityDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTab?: 'password' | 'email' | 'verify';
}

type PasswordStep = 'reauth' | 'otp' | 'new_password' | 'done';
type EmailStep = 'reauth' | 'otp' | 'done';
type VerifyStep = 'idle' | 'otp' | 'done';

/**
 * Unified Account Security modal powered by Firebase reauthentication + Lonkind 6-digit Email OTPs.
 * Supports Password Change, Email Address Change, and 2FA/Security Verification without reset links.
 */
export function AccountSecurityDialog({
  open,
  onOpenChange,
  defaultTab = 'password',
}: AccountSecurityDialogProps) {
  const [activeTab, setActiveTab] = useState<'password' | 'email' | 'verify'>(defaultTab);

  // Password Change state
  const [pwStep, setPwStep] = useState<PasswordStep>('reauth');
  const [pwCurrentPassword, setPwCurrentPassword] = useState('');
  const [showPwCurrent, setShowPwCurrent] = useState(false);
  const [pwRequestId, setPwRequestId] = useState<string | undefined>();
  const [pwOtp, setPwOtp] = useState('');
  const [pwGrantToken, setPwGrantToken] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [showPwNew, setShowPwNew] = useState(false);
  const [showPwConfirm, setShowPwConfirm] = useState(false);
  const [pwCooldown, setPwCooldown] = useState(60);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  // Email Change state
  const [emStep, setEmStep] = useState<EmailStep>('reauth');
  const [emCurrentPassword, setEmCurrentPassword] = useState('');
  const [showEmCurrent, setShowEmCurrent] = useState(false);
  const [emNewEmail, setEmNewEmail] = useState('');
  const [emRequestId, setEmRequestId] = useState<string | undefined>();
  const [emOtp, setEmOtp] = useState('');
  const [emCooldown, setEmCooldown] = useState(60);
  const [emBusy, setEmBusy] = useState(false);
  const [emError, setEmError] = useState<string | null>(null);
  const [emFinalEmail, setEmFinalEmail] = useState('');

  // 2FA / Security Check state
  const [vStep, setVStep] = useState<VerifyStep>('idle');
  const [vRequestId, setVRequestId] = useState<string | undefined>();
  const [vOtp, setVOtp] = useState('');
  const [vCooldown, setVCooldown] = useState(60);
  const [vBusy, setVBusy] = useState(false);
  const [vError, setVError] = useState<string | null>(null);

  const currentUser = auth.currentUser;
  const hasPasswordProvider = Boolean(
    currentUser?.providerData?.some((p) => p.providerId === 'password')
  );
  const hasGoogleProvider = Boolean(
    currentUser?.providerData?.some((p) => p.providerId === 'google.com')
  );

  useEffect(() => {
    if (!open) {
      setActiveTab(defaultTab);
      setPwStep('reauth');
      setPwCurrentPassword('');
      setPwRequestId(undefined);
      setPwOtp('');
      setPwGrantToken('');
      setPwNew('');
      setPwConfirm('');
      setPwError(null);
      setPwBusy(false);

      setEmStep('reauth');
      setEmCurrentPassword('');
      setEmNewEmail('');
      setEmRequestId(undefined);
      setEmOtp('');
      setEmError(null);
      setEmBusy(false);
      setEmFinalEmail('');

      setVStep('idle');
      setVRequestId(undefined);
      setVOtp('');
      setVError(null);
      setVBusy(false);
    }
  }, [open, defaultTab]);

  const performReauthentication = async (passwordInput: string): Promise<void> => {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in again to continue.');

    if (hasPasswordProvider && user.email) {
      if (!passwordInput) {
        throw new Error('Please enter your current password to confirm your identity.');
      }
      const cred = EmailAuthProvider.credential(user.email, passwordInput);
      await reauthenticateWithCredential(user, cred);
    } else if (hasGoogleProvider) {
      await reauthenticateWithPopup(user, new GoogleAuthProvider());
    }
    // Force token refresh so `auth_time` is fresh for server-side 15-minute reauth check
    await user.getIdToken(true);
  };

  // --- Password Change handlers ---
  const handleStartPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    const user = auth.currentUser;
    if (!user?.email) {
      setPwError('No email address is linked to this account.');
      return;
    }

    setPwBusy(true);
    try {
      await performReauthentication(pwCurrentPassword);
      const res = await requestEmailOtp({
        purpose: 'password_change',
        user,
      });
      setPwRequestId(res.requestId);
      setPwOtp('');
      setPwCooldown(res.cooldownSeconds || 60);
      setPwStep('otp');
      toast({
        title: '6-Digit Code Sent',
        description: `We sent a security code to ${user.email}.`,
      });
    } catch (err: any) {
      setPwError(
        safeErrorMessage(
          err,
          'Could not verify your current password or send your 6-digit code. Please try again.'
        )
      );
    } finally {
      setPwBusy(false);
    }
  };

  const handleResendPasswordOtp = async (): Promise<number | void> => {
    const user = auth.currentUser;
    if (!user) return 0;
    setPwError(null);
    setPwBusy(true);
    try {
      const res = await requestEmailOtp({ purpose: 'password_change', user });
      setPwRequestId(res.requestId);
      setPwOtp('');
      toast({ title: 'Code Resent', description: 'Check your inbox for your new 6-digit code.' });
      return res.cooldownSeconds || 60;
    } catch (err: any) {
      setPwError(safeErrorMessage(err));
      if (err instanceof OtpClientError && err.retryAfterSeconds) return err.retryAfterSeconds;
      return 0;
    } finally {
      setPwBusy(false);
    }
  };

  const handleVerifyPasswordOtp = async (code: string) => {
    const user = auth.currentUser;
    if (!user) return;
    setPwError(null);
    setPwBusy(true);
    try {
      const res = await verifyEmailOtp({
        purpose: 'password_change',
        user,
        code,
        requestId: pwRequestId,
      });
      setPwGrantToken(res.grantToken);
      setPwStep('new_password');
    } catch (err: any) {
      setPwError(safeErrorMessage(err, 'Invalid or expired 6-digit code.'));
    } finally {
      setPwBusy(false);
    }
  };

  const handleFinishPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) return;
    setPwError(null);

    const pwCheck = validateLonkindPassword(pwNew);
    if (!pwCheck.valid) {
      setPwError(pwCheck.error || LONKIND_PASSWORD_HINT);
      return;
    }
    if (pwNew !== pwConfirm) {
      setPwError('Passwords do not match.');
      return;
    }

    setPwBusy(true);
    try {
      await completePasswordChangeWithGrant({
        user,
        grantToken: pwGrantToken,
        newPassword: pwNew,
        confirmPassword: pwConfirm,
      });
      setPwGrantToken('');
      setPwNew('');
      setPwConfirm('');
      setPwCurrentPassword('');
      setPwStep('done');
      toast({
        title: 'Password Changed',
        description: 'Your password was updated and existing sessions were revoked.',
      });
    } catch (err: any) {
      setPwError(safeErrorMessage(err, 'Could not update your password right now.'));
    } finally {
      setPwBusy(false);
    }
  };

  // --- Email Change handlers ---
  const handleStartEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmError(null);
    const user = auth.currentUser;
    if (!user) {
      setEmError('Please sign in again to continue.');
      return;
    }

    const gmailCheck = validateStrictGmail(emNewEmail);
    if (!gmailCheck.valid) {
      setEmError(gmailCheck.error || 'Please enter a valid @gmail.com address.');
      return;
    }
    if (user.email && gmailCheck.normalizedEmail === user.email.toLowerCase()) {
      setEmError('Please enter a different @gmail.com address from your current email.');
      return;
    }

    setEmBusy(true);
    try {
      await performReauthentication(emCurrentPassword);
      const res = await requestEmailOtp({
        purpose: 'email_change',
        user,
        newEmail: gmailCheck.normalizedEmail,
      });
      setEmNewEmail(gmailCheck.normalizedEmail);
      setEmRequestId(res.requestId);
      setEmOtp('');
      setEmCooldown(res.cooldownSeconds || 60);
      setEmStep('otp');
      toast({
        title: '6-Digit Code Sent',
        description: `We sent a verification code to ${gmailCheck.normalizedEmail}.`,
      });
    } catch (err: any) {
      setEmError(
        safeErrorMessage(
          err,
          'Could not verify your identity or send the verification code. Please try again.'
        )
      );
    } finally {
      setEmBusy(false);
    }
  };

  const handleResendEmailOtp = async (): Promise<number | void> => {
    const user = auth.currentUser;
    if (!user) return 0;
    setEmError(null);
    setEmBusy(true);
    try {
      const res = await requestEmailOtp({
        purpose: 'email_change',
        user,
        newEmail: emNewEmail,
      });
      setEmRequestId(res.requestId);
      setEmOtp('');
      toast({ title: 'Code Resent', description: `Fresh 6-digit code sent to ${emNewEmail}.` });
      return res.cooldownSeconds || 60;
    } catch (err: any) {
      setEmError(safeErrorMessage(err));
      if (err instanceof OtpClientError && err.retryAfterSeconds) return err.retryAfterSeconds;
      return 0;
    } finally {
      setEmBusy(false);
    }
  };

  const handleVerifyAndApplyEmailChange = async (code: string) => {
    const user = auth.currentUser;
    if (!user) return;
    setEmError(null);
    setEmBusy(true);
    try {
      const verifyRes = await verifyEmailOtp({
        purpose: 'email_change',
        user,
        newEmail: emNewEmail,
        code,
        requestId: emRequestId,
      });
      const applyRes = await completeEmailChangeWithGrant({
        user,
        grantToken: verifyRes.grantToken,
      });
      setEmFinalEmail(applyRes.email || emNewEmail);
      setEmCurrentPassword('');
      setEmStep('done');
      toast({
        title: 'Gmail Address Updated',
        description: `Your account email is now ${applyRes.email || emNewEmail}.`,
      });
    } catch (err: any) {
      setEmError(safeErrorMessage(err, 'Invalid or expired 6-digit code.'));
    } finally {
      setEmBusy(false);
    }
  };

  // --- 2FA / Security Check handlers ---
  const handleSend2faCode = async (): Promise<number | void> => {
    const user = auth.currentUser;
    if (!user?.email) {
      setVError('No email address is linked to this account.');
      return 0;
    }
    setVError(null);
    setVBusy(true);
    try {
      const res = await requestEmailOtp({ purpose: 'two_factor_auth', user });
      setVRequestId(res.requestId);
      setVOtp('');
      setVCooldown(res.cooldownSeconds || 60);
      setVStep('otp');
      toast({
        title: 'Security Code Sent',
        description: `We sent a 6-digit 2FA code to ${user.email}.`,
      });
      return res.cooldownSeconds || 60;
    } catch (err: any) {
      setVError(safeErrorMessage(err));
      if (err instanceof OtpClientError && err.retryAfterSeconds) return err.retryAfterSeconds;
      return 0;
    } finally {
      setVBusy(false);
    }
  };

  const handleVerify2faCode = async (code: string) => {
    const user = auth.currentUser;
    if (!user) return;
    setVError(null);
    setVBusy(true);
    try {
      await verifyEmailOtp({
        purpose: 'two_factor_auth',
        user,
        code,
        requestId: vRequestId,
      });
      setVStep('done');
      toast({
        title: 'Security Verified',
        description: 'Your 6-digit email security check succeeded.',
      });
    } catch (err: any) {
      setVError(safeErrorMessage(err, 'Invalid or expired 6-digit code.'));
    } finally {
      setVBusy(false);
    }
  };

  const handleSignOutAfterSecurityChange = async () => {
    onOpenChange(false);
    await signOut(auth).catch(() => {});
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto rounded-2xl">
        <DialogHeader className="text-left space-y-1">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <DialogTitle className="text-lg font-extrabold">Account Security &amp; OTP</DialogTitle>
          </div>
          <DialogDescription className="text-xs sm:text-sm">
            Protected by Lonkind 6-digit numerical email verification codes and recent
            reauthentication.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'password' | 'email' | 'verify')}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-3 rounded-xl">
            <TabsTrigger value="password" className="text-xs font-semibold">
              Password
            </TabsTrigger>
            <TabsTrigger value="email" className="text-xs font-semibold">
              Email
            </TabsTrigger>
            <TabsTrigger value="verify" className="text-xs font-semibold">
              2FA Check
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: CHANGE PASSWORD */}
          <TabsContent value="password" className="pt-3 space-y-4">
            {pwStep === 'reauth' && (
              <form onSubmit={handleStartPasswordChange} className="space-y-3.5">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  To change your password, confirm your identity first. We&apos;ll send a 6-digit
                  security code to{' '}
                  <strong className="text-foreground">{currentUser?.email || 'your email'}</strong>.
                </p>

                {hasPasswordProvider && (
                  <div className="space-y-1.5">
                    <Label htmlFor="sec-pw-current" className="text-xs font-semibold">
                      Current Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="sec-pw-current"
                        type={showPwCurrent ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={pwCurrentPassword}
                        onChange={(e) => {
                          setPwCurrentPassword(e.target.value);
                          if (pwError) setPwError(null);
                        }}
                        placeholder="Enter current password"
                        className="h-10 pr-10 rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwCurrent((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                        aria-label={showPwCurrent ? 'Hide password' : 'Show password'}
                      >
                        {showPwCurrent ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {pwError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-600 dark:text-rose-300"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{pwError}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={pwBusy || (hasPasswordProvider && !pwCurrentPassword)}
                  className="w-full h-11 rounded-xl font-bold gap-2"
                >
                  {pwBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                  {pwBusy ? 'Verifying & Sending Code...' : 'Confirm & Send 6-Digit Code'}
                </Button>
              </form>
            )}

            {pwStep === 'otp' && (
              <OtpVerificationPanel
                title="Confirm Password Change"
                description="Enter the 6-digit security code we sent to your email address."
                email={currentUser?.email}
                code={pwOtp}
                onCodeChange={(v) => {
                  setPwOtp(v);
                  if (pwError) setPwError(null);
                }}
                onVerify={handleVerifyPasswordOtp}
                onResend={handleResendPasswordOtp}
                isVerifying={pwBusy}
                isResending={pwBusy}
                errorMessage={pwError}
                initialCooldownSeconds={pwCooldown}
                expiresLabel="Code expires in 5 minutes • Never share this code"
                verifyButtonLabel="Verify Security Code"
                backLabel="Go Back"
                onBack={() => {
                  setPwError(null);
                  setPwStep('reauth');
                }}
              />
            )}

            {pwStep === 'new_password' && (
              <form onSubmit={handleFinishPasswordChange} className="space-y-3.5">
                <p className="text-xs text-muted-foreground">
                  Code verified! Enter your new Lonkind password (8+ characters with an uppercase
                  letter, lowercase letter, and number).
                </p>

                <div className="space-y-1.5">
                  <Label htmlFor="sec-pw-new" className="text-xs font-semibold">
                    New Password
                  </Label>
                  <div className="relative">
                    <Input
                      id="sec-pw-new"
                      type={showPwNew ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={pwNew}
                      onChange={(e) => {
                        setPwNew(e.target.value);
                        if (pwError) setPwError(null);
                      }}
                      placeholder="Minimum 8 characters"
                      className="h-10 pr-10 rounded-xl"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowPwNew((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                      aria-label={showPwNew ? 'Hide password' : 'Show password'}
                    >
                      {showPwNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="sec-pw-confirm" className="text-xs font-semibold">
                    Confirm New Password
                  </Label>
                  <div className="relative">
                    <Input
                      id="sec-pw-confirm"
                      type={showPwConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={pwConfirm}
                      onChange={(e) => {
                        setPwConfirm(e.target.value);
                        if (pwError) setPwError(null);
                      }}
                      placeholder="Re-enter new password"
                      className="h-10 pr-10 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPwConfirm((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                      aria-label={showPwConfirm ? 'Hide password' : 'Show password'}
                    >
                      {showPwConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {pwError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-600 dark:text-rose-300"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{pwError}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={pwBusy || pwNew.length < 8 || !pwConfirm}
                  className="w-full h-11 rounded-xl font-bold gap-2"
                >
                  {pwBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                  {pwBusy ? 'Updating Password...' : 'Save New Password'}
                </Button>
              </form>
            )}

            {pwStep === 'done' && (
              <div className="flex flex-col items-center text-center py-3 space-y-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <h4 className="font-extrabold text-base">Password Updated</h4>
                <p className="text-xs text-muted-foreground max-w-sm">
                  Your password has been updated securely, a confirmation email was sent, and
                  previous sessions have been revoked. Please sign in again with your new password.
                </p>
                <Button
                  type="button"
                  onClick={handleSignOutAfterSecurityChange}
                  className="w-full h-10 rounded-xl font-bold"
                >
                  Sign In Again
                </Button>
              </div>
            )}
          </TabsContent>

          {/* TAB 2: CHANGE EMAIL ADDRESS */}
          <TabsContent value="email" className="pt-3 space-y-4">
            {emStep === 'reauth' && (
              <form onSubmit={handleStartEmailChange} className="space-y-3.5">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Current email:{' '}
                  <strong className="text-foreground">{currentUser?.email || 'Not set'}</strong>.
                  Enter your new <strong className="text-foreground">@gmail.com</strong> address and
                  confirm your identity. We&apos;ll send a 6-digit code to the new Gmail inbox.
                </p>

                <div className="space-y-1.5">
                  <Label htmlFor="sec-em-new" className="text-xs font-semibold">
                    New Gmail Address
                  </Label>
                  <Input
                    id="sec-em-new"
                    type="email"
                    autoComplete="email"
                    value={emNewEmail}
                    onChange={(e) => {
                      setEmNewEmail(e.target.value);
                      if (emError) setEmError(null);
                    }}
                    placeholder="newname@gmail.com"
                    className="h-10 rounded-xl"
                  />
                </div>

                {hasPasswordProvider && (
                  <div className="space-y-1.5">
                    <Label htmlFor="sec-em-current" className="text-xs font-semibold">
                      Current Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="sec-em-current"
                        type={showEmCurrent ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={emCurrentPassword}
                        onChange={(e) => {
                          setEmCurrentPassword(e.target.value);
                          if (emError) setEmError(null);
                        }}
                        placeholder="Confirm your current password"
                        className="h-10 pr-10 rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => setShowEmCurrent((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                        aria-label={showEmCurrent ? 'Hide password' : 'Show password'}
                      >
                        {showEmCurrent ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {emError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-600 dark:text-rose-300"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{emError}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={emBusy || !emNewEmail.trim() || (hasPasswordProvider && !emCurrentPassword)}
                  className="w-full h-11 rounded-xl font-bold gap-2"
                >
                  {emBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="h-4 w-4" />
                  )}
                  {emBusy ? 'Sending Code...' : 'Send 6-Digit Code to New Gmail'}
                </Button>
              </form>
            )}

            {emStep === 'otp' && (
              <OtpVerificationPanel
                title="Verify New Gmail Address"
                description="Enter the 6-digit verification code we sent to your new Gmail address to complete the change."
                email={emNewEmail}
                code={emOtp}
                onCodeChange={(v) => {
                  setEmOtp(v);
                  if (emError) setEmError(null);
                }}
                onVerify={handleVerifyAndApplyEmailChange}
                onResend={handleResendEmailOtp}
                isVerifying={emBusy}
                isResending={emBusy}
                errorMessage={emError}
                initialCooldownSeconds={emCooldown}
                expiresLabel="Code expires in 10 minutes • Never share this code"
                verifyButtonLabel="Verify & Update Email"
                backLabel="Change email address"
                onBack={() => {
                  setEmError(null);
                  setEmStep('reauth');
                }}
              />
            )}

            {emStep === 'done' && (
              <div className="flex flex-col items-center text-center py-3 space-y-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <h4 className="font-extrabold text-base">Email Updated</h4>
                <p className="text-xs text-muted-foreground max-w-sm">
                  Your account email has been updated to{' '}
                  <strong className="text-foreground">{emFinalEmail}</strong>, security notices
                  were sent to both addresses, and previous sessions were signed out.
                </p>
                <Button
                  type="button"
                  onClick={handleSignOutAfterSecurityChange}
                  className="w-full h-10 rounded-xl font-bold"
                >
                  Sign In With New Email
                </Button>
              </div>
            )}
          </TabsContent>

          {/* TAB 3: 2FA / SECURITY VERIFICATION */}
          <TabsContent value="verify" className="pt-3 space-y-4">
            {vStep === 'idle' && (
              <div className="space-y-3.5 text-center py-2">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-bold text-sm">Email Two-Factor Verification</h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Verify your session or confirm a sensitive account action with a short-lived
                    6-digit numerical code sent to{' '}
                    <strong className="text-foreground">{currentUser?.email || 'your email'}</strong>.
                  </p>
                </div>

                {vError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-left text-xs text-rose-600 dark:text-rose-300"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{vError}</span>
                  </div>
                )}

                <Button
                  type="button"
                  onClick={handleSend2faCode}
                  disabled={vBusy || !currentUser?.email}
                  className="w-full h-11 rounded-xl font-bold gap-2"
                >
                  {vBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="h-4 w-4" />
                  )}
                  {vBusy ? 'Sending 6-Digit Code...' : 'Send 6-Digit 2FA Code'}
                </Button>
              </div>
            )}

            {vStep === 'otp' && (
              <OtpVerificationPanel
                title="Two-Factor Security Check"
                description="Enter the 6-digit numerical code we sent to your email address."
                email={currentUser?.email}
                code={vOtp}
                onCodeChange={(v) => {
                  setVOtp(v);
                  if (vError) setVError(null);
                }}
                onVerify={handleVerify2faCode}
                onResend={handleSend2faCode}
                isVerifying={vBusy}
                isResending={vBusy}
                errorMessage={vError}
                initialCooldownSeconds={vCooldown}
                expiresLabel="Code expires in 5 minutes • Never share this code"
                verifyButtonLabel="Verify 2FA Code"
              />
            )}

            {vStep === 'done' && (
              <div className="flex flex-col items-center text-center py-3 space-y-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <h4 className="font-extrabold text-base">Identity Verified</h4>
                <p className="text-xs text-muted-foreground max-w-sm">
                  Your 6-digit two-factor verification code was validated successfully.
                </p>
                <Button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="w-full h-10 rounded-xl font-bold"
                >
                  Done
                </Button>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
