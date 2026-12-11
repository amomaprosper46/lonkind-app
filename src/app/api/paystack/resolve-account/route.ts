import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/security-shield';
import { verifyAppCheckRequest } from '@/lib/app-check-server';

// Required: tells Next.js this is a dynamic route (reads request.url)
export const dynamic = 'force-dynamic';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json(
        { error: 'Authentication required to verify bank accounts.', verified: false },
        { status: 401 }
      );
    }

    let verifiedUid: string;
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      verifiedUid = decoded.uid;
    } catch {
      return NextResponse.json(
        { error: 'Invalid or expired authentication token.', verified: false },
        { status: 401 }
      );
    }

    const rl = checkRateLimit({
      namespace: 'resolve_bank_account_ps',
      key: verifiedUid,
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const ipRl = checkRateLimit({
      namespace: 'resolve_bank_account_ps_ip',
      key: getClientIp(req),
      maxRequests: 20,
      windowMs: 60_000,
    });
    if (!ipRl.allowed) {
      return rateLimitExceededResponse(ipRl.retryAfterSeconds);
    }

    const appCheck = await verifyAppCheckRequest(req, 'paystack_resolve_account');
    if (!appCheck.ok) {
      return appCheck.response;
    }

    if (!PAYSTACK_SECRET_KEY || PAYSTACK_SECRET_KEY.includes('xxxxxxx')) {
      return NextResponse.json({ error: 'Account lookup service unavailable.', verified: false }, { status: 503 });
    }

    const { searchParams } = new URL(req.url);
    const accountNumber = (searchParams.get('account_number') || '').trim();
    const bankCode = (searchParams.get('bank_code') || '').trim();

    if (!accountNumber || !bankCode) {
      return NextResponse.json({ error: 'account_number and bank_code are required' }, { status: 400 });
    }

    if (accountNumber.length !== 10 || !/^\d{10}$/.test(accountNumber)) {
      return NextResponse.json({ error: 'Account number must be exactly 10 digits' }, { status: 400 });
    }

    const res = await fetch(
      `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
      {
        headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` },
      }
    );

    const data = await res.json();

    if (!data.status) {
      return NextResponse.json({
        error: data.message || 'Account not found. Please check the account number and bank.',
        verified: false,
      }, { status: 404 });
    }

    return NextResponse.json({
      verified: true,
      accountName: data.data.account_name,
      accountNumber: data.data.account_number,
    });

  } catch (error: any) {
    console.error('Account resolve error:', error);
    return NextResponse.json({ error: 'Could not verify account at this time.' }, { status: 500 });
  }
}
