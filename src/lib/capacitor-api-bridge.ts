'use client';

export const LONKIND_PUBLIC_ORIGIN = 'https://lonkind.com';

const REMOTE_PREFIXES = ['/api/', '/gifts/', '/downloads/', '/firebase-messaging-sw.js'];

/**
 * Returns true when the app is running inside the standalone Capacitor native
 * WebView shell (loaded from local bundled assets rather than lonkind.com).
 */
export function isCapacitorNativeShell(): boolean {
  if (typeof window === 'undefined') return false;
  const origin = window.location?.origin || '';
  if (
    origin === LONKIND_PUBLIC_ORIGIN ||
    origin === 'https://www.lonkind.com' ||
    origin === 'https://impactful-ideas.web.app'
  ) {
    return false;
  }

  const cap = (window as any).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return true;
  }
  if (cap && typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'web') {
    return true;
  }

  const protocol = window.location?.protocol || '';
  const hostname = window.location?.hostname || '';
  const port = window.location?.port || '';
  if (protocol === 'capacitor:' || protocol === 'ionic:') return true;
  if (protocol === 'https:' && hostname === 'localhost' && (!port || port === '443')) {
    return true;
  }
  return false;
}

/**
 * Resolves server-hosted endpoints (/api/*) and on-demand heavy media (/gifts/*, /downloads/*)
 * to https://lonkind.com when running from bundled local APK assets.
 */
export function resolveLonkindRemoteUrl(rawUrl: string): string {
  const input = String(rawUrl || '');
  if (!input || !isCapacitorNativeShell()) return input;

  if (REMOTE_PREFIXES.some((prefix) => input.startsWith(prefix))) {
    return `${LONKIND_PUBLIC_ORIGIN}${input}`;
  }

  try {
    const parsed = new URL(input, window.location.origin);
    if (
      parsed.origin === window.location.origin &&
      REMOTE_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix))
    ) {
      return `${LONKIND_PUBLIC_ORIGIN}${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Ignore malformed relative URLs and return unchanged
  }

  return input;
}

function normalizeHeadersObject(
  inputHeaders: HeadersInit | undefined,
  requestObj?: Request
): Record<string, string> {
  const out: Record<string, string> = {};
  if (requestObj) {
    requestObj.headers.forEach((v, k) => {
      out[k] = v;
    });
  }
  if (inputHeaders) {
    if (inputHeaders instanceof Headers) {
      inputHeaders.forEach((v, k) => {
        out[k] = v;
      });
    } else if (Array.isArray(inputHeaders)) {
      for (const [k, v] of inputHeaders) {
        out[k] = v;
      }
    } else {
      Object.assign(out, inputHeaders);
    }
  }
  return out;
}

/**
 * Installs an idempotent global fetch bridge when running inside the standalone
 * APK shell so all relative `/api/*` requests transparently target `https://lonkind.com/api/*`.
 * Also falls back to Capacitor's native `CapacitorHttp` plugin if a cross-origin JSON
 * request hits a CORS block before backend headers are rolled out.
 */
export function installCapacitorFetchBridge(): void {
  if (typeof window === 'undefined' || !isCapacitorNativeShell()) return;
  const win = window as any;
  if (win.__lonkindFetchBridgeInstalled) return;
  win.__lonkindFetchBridgeInstalled = true;

  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.toString()
        : input.url;

    const rewrittenUrl = resolveLonkindRemoteUrl(rawUrl);
    const isRemoteLonkindApi = rewrittenUrl.startsWith(`${LONKIND_PUBLIC_ORIGIN}/api/`);

    let nextInput: RequestInfo | URL = input;
    if (rewrittenUrl !== rawUrl) {
      if (typeof input === 'string' || input instanceof URL) {
        nextInput = rewrittenUrl;
      } else {
        nextInput = new Request(rewrittenUrl, input);
      }
    }

    try {
      return await nativeFetch(nextInput, init);
    } catch (err) {
      const capHttp = win?.Capacitor?.Plugins?.CapacitorHttp;
      const body = init?.body;
      const canUseCapacitorHttp =
        isRemoteLonkindApi &&
        capHttp &&
        typeof capHttp.request === 'function' &&
        !(typeof FormData !== 'undefined' && body instanceof FormData) &&
        !(typeof Blob !== 'undefined' && body instanceof Blob) &&
        !(typeof ReadableStream !== 'undefined' && body instanceof ReadableStream);

      if (!canUseCapacitorHttp) {
        throw err;
      }

      const method = (
        init?.method ||
        (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      const reqHeaders = normalizeHeadersObject(
        init?.headers,
        input instanceof Request ? input : undefined
      );

      let requestData: unknown = undefined;
      if (typeof body === 'string') {
        try {
          requestData = JSON.parse(body);
        } catch {
          requestData = body;
        }
      }

      const nativeRes = await capHttp.request({
        method,
        url: rewrittenUrl,
        headers: reqHeaders,
        ...(requestData !== undefined ? { data: requestData } : {}),
        responseType: 'text',
      });

      const status = typeof nativeRes?.status === 'number' ? nativeRes.status : 200;
      const resHeaders = new Headers();
      if (nativeRes?.headers && typeof nativeRes.headers === 'object') {
        for (const [k, v] of Object.entries(nativeRes.headers)) {
          if (typeof v === 'string') {
            resHeaders.set(k, v);
          }
        }
      }
      if (!resHeaders.has('content-type')) {
        resHeaders.set('content-type', 'application/json; charset=utf-8');
      }

      const payloadText =
        typeof nativeRes?.data === 'string'
          ? nativeRes.data
          : nativeRes?.data !== undefined
          ? JSON.stringify(nativeRes.data)
          : '';

      return new Response(status === 204 || status === 304 ? null : payloadText, {
        status,
        headers: resHeaders,
      });
    }
  };
}
