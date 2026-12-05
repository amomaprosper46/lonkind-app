import { NextResponse } from 'next/server';

const SAFE_INTERNAL_PATH_REGEX = /^\/(?!\/)[a-zA-Z0-9_\-/?=&.%]+$/;

/**
 * Validates that a `returnPath` query/body param is a strictly internal app route
 * (prevents open redirects while supporting fallback return to `/live/{hostId}`).
 */
export function sanitizeInternalReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240) return null;
  if (!SAFE_INTERNAL_PATH_REGEX.test(trimmed)) return null;
  return trimmed;
}

export interface PopupCheckoutCallbackParams {
  status: 'success' | 'failed';
  coins?: number;
  bonus?: number;
  reference?: string;
  reason?: string;
  returnPath?: string | null;
  origin: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Returns a lightweight, self-closing HTML confirmation page when coin checkout
 * was launched in `mode=popup` (e.g. from inside an active Live Stream).
 *
 * - Notifies the opener tab via `window.opener.postMessage` (same-origin) and
 *   `localStorage` so the live stream updates the viewer's balance immediately
 *   WITHOUT reloading or kicking the viewer out of the live room.
 */
export function buildPopupCheckoutCallbackResponse(
  params: PopupCheckoutCallbackParams
): NextResponse {
  const safeReturnPath = sanitizeInternalReturnPath(params.returnPath);
  const fallbackHref = safeReturnPath
    ? `${params.origin}${safeReturnPath}`
    : `${params.origin}/settings/wallet?payment=${params.status === 'success' ? 'success' : 'failed'}`;

  const payload = {
    type: 'LONKIND_COIN_PURCHASE_RESULT',
    status: params.status,
    coins: Number(params.coins || 0),
    bonus: Number(params.bonus || 0),
    reference: String(params.reference || ''),
    reason: String(params.reason || ''),
    timestamp: Date.now(),
  };

  const serializedPayload = JSON.stringify(payload).replace(/</g, '\\u003c');
  const serializedFallback = JSON.stringify(fallbackHref).replace(/</g, '\\u003c');

  const isSuccess = params.status === 'success';
  const headline = isSuccess
    ? 'Payment Confirmed!'
    : 'Payment Not Completed';
  const subtext = isSuccess
    ? `${Number(params.coins || 0).toLocaleString()} Lonkind Coins have been added to your balance.${
        Number(params.bonus || 0) > 0
          ? ` Includes +${Number(params.bonus).toLocaleString()} First-Purchase Bonus Coins!`
          : ''
      }`
    : `We could not confirm this payment (${escapeHtml(params.reason || 'cancelled')}). You can safely close this window and stay in the live stream.`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(headline)} — Lonkind</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #020617;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 20px;
      box-sizing: border-box;
    }
    .card {
      width: 100%;
      max-width: 380px;
      background: #0f172a;
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 24px;
      padding: 28px 24px;
      text-align: center;
      box-shadow: 0 24px 48px rgba(0,0,0,0.5);
    }
    .icon {
      width: 56px;
      height: 56px;
      margin: 0 auto 16px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 26px;
      background: ${isSuccess ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.18)'};
      border: 1px solid ${isSuccess ? 'rgba(16,185,129,0.45)' : 'rgba(244,63,94,0.45)'};
    }
    h1 { font-size: 20px; margin: 0 0 8px; font-weight: 800; }
    p { font-size: 13px; line-height: 1.5; color: #cbd5e1; margin: 0 0 20px; }
    button {
      width: 100%;
      height: 44px;
      border: none;
      border-radius: 14px;
      background: linear-gradient(90deg, #6366f1, #ec4899);
      color: #fff;
      font-weight: 800;
      font-size: 14px;
      cursor: pointer;
    }
    .hint { font-size: 11px; color: #94a3b8; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${isSuccess ? '✓' : '!'}</div>
    <h1>${escapeHtml(headline)}</h1>
    <p>${escapeHtml(subtext)}</p>
    <button id="returnBtn" type="button">Return to Live Stream</button>
    <div class="hint" id="hintText">Closing this window automatically...</div>
  </div>
  <script>
    (function () {
      var payload = ${serializedPayload};
      var fallbackHref = ${serializedFallback};
      try {
        localStorage.setItem('lonkind_coin_purchase_event', JSON.stringify(payload));
      } catch (_) {}
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
        }
      } catch (_) {}

      function finishAndClose() {
        try { window.close(); } catch (_) {}
        setTimeout(function () {
          if (!window.closed) {
            if (!window.opener) {
              window.location.replace(fallbackHref);
            } else {
              var hint = document.getElementById('hintText');
              if (hint) hint.textContent = 'Coins updated! You may close this tab to return to the live stream.';
            }
          }
        }, 350);
      }

      var btn = document.getElementById('returnBtn');
      if (btn) btn.addEventListener('click', finishAndClose);
      setTimeout(finishAndClose, 700);
    })();
  </script>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
