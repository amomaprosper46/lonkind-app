import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardGeminiAiEndpoint } from '@/lib/app-check-server';
import { consumeDailyLonkiAiQuota } from '@/lib/ai-quota-server';
import { generateIdeas } from '@/ai/flows/generate-ideas';
import { translateText } from '@/ai/flows/translate-text';
import { translateImageText } from '@/ai/flows/translate-image-text';

export const dynamic = 'force-dynamic';

const AiToolSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('ideas'),
    topic: z.string().trim().min(1).max(200),
    keywords: z.string().trim().min(1).max(300),
    scope: z.string().trim().max(120).optional(),
  }),
  z.object({
    action: z.literal('translate_text'),
    text: z.string().trim().min(1).max(4000),
  }),
  z.object({
    action: z.literal('translate_image'),
    imageUrl: z.string().url().max(2048),
  }),
]);

/**
 * POST /api/ai/tools
 * Authenticated, App-Check & quota-guarded endpoint for Ideas, Text Translation, and Image OCR Translation.
 * Always derives user identity from verified Firebase ID Token (`aiGuard.actorKey`), never from request body.
 */
export async function POST(req: NextRequest) {
  const aiGuard = await guardGeminiAiEndpoint(req, 'ai_tools', 20, 10 * 60 * 1000);
  if (!aiGuard.ok) return aiGuard.response;

  if (!aiGuard.actorKey.startsWith('uid:')) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  const verifiedUid = aiGuard.actorKey.slice(4);

  const raw = await req.json().catch(() => null);
  const parsed = AiToolSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid AI tool input.' }, { status: 400 });
  }

  const quota = await consumeDailyLonkiAiQuota(verifiedUid, `tool_${parsed.data.action}`);
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: quota.error,
        code: 'AI_DAILY_QUOTA_EXCEEDED',
        quota: { used: quota.used, limit: quota.limit, remaining: 0, isPro: quota.isPro },
        upgradeUrl: '/settings/pro',
      },
      { status: 429 }
    );
  }

  if (parsed.data.action === 'ideas') {
    const result = await generateIdeas({
      userId: verifiedUid,
      topic: parsed.data.topic,
      keywords: parsed.data.keywords,
      scope: parsed.data.scope,
    });
    return NextResponse.json(result);
  }

  if (parsed.data.action === 'translate_text') {
    const result = await translateText({ text: parsed.data.text });
    return NextResponse.json(result);
  }

  const result = await translateImageText({
    userId: verifiedUid,
    imageUrl: parsed.data.imageUrl,
  });
  return NextResponse.json(result);
}
