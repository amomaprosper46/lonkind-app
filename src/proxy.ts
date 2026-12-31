import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_PROD_ORIGINS = new Set([
  'https://lonkind.com',
  'https://www.lonkind.com',
  'https://impactful-ideas.web.app',
  'https://impactful-ideas.firebaseapp.com',
]);

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return true;
  if (ALLOWED_PROD_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
      (parsed.protocol === 'https:' ||
        parsed.protocol === 'http:' ||
        parsed.protocol === 'capacitor:' ||
        parsed.protocol === 'ionic:')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function applySecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  res.headers.set('X-DNS-Prefetch-Control', 'off');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.headers.set('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'self';");
  return res;
}

const LEGACY_FIREBASE_HOSTS = new Set([
  'impactful-ideas.web.app',
  'impactful-ideas.firebaseapp.com',
]);

/**
 * Defense-in-Depth Proxy (Next.js 16):
 * - Redirects legacy Firebase Hosting page visits (`impactful-ideas.web.app` / `.firebaseapp.com`)
 *   to canonical `https://lonkind.com` while preserving Firebase Auth (`/__/auth/*`) & API routes.
 * - Enforces strict CORS on `/api/*` allowing only `https://lonkind.com` & local dev origins.
 * - Attaches standard HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`,
 *   `Referrer-Policy`) to all matched responses.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const origin = req.headers.get('origin') || '';

  // Defense-in-depth: block spoofed internal subrequest headers and disabled Next Image Optimization API
  if (req.headers.has('x-middleware-subrequest')) {
    return applySecurityHeaders(
      new NextResponse(JSON.stringify({ error: 'Forbidden header.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  }
  if (pathname === '/_next/image' || pathname.startsWith('/_next/image/')) {
    return applySecurityHeaders(new NextResponse('Not Found', { status: 404 }));
  }

  // Canonicalize HTTP or www/legacy Firebase Hosting browser visits to https://lonkind.com (301 permanent)
  const rawHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '');
  const forwardedProto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();

  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    !pathname.startsWith('/api/') &&
    !pathname.startsWith('/__/auth') &&
    !pathname.startsWith('/_next/')
  ) {
    const isLegacyOrWwwHost = LEGACY_FIREBASE_HOSTS.has(rawHost) || rawHost === 'www.lonkind.com';
    const isInsecureProdHttp = rawHost === 'lonkind.com' && forwardedProto === 'http';
    if (isLegacyOrWwwHost || isInsecureProdHttp) {
      return applySecurityHeaders(NextResponse.redirect(`https://lonkind.com${pathname}${search}`, 301));
    }
    // Redirect legacy /privacy-policy alias permanently to canonical /privacy
    if (pathname === '/privacy-policy' || pathname === '/privacy-policy/') {
      const targetUrl = req.nextUrl.clone();
      targetUrl.pathname = '/privacy';
      return applySecurityHeaders(NextResponse.redirect(targetUrl, 301));
    }
  }

  if (pathname.startsWith('/api/')) {
    const allowed = isAllowedOrigin(origin);

    // Handle CORS preflight requests
    if (req.method === 'OPTIONS') {
      if (origin && !allowed) {
        return applySecurityHeaders(
          new NextResponse(JSON.stringify({ error: 'CORS origin not allowed.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      const preflight = new NextResponse(null, { status: 204 });
      if (origin && allowed) {
        preflight.headers.set('Access-Control-Allow-Origin', origin);
        preflight.headers.set('Access-Control-Allow-Credentials', 'true');
        preflight.headers.set(
          'Access-Control-Allow-Methods',
          'GET, POST, PUT, PATCH, DELETE, OPTIONS'
        );
        preflight.headers.set(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, X-Requested-With, X-Firebase-AppCheck'
        );
        preflight.headers.set('Vary', 'Origin');
      }
      return applySecurityHeaders(preflight);
    }

    // Block cross-origin API calls from unauthorized origins (webhooks have no Origin header)
    if (origin && !allowed) {
      return applySecurityHeaders(
        NextResponse.json({ error: 'Origin not permitted by Lonkind CORS policy.' }, { status: 403 })
      );
    }

    const res = NextResponse.next();
    if (origin && allowed) {
      res.headers.set('Access-Control-Allow-Origin', origin);
      res.headers.set('Access-Control-Allow-Credentials', 'true');
      res.headers.set('Vary', 'Origin');
    }
    return applySecurityHeaders(res);
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: [
    '/api/:path*',
    '/_next/image',
    '/_next/image/:path*',
    '/((?!_next/static|_next/image|__/auth|favicon.ico|robots.txt|sitemap.xml|manifest.json|sw.js|firebase-messaging-sw.js).*)',
  ],
};
