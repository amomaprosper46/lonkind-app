/**
 * Lonkind Direct WhatsApp Business API OTP Gateway
 * =================================================
 * Supports:
 *  1. Official Meta WhatsApp Cloud API (`https://graph.facebook.com/v22.0/<PHONE_NUMBER_ID>/messages`)
 *     - Uses approved Authentication/Utility template when `WHATSAPP_OTP_TEMPLATE_NAME` is configured
 *     - Falls back to standard text message when no template name is set
 *  2. Third-party WhatsApp REST gateways (custom `WHATSAPP_API_URL` + `WHATSAPP_API_KEY`)
 *
 * Environment Variables:
 *  - WHATSAPP_API_URL              (required to activate direct WhatsApp)
 *  - WHATSAPP_API_KEY              (or WHATSAPP_ACCESS_TOKEN / WHATSAPP_TOKEN)
 *  - WHATSAPP_OTP_TEMPLATE_NAME    (optional — Meta Cloud API template name, e.g. lonkind_otp)
 *  - WHATSAPP_OTP_TEMPLATE_LANG    (optional — defaults to en_US)
 *  - WHATSAPP_PROVIDER_MODE        (optional — 'auto' | 'meta_cloud' | 'generic')
 *  - WHATSAPP_WEBHOOK_VERIFY_TOKEN (optional — used by GET /api/whatsapp/webhook)
 *  - WHATSAPP_APP_SECRET           (optional — verifies X-Hub-Signature-256 on webhook POSTs)
 */

export type WhatsAppGatewayMode = 'meta_cloud' | 'generic';

export interface WhatsAppGatewayStatus {
  configured: boolean;
  mode: WhatsAppGatewayMode;
  endpointHost: string | null;
  templateConfigured: boolean;
  templateName: string | null;
  webhookVerifyTokenConfigured: boolean;
  webhookCallbackUrl: string;
}

export interface WhatsAppDispatchResult {
  ok: true;
  messageId?: string;
  mode: WhatsAppGatewayMode;
}

export interface WhatsAppDispatchError {
  ok: false;
  error: string;
  mode: WhatsAppGatewayMode;
}

function getWhatsAppApiUrl(): string {
  return (process.env.WHATSAPP_API_URL || '').trim();
}

function getWhatsAppApiKey(): string {
  return (
    process.env.WHATSAPP_API_KEY ||
    process.env.WHATSAPP_ACCESS_TOKEN ||
    process.env.WHATSAPP_TOKEN ||
    ''
  ).trim();
}

function detectGatewayMode(apiUrl: string): WhatsAppGatewayMode {
  const forced = (process.env.WHATSAPP_PROVIDER_MODE || 'auto').trim().toLowerCase();
  if (forced === 'meta_cloud' || forced === 'meta') return 'meta_cloud';
  if (forced === 'generic' || forced === 'custom') return 'generic';
  if (/graph\.facebook\.com/i.test(apiUrl)) return 'meta_cloud';
  return 'generic';
}

export function isDirectWhatsAppConfigured(): boolean {
  const url = getWhatsAppApiUrl();
  const key = getWhatsAppApiKey();
  if (!url || !key) return false;
  if (url.includes('YOUR_') || key.includes('xxxxxxx') || key.includes('YOUR_')) return false;
  return /^https?:\/\//i.test(url);
}

export function getWhatsAppGatewayStatus(): WhatsAppGatewayStatus {
  const url = getWhatsAppApiUrl();
  const mode = detectGatewayMode(url);
  let endpointHost: string | null = null;
  if (url) {
    try {
      endpointHost = new URL(url).host;
    } catch {
      endpointHost = null;
    }
  }
  const templateName = (process.env.WHATSAPP_OTP_TEMPLATE_NAME || '').trim() || null;
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com').replace(/\/$/, '');

  return {
    configured: isDirectWhatsAppConfigured(),
    mode,
    endpointHost,
    templateConfigured: Boolean(templateName),
    templateName,
    webhookVerifyTokenConfigured: Boolean((process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim()),
    webhookCallbackUrl: `${appUrl}/api/whatsapp/webhook`,
  };
}

/**
 * Dispatches an OTP or transactional SMS-style message over the configured Direct WhatsApp API.
 */
export async function dispatchDirectWhatsAppOtp(params: {
  phoneE164: string;
  otpCode: string;
  ttlMinutes?: number;
  customMessage?: string;
}): Promise<WhatsAppDispatchResult | WhatsAppDispatchError> {
  const apiUrl = getWhatsAppApiUrl();
  const apiKey = getWhatsAppApiKey();
  const mode = detectGatewayMode(apiUrl);

  if (!isDirectWhatsAppConfigured()) {
    return {
      ok: false,
      mode,
      error: 'Direct WhatsApp API credentials (WHATSAPP_API_URL / WHATSAPP_API_KEY) are not configured.',
    };
  }

  const recipientDigits = params.phoneE164.replace(/^\+/, '').replace(/\D/g, '');
  const ttl = params.ttlMinutes ?? 5;
  const messageBody =
    params.customMessage ||
    `Your Lonkind verification code is ${params.otpCode}. Valid for ${ttl} minutes. Never share this code with anyone.`;

  let payload: Record<string, unknown>;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  if (mode === 'meta_cloud') {
    const templateName = (process.env.WHATSAPP_OTP_TEMPLATE_NAME || '').trim();
    const templateLang = (process.env.WHATSAPP_OTP_TEMPLATE_LANG || 'en_US').trim();

    if (templateName) {
      // Official Meta WhatsApp Cloud API Authentication Template payload
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'template',
        template: {
          name: templateName,
          language: { code: templateLang },
          components: [
            {
              type: 'body',
              parameters: [{ type: 'text', text: params.otpCode }],
            },
            {
              type: 'button',
              sub_type: 'url',
              index: '0',
              parameters: [{ type: 'text', text: params.otpCode }],
            },
          ],
        },
      };
    } else {
      // Standard Meta WhatsApp Cloud API text message (useful for sandbox/test numbers or active 24h windows)
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: messageBody,
        },
      };
    }
  } else {
    // Generic third-party WhatsApp REST Gateway payload
    payload = {
      to: recipientDigits,
      phone: params.phoneE164,
      recipient: recipientDigits,
      message: messageBody,
      text: messageBody,
      body: messageBody,
      otp: params.otpCode,
      type: 'text',
    };
    headers['X-API-Key'] = apiKey;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const data = await res.json().catch(() => null);
    const metaMessageId = data?.messages?.[0]?.id;
    const genericId = data?.message_id || data?.messageId || data?.id || data?.data?.id;

    if (
      res.ok &&
      !data?.error &&
      (metaMessageId ||
        genericId ||
        data?.success === true ||
        data?.status === 'success' ||
        data?.status === 'sent' ||
        data?.status === 'queued' ||
        data?.sent === true ||
        res.status === 200 ||
        res.status === 201 ||
        res.status === 202)
    ) {
      return {
        ok: true,
        mode,
        messageId: String(metaMessageId || genericId || ''),
      };
    }

    const errMsg =
      data?.error?.message ||
      data?.message ||
      (typeof data?.error === 'string' ? data.error : null) ||
      `WhatsApp API HTTP ${res.status}`;
    return {
      ok: false,
      mode,
      error: String(errMsg).slice(0, 240),
    };
  } catch (err: any) {
    return {
      ok: false,
      mode,
      error: String(err?.message || 'WhatsApp API network timeout').slice(0, 240),
    };
  }
}
