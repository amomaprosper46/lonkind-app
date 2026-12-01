'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SixDigitOtpInput } from './six-digit-otp-input';

export interface OtpVerificationPanelProps {
  title: string;
  description: string;
  email?: string | null;
  code: string;
  onCodeChange: (code: string) => void;
  onVerify: (code: string) => Promise<void> | void;
  onResend: () => Promise<number | void> | void;
  isVerifying?: boolean;
  isResending?: boolean;
  errorMessage?: string | null;
  expiresLabel?: string;
  initialCooldownSeconds?: number;
  verifyButtonLabel?: string;
  backLabel?: string;
  onBack?: () => void;
  icon?: React.ReactNode;
}

/**
 * Reusable, accessible 6-digit OTP verification interface supporting light/dark themes,
 * mobile numeric keyboards, resend countdowns, inline expired/incorrect alerts, and loading states.
 */
export function OtpVerificationPanel({
  title,
  description,
  email,
  code,
  onCodeChange,
  onVerify,
  onResend,
  isVerifying = false,
  isResending = false,
  errorMessage,
  expiresLabel = 'Code expires in 10 minutes',
  initialCooldownSeconds = 60,
  verifyButtonLabel = 'Verify 6-Digit Code',
  backLabel,
  onBack,
  icon,
}: OtpVerificationPanelProps) {
  const [cooldown, setCooldown] = useState(Math.max(0, initialCooldownSeconds));

  useEffect(() => {
    setCooldown(Math.max(0, initialCooldownSeconds));
  }, [initialCooldownSeconds]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const cleanCode = code.replace(/\D/g, '').slice(0, 6);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isVerifying || cleanCode.length !== 6) return;
    await onVerify(cleanCode);
  };

  const handleResendClick = async () => {
    if (cooldown > 0 || isResending) return;
    const nextCooldown = await onResend();
    if (typeof nextCooldown === 'number' && nextCooldown > 0) {
      setCooldown(nextCooldown);
    } else if (nextCooldown !== 0) {
      setCooldown(60);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col items-center justify-center py-2 space-y-4 text-center"
    >
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        {icon || <Mail className="h-7 w-7" />}
      </div>

      <div className="space-y-1.5 max-w-sm mx-auto">
        <h3 className="text-lg sm:text-xl font-extrabold text-foreground">{title}</h3>
        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">{description}</p>
        {email && (
          <p className="text-xs font-mono bg-muted/70 border border-border/60 rounded-lg px-3 py-1.5 inline-block text-foreground max-w-full truncate">
            {email}
          </p>
        )}
      </div>

      <div className="w-full max-w-sm space-y-2">
        <SixDigitOtpInput
          value={code}
          onChange={onCodeChange}
          disabled={isVerifying}
          hasError={Boolean(errorMessage)}
          autoFocus={true}
        />
        <p className="text-[11px] text-muted-foreground">{expiresLabel}</p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="w-full max-w-sm flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-left text-xs text-rose-600 dark:text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span className="leading-snug">{errorMessage}</span>
        </div>
      )}

      <div className="space-y-2.5 w-full max-w-sm pt-1">
        <Button
          type="submit"
          className="w-full h-11 rounded-xl font-bold gap-2"
          disabled={isVerifying || cleanCode.length !== 6}
        >
          {isVerifying ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          {isVerifying ? 'Verifying Code...' : verifyButtonLabel}
        </Button>

        <Button
          type="button"
          variant="outline"
          className="w-full h-10 rounded-xl font-semibold gap-2 text-xs sm:text-sm"
          onClick={handleResendClick}
          disabled={cooldown > 0 || isResending}
        >
          {isResending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          {isResending
            ? 'Sending New Code...'
            : cooldown > 0
            ? `Resend Code (${cooldown}s)`
            : 'Resend 6-Digit Code'}
        </Button>

        {onBack && backLabel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            disabled={isVerifying || isResending}
            className="w-full text-xs text-muted-foreground gap-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </Button>
        )}
      </div>
    </form>
  );
}
