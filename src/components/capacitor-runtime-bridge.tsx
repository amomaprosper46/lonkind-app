'use client';

import { useEffect } from 'react';
import { installCapacitorFetchBridge } from '@/lib/capacitor-api-bridge';

// Install synchronously on client module evaluation so early child effects use it immediately.
if (typeof window !== 'undefined') {
  installCapacitorFetchBridge();
}

export default function CapacitorRuntimeBridge() {
  useEffect(() => {
    installCapacitorFetchBridge();
  }, []);

  return null;
}
