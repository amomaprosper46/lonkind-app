import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import englishTranslations from '@/lib/translations.json';
import { getLocalization } from '@/ai/flows/get-localization-flow';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

const LocalizationRequestSchema = z.object({
  languageCode: z
    .string()
    .trim()
    .regex(/^[a-z]{2}(-[a-z]{2})?$/i, 'Invalid language code.'),
});

const serverTranslationCache = new Map<string, Record<string, string>>();

/**
 * POST /api/localization
 * Translates Lonkind's static English UI dictionary only (never arbitrary client text),
 * cached per language code and IP rate-limited.
 */
export async function POST(req: NextRequest) {
  const rl = checkRateLimit({
    namespace: 'ui_localization',
    key: getClientIp(req),
    maxRequests: 12,
    windowMs: 10 * 60 * 1000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const raw = await req.json().catch(() => null);
  const parsed = LocalizationRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ translations: englishTranslations }, { status: 400 });
  }

  const lang = parsed.data.languageCode.toLowerCase();
  if (lang.startsWith('en')) {
    return NextResponse.json({ translations: englishTranslations });
  }

  const cached = serverTranslationCache.get(lang);
  if (cached) {
    return NextResponse.json({ translations: cached });
  }

  try {
    const translated = await getLocalization({
      jsonContent: englishTranslations,
      languageCode: lang,
    });
    if (translated && typeof translated === 'object' && Object.keys(translated).length > 0) {
      serverTranslationCache.set(lang, translated);
      return NextResponse.json({ translations: translated });
    }
  } catch {
    // Fall back gracefully to English UI strings
  }

  return NextResponse.json({ translations: englishTranslations });
}
