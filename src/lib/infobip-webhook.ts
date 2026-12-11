import crypto from 'crypto';

/**
 * Infobip WhatsApp Webhook Verification, Payload Validation & Privacy Redaction
 * -----------------------------------------------------------------------------
 * Supports Infobip official Notification Profile HMAC SHA-256 authentication:
 *   - Header: `X-Hub-Signature` (also checks `X-Hub-Signature-256` / `X-Infobip-Signature`)
 *   - Supports `<hex>`, `sha256=<hex>`, or base64-encoded HMAC-SHA256 digests
 *   - Constant-time `crypto.timingSafeEqual` comparison over raw request bytes
 *
 * Supported Infobip WhatsApp Event Categories:
 *   1. inbound_message      - User replies (`results[].message` / MO_OTT_CONTACT)
 *   2. delivery_report      - DLR status transitions (`results[].status`)
 *   3. seen_status          - Read receipts (`results[].seenAt`)
 *   4. template_update      - WhatsApp template approval/rejection/pause updates
 *   5. account_registration - WABA / sender registration & verification status
 *   6. account_update       - Quality rating, messaging tier, display name & ban state
 *
 * Privacy & Security Guarantees:
 *   - Phone numbers are masked (`+***1234`) + one-way HMAC fingerprinted (`phoneHash`).
 *   - Verification codes / OTPs (4-8 digits) and credentials are scrubbed before persistence.
 *   - Deterministic `dedupKey` prevents duplicate storage/processing on retries.
 */

export type InfobipWhatsAppEventCategory =
  | 'inbound_message'
  | 'delivery_report'
  | 'seen_status'
  | 'template_update'
  | 'account_registration'
  | 'account_update';

export interface NormalizedInfobipEvent {
  dedupKey: string;
  category: InfobipWhatsAppEventCategory;
  eventName: string;
  messageId: string | null;
  senderMasked: string | null;
  recipientMasked: string | null;
  recipientHash: string | null;
  statusGroup: string | null;
  statusName: string | null;
  statusDescription: string | null;
  errorGroup: string | null;
  errorName: string | null;
  errorDescription: string | null;
  templateId: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  templateStatus: string | null;
  templateReason: string | null;
  accountEntityId: string | null;
  accountStatus: string | null;
  qualityRating: string | null;
  messageType: string | null;
  redactedPreview: string | null;
  occurredAt: string | null;
}

export const INFOBIP_MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KB hard cap

/**
 * Reads configured Infobip webhook HMAC secret from server environment.
 */
export function getInfobipWebhookSecret(): string {
  return (process.env.INFOBIP_WEBHOOK_SECRET || '').trim();
}

/**
 * Verifies Infobip HMAC-SHA256 webhook signature against the raw request body
 * using constant-time buffer comparison (`crypto.timingSafeEqual`).
 */
