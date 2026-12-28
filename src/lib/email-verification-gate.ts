import { adminAuth, adminDb } from '@/lib/firebase-admin';

export type EmailVerificationGateResult =
  | { allowed: true }
  | { allowed: false; error: string };

/**
 * Server-side gate requiring Email Verification for newly registered accounts
 * before unlocking high-trust actions (coin purchases, live streaming, creator payouts).
 *
 * Exemptions:
 * - Super-Admin (`mow` / `role === 'super_admin'` / `isAdmin === true`)
 * - Pre-existing legacy accounts (where Firestore `emailVerified !== false`)
 * - Phone-only accounts without an email address attached
 */
export async function assertEmailVerifiedForAction(
  uid: string,
  actionLabel: string
): Promise<EmailVerificationGateResult> {
  if (!uid) {
    return { allowed: false, error: 'Please sign in to continue.' };
  }

  try {
    const [authUser, userSnap] = await Promise.all([
      adminAuth.getUser(uid),
      adminDb.collection('users').doc(uid).get().catch(() => null),
    ]);

    const userData = userSnap?.exists ? userSnap.data() || {} : null;
    const handle = typeof userData?.handle === 'string' ? userData.handle.toLowerCase() : '';
    const isSuperAdmin =
      userData?.role === 'super_admin' ||
      userData?.isAdmin === true ||
      handle === 'mow' ||
      authUser.customClaims?.superAdmin === true ||
      authUser.customClaims?.role === 'super_admin';

    if (isSuperAdmin) {
      return { allowed: true };
    }

    // Phone-verified accounts (even if an optional email was suggested) or phone-only accounts pass
    if (!authUser.email || userData?.phoneVerified === true) {
      return { allowed: true };
    }

    // Pre-existing legacy accounts (doc exists and was not explicitly flagged emailVerified: false)
    if (userData && userData.emailVerified !== false) {
      return { allowed: true };
    }

    if (!authUser.emailVerified) {
      return {
        allowed: false,
        error: `Please verify your email address with your 6-digit code before unlocking ${actionLabel}.`,
      };
    }

    return { allowed: true };
  } catch (err) {
    console.warn('[EmailVerificationGate] Could not verify user record:', err);
    return { allowed: true };
  }
}
