import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  DEFAULT_SPENDING_SAFEGUARDS,
  getUserSpendingSafeguards,
} from '@/lib/spending-safeguards';

export const dynamic = 'force-dynamic';

/**
 * GET /api/wallet/safeguards
 * Reads the authenticated user's spending protection settings and daily Coin spend.
 */
export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Session expired.' }, { status: 401 });
    }

    const data = await getUserSpendingSafeguards(adminDb, uid);
    return NextResponse.json({
      success: true,
      config: data.config,
      spentTodayCoins: data.spentTodayCoins,
      remainingTodayCoins:
        data.config.dailyCoinLimit !== null
          ? Math.max(0, data.config.dailyCoinLimit - data.spentTodayCoins)
          : null,
    });
  } catch (err: any) {
    console.error('[GET /api/wallet/safeguards] Error:', err);
    return NextResponse.json({ error: 'Unable to load spending safeguards.' }, { status: 500 });
  }
}

/**
 * POST /api/wallet/safeguards
 * Updates optional daily Coin spending cap, confirmation threshold, and spending lock.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Session expired.' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    let dailyCoinLimit: number | null = null;
    if (body.dailyCoinLimit !== null && body.dailyCoinLimit !== undefined && body.dailyCoinLimit !== '') {
      const parsedLimit = Math.floor(Number(body.dailyCoinLimit));
      if (!Number.isFinite(parsedLimit) || parsedLimit < 100 || parsedLimit > 10_000_000) {
        return NextResponse.json(
          { error: 'Daily Coin spending limit must be between 100 and 10,000,000 Coins (or empty to disable).' },
          { status: 400 }
        );
      }
      dailyCoinLimit = parsedLimit;
    }

    const rawConfirm = body.confirmAboveCoins;
    const confirmAboveCoins =
      rawConfirm !== undefined && rawConfirm !== null && rawConfirm !== ''
        ? Math.min(1_000_000, Math.max(50, Math.floor(Number(rawConfirm) || DEFAULT_SPENDING_SAFEGUARDS.confirmAboveCoins)))
        : DEFAULT_SPENDING_SAFEGUARDS.confirmAboveCoins;

    const spendingLocked = body.spendingLocked === true;

    await adminDb
      .collection('users')
      .doc(uid)
      .collection('settings')
      .doc('spending_safeguards')
      .set(
        {
          dailyCoinLimit,
          confirmAboveCoins,
          spendingLocked,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

    const updated = await getUserSpendingSafeguards(adminDb, uid);
    return NextResponse.json({
      success: true,
      config: updated.config,
      spentTodayCoins: updated.spentTodayCoins,
      remainingTodayCoins:
        updated.config.dailyCoinLimit !== null
          ? Math.max(0, updated.config.dailyCoinLimit - updated.spentTodayCoins)
          : null,
      message: 'Spending safeguards updated successfully.',
    });
  } catch (err: any) {
    console.error('[POST /api/wallet/safeguards] Error:', err);
    return NextResponse.json({ error: 'Unable to save spending safeguards.' }, { status: 500 });
  }
}
