import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { validateLegitEmail, EMAIL_VALIDATION_ERROR } from '@/lib/gmail-validation';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

/**
 * POST /api/auth/validate-email
 * Server-side legitimate email validation (allows Gmail, Yahoo, Outlook, iCloud, custom domains;
 * blocks disposable/temporary email providers and duplicate accounts across Auth + Firestore).
 */
export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const rl = checkRateLimit({
      namespace: 'auth_validate_email',
      key: clientIp,
      maxRequests: 25,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      await writeSecurityAuditLog({
        action: 'rate_limit_exceeded',
        ipAddress: clientIp,
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: '/api/auth/validate-email' },
      }).catch(() => {});
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body.email !== 'string') {
      return NextResponse.json(
        { valid: false, error: EMAIL_VALIDATION_ERROR },
        { status: 400 }
      );
    }

    const result = validateLegitEmail(body.email);
    if (!result.valid) {
      return NextResponse.json(
        { valid: false, error: result.error },
        { status: 400 }
      );
    }

    const { normalizedEmail, canonicalEmail } = result;

    // 1. Check Firestore `users` (canonicalEmail + normalizedEmail)
    const usersCol = adminDb.collection('users');
    const firestoreChecks = [
      usersCol.where('canonicalEmail', '==', canonicalEmail).limit(1).get(),
      usersCol.where('email', '==', normalizedEmail).limit(1).get(),
    ];
    if (canonicalEmail !== normalizedEmail) {
      firestoreChecks.push(usersCol.where('email', '==', canonicalEmail).limit(1).get());
    }

    // 2. Also check Firebase Auth directly so accounts without a completed profile doc are still caught
    const authLookup = async (emailToCheck: string): Promise<boolean> => {
      try {
        await adminAuth.getUserByEmail(emailToCheck);
        return true;
      } catch {
        return false;
      }
    };

    const [snapshots, authMatchNorm, authMatchCanon] = await Promise.all([
      Promise.all(firestoreChecks),
      authLookup(normalizedEmail),
      canonicalEmail !== normalizedEmail ? authLookup(canonicalEmail) : Promise.resolve(false),
    ]);

    const alreadyExists =
      authMatchNorm || authMatchCanon || snapshots.some((snap) => !snap.empty);

    if (alreadyExists) {
      return NextResponse.json(
        {
          valid: false,
          code: 'EMAIL_ALREADY_IN_USE',
          error: 'This email is already used to open a different account. Please log in instead.',
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      valid: true,
      normalizedEmail,
      canonicalEmail,
    });
  } catch (error: any) {
    console.error('[Validate Email] Error:', error);
    return NextResponse.json(
      { valid: false, error: 'Unable to validate email right now. Please try again.' },
      { status: 500 }
    );
  }
}
