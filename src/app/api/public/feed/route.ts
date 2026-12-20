import { NextRequest, NextResponse } from 'next/server';
import { fetchPublicGuestDiscoveryPayload } from '@/lib/public-feed-server';
import { checkRateLimit, getClientIp } from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rl = checkRateLimit({
    namespace: 'public_guest_feed',
    key: clientIp,
    maxRequests: 60,
    windowMs: 60_000,
  });

  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  const { searchParams } = new URL(request.url);
  const category = searchParams.get('category') || 'all';
  const cursor = searchParams.get('cursor') || null;
  const postId = searchParams.get('postId') || undefined;
  const limit = Number(searchParams.get('limit') || 12);

  const payload = await fetchPublicGuestDiscoveryPayload({
    postId,
    category,
    cursor,
    limit,
  });

  return NextResponse.json(payload, {
    headers: {
      'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=30',
    },
  });
}
