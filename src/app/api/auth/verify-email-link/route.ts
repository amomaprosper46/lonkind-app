import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/verify-email-link
 * Consumes a single-use SHA-256-hashed verification token sent via Resend
 * (`https://lonkind.com/verify-email?token=...`) and marks the user's Gmail
 * verified in both Firebase Auth (Admin SDK) and Firestore `users/{uid}`.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const rawToken = typeof body?.token === 'string' ? body.token.trim() : '';

    if (!rawToken || !/^[a-f0-9]{64}$/i.test(rawToken)) {
      return NextResponse.json(
        { error: 'This verification link is invalid or incomplete. Please request a fresh link.' },
        { status: 400 }
      );
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const tokenRef = adminDb.collection('email_link_verifications').doc(tokenHash);
    const snap = await tokenRef.get();

    if (!snap.exists) {
      return NextResponse.json(
        {
          error:
            'This verification link has already been used or expired. If you already verified, simply sign in to Lonkind.',
        },
        { status: 400 }
      );
    }

    const data = snap.data() || {};
    const uid = String(data.uid || '');
    const email = String(data.email || '').toLowerCase();
    const expiresAtMs = Number(data.expiresAtMs || 0);

    if (!uid || Date.now() > expiresAtMs) {
      await tokenRef.delete().catch(() => {});
      return NextResponse.json(
        { error: 'This verification link has expired. Please request a fresh verification link.' },
        { status: 400 }
      );
    }

    // Atomically mark verified on Firebase Auth + Firestore profile and delete single-use token
    await Promise.all([
      tokenRef.delete().catch(() => {}),
      adminAuth.updateUser(uid, { emailVerified: true }),
      adminDb
        .collection('users')
        .doc(uid)
        .set(
          {
            emailVerified: true,
            emailVerifiedAt: FieldValue.serverTimestamp(),
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ),
    ]);

    return NextResponse.json({
      success: true,
      emailVerified: true,
      email,
    });
  } catch (err: any) {
    console.error('[POST /api/auth/verify-email-link] Error:', err);
    return NextResponse.json(
      { error: 'We could not verify your link right now. Please try again in a moment.' },
      { status: 500 }
    );
  }
}
