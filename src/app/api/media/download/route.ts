import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_MEDIA_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
  'images.unsplash.com',
  'lh3.googleusercontent.com',
]);

function isTrustedMediaUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      ALLOWED_MEDIA_HOSTS.has(host) ||
      host.endsWith('.firebasestorage.app') ||
      host.endsWith('.googleusercontent.com')
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeDownloadFilename(rawName: string): string {
  const cleaned = rawName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
  if (!cleaned) return 'Lonkind-media';
  return cleaned.startsWith('Lonkind') ? cleaned : `Lonkind-${cleaned}`;
}

export const dynamic = 'force-dynamic';

/**
 * GET /api/media/download
 * Streams trusted Lonkind media assets with safe CORS + attachment headers so client-side
 * watermarking and direct device saves work cleanly on web and Android WebView.
 */
export async function GET(req: NextRequest) {
  const rawUrl = (req.nextUrl.searchParams.get('url') || '').trim();
  const rawName = (req.nextUrl.searchParams.get('name') || 'Lonkind-media').trim();
  const parsedUrl = isTrustedMediaUrl(rawUrl);

  if (!parsedUrl) {
    return NextResponse.json(
      { error: 'Invalid or untrusted media URL.' },
      { status: 400 }
    );
  }

  try {
    const upstream = await fetch(parsedUrl.toString(), {
      method: 'GET',
      cache: 'no-store',
    });

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { error: 'Could not retrieve media file.' },
        { status: upstream.status === 404 ? 404 : 502 }
      );
    }

    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (contentLength > 120 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Media exceeds 120 MB download limit.' },
        { status: 413 }
      );
    }

    const contentType =
      upstream.headers.get('content-type') || 'application/octet-stream';
    if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
      return NextResponse.json(
        { error: 'Only image and video files can be downloaded.' },
        { status: 415 }
      );
    }

    const filename = sanitizeDownloadFilename(rawName);
    const headers = new Headers();
    headers.set('Content-Type', contentType);
    headers.set('Content-Disposition', `attachment; filename="${filename}"`);
    headers.set('Cache-Control', 'private, max-age=300');
    if (contentLength > 0) {
      headers.set('Content-Length', String(contentLength));
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers,
    });
  } catch (err: any) {
    console.error('[GET /api/media/download] error:', err?.message || err);
    return NextResponse.json(
      { error: 'Failed to download media right now.' },
      { status: 502 }
    );
  }
}
