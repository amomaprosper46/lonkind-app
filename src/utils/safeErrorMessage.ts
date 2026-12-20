/**
 * ============================================================================
 * LONKIND GLOBAL SAFE ERROR TRANSLATOR (`utils/safeErrorMessage.ts`)
 * Translates raw Firebase, Firestore, Cloud Functions, Auth, network, and
 * server errors into clean, polite, user-friendly messages while logging the
 * full technical details privately to console/server logs.
 *
 * Guarantees that strings containing "Firebase", "Firestore", "auth/",
 * "functions/", "permission-denied", "Missing or insufficient permissions",
 * stack traces, or internal collection names NEVER reach end users.
 * ============================================================================
 */

export const SAFE_ERROR_MESSAGES = {
  PERMISSION:
    "You don't have permission to perform this action right now. Please refresh or sign in again.",
  NETWORK:
    'Connection interrupted. Please check your internet connection and try again.',
  AUTH_CREDENTIALS:
    'Please check your email and password and try again.',
  RATE_LIMIT:
    'Too many attempts. Please wait a moment and try again.',
  GENERIC:
    'Something went wrong on our end. Please try again in a moment.',
} as const;

const TECHNICAL_LEAK_PATTERNS: RegExp[] = [
  /\bfirebase\b/i,
  /\bfirestore\b/i,
  /\bauth\/[a-z0-9-]+/i,
  /\bfunctions\/[a-z0-9-]+/i,
  /\bstorage\/[a-z0-9-]+/i,
  /\bpermission[-_\s]?denied\b/i,
  /missing or insufficient permissions/i,
  /\bfirebaseerror\b/i,
  /\bfirestoreerror\b/i,
  /\bhttpserror\b/i,
  /\/databases\/[^/\s]+\/documents/i,
  /\bprojects\/[a-z0-9-]+\//i,
  /\b(typeerror|referenceerror|syntaxerror|rangeerror)\s*:/i,
  /\bat\s+[A-Za-z0-9_$.]+\s*\([^)]+:\d+:\d+\)/,
  /\b(econnrefused|enotfound|etimedout|err_network|err_connection|err_internet)\b/i,
  /\b(ad_campaigns|security_audit_logs|phone_registry|otp_verifications|email_otp_verifications|email_link_verifications|email_verification_rate_limits|security_email_otps|security_otp_grants|security_phone_auth_otps|ai_rate_limits|engagement_velocity|lonkind_ai_messages|system_backups|payoutRequests|payout_requests|ledger_journals|ledger_entries|wallet_audit_logs|live_streams|scheduled_streams|admin_2fa_challenges|admin_2fa_sessions)\b/,
  /\b(sendchamp|termii|twilio|resend_api_key|api\.resend\.com|resend\.dev|resend api|genkit|gemini_api_key|flw_secret_key|paystack_secret_key)\b/i,
  /\bdatabase connection error\b/i,
  /\bsecurity rules\b/i,
  /\bcollection group\b/i,
  /\brequires an index\b/i,
];

export function containsTechnicalErrorDetails(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return TECHNICAL_LEAK_PATTERNS.some((pattern) => pattern.test(text));
}

function extractRawCodeAndMessage(error: unknown): { code: string; message: string } {
  if (!error) return { code: '', message: '' };
  if (typeof error === 'string') return { code: '', message: error };
  if (typeof error === 'object') {
    const obj = error as Record<string, any>;
    const code = typeof obj.code === 'string' ? obj.code : '';
    const message =
      typeof obj.message === 'string'
        ? obj.message
        : typeof obj.error === 'string'
        ? obj.error
        : '';
    return { code, message };
  }
  return { code: '', message: String(error) };
}

