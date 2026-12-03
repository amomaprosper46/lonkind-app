'use client';

import React from 'react';
import { Lock } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { PhoneOtpVerificationScreen } from './phone-otp-verification-screen';
import {
  isPhoneVerificationLocked,
  PHONE_VERIFICATION_LOCKED_MESSAGE,
} from '@/lib/phone-verification-lock';

export interface PhoneVerificationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  subtitle?: string;
  onVerified?: (phoneNumber: string) => void;
}

/**
 * Reusable modal wrapper around PhoneOtpVerificationScreen for progressive
 * just-in-time phone verification (payout withdrawals and Settings).
 * Displays a clean locked notice when phone verification is temporarily locked.
 */
export function PhoneVerificationDialog({
  open,
  onOpenChange,
  title = 'Verify Your Phone Number',
  subtitle = 'Link and verify a mobile phone number via 6-digit SMS code to protect withdrawals and payouts.',
  onVerified,
}: PhoneVerificationDialogProps) {
  const locked = isPhoneVerificationLocked();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto rounded-2xl">
        {locked ? (
          <div className="space-y-4 py-2 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-500">
              <Lock className="h-6 w-6" />
            </div>
            <DialogHeader className="space-y-1.5 text-center sm:text-center">
              <DialogTitle className="text-lg font-extrabold">
                Phone Verification Temporarily Locked
              </DialogTitle>
              <DialogDescription className="text-xs leading-relaxed">
                {PHONE_VERIFICATION_LOCKED_MESSAGE} Your verified Gmail account is sufficient for
                sign-in, account security, and creator payouts right now.
              </DialogDescription>
            </DialogHeader>
            <Button
              type="button"
              onClick={() => onOpenChange(false)}
              className="w-full rounded-xl font-bold"
            >
              Got It
            </Button>
          </div>
        ) : (
          <>
            <DialogHeader className="sr-only">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{subtitle}</DialogDescription>
            </DialogHeader>
            <PhoneOtpVerificationScreen
              subtitle={subtitle}
              onVerified={(phoneNumber) => {
                onVerified?.(phoneNumber);
                onOpenChange(false);
              }}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
