import { NextRequest, NextResponse } from 'next/server';
import { ai } from '@/ai/genkit';
import { googleAI } from '@genkit-ai/google-genai';
import { z } from 'zod';
import { guardGeminiAiEndpoint } from '@/lib/app-check-server';
import { consumeDailyLonkiAiQuota } from '@/lib/ai-quota-server';
import { buildLonkiSystemPrompt, LONKIND_HOST_MODULES } from '@/ai/lonki-modules';

const PersonalAiInputSchema = z.object({
  question: z.string().trim().min(1, 'Question cannot be empty.'),
  imageUrl: z.string().optional(),
  imageContentType: z.string().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'model']),
        content: z.union([
          z.string(),
          z.array(z.object({ text: z.string() })),
        ]),
      })
    )
    .optional(),
});

function normalizeContent(content: any) {
  if (typeof content === 'string') {
    return [{ text: content }];
  }
  return content;
}

const LONKI_SYSTEM_PROMPT = buildLonkiSystemPrompt(LONKIND_HOST_MODULES);

/**
 * POST: Modular Multimodal Lonki Conversational Route (Vision + Live Search Grounding)
 */
export async function POST(req: NextRequest) {
  const aiGuard = await guardGeminiAiEndpoint(req, 'personal_ai', 20, 10 * 60 * 1000);
  if (!aiGuard.ok) return aiGuard.response;

  let quotaMeta: { used: number; limit: number; remaining: number; isPro: boolean } | null = null;
  if (aiGuard.actorKey.startsWith('uid:')) {
    const uid = aiGuard.actorKey.slice(4);
    const quota = await consumeDailyLonkiAiQuota(uid, 'personal_ai');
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
    quotaMeta = {
      used: quota.used,
      limit: quota.limit,
      remaining: quota.remaining,
      isPro: quota.isPro,
    };
  }

  try {
    const body = await req.json();
    const parsed = PersonalAiInputSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Invalid input payload parameters.',
          details: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const { question, imageUrl, imageContentType, history = [] } = parsed.data;

    const sanitizedHistory = history.slice(-12).map((message) => ({
      role: message.role,
      content: normalizeContent(message.content),
    }));

    const userParts: Array<{ text: string } | { media: { url: string; contentType: string } }> = [
      { text: question },
    ];
    if (imageUrl && (imageUrl.startsWith('data:image/') || imageUrl.startsWith('https://firebasestorage.googleapis.com/'))) {
      userParts.push({
        media: {
          url: imageUrl,
          contentType: imageContentType || 'image/jpeg',
        },
      });
    }

    const messages = [
      ...sanitizedHistory,
      {
        role: 'user' as const,
        content: userParts,
      },
    ];

    const safetySettings = [
      { category: 'HARM_CATEGORY_HATE_SPEECH' as const, threshold: 'BLOCK_LOW_AND_ABOVE' as const },
      { category: 'HARM_CATEGORY_HARASSMENT' as const, threshold: 'BLOCK_LOW_AND_ABOVE' as const },
    ];

    let answer = '';
    try {
      const response = await ai.generate({
        model: googleAI.model('gemini-2.5-flash'),
        messages,
        system: LONKI_SYSTEM_PROMPT,
        config: {
          googleSearchRetrieval: {},
          safetySettings,
        },
      });
      answer = (response.text || '').trim();
    } catch {
      const fallback = await ai.generate({
        model: googleAI.model('gemini-2.5-flash'),
        messages,
        system: LONKI_SYSTEM_PROMPT,
        config: { safetySettings },
      });
      answer = (fallback.text || '').trim();
    }

    if (!answer) {
      answer = 'No response generated.';
    }

    const updatedHistory = [
      ...sanitizedHistory,
      { role: 'user' as const, content: [{ text: question }] },
      { role: 'model' as const, content: [{ text: answer }] },
    ];

    return NextResponse.json({
      answer,
      history: updatedHistory,
      quota: quotaMeta,
    });
  } catch (error: any) {
    console.error('AI route failure:', error);

    return NextResponse.json(
      {
        error: 'Lonki is temporarily unreachable. Please try again shortly.',
      },
      { status: 500 }
    );
  }
}
