'use client';

import React, { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProMembershipView } from '@/components/social/pro-membership-view';
import { toast } from '@/hooks/use-toast';

function ProPaymentToastWatcher() {
  const params = useSearchParams();
  useEffect(() => {
    const state = params?.get('proPayment');
    if (state === 'success') {
      toast({
        title: 'Welcome to Lonkind Pro!',
        description: 'Your payment succeeded. Enjoy 150 daily Lonki AI messages and 20% creator payout fees.',
      });
    } else if (state === 'cancelled') {
      toast({
        title: 'Checkout Cancelled',
        description: 'No charges were made. You can upgrade anytime with Coins or Card.',
      });
    } else if (state === 'failed' || state === 'mismatch' || state === 'error') {
      toast({
        variant: 'destructive',
        title: 'Payment Verification Issue',
        description: 'Could not verify your payment automatically. Please contact support@lonkind.com if debited.',
      });
    }
  }, [params]);
  return null;
}

export default function LonkindProPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-4xl mx-auto px-4 py-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <Link href="/">
            <Button variant="ghost" size="sm" className="rounded-xl gap-1.5">
              <ArrowLeft className="h-4 w-4" /> Back to Lonkind
            </Button>
          </Link>
          <Link href="/marketplace">
            <Button variant="outline" size="sm" className="rounded-xl text-xs font-bold">
              Creator Hub &amp; Marketplace →
            </Button>
          </Link>
        </div>

        <Suspense fallback={null}>
          <ProPaymentToastWatcher />
        </Suspense>

        <ProMembershipView />
      </div>
    </div>
  );
}
