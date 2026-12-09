/**
 * Lonkind Direct WhatsApp Business API & Infobip OTP Gateway
 * ===========================================================
 * Supports:
 *  1. Infobip WhatsApp Business API + Infobip SMS (`https://<subdomain>.api.infobip.com`)
 *     - Uses `Authorization: App <API_KEY>`
 *     - Sends approved WhatsApp Authentication templates via `/whatsapp/1/message/template`
 *       (with Copy Code URL button parameter) or free-form text via `/whatsapp/1/message/text`
 *     - Also exports `dispatchInfobipSmsOtp` (`/sms/2/text/advanced`) for instant SMS failover
 *  2. Official Meta WhatsApp Cloud API (`https://graph.facebook.com/v22.0/<PHONE_NUMBER_ID>/messages`)
 *  3. Generic third-party WhatsApp REST gateways (custom `WHATSAPP_API_URL` + `WHATSAPP_API_KEY`)
 *
 * Environment Variables:
 *  - WHATSAPP_API_URL / INFOBIP_BASE_URL (required)
 *  - WHATSAPP_API_KEY / INFOBIP_API_KEY / WHATSAPP_ACCESS_TOKEN (required)
 *  - WHATSAPP_SENDER                     (Infobip WhatsApp sender number, e.g. 447860088970 or 16017168752)
 *  - INFOBIP_SMS_SENDER                  (optional Infobip SMS sender ID/number, e.g. 16017168752)
 *  - WHATSAPP_OTP_TEMPLATE_NAME          (optional — e.g. authentication)
 *  - WHATSAPP_OTP_TEMPLATE_LANG          (optional — defaults to en for Infobip, en_US for Meta)
 *  - WHATSAPP_PROVIDER_MODE              (optional — 'auto' | 'infobip' | 'meta_cloud' | 'generic')
 *  - WHATSAPP_WEBHOOK_VERIFY_TOKEN       (optional — used by GET /api/whatsapp/webhook)
 *  - WHATSAPP_APP_SECRET                 (optional — verifies X-Hub-Signature-256 on webhook POSTs)
 */

export type WhatsAppGatewayMode = 'infobip' | 'meta_cloud' | 'generic';

