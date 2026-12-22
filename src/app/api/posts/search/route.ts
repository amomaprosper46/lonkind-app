import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminAuth } from '@/lib/firebase-admin';
import { searchPosts } from '@/ai/flows/search-posts';
import { searchNearbyPosts } from '@/ai/flows/search-nearby-posts';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

const SearchSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('keyword'),
    searchText: z.string().trim().min(1).max(120),
  }),
  z.object({
    mode: z.literal('nearby'),
    geohash: z.string().trim().min(4).max(16),
  }),
]);

/**
 * POST /api/posts/search
 * Strictly authenticated search endpoint enforcing Lonkind's login-only feed policy.
 */
export async function POST(req: NextRequest) {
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

  const rl = checkRateLimit({
    namespace: 'posts_search',
    key: `${uid}:${getClientIp(req)}`,
    maxRequests: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const raw = await req.json().catch(() => null);
  const parsed = SearchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid search query.', posts: [] }, { status: 400 });
  }

  if (parsed.data.mode === 'keyword') {
    const result = await searchPosts({ searchText: parsed.data.searchText });
    return NextResponse.json(result);
  }

  const result = await searchNearbyPosts({ geohash: parsed.data.geohash });
  return NextResponse.json(result);
}
