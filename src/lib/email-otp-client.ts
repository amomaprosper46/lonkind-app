'use client';

import type { User as FirebaseUser } from 'firebase/auth';
import { getAppCheckHeaders } from '@/lib/firebase';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import type { EmailOtpPurpose } from '@/lib/email-templates';

export type { EmailOtpPurpose };

export interface RequestOtpResponse {
  success: boolean;
  alreadyVerified?: boolean;
  requestId?: string;
  email?: string;
  expiresInSeconds?: number;
  cooldownSeconds?: number;
  message?: string;
}

export interface VerifyOtpResponse {
  success: boolean;
  verified: boolean;
  purpose: EmailOtpPurpose;
  email?: string;
  emailVerified?: boolean;
  grantToken: string;
  grantExpiresInSeconds?: number;
}

export class OtpClientError extends Error {
  status: number;
  code?: string;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;

  constructor(
    message: string,
    opts?: { status?: number; code?: string; retryAfterSeconds?: number; attemptsRemaining?: number }
  ) {
    super(message);
    this.name = 'OtpClientError';
    this.status = opts?.status || 400;
    this.code = opts?.code;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
    this.attemptsRemaining = opts?.attemptsRemaining;
  }
}

async function buildAuthHeaders(user?: FirebaseUser | null): Promise<Record<string, string>> {
  const [token, appCheck] = await Promise.all([
    user ? user.getIdToken() : Promise.resolve(''),
    getAppCheckHeaders(),
  ]);
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...appCheck,
  };
}

export async function requestEmailOtp(params: {
  purpose: EmailOtpPurpose;
  user?: FirebaseUser | null;
  email?: string;
  newEmail?: string;
}): Promise<RequestOtpResponse> {
  const headers = await buildAuthHeaders(params.user);
  const res = await fetch('/api/auth/otp/request', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      purpose: params.purpose,
      ...(params.email ? { email: params.email } : {}),
      ...(params.newEmail ? { newEmail: params.newEmail } : {}),
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new OtpClientError(
      safeErrorMessage(
        data?.error || 'Could not send your 6-digit verification code. Please try again.'
      ),
      {
        status: res.status,
        code: data?.code,
        retryAfterSeconds: data?.retryAfterSeconds,
      }
    );
  }
  return data as RequestOtpResponse;
}

export async function verifyEmailOtp(params: {
  purpose: EmailOtpPurpose;
  code: string;
  user?: FirebaseUser | null;
  email?: string;
  newEmail?: string;
  requestId?: string;
}): Promise<VerifyOtpResponse> {
  const cleanCode = params.code.replace(/\D/g, '').slice(0, 6);
  if (cleanCode.length !== 6) {
    throw new OtpClientError('Please enter the complete 6-digit verification code.', {
      status: 400,
      code: 'INVALID_FORMAT',
    });
  }

  const headers = await buildAuthHeaders(params.user);
  const res = await fetch('/api/auth/otp/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      purpose: params.purpose,
      code: cleanCode,
      ...(params.email ? { email: params.email } : {}),
      ...(params.newEmail ? { newEmail: params.newEmail } : {}),
      ...(params.requestId ? { requestId: params.requestId } : {}),
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new OtpClientError(
      safeErrorMessage(data?.error || 'Invalid or expired 6-digit code. Please try again.'),
      {
        status: res.status,
        code: data?.code,
        attemptsRemaining: data?.attemptsRemaining,
      }
    );
  }

  if (params.user && params.purpose === 'registration_verification') {
    await params.user.reload().catch(() => {});
    await params.user.getIdToken(true).catch(() => {});
  }

  return data as VerifyOtpResponse;
}

export async function completePasswordResetWithGrant(params: {
  grantToken: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ success: boolean; message: string }> {
  const headers = await buildAuthHeaders(null);
  const res = await fetch('/api/auth/password/reset', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new OtpClientError(
      safeErrorMessage(data?.error || 'Could not reset your password right now. Please try again.'),
      { status: res.status, code: data?.code }
    );
  }
  return data;
}

export async function completePasswordChangeWithGrant(params: {
  user: FirebaseUser;
  grantToken: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ success: boolean; message: string }> {
  const headers = await buildAuthHeaders(params.user);
  const res = await fetch('/api/auth/password/change', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      grantToken: params.grantToken,
      newPassword: params.newPassword,
      confirmPassword: params.confirmPassword,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new OtpClientError(
      safeErrorMessage(data?.error || 'Could not update your password right now. Please try again.'),
      { status: res.status, code: data?.code }
    );
  }
  return data;
}

export async function completeEmailChangeWithGrant(params: {
  user: FirebaseUser;
  grantToken: string;
}): Promise<{ success: boolean; email: string; message: string }> {
  const headers = await buildAuthHeaders(params.user);
  const res = await fetch('/api/auth/email/change', {
    method: 'POST',
    headers,
    body: JSON.stringify({ grantToken: params.grantToken }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new OtpClientError(
      safeErrorMessage(data?.error || 'Could not update your email right now. Please try again.'),
      { status: res.status, code: data?.code }
    );
  }
  return data;
}
