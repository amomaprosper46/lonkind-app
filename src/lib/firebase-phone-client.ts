'use client';

import {
  linkWithPhoneNumber,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { auth } from '@/lib/firebase';

const activeVerifiers = new Map<string, RecaptchaVerifier>();

/**
 * Safely clears and removes any cached invisible RecaptchaVerifier instance for a container ID
 * so repeated SMS send/resend attempts never crash with "reCAPTCHA has already been rendered".
 */
export function clearFirebaseRecaptcha(containerId: string): void {
  const existing = activeVerifiers.get(containerId);
  if (existing) {
    try {
      existing.clear();
    } catch {
      // Ignore DOM teardown errors if container already unmounted
    }
    activeVerifiers.delete(containerId);
  }

  if (typeof document !== 'undefined') {
    const el = document.getElementById(containerId);
    if (el) {
      el.innerHTML = '';
    }
  }
}

/**
 * Sends a 6-digit SMS verification code directly via Firebase Phone Auth (`signInWithPhoneNumber`
 * or `linkWithPhoneNumber` when linking to an existing signed-in user).
 */
export async function sendFirebasePhoneCode(params: {
  containerId: string;
  phoneE164: string;
  userToLink?: User | null;
}): Promise<ConfirmationResult> {
  if (!auth) {
    throw new Error('Authentication service is not initialized.');
  }

  clearFirebaseRecaptcha(params.containerId);

  const verifier = new RecaptchaVerifier(auth, params.containerId, {
    size: 'invisible',
  });
  activeVerifiers.set(params.containerId, verifier);

  try {
    if (params.userToLink) {
      return await linkWithPhoneNumber(params.userToLink, params.phoneE164, verifier);
    }
    return await signInWithPhoneNumber(auth, params.phoneE164, verifier);
  } catch (err) {
    clearFirebaseRecaptcha(params.containerId);
    throw err;
  }
}
