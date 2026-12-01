import { z } from 'zod';

export const LONKIND_PASSWORD_HINT =
  'Use at least 8 characters with an uppercase letter, a lowercase letter, and a number.';

export interface PasswordRequirementCheck {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  valid: boolean;
  error?: string;
}

/**
 * Matches Firebase Auth's enforced project password policy (uppercase, lowercase, numeric)
 * plus Lonkind's 8-character minimum length requirement.
 */
export function validateLonkindPassword(password: string): PasswordRequirementCheck {
  const value = String(password || '');
  const minLength = value.length >= 8;
  const hasUppercase = /[A-Z]/.test(value);
  const hasLowercase = /[a-z]/.test(value);
  const hasNumber = /\d/.test(value);

  const missing: string[] = [];
  if (!minLength) missing.push('at least 8 characters');
  if (!hasUppercase) missing.push('an uppercase letter (A-Z)');
  if (!hasLowercase) missing.push('a lowercase letter (a-z)');
  if (!hasNumber) missing.push('a number (0-9)');

  const valid = missing.length === 0;
  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    valid,
    error: valid ? undefined : `Password must include ${missing.join(', ')}.`,
  };
}

export const lonkindPasswordSchema = z
  .string()
  .superRefine((val, ctx) => {
    const check = validateLonkindPassword(val);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.error || LONKIND_PASSWORD_HINT,
      });
    }
  });
