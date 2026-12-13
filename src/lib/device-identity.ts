/**
 * Trusted Device Brand / Model Detection & Persistent Device ID
 * ----------------------------------------------------------------------------
 * Identifies devices cleanly (e.g. "TECNO Phone", "Samsung Galaxy", "iPhone",
 * "Infinix Phone", "Windows PC") without exposing PII or sensitive identifiers.
 */

export const LONKIND_DEVICE_ID_STORAGE_KEY = 'lonkind_device_id_v1';

/**
 * Extracts a friendly device/phone brand label from a User-Agent string
 * and optional Chromium Client Hints model string.
 */
export function parseDeviceBrandFromUa(
  uaRaw: string | null | undefined,
  modelHint?: string | null
): string {
  const ua = String(uaRaw || '').trim();
  const model = String(modelHint || '').trim();
  const combined = `${model} ${ua}`.trim();

  if (!combined) return 'Lonkind Device';

  // Specific mobile phone manufacturers (Android / iOS)
  if (/iPhone/i.test(combined)) return 'iPhone';
  if (/iPad/i.test(combined)) return 'iPad';
  if (/TECNO/i.test(combined)) {
    const m = combined.match(/TECNO[\s_-]*([A-Za-z0-9]+)/i);
    return m?.[1] && m[1].length <= 16 ? `TECNO ${m[1]}` : 'TECNO Phone';
  }
  if (/Infinix/i.test(combined)) {
    const m = combined.match(/Infinix[\s_-]*([A-Za-z0-9]+)/i);
    return m?.[1] && m[1].length <= 16 ? `Infinix ${m[1]}` : 'Infinix Phone';
  }
  if (/\bitel\b/i.test(combined)) {
    const m = combined.match(/\bitel[\s_-]*([A-Za-z0-9]+)/i);
    return m?.[1] && m[1].length <= 16 ? `itel ${m[1]}` : 'itel Phone';
  }
  if (/Samsung|SM-[A-Z0-9]+|GT-[A-Z0-9]+/i.test(combined)) {
    const m = combined.match(/(SM-[A-Z0-9]+)/i);
    return m?.[1] ? `Samsung Galaxy (${m[1]})` : 'Samsung Galaxy';
  }
  if (/Pixel/i.test(combined)) {
    const m = combined.match(/(Pixel[\sA-Za-z0-9]{0,12})/i);
    return m?.[1] ? `Google ${m[1].trim()}` : 'Google Pixel';
  }
  if (/Redmi/i.test(combined)) return 'Xiaomi Redmi';
  if (/POCO/i.test(combined)) return 'Xiaomi POCO';
  if (/Xiaomi|Mi\s?\d/i.test(combined)) return 'Xiaomi Phone';
  if (/OnePlus/i.test(combined)) return 'OnePlus Phone';
  if (/HUAWEI/i.test(combined)) return 'Huawei Phone';
  if (/OPPO/i.test(combined)) return 'OPPO Phone';
  if (/realme|RMX/i.test(combined)) return 'realme Phone';
  if (/vivo/i.test(combined)) return 'vivo Phone';
  if (/Nokia/i.test(combined)) return 'Nokia Phone';
  if (/Motorola|moto\s/i.test(combined)) return 'Motorola Phone';

  if (model && model.length >= 2 && model.length <= 32) {
    return model;
  }
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Linux/i.test(ua)) return 'Linux Device';
  return 'Lonkind Device';
}

/**
 * Generates or reads a stable per-browser device identifier (`localStorage`).
 */
export function getOrCreateClientDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.localStorage.getItem(LONKIND_DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    const nextId = `dev_${randomPart.slice(0, 28)}`;
    window.localStorage.setItem(LONKIND_DEVICE_ID_STORAGE_KEY, nextId);
    return nextId;
  } catch {
    return '';
  }
}

/**
 * Detects the current browser/phone brand name cleanly for trusted-device registration.
 */
export async function detectClientDeviceLabelAsync(): Promise<string> {
  if (typeof window === 'undefined') return 'Lonkind Device';
  let modelHint = '';
  try {
    const uaData = (navigator as any).userAgentData;
    if (uaData && typeof uaData.getHighEntropyValues === 'function') {
      const high = await uaData.getHighEntropyValues(['model']).catch(() => null);
      if (high?.model) modelHint = String(high.model);
    }
  } catch {
    // Ignore unsupported User-Agent Client Hints
  }
  return parseDeviceBrandFromUa(navigator.userAgent, modelHint);
}

export function detectClientDeviceLabelSync(): string {
  if (typeof window === 'undefined') return 'Lonkind Device';
  return parseDeviceBrandFromUa(navigator.userAgent);
}
