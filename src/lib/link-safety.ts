/**
 * Tracking Link Stripping & Phishing URL Defanging Utility
 * ----------------------------------------------------------------------------
 * Protects admin/support emails and moderation feeds against:
 *   1. Email tracking pixels & click-tracking query parameters
 *      (utm_*, fbclid, gclid, mc_cid, mc_eid, trk, etc.)
 *   2. IP-literal URLs, punycode/IDN homograph domains, and obfuscated links
 *   3. Clickable untrusted external links inside forwarded support/report alerts
 */

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'gbraid',
  'wbraid',
  'dclid',
  'msclkid',
  'yclid',
  'mc_cid',
  'mc_eid',
  'mkt_tok',
  'trk',
  'trkcampaign',
  'trk_contact',
  'trk_msg',
  'trk_module',
  'trk_sid',
  'igshid',
  'si',
  'ref_src',
  'ref_url',
  'hsenc',
  '_hsmi',
  'oly_anon_id',
  'oly_enc_id',
  'vero_conv',
  'vero_id',
  'wickedid',
  'spm',
  'scm',
  'rb_clickid',
]);

const URL_SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'shorturl.at',
  'rb.gy',
  'lnkd.in',
]);

const TRUSTED_LONKIND_HOSTS = new Set([
  'lonkind.com',
  'www.lonkind.com',
  'impactful-ideas.web.app',
  'impactful-ideas.firebaseapp.com',
]);

export interface LinkSafetyInspection {
  totalUrlsFound: number;
  externalUrlsDefanged: number;
  trackingParamsStripped: number;
  suspiciousIndicators: string[];
  sanitizedText: string;
}

const URL_REGEX = /https?:\/\/[^\s<>"'`)\]]+/gi;

/**
 * Strips known click-tracking query parameters while preserving core destination path.
 */
export function stripTrackingParams(rawUrl: string): {
  cleanUrl: string;
  strippedCount: number;
  hostname: string;
  isTrustedLonkind: boolean;
  flags: string[];
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      cleanUrl: rawUrl,
      strippedCount: 0,
      hostname: '',
      isTrustedLonkind: false,
      flags: ['malformed_url'],
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const isTrustedLonkind =
    TRUSTED_LONKIND_HOSTS.has(hostname) || hostname.endsWith('.lonkind.com');

  const flags: string[] = [];
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) {
    flags.push('ip_literal_host');
  }
  if (hostname.includes('xn--')) {
    flags.push('punycode_homograph_risk');
  }
  if (URL_SHORTENER_HOSTS.has(hostname)) {
    flags.push('url_shortener_redirect');
  }
  if (parsed.username || parsed.password) {
    flags.push('embedded_credentials_in_url');
  }

  let strippedCount = 0;
  const keysToDelete: string[] = [];
  parsed.searchParams.forEach((_val, key) => {
    const lower = key.toLowerCase();
    if (
      TRACKING_QUERY_PARAMS.has(lower) ||
      lower.startsWith('utm_') ||
      lower.startsWith('ga_') ||
      lower.startsWith('hsa_')
    ) {
      keysToDelete.push(key);
    }
  });

  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
    strippedCount += 1;
  }

  return {
    cleanUrl: parsed.toString(),
    strippedCount,
    hostname,
    isTrustedLonkind,
    flags,
  };
}

/**
 * Strips tracking params and defangs untrusted external URLs so email clients
 * never auto-link or leak admin IP/click telemetry to external senders.
 */
export function defangLinksForAdminEmail(text: string): LinkSafetyInspection {
  if (!text || typeof text !== 'string') {
    return {
      totalUrlsFound: 0,
      externalUrlsDefanged: 0,
      trackingParamsStripped: 0,
      suspiciousIndicators: [],
      sanitizedText: text || '',
    };
  }

  let totalUrlsFound = 0;
  let externalUrlsDefanged = 0;
  let trackingParamsStripped = 0;
  const indicatorSet = new Set<string>();

  const sanitizedText = text.replace(URL_REGEX, (match) => {
    totalUrlsFound += 1;
    const result = stripTrackingParams(match);
    trackingParamsStripped += result.strippedCount;
    for (const f of result.flags) {
      indicatorSet.add(f);
    }

    if (result.isTrustedLonkind && result.flags.length === 0) {
      return result.cleanUrl;
    }

    externalUrlsDefanged += 1;
    // Defang scheme so Gmail / mail clients do NOT render it clickable or prefetch previews
    const defanged = result.cleanUrl
      .replace(/^https:\/\//i, 'hxxps://')
      .replace(/^http:\/\//i, 'hxxp://')
      .replace(/\./g, '[.]');

    const flagTag =
      result.flags.length > 0 ? ` [${result.flags.join(',').toUpperCase()}]` : '';
    return `${defanged} [UNTRUSTED-EXTERNAL-LINK${flagTag}]`;
  });

  return {
    totalUrlsFound,
    externalUrlsDefanged,
    trackingParamsStripped,
    suspiciousIndicators: Array.from(indicatorSet),
    sanitizedText,
  };
}
