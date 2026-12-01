/**
 * Canonical public URL builder for all Lonkind share links (Live Streams, Posts, Profiles).
 * Always uses `https://lonkind.com` in production — even if a user opened the app from
 * the legacy Firebase Hosting domain (`impactful-ideas.web.app` / `impactful-ideas.firebaseapp.com`).
 * Preserves localhost origins during local development.
 */

export const CANONICAL_SITE_URL = (
  process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com'
).replace(/\/+$/, '');

export function getCanonicalShareOrigin(currentOrigin?: string): string {
  const origin =
    typeof currentOrigin === 'string'
      ? currentOrigin
      : typeof window !== 'undefined'
      ? window.location.origin
      : '';

  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return parsed.origin;
      }
    } catch {
      // Fall back to canonical production domain
    }
  }

  return CANONICAL_SITE_URL;
}

export function buildCanonicalShareUrl(pathname: string, currentOrigin?: string): string {
  const base = getCanonicalShareOrigin(currentOrigin);
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${base}${cleanPath}`;
}
