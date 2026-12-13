'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Smartphone,
  XCircle,
  KeyRound,
} from 'lucide-react';
import { signInWithCustomToken } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import {
  detectClientDeviceLabelAsync,
  getOrCreateClientDeviceId,
} from '@/lib/device-identity';

interface DeviceApprovalSignInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialIdentifier?: string;
  purpose?: 'new_device_login' | 'password_recovery';
  onSuccess?: () => void;
}

type Step = 'identify' | 'waiting' | 'denied' | 'expired';

export function DeviceApprovalSignInDialog({
  open,
  onOpenChange,
  initialIdentifier = '',
  purpose = 'new_device_login',
  onSuccess,
}: DeviceApprovalSignInDialogProps) {
  const [step, setStep] = useState<Step>('identify');
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [requestId, setRequestId] = useState('');
  const [pollSecret, setPollSecret] = useState('');
  const [matchNumber, setMatchNumber] = useState('');
  const [targetDeviceName, setTargetDeviceName] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isVerifyingCode, setIsVerifyingCode] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const completingRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setStep('identify');
      setIdentifier(initialIdentifier || '');
      setRequestId('');
      setPollSecret('');
      setMatchNumber('');
      setTargetDeviceName(null);
      setCodeInput('');
      setErrorMessage(null);
      setIsSending(false);
      setIsVerifyingCode(false);
      setSecondsLeft(300);
      completingRef.current = false;
    } else if (initialIdentifier && !identifier) {
      setIdentifier(initialIdentifier);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialIdentifier]);

  // Countdown timer while waiting
  useEffect(() => {
    if (!open || step !== 'waiting') return;
    const iv = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setStep('expired');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(iv);
  }, [open, step]);

  // Poll every 3s for one-tap approval from the trusted device
  useEffect(() => {
    if (!open || step !== 'waiting' || !requestId || !pollSecret) return;
    let active = true;

    const pollOnce = async () => {
      if (!active || completingRef.current) return;
      try {
        const res = await fetch('/api/auth/device-approval/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestId, pollSecret }),
        });
        const data = await res.json().catch(() => null);
        if (!active || !data) return;

        if (data.status === 'approved' && data.customToken) {
          completingRef.current = true;
          await signInWithCustomToken(auth, data.customToken);
          toast({
            title: 'Approved on Your Trusted Device!',
            description: 'You are now signed in to Lonkind on this device.',
          });
          onOpenChange(false);
          onSuccess?.();
        } else if (data.status === 'denied' || data.status === 'locked') {
          setStep('denied');
        } else if (data.status === 'expired') {
          setStep('expired');
        }
      } catch {
        // Retry on next interval
      }
    };

    const timer = window.setInterval(pollOnce, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, step, requestId, pollSecret, onOpenChange, onSuccess]);

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const trimmed = identifier.trim();
    if (trimmed.length < 3) {
      setErrorMessage('Enter your Lonkind email address or @handle.');
      return;
    }

    setIsSending(true);
    try {
      const [callerDeviceId, callerDeviceModel] = [
        getOrCreateClientDeviceId(),
        await detectClientDeviceLabelAsync(),
      ];
      const res = await fetch('/api/auth/device-approval/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: trimmed,
          purpose,
          callerDeviceId,
          callerDeviceModel,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not send approval request.');
      }
      setRequestId(data.requestId);
      setPollSecret(data.pollSecret);
      setMatchNumber(data.matchNumber || '00');
      setTargetDeviceName(data.targetDeviceName ? String(data.targetDeviceName) : null);
      setSecondsLeft(Number(data.expiresInSeconds || 300));
      setCodeInput('');
      setStep('waiting');
    } catch (err: any) {
      setErrorMessage(safeErrorMessage(err, 'Could not send device approval request.'));
    } finally {
      setIsSending(false);
    }
  };

  const handleVerifySixDigitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = codeInput.replace(/\D/g, '');
    if (digits.length !== 6) {
      setErrorMessage('Enter the 6-digit code shown on your already signed-in device.');
      return;
    }

    setErrorMessage(null);
    setIsVerifyingCode(true);
    try {
      const res = await fetch('/api/auth/device-approval/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, pollSecret, code: digits }),
      });
      const data = await res.json().catch(() => null);
      if (data?.status === 'approved' && data?.customToken) {
        completingRef.current = true;
        await signInWithCustomToken(auth, data.customToken);
        toast({
          title: 'Verified via Trusted Device!',
          description: 'You are now signed in to Lonkind.',
        });
        onOpenChange(false);
        onSuccess?.();
        return;
      }
      if (data?.status === 'denied' || data?.status === 'locked') {
        setStep('denied');
        return;
      }
      if (data?.status === 'expired') {
        setStep('expired');
        return;
      }
      setErrorMessage(data?.error || 'Incorrect code. Please check your trusted device.');
    } catch (err: any) {
      setErrorMessage(safeErrorMessage(err, 'Could not verify code.'));
    } finally {
      setIsVerifyingCode(false);
    }
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-extrabold">
            <Smartphone className="h-5 w-5 text-indigo-500" />
            Approve From Another Device
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Already logged into Lonkind on another phone or computer? Send a live approval alert &amp;
            6-digit code straight to that device — no password needed.
          </DialogDescription>
        </DialogHeader>

        {step === 'identify' && (
          <form onSubmit={handleSendRequest} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="device-approval-id" className="text-xs font-semibold">
                Your Email Address or @handle
              </Label>
              <Input
                id="device-approval-id"
                type="text"
                autoComplete="username"
                placeholder="yourname@gmail.com or @handle"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                className="h-10"
              />
            </div>

            {errorMessage && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {errorMessage}
              </p>
            )}

            <Button type="submit" disabled={isSending} className="w-full h-10 rounded-xl font-bold gap-2">
              {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {isSending ? 'Sending Alert...' : 'Send Approval Notification'}
            </Button>
          </form>
        )}

        {step === 'waiting' && (
          <div className="space-y-4 pt-1">
            <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4 text-center space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
                {targetDeviceName
                  ? `Sent to Your ${targetDeviceName}`
                  : 'Check Your Signed-In Phone'}
              </p>
              <div className="inline-flex items-center justify-center h-14 w-20 rounded-2xl bg-background border-2 border-indigo-500 text-3xl font-black tracking-widest text-foreground shadow-sm">
                {matchNumber}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {targetDeviceName ? (
                  <>
                    We sent a login code &amp; approval alert to your other device:{' '}
                    <strong className="text-foreground">{targetDeviceName}</strong>. Confirm match
                    number <strong className="text-foreground">#{matchNumber}</strong> or enter the
                    6-digit code shown there below.
                  </>
                ) : (
                  <>
                    Confirm match number <strong className="text-foreground">#{matchNumber}</strong>{' '}
                    and tap <strong className="text-foreground">Approve Sign-In</strong> on your
                    other device, <span className="font-semibold text-foreground">OR</span> type the
                    6-digit code shown there below.
                  </>
                )}
              </p>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin text-indigo-400" />
                <span>Waiting for approval • Expires in {mins}:{secs}</span>
              </div>
            </div>

            <form onSubmit={handleVerifySixDigitCode} className="space-y-2.5">
              <Label htmlFor="device-approval-code" className="text-xs font-semibold flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                Or Enter 6-Digit Code From Your Trusted Phone
              </Label>
              <div className="flex gap-2">
                <Input
                  id="device-approval-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  value={codeInput}
                  onChange={(e) => {
                    setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (errorMessage) setErrorMessage(null);
                  }}
                  className="h-10 text-center text-base font-bold tracking-[0.35em]"
                />
                <Button
                  type="submit"
                  disabled={isVerifyingCode || codeInput.length !== 6}
                  className="h-10 px-4 rounded-xl font-bold shrink-0"
                >
                  {isVerifyingCode ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Verify'}
                </Button>
              </div>
              {errorMessage && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {errorMessage}
                </p>
              )}
            </form>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setStep('identify')}
              className="w-full text-xs text-muted-foreground"
            >
              Use a different email or @handle
            </Button>
          </div>
        )}

        {step === 'denied' && (
          <div className="text-center space-y-3 py-3">
            <XCircle className="h-10 w-10 text-destructive mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-foreground">Request Denied or Cancelled</p>
              <p className="text-xs text-muted-foreground">
                This sign-in request was declined on the trusted device or exceeded wrong code
                attempts.
              </p>
            </div>
            <Button onClick={() => setStep('identify')} className="w-full rounded-xl">
              Try Again
            </Button>
          </div>
        )}

        {step === 'expired' && (
          <div className="text-center space-y-3 py-3">
            <CheckCircle2 className="h-10 w-10 text-amber-500 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-foreground">Approval Request Expired</p>
              <p className="text-xs text-muted-foreground">
                For security, cross-device prompts expire after 5 minutes.
              </p>
            </div>
            <Button onClick={() => setStep('identify')} className="w-full rounded-xl">
              Send Fresh Request
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
