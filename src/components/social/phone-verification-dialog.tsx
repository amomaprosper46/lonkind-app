'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PhoneOtpVerificationScreen } from './phone-otp-verification-screen';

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
 */
export function PhoneVerificationDialog({
  open,
  onOpenChange,
  title = 'Verify Your Phone Number',
  subtitle = 'Link and verify a mobile phone number via 6-digit SMS code to protect withdrawals and payouts.',
  onVerified,
}: PhoneVerificationDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto rounded-2xl">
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
      </DialogContent>
    </Dialog>
  );
}
