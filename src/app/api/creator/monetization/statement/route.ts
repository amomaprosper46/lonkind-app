import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { assertAdultUserForAction } from '@/lib/age-gate-server';
import { assertEmailVerifiedForAction } from '@/lib/email-verification-gate';
import { loadCreatorMonetizationSummary } from '@/lib/creator-analytics-server';

export const dynamic = 'force-dynamic';

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * GET /api/creator/monetization/statement
 * Generates an official downloadable CSV (or JSON) financial statement
 * of verified creator earnings, platform deductions, and withdrawals.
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
      return NextResponse.json({ error: 'Invalid or expired session.' }, { status: 401 });
    }

    const [emailGate, ageGate] = await Promise.all([
      assertEmailVerifiedForAction(uid, 'downloading financial statements'),
      assertAdultUserForAction(uid, 'downloading financial statements'),
    ]);
    if (!emailGate.allowed) {
      return NextResponse.json({ error: emailGate.error }, { status: 403 });
    }
    if (!ageGate.allowed) {
      return NextResponse.json({ error: ageGate.error }, { status: 403 });
    }

    const sp = req.nextUrl.searchParams;
    const currency = (sp.get('currency') || 'NGN').toUpperCase();
    const sourceFilter = sp.get('source') || 'all';
    const formatType = (sp.get('format') || 'csv').toLowerCase();
    const startDateParam = sp.get('startDate');
    const endDateParam = sp.get('endDate');
    const startDateMs = startDateParam ? Date.parse(`${startDateParam}T00:00:00.000Z`) : null;
    const endDateMs = endDateParam ? Date.parse(`${endDateParam}T23:59:59.999Z`) : null;

    const summary = await loadCreatorMonetizationSummary(adminDb, {
      uid,
      currency,
      granularity: 'monthly',
      sourceFilter,
      startDateMs: startDateMs && Number.isFinite(startDateMs) ? startDateMs : null,
      endDateMs: endDateMs && Number.isFinite(endDateMs) ? endDateMs : null,
    });

    const filteredPayouts = summary.payouts.filter((p) => {
      if (startDateMs && Number.isFinite(startDateMs) && p.createdAtMs < startDateMs) return false;
      if (endDateMs && Number.isFinite(endDateMs) && p.createdAtMs > endDateMs) return false;
      return true;
    });

    if (formatType === 'json') {
      return NextResponse.json({
        generatedAt: new Date().toISOString(),
        currency: summary.currency,
        kpis: summary.kpis,
        earnings: summary.earnings,
        payouts: filteredPayouts,
      });
    }

    const header = [
      'Date (UTC)',
      'Category',
      'Revenue Source / Rail',
      'Reference ID',
      'Counterparty / Description',
      'Gross Amount',
      'Platform Fee / Deduction',
      'Net Diamonds',
      'Net Fiat Value',
      'Currency',
      'Status',
      'Notes / Explanation',
    ];

    const rows: string[][] = [header];

    for (const e of summary.earnings) {
      rows.push([
        e.createdAt,
        'Creator Earning',
        e.sourceLabel,
        e.id,
        `${e.title} from ${e.fromUserName}`,
        `${e.grossCoins} Coins`,
        e.platformFeeCoins > 0 ? `${e.platformFeeCoins} Coins` : '0',
        String(e.diamondsEarned),
        e.netFiat.toFixed(2),
        e.currency,
        'Available',
        'Verified creator earning credited to wallet.',
      ]);
    }

    for (const p of filteredPayouts) {
      rows.push([
        p.createdAt,
        'Creator Payout',
        `${p.gateway.toUpperCase()} (${p.bankName})`,
        p.reference,
        `${p.accountName} (${p.accountNumber})`,
        p.grossAmount.toFixed(2),
        `${p.platformFee.toFixed(2)} (${Math.round(p.platformFeeRate * 100)}%)`,
        `-${p.diamondAmount}`,
        p.amount.toFixed(2),
        p.currency,
        p.statusLabel,
        p.statusDescription,
      ]);
    }

    const csvBody = '\uFEFF' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
    const dateStamp = new Date().toISOString().slice(0, 10);

    return new NextResponse(csvBody, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="lonkind-creator-statement-${dateStamp}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    console.error('[GET /api/creator/monetization/statement] Error:', err);
    return NextResponse.json(
      { error: 'Unable to generate financial statement.' },
      { status: 500 }
    );
  }
}