export interface WhatsAppGatewayStatus {
  configured: boolean;
  mode: WhatsAppGatewayMode;
  endpointHost: string | null;
  sender: string | null;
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

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getWhatsAppApiUrl(): string {
  return normalizeUrl(process.env.WHATSAPP_API_URL || process.env.INFOBIP_BASE_URL || '');
}

function getWhatsAppApiKey(): string {
  return (
    process.env.WHATSAPP_API_KEY ||
    process.env.INFOBIP_API_KEY ||
    process.env.WHATSAPP_ACCESS_TOKEN ||
    process.env.WHATSAPP_TOKEN ||
    ''
  ).trim();
}

function getWhatsAppSender(): string {
  return (process.env.WHATSAPP_SENDER || process.env.INFOBIP_WHATSAPP_SENDER || '').trim();
}

export function detectWhatsAppGatewayMode(apiUrl = getWhatsAppApiUrl()): WhatsAppGatewayMode {
  const forced = (process.env.WHATSAPP_PROVIDER_MODE || 'auto').trim().toLowerCase();
  if (forced === 'infobip') return 'infobip';
  if (forced === 'meta_cloud' || forced === 'meta') return 'meta_cloud';
  if (forced === 'generic' || forced === 'custom') return 'generic';
  if (/\.api\.infobip\.com/i.test(apiUrl)) return 'infobip';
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

export function isInfobipConfigured(): boolean {
  return isDirectWhatsAppConfigured() && detectWhatsAppGatewayMode() === 'infobip';
}

export function getWhatsAppGatewayStatus(): WhatsAppGatewayStatus {
  const url = getWhatsAppApiUrl();
  const mode = detectWhatsAppGatewayMode(url);
  let endpointHost: string | null = null;
  if (url) {
    try {
      endpointHost = new URL(url).host;
    } catch {
      endpointHost = null;
    }
  }
  const templateName = (process.env.WHATSAPP_OTP_TEMPLATE_NAME || '').trim() || null;
  const sender = getWhatsAppSender() || null;
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com').replace(/\/$/, '');

  return {
    configured: isDirectWhatsAppConfigured(),
    mode,
    endpointHost,
    sender,
    templateConfigured: Boolean(templateName),
    templateName,
    webhookVerifyTokenConfigured: Boolean((process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim()),
    webhookCallbackUrl: `${appUrl}/api/whatsapp/webhook`,
  };
}

function getInfobipBaseOrigin(apiUrl: string): string {
  try {
    return new URL(apiUrl).origin;
  } catch {
    return apiUrl.replace(/\/+$/, '');
  }
}

/**
 * Dispatches an OTP via Infobip WhatsApp API (`/whatsapp/1/message/template` or `/whatsapp/1/message/text`).
 */
async function dispatchViaInfobipWhatsApp(params: {
  apiUrl: string;
  apiKey: string;
  recipientDigits: string;
  otpCode: string;
  messageBody: string;
  useCustomTextOnly?: boolean;
}): Promise<WhatsAppDispatchResult | WhatsAppDispatchError> {
  const baseOrigin = getInfobipBaseOrigin(params.apiUrl);
  const sender = getWhatsAppSender();
  if (!sender) {
    return {
      ok: false,
      mode: 'infobip',
      error: 'Infobip WhatsApp sender number (WHATSAPP_SENDER) is not configured.',
    };
  }

  const templateName = (process.env.WHATSAPP_OTP_TEMPLATE_NAME || '').trim();
  const templateLang = (process.env.WHATSAPP_OTP_TEMPLATE_LANG || 'en').trim();
  const useTemplate = Boolean(templateName) && !params.useCustomTextOnly;

  const endpoint = useTemplate
    ? `${baseOrigin}/whatsapp/1/message/template`
    : `${baseOrigin}/whatsapp/1/message/text`;

  const payload = useTemplate
    ? {
        messages: [
          {
            from: sender.replace(/^\+/, ''),
            to: params.recipientDigits,
            content: {
              templateName,
              templateData: {
                body: {
                  placeholders: [params.otpCode],
                },
                buttons: [
                  {
                    type: 'URL',
                    parameter: params.otpCode,
                  },
                ],
              },
              language: templateLang,
            },
          },
        ],
      }
    : {
        from: sender.replace(/^\+/, ''),
        to: params.recipientDigits,
        content: {
          text: params.messageBody,
        },
      };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `App ${params.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const data = await res.json().catch(() => null);
    const firstMsg = Array.isArray(data?.messages) ? data.messages[0] : data;
    const statusGroup = String(firstMsg?.status?.groupName || '').toUpperCase();
    const msgId = String(firstMsg?.messageId || data?.messageId || '');

    if (res.ok && statusGroup !== 'REJECTED' && statusGroup !== 'UNDELIVERABLE') {
      return {
        ok: true,
        mode: 'infobip',
        messageId: msgId,
      };
    }

    const errMsg =
      firstMsg?.status?.description ||
      data?.requestError?.serviceException?.text ||
      data?.message ||
      `Infobip WhatsApp HTTP ${res.status}`;
    return {
      ok: false,
      mode: 'infobip',
      error: String(errMsg).slice(0, 240),
    };
  } catch (err: any) {
    return {
      ok: false,
      mode: 'infobip',
      error: String(err?.message || 'Infobip WhatsApp network timeout').slice(0, 240),
    };
  }
}

/**
 * Dispatches an SMS OTP via Infobip SMS API (`/sms/2/text/advanced`).
 * Used as an immediate carrier SMS fallback whenever Infobip WhatsApp cannot reach a recipient.
 */
export async function dispatchInfobipSmsOtp(params: {
  phoneE164: string;
  otpCode: string;
  ttlMinutes?: number;
  customMessage?: string;
}): Promise<{ ok: true; messageId?: string } | { ok: false; error: string }> {
  if (!isInfobipConfigured()) {
    return { ok: false, error: 'Infobip SMS credentials are not configured.' };
  }

  const baseOrigin = getInfobipBaseOrigin(getWhatsAppApiUrl());
  const apiKey = getWhatsAppApiKey();
  const smsSender = (
    process.env.INFOBIP_SMS_SENDER ||
    'Lonkind'
  ).trim();
  const recipientDigits = params.phoneE164.replace(/^\+/, '').replace(/\D/g, '');
  const ttl = params.ttlMinutes ?? 5;
  const text =
    params.customMessage ||
    `Your Lonkind verification code is ${params.otpCode}. Valid for ${ttl} minutes. Never share this code.`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseOrigin}/sms/2/text/advanced`, {
      method: 'POST',
      headers: {
        Authorization: `App ${apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            destinations: [{ to: recipientDigits }],
            from: smsSender.replace(/^\+/, ''),
            text,
          },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const data = await res.json().catch(() => null);
    const firstMsg = Array.isArray(data?.messages) ? data.messages[0] : null;
    const statusGroup = String(firstMsg?.status?.groupName || '').toUpperCase();
    const msgId = String(firstMsg?.messageId || '');

    if (res.ok && firstMsg && statusGroup !== 'REJECTED' && statusGroup !== 'UNDELIVERABLE') {
      return { ok: true, messageId: msgId };
    }

    const errMsg =
      firstMsg?.status?.description ||
      data?.requestError?.serviceException?.text ||
      data?.message ||
      `Infobip SMS HTTP ${res.status}`;
    return { ok: false, error: String(errMsg).slice(0, 240) };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || 'Infobip SMS network timeout').slice(0, 240) };
  }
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
  const mode = detectWhatsAppGatewayMode(apiUrl);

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

  if (mode === 'infobip') {
    return dispatchViaInfobipWhatsApp({
      apiUrl,
      apiKey,
      recipientDigits,
      otpCode: params.otpCode,
      messageBody,
    });
  }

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
