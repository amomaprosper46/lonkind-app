import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  loadCreatorMonetizationSummary,
  type AnalyticsGranularity,
} from '@/lib/creator-analytics-server';

export const dynamic = 'force-dynamic';

function resolveRangeDates(
  range: string | null,
  startDateParam: string | null,
  endDateParam: string | null
): { startDateMs: number | null; endDateMs: number | null } {
  const nowMs = Date.now();

  if (startDateParam || endDateParam) {
    const startMs = startDateParam ? Date.parse(`${startDateParam}T00:00:00.000Z`) : null;
    const endMs = endDateParam ? Date.parse(`${endDateParam}T23:59:59.999Z`) : null;
    return {
      startDateMs: startMs && Number.isFinite(startMs) ? startMs : null,
      endDateMs: endMs && Number.isFinite(endMs) ? endMs : null,
    };
  }

  switch (range) {
    case '7d':
      return { startDateMs: nowMs - 7 * 24 * 60 * 60 * 1000, endDateMs: nowMs };
    case '30d':
      return { startDateMs: nowMs - 30 * 24 * 60 * 60 * 1000, endDateMs: nowMs };
    case '90d':
      return { startDateMs: nowMs - 90 * 24 * 60 * 60 * 1000, endDateMs: nowMs };
    case '1y':
      return { startDateMs: nowMs - 365 * 24 * 60 * 60 * 1000, endDateMs: nowMs };
    default:
      return { startDateMs: null, endDateMs: null };
  }
}

/**
 * GET /api/creator/monetization/summary
 * Returns 100% verified server-aggregated creator KPIs, interactive chart data,
 * revenue source breakdown, unified earnings, payouts, and purchase history.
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

    const sp = req.nextUrl.searchParams;
    const currency = (sp.get('currency') || 'NGN').toUpperCase();
    const rawGran = (sp.get('granularity') || 'daily').toLowerCase();
    const granularity: AnalyticsGranularity = ['daily', 'weekly', 'monthly', 'yearly'].includes(
      rawGran
    )
      ? (rawGran as AnalyticsGranularity)
      : 'daily';
    const sourceFilter = sp.get('source') || 'all';
    const { startDateMs, endDateMs } = resolveRangeDates(
      sp.get('range'),
      sp.get('startDate'),
      sp.get('endDate')
    );

    const summary = await loadCreatorMonetizationSummary(adminDb, {
      uid,
      currency,
      granularity,
      sourceFilter,
      startDateMs,
      endDateMs,
    });

    return NextResponse.json({ success: true, ...summary });
  } catch (err: any) {
    console.error('[GET /api/creator/monetization/summary] Error:', err);
    return NextResponse.json(
      { error: 'Unable to load creator monetization summary.' },
      { status: 500 }
    );
  }
}
