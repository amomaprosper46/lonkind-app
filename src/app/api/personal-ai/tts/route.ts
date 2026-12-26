import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardGeminiAiEndpoint } from '@/lib/app-check-server';

const TtsInputSchema = z.object({
  text: z.string().trim().min(1, 'Text is required.').max(1200, 'Text too long for voice synthesis.'),
  voice: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede']).optional(),
});

function sanitizeForTts(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
}

/**
 * POST /api/personal-ai/tts
 * Converts Lonki's text reply into natural human-sounding WAV audio via Gemini 3.8 Flash-Lite TTS.
 * Gracefully signals fallback (503) if TTS is unavailable so the client uses Web Speech cleanly.
 */
export async function POST(req: NextRequest) {
  const aiGuard = await guardGeminiAiEndpoint(req, 'personal_ai_tts', 30, 10 * 60 * 1000);
  if (!aiGuard.ok) return aiGuard.response;

  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENAI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    return NextResponse.json(
      { fallback: true, error: 'Voice audio service not configured.' },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const parsed = TtsInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid voice request.' }, { status: 400 });
    }

    const cleanText = sanitizeForTts(parsed.data.text);
    if (!cleanText) {
      return NextResponse.json({ error: 'Empty speech text.' }, { status: 400 });
    }

    const voice = parsed.data.voice || 'Kore';
    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'user_input',
              content: [
                {
                  type: 'text',
                  text: cleanText,
                  annotations: [
                    {
                      type: 'speech_metadata',
                      style: 'warm, clear, natural, and conversational',
                    },
                  ],
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ voice }],
          },
        }),
      }
    );

    if (!response.ok) {
      return NextResponse.json(
        { fallback: true, error: 'Voice synthesis unavailable right now.' },
        { status: 503 }
      );
    }

    const data = (await response.json()) as {
      output_audio?: { data?: string; mime_type?: string };
      steps?: Array<{
        type?: string;
        content?: Array<{ type?: string; data?: string; mime_type?: string }>;
      }>;
    };

    let audioBase64 = data?.output_audio?.data || '';
    let mimeType = data?.output_audio?.mime_type || 'audio/wav';

    if (!audioBase64 && Array.isArray(data?.steps)) {
      for (const step of data.steps) {
        if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
        for (const item of step.content) {
          if (item?.type === 'audio' && typeof item.data === 'string' && item.data) {
            audioBase64 = item.data;
            mimeType = item.mime_type || 'audio/wav';
          }
        }
      }
    }

    if (!audioBase64) {
      return NextResponse.json(
        { fallback: true, error: 'No audio output returned.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      audioDataUrl: `data:${mimeType};base64,${audioBase64}`,
      mimeType,
    });
  } catch (err: any) {
    console.error('[POST /api/personal-ai/tts] failed:', err?.message || err);
    return NextResponse.json(
      { fallback: true, error: 'Voice synthesis failed cleanly.' },
      { status: 503 }
    );
  }
}