function mapCodeOrMessageToSafeText(
  code: string,
  message: string,
  fallback?: string
): string {
  const lowerCode = code.toLowerCase().trim();
  const lowerMsg = message.toLowerCase().trim();
  const combined = `${lowerCode} ${lowerMsg}`;

  // 1. Auth service configuration / domain restrictions (check BEFORE generic permission-denied)
  if (
    lowerCode.startsWith('auth/permission-denied-on-the-service') ||
    lowerMsg.includes('permission denied on the service')
  ) {
    return 'Sign-up and sign-in service is temporarily unavailable. Please try again shortly.';
  }

  if (lowerCode === 'auth/unauthorized-domain' || lowerMsg.includes('unauthorized-domain')) {
    return 'This sign-in action is not authorized on this domain right now. Please open https://lonkind.com or try again shortly.';
  }

  // 2. Permission / Security Rule errors
  if (
    lowerCode === 'permission-denied' ||
    lowerCode === 'firestore/permission-denied' ||
    lowerCode === 'functions/permission-denied' ||
    lowerCode === 'storage/unauthorized' ||
    lowerMsg.includes('permission-denied') ||
    lowerMsg.includes('missing or insufficient permissions') ||
    lowerMsg.includes('insufficient permissions') ||
    lowerMsg.includes('firestorepermissionerror') ||
    lowerMsg.includes('security rules')
  ) {
    return SAFE_ERROR_MESSAGES.PERMISSION;
  }

  // 2. Rate Limit / Too Many Requests
  if (
    lowerCode === 'auth/too-many-requests' ||
    lowerCode === 'resource-exhausted' ||
    lowerCode === 'functions/resource-exhausted' ||
    lowerMsg.includes('too-many-requests') ||
    lowerMsg.includes('too many requests') ||
    lowerMsg.includes('too many attempts') ||
    lowerMsg.includes('rate limit') ||
    lowerMsg.includes('quota exceeded')
  ) {
    return SAFE_ERROR_MESSAGES.RATE_LIMIT;
  }

  // 3. Network / Offline / Timeout errors
  if (
    lowerCode === 'auth/network-request-failed' ||
    lowerCode === 'unavailable' ||
    lowerCode === 'functions/unavailable' ||
    lowerCode === 'deadline-exceeded' ||
    lowerCode === 'functions/deadline-exceeded' ||
    lowerMsg.includes('network-request-failed') ||
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('networkerror') ||
    lowerMsg.includes('client is offline') ||
    lowerMsg.includes('offline') ||
    lowerMsg.includes('timed out') ||
    lowerMsg.includes('timeout') ||
    lowerMsg.includes('econnrefused') ||
    lowerMsg.includes('err_network')
  ) {
    return SAFE_ERROR_MESSAGES.NETWORK;
  }

  // 4. Auth / Credentials / Email / Verification errors
  if (
    lowerCode === 'auth/wrong-password' ||
    lowerCode === 'auth/invalid-credential' ||
    lowerCode === 'auth/invalid-login-credentials' ||
    lowerCode === 'auth/user-not-found' ||
    lowerCode === 'auth/invalid-email' ||
    lowerCode === 'auth/missing-password' ||
    lowerCode === 'auth/invalid-password' ||
    combined.includes('auth/wrong-password') ||
    combined.includes('auth/invalid-credential') ||
    combined.includes('auth/invalid-login-credentials') ||
    combined.includes('auth/user-not-found') ||
    combined.includes('auth/invalid-email')
  ) {
    return SAFE_ERROR_MESSAGES.AUTH_CREDENTIALS;
  }

  if (lowerCode === 'auth/email-already-in-use' || combined.includes('email-already-in-use')) {
    return 'This email is already used to open a different account. Please log in instead.';
  }

  if (lowerCode === 'auth/weak-password' || combined.includes('weak-password')) {
    return 'Please choose a stronger password (at least 8 characters with an uppercase letter, lowercase letter, and number).';
  }

  if (
    lowerCode === 'auth/password-does-not-meet-requirements' ||
    combined.includes('password-does-not-meet-requirements') ||
    combined.includes('missing password requirements')
  ) {
    const missing: string[] = [];
    if (lowerMsg.includes('upper case') || lowerMsg.includes('uppercase')) {
      missing.push('an uppercase letter (A-Z)');
    }
    if (lowerMsg.includes('lower case') || lowerMsg.includes('lowercase')) {
      missing.push('a lowercase letter (a-z)');
    }
    if (lowerMsg.includes('numeric') || lowerMsg.includes('number')) {
      missing.push('a number (0-9)');
    }
    if (lowerMsg.includes('non-alphanumeric') || lowerMsg.includes('special')) {
      missing.push('a symbol (e.g., !@#$%)');
    }
    if (missing.length > 0) {
      return `Your password must include ${missing.join(', ')}.`;
    }
    return 'Your password must be at least 8 characters and include an uppercase letter, a lowercase letter, and a number.';
  }

  if (
    lowerCode === 'auth/invalid-phone-number' ||
    lowerCode === 'auth/missing-phone-number' ||
    combined.includes('invalid-phone-number')
  ) {
    return 'Please enter a valid mobile phone number with your country code.';
  }

  if (
    lowerCode === 'auth/unsupported-country-code' ||
    lowerMsg.includes('sms unable to be sent') ||
    (lowerMsg.includes('sms') && lowerMsg.includes('region')) ||
    lowerMsg.includes('allowlist') ||
    lowerMsg.includes('sms pumping')
  ) {
    return 'SMS verification could not be sent to this phone number right now. Please try Email verification or double-check your number.';
  }

  if (
    lowerCode === 'auth/credential-already-in-use' ||
    lowerCode === 'auth/account-exists-with-different-credential' ||
    lowerCode === 'auth/provider-already-linked'
  ) {
    return 'This phone number is already linked to a Lonkind account. Please sign in or use a different phone number.';
  }

  if (
    lowerCode === 'auth/captcha-check-failed' ||
    lowerCode === 'auth/missing-client-identifier' ||
    lowerCode === 'auth/quota-exceeded'
  ) {
    return 'Phone verification could not be completed right now. Please refresh and try again, or use Email verification.';
  }

  if (
    lowerCode === 'auth/operation-not-allowed' ||
    lowerCode === 'auth/admin-restricted-operation'
  ) {
    return 'This verification method is currently unavailable. Please use Email verification or try again shortly.';
  }

  if (
    lowerCode === 'auth/app-check-token-is-invalid' ||
    lowerCode === 'auth/firebase-app-check-token-is-invalid' ||
    combined.includes('app-check-token')
  ) {
    return 'Security verification failed. Please refresh the page and try again.';
  }

  if (lowerCode === 'auth/requires-recent-login' || combined.includes('requires-recent-login')) {
    return 'For your security, please sign in again and retry this action.';
  }

  if (
    lowerCode === 'auth/expired-action-code' ||
    lowerCode === 'auth/invalid-action-code' ||
    combined.includes('expired-action-code') ||
    combined.includes('invalid-action-code')
  ) {
    return 'This verification link is invalid or has expired. Please request a new link.';
  }

  if (
    lowerCode === 'auth/invalid-verification-code' ||
    lowerCode === 'auth/code-expired' ||
    combined.includes('invalid-verification-code')
  ) {
    return 'That verification code is invalid or expired. Please request a new code.';
  }

  if (
    lowerCode === 'auth/popup-closed-by-user' ||
    lowerCode === 'auth/cancelled-popup-request'
  ) {
    return 'Sign-in was cancelled. Please try again when ready.';
  }

  if (
    lowerCode === 'unauthenticated' ||
    lowerCode === 'functions/unauthenticated' ||
    lowerCode === 'auth/user-token-expired' ||
    lowerCode === 'auth/id-token-expired'
  ) {
    return 'Your session has expired. Please sign in again to continue.';
  }

  // 5. If the message is already clean & non-technical (e.g., an intentional product message),
  // preserve it; otherwise return the clean generic fallback.
  const trimmed = message.trim();
  if (
    trimmed.length > 0 &&
    trimmed.length <= 240 &&
    !containsTechnicalErrorDetails(trimmed) &&
    !lowerCode.startsWith('auth/') &&
    !lowerCode.startsWith('firestore/') &&
    !lowerCode.startsWith('functions/') &&
    !lowerCode.startsWith('storage/')
  ) {
    return trimmed;
  }

  return fallback || SAFE_ERROR_MESSAGES.GENERIC;
}

/**
 * Converts any thrown error into a polite, non-technical user-facing message
 * and logs the full raw technical error privately to the console for debugging.
 */
export function safeErrorMessage(error: unknown, fallback?: string): string {
  const { code, message } = extractRawCodeAndMessage(error);
  const translated = mapCodeOrMessageToSafeText(code, message, fallback);

  // Log full technical details privately for developers without exposing to users
  if (error && (typeof error === 'object' || containsTechnicalErrorDetails(message))) {
    console.error('[LonkindSafeError]', error);
  }

  return translated;
}

/**
 * Sanitizes any user-facing string (such as toast titles/descriptions or inline banners).
 * Clean messages pass through untouched; any string leaking Firebase, Firestore, auth codes,
 * stack traces, or internal collection names is automatically translated.
 */
export function sanitizeUserFacingText(text: string, fallback?: string): string {
  if (!text || typeof text !== 'string') return fallback || '';
  if (!containsTechnicalErrorDetails(text)) {
    return text;
  }
  console.error('[LonkindSafeError:SanitizedUIString]', text);
  return mapCodeOrMessageToSafeText('', text, fallback);
}
