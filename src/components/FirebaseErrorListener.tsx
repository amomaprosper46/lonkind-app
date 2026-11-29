'use client';

import { useEffect } from 'react';
import { errorEmitter } from '@/lib/error-emitter';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';

/**
 * Listens for security/permission error events across the client app.
 * Logs technical context privately to the console and shows a clean,
 * non-technical user message instead of crashing or exposing database rules.
 */
export function FirebaseErrorListener() {
  useEffect(() => {
    const handleError = (error: Error) => {
      console.error('[SecurityRuleBoundary]', error);
      toast({
        variant: 'destructive',
        title: 'Action Unavailable',
        description: safeErrorMessage(error),
      });
    };

    errorEmitter.on('permission-error', handleError);

    return () => {
      errorEmitter.off('permission-error', handleError);
    };
  }, []);

  return null;
}
