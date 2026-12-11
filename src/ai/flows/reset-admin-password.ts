'use server';
/**
 * @fileOverview Legacy Admin Password Reset Server Action (DISABLED / FAIL-CLOSED).
 * Credential changes must go through authenticated Firebase Auth / Console flows.
 */

export type ResetAdminPasswordInput = {
  masterSecretToken: string;
  newSecurePassword: string;
};

export interface ResetAdminPasswordOutput {
  success: boolean;
  message: string;
}

export async function resetAdminPassword(
  _input: ResetAdminPasswordInput
): Promise<ResetAdminPasswordOutput> {
  return {
    success: false,
    message: 'Legacy admin password reset action is permanently disabled.',
  };
}