export function verifyInfobipHmacSignature(params: {
  rawBody: string;
  signatureHeader: string | null | undefined;
  secret: string;
}): boolean {
  const { rawBody, signatureHeader, secret } = params;
  const cleanSecret = String(secret || '').trim();
  const rawHeader = String(signatureHeader || '').trim();

  if (!cleanSecret || !rawHeader || typeof rawBody !== 'string') {
    return false;
  }

  // Handle optional `sha256=` prefix or comma-separated signature lists
  const candidates = rawHeader
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part.toLowerCase().startsWith('sha256=') ? part.slice(7).trim() : part));

  if (candidates.length === 0) return false;

  const hmacHex = crypto
    .createHmac('sha256', cleanSecret)
    .update(rawBody, 'utf8')
    .digest('hex');
  const expectedHexBuf = Buffer.from(hmacHex, 'hex');

  const hmacBase64 = crypto
    .createHmac('sha256', cleanSecret)
    .update(rawBody, 'utf8')
    .digest('base64');
  const expectedB64Buf = Buffer.from(hmacBase64, 'utf8');

  for (const candidate of candidates) {
    if (/^[a-f0-9]{64}$/i.test(candidate)) {
      const actualHexBuf = Buffer.from(candidate.toLowerCase(), 'hex');
      if (
        actualHexBuf.length === expectedHexBuf.length &&
        crypto.timingSafeEqual(actualHexBuf, expectedHexBuf)
      ) {
        return true;
      }
    } else if (/^[A-Za-z0-9+/=]{43,48}$/.test(candidate)) {
      const actualB64Buf = Buffer.from(candidate, 'utf8');
      if (
        actualB64Buf.length === expectedB64Buf.length &&
        crypto.timingSafeEqual(actualB64Buf, expectedB64Buf)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Masks phone numbers / sender identifiers so raw MSISDNs are never stored in event logs.
 */
export function maskPhoneIdentifier(raw: unknown): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const digits = s.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  const last4 = digits.slice(-4);
  const prefix = s.startsWith('+') ? `+${digits.slice(0, Math.min(3, digits.length - 4))}` : digits.slice(0, Math.min(3, digits.length - 4));
  return `${prefix}••••${last4}`;
}

/**
 * Computes a one-way keyed SHA-256 fingerprint for phone correlation without storing plaintext PII.
 */
export function hashPhoneIdentifier(raw: unknown): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return null;
  const salt = process.env.PHONE_HASH_SALT || process.env.INFOBIP_WEBHOOK_SECRET || 'lonkind-wa-salt';
  return crypto.createHmac('sha256', salt).update(digits).digest('hex').slice(0, 32);
}

/**
 * Scrubs OTP codes (4-8 digits), PINs, bearer tokens, passwords, and secrets from inbound text.
 */
export function redactSensitiveContent(raw: unknown, maxLen = 140): string | null {
  if (raw === null || raw === undefined) return null;
  let text = String(raw)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;

  // Redact explicit credential/key patterns and standalone 4-8 digit verification codes
  text = text
    .replace(/\b(?:App|Bearer)\s+[A-Za-z0-9._-]{12,}/gi, '[REDACTED_CREDENTIAL]')
    .replace(/\b(?:otp|code|pin|passcode|verification|token|password|secret)\s*[:=#-]?\s*[A-Za-z0-9-]{4,32}/gi, '[REDACTED_SECRET]')
    .replace(/\b\d{4,8}\b/g, '[REDACTED_CODE]');

  return text.slice(0, maxLen);
}

function sha256Short(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex').slice(0, 40);
}

function sanitizeShortString(val: unknown, maxLen = 120): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return s ? s.slice(0, maxLen) : null;
}

function classifySingleResultItem(item: Record<string, any>): NormalizedInfobipEvent | null {
  if (!item || typeof item !== 'object') return null;

  const messageId = sanitizeShortString(item.messageId || item.pairedMessageId, 128);
  const senderMasked = maskPhoneIdentifier(item.from || item.sender);
  const recipientRaw = item.to || item.contact?.phoneNumber;
  const recipientMasked = maskPhoneIdentifier(recipientRaw);
  const recipientHash = hashPhoneIdentifier(recipientRaw);

  // 1. Seen / Read Receipt Report
  if (item.seenAt && !item.message) {
    const occurredAt = sanitizeShortString(item.seenAt, 64);
    const dedupKey = sha256Short(
      `seen:${messageId || ''}:${recipientHash || ''}:${occurredAt || ''}`
    );
    return {
      dedupKey,
      category: 'seen_status',
      eventName: 'SEEN',
      messageId,
      senderMasked,
      recipientMasked,
      recipientHash,
      statusGroup: 'SEEN',
      statusName: 'SEEN',
      statusDescription: 'Recipient opened message',
      errorGroup: null,
      errorName: null,
      errorDescription: null,
      templateId: null,
      templateName: null,
      templateLanguage: null,
      templateStatus: null,
      templateReason: null,
      accountEntityId: sanitizeShortString(item.entityId, 64),
      accountStatus: null,
      qualityRating: null,
      messageType: null,
      redactedPreview: null,
      occurredAt,
    };
  }

  // 2. Delivery Report (DLR)
  if (item.status && typeof item.status === 'object') {
    const statusGroup = sanitizeShortString(item.status.groupName, 64);
    const statusName = sanitizeShortString(item.status.name, 80);
    const statusDescription = sanitizeShortString(item.status.description, 160);
    const errorGroup = sanitizeShortString(item.error?.groupName, 64);
    const errorName = sanitizeShortString(item.error?.name, 80);
    const errorDescription = redactSensitiveContent(item.error?.description, 160);
    const occurredAt = sanitizeShortString(item.doneAt || item.sentAt || item.timestamp, 64);
    const dedupKey = sha256Short(
      `dlr:${messageId || ''}:${statusName || statusGroup || ''}:${occurredAt || ''}`
    );
    return {
      dedupKey,
      category: 'delivery_report',
      eventName: statusName || statusGroup || 'DELIVERY_REPORT',
      messageId,
      senderMasked,
      recipientMasked,
      recipientHash,
      statusGroup,
      statusName,
      statusDescription,
      errorGroup,
      errorName,
      errorDescription,
      templateId: null,
      templateName: null,
      templateLanguage: null,
      templateStatus: null,
      templateReason: null,
      accountEntityId: sanitizeShortString(item.entityId, 64),
      accountStatus: null,
      qualityRating: null,
      messageType: null,
      redactedPreview: null,
      occurredAt,
    };
  }

  // 3. Inbound WhatsApp Message (MO)
  if (item.message && typeof item.message === 'object') {
    const msgType = sanitizeShortString(item.message.type, 40) || 'TEXT';
    const rawText =
      item.message.text ||
      item.message.caption ||
      item.message.title ||
      item.message.buttonReply?.title ||
      item.message.listReply?.title ||
      `[${msgType}]`;
    const occurredAt = sanitizeShortString(item.receivedAt || item.timestamp, 64);
    const dedupKey = sha256Short(
      `inbound:${messageId || ''}:${hashPhoneIdentifier(item.from) || ''}:${occurredAt || ''}`
    );
    return {
      dedupKey,
      category: 'inbound_message',
      eventName: `INBOUND_${msgType.toUpperCase()}`,
      messageId,
      senderMasked,
      recipientMasked,
      recipientHash: hashPhoneIdentifier(item.from),
      statusGroup: 'RECEIVED',
      statusName: `INBOUND_${msgType.toUpperCase()}`,
      statusDescription: 'Inbound WhatsApp user message received',
      errorGroup: null,
      errorName: null,
      errorDescription: null,
      templateId: null,
      templateName: null,
      templateLanguage: null,
      templateStatus: null,
      templateReason: null,
      accountEntityId: sanitizeShortString(item.entityId, 64),
      accountStatus: null,
      qualityRating: null,
      messageType: msgType,
      redactedPreview: redactSensitiveContent(rawText, 120),
      occurredAt,
    };
  }

  // 4. Result item wrapped with top-level eventType / change
  return classifyTopLevelEventItem(item);
}

function classifyTopLevelEventItem(obj: Record<string, any>): NormalizedInfobipEvent | null {
  if (!obj || typeof obj !== 'object') return null;

  // Template Update (`messageTemplateId`, `messageTemplateName`, or `change.type === 'TEMPLATE_STATUS_UPDATE'`)
  if (
    obj.messageTemplateId !== undefined ||
    obj.messageTemplateName !== undefined ||
    String(obj.change?.type || obj.event || obj.eventType || '')
      .toUpperCase()
      .includes('TEMPLATE')
  ) {
    const templateId = sanitizeShortString(obj.messageTemplateId || obj.templateId, 80);
    const templateName = sanitizeShortString(obj.messageTemplateName || obj.templateName, 120);
    const templateLanguage = sanitizeShortString(
      obj.messageTemplateLanguage || obj.language,
      20
    );
    const templateStatus = sanitizeShortString(
      obj.change?.newStatus || obj.newStatus || obj.status,
      60
    );
    const templateReason = sanitizeShortString(obj.change?.reason || obj.reason, 120);
    const eventName = sanitizeShortString(
      obj.change?.type || obj.event || obj.eventType || 'TEMPLATE_UPDATE',
      80
    )!;
    const occurredAt = sanitizeShortString(obj.timestamp || obj.updatedAt, 64);

    const dedupKey = sha256Short(
      `template:${templateId || templateName || ''}:${eventName}:${templateStatus || ''}:${occurredAt || ''}`
    );

    return {
      dedupKey,
      category: 'template_update',
      eventName,
      messageId: null,
      senderMasked: null,
      recipientMasked: null,
      recipientHash: null,
      statusGroup: templateStatus,
      statusName: eventName,
      statusDescription: templateReason ? `Reason: ${templateReason}` : null,
      errorGroup: null,
      errorName: null,
      errorDescription: null,
      templateId,
      templateName,
      templateLanguage,
      templateStatus,
      templateReason,
      accountEntityId: sanitizeShortString(obj.entityId, 64),
      accountStatus: null,
      qualityRating: null,
      messageType: null,
      redactedPreview: templateName
        ? `${templateName} -> ${templateStatus || eventName}`
        : null,
      occurredAt,
    };
  }

  // Account Registration or Account Update Events
  const rawEventType = String(
    obj.event || obj.eventType || obj.type || obj.change?.type || ''
  ).toUpperCase();
  const isRegistration =
    rawEventType.includes('REGISTRATION') ||
    rawEventType.includes('REGISTERED') ||
    rawEventType.includes('ONBOARD') ||
    rawEventType.includes('VERIFIED_SENDER');
  const isAccountUpdate =
    rawEventType.includes('ACCOUNT') ||
    rawEventType.includes('QUALITY') ||
    rawEventType.includes('DISPLAY_NAME') ||
    rawEventType.includes('MESSAGING_LIMIT') ||
    rawEventType.includes('TIER') ||
    obj.qualityRating !== undefined ||
    obj.wabaId !== undefined;

  if (isRegistration || isAccountUpdate) {
    const category: InfobipWhatsAppEventCategory = isRegistration
      ? 'account_registration'
      : 'account_update';
    const eventName = sanitizeShortString(rawEventType || category.toUpperCase(), 80)!;
    const occurredAt = sanitizeShortString(obj.timestamp || obj.updatedAt || obj.createdAt, 64);
    const accountEntityId = sanitizeShortString(
      obj.entityId || obj.wabaId || obj.accountId || obj.applicationId,
      80
    );
    const accountStatus = sanitizeShortString(
      obj.status?.name || obj.status || obj.newStatus || obj.state || obj.accountStatus,
      80
    );
    const qualityRating = sanitizeShortString(
      obj.qualityRating || obj.newQualityRating || obj.tier || obj.messagingLimitTier,
      60
    );
    const senderMasked = maskPhoneIdentifier(obj.phoneNumber || obj.sender || obj.from);
    const errorDescription = redactSensitiveContent(
      obj.reason || obj.failureReason || obj.error?.description,
      160
    );

    const dedupKey = sha256Short(
      `${category}:${eventName}:${accountEntityId || ''}:${accountStatus || ''}:${qualityRating || ''}:${occurredAt || JSON.stringify(obj).slice(0, 120)}`
    );

    return {
      dedupKey,
      category,
      eventName,
      messageId: sanitizeShortString(obj.eventId || obj.id, 80),
      senderMasked,
      recipientMasked: null,
      recipientHash: hashPhoneIdentifier(obj.phoneNumber || obj.sender),
      statusGroup: accountStatus,
      statusName: eventName,
      statusDescription: errorDescription,
      errorGroup: null,
      errorName: null,
      errorDescription,
      templateId: null,
      templateName: null,
      templateLanguage: null,
      templateStatus: null,
      templateReason: null,
      accountEntityId,
      accountStatus,
      qualityRating,
      messageType: null,
      redactedPreview: [accountStatus, qualityRating].filter(Boolean).join(' • ') || eventName,
      occurredAt,
    };
  }

  return null;
}

/**
 * Validates and normalizes an incoming Infobip WhatsApp webhook JSON payload into
 * zero-PII-leakage event records. Returns `{ valid: false }` for malformed schemas.
 */
export function parseAndValidateInfobipPayload(payload: unknown): {
  valid: boolean;
  events: NormalizedInfobipEvent[];
  reason?: string;
} {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, events: [], reason: 'Payload must be a JSON object.' };
  }

  const root = payload as Record<string, any>;
  const events: NormalizedInfobipEvent[] = [];

  if (Array.isArray(root.results)) {
    if (root.results.length === 0) {
      return { valid: false, events: [], reason: 'results array must not be empty.' };
    }
    if (root.results.length > 100) {
      return { valid: false, events: [], reason: 'Batch size exceeds 100 items.' };
    }
    for (const item of root.results) {
      const normalized = classifySingleResultItem(item);
      if (normalized) events.push(normalized);
    }
  } else if (Array.isArray(root.events)) {
    if (root.events.length === 0 || root.events.length > 100) {
      return { valid: false, events: [], reason: 'Invalid events array length.' };
    }
    for (const item of root.events) {
      const normalized = classifySingleResultItem(item);
      if (normalized) events.push(normalized);
    }
  } else {
    const single = classifyTopLevelEventItem(root) || classifySingleResultItem(root);
    if (single) events.push(single);
  }

  if (events.length === 0) {
    return {
      valid: false,
      events: [],
      reason: 'No supported Infobip WhatsApp event fields found in payload.',
    };
  }

  return { valid: true, events };
}
