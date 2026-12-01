'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { safeErrorMessage } from '@/utils/safeErrorMessage';

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('Verifying your Gmail address...');
  const [verifiedEmail, setVerifiedEmail] = useState<string>('');
  const attemptedRef = useRef(false);

  useEffect(() => {
    if (attemptedRef.current) return;
    attemptedRef.current = true;

    if (!token) {
      setStatus('error');
      setMessage('This verification link is missing its security token. Please request a fresh link.');
      return;
    }

    (async () => {
      try {
        const res = await fetch('/api/auth/verify-email-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          throw new Error(
            data?.error || 'This verification link is invalid or expired. Please request a new one.'
          );
        }

        if (auth?.currentUser) {
          await auth.currentUser.reload().catch(() => {});
          await auth.currentUser.getIdToken(true).catch(() => {});
        }

        setVerifiedEmail(data.email || '');
        setStatus('success');
        setMessage('Your Gmail address is now verified! You can continue into Lonkind.');
      } catch (err: any) {
        console.error('[VerifyEmailPage] Verification failed:', err);
        setStatus('error');
        setMessage(
          safeErrorMessage(
            err,
            'We could not verify this link. Please sign in and request a fresh verification link.'
          )
        );
      }
    })();
  }, [token]);

  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground relative overflow-hidden">
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[520px] h-[340px] rounded-full bg-indigo-500/10 blur-[120px]" />
      </div>

      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-md space-y-6">
          <div className="flex flex-col items-center text-center space-y-2">
            <Link href="/" className="inline-flex flex-col items-center gap-2">
              <Image
                src="/logo.png"
                alt="Lonkind Logo"
                width={56}
                height={56}
                priority
                className="h-14 w-14 rounded-2xl object-cover border border-cyan-400/40 shadow-lg"
              />
              <span className="text-2xl font-black tracking-tight text-foreground">Lonkind</span>
            </Link>
          </div>

          <Card className="w-full rounded-2xl border-border/70 bg-card/95 backdrop-blur-xl shadow-2xl">
            <CardContent className="p-8 text-center space-y-5">
              {status === 'loading' && (
                <>
                  <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
                  <h1 className="text-xl font-extrabold">Verifying Your Gmail...</h1>
                  <p className="text-sm text-muted-foreground">{message}</p>
                </>
              )}

              {status === 'success' && (
                <>
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
                    <CheckCircle2 className="h-9 w-9" />
                  </div>
                  <h1 className="text-xl font-extrabold text-foreground">Gmail Verified!</h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">{message}</p>
                  {verifiedEmail && (
                    <p className="text-xs font-mono bg-muted/60 rounded-lg px-3 py-1.5 inline-block text-foreground">
                      {verifiedEmail}
                    </p>
                  )}
                  <Button asChild className="w-full h-11 rounded-xl font-bold">
                    <Link href="/">Continue to Lonkind</Link>
                  </Button>
                </>
              )}

              {status === 'error' && (
                <>
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-500/15 text-rose-500">
                    <AlertCircle className="h-9 w-9" />
                  </div>
                  <h1 className="text-xl font-extrabold text-foreground">Verification Link Issue</h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">{message}</p>
                  <Button asChild className="w-full h-11 rounded-xl font-bold">
                    <Link href="/">Back to Sign In</Link>
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
        </div>
      }
    >
      <VerifyEmailInner />
    </Suspense>
  );
}
