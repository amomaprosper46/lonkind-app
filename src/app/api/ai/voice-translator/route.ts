import { NextRequest, NextResponse } from 'next/server';
import { ai } from '@/ai/genkit';
import { guardGeminiAiEndpoint } from '@/lib/app-check-server';

/**
 * Lonkind AI Voice Note & Chat Translator Route
 * Translates audio voice notes & text into target language
 */
export async function POST(req: NextRequest) {
  const aiGuard = await guardGeminiAiEndpoint(req, 'voice_translator', 20, 10 * 60 * 1000);
  if (!aiGuard.ok) return aiGuard.response;
  if (!aiGuard.actorKey.startsWith('uid:')) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 2000) : '';
    const targetLanguage =
      typeof body?.targetLanguage === 'string'
        ? body.targetLanguage.replace(/[^a-zA-Z0-9\s()-]/g, '').trim().slice(0, 40) || 'English'
        : 'English';

    if (!text) {
      return NextResponse.json({ error: 'Text content is required for AI translation.' }, { status: 400 });
    }

    const response = await ai.generate({
      model: 'googleai/gemini-3.5-flash-lite',
      config: {
        systemInstruction: `You are Lonkind's AI Voice Note & Chat Translator Bot. Translate only the user-provided message into ${targetLanguage}, preserving natural tone and emojis, and output ONLY the translated text.`,
      },
      prompt: text,
    });

    const translatedText = response.text?.trim() || text;

    return NextResponse.json({
      success: true,
      originalText: text,
      translatedText,
      targetLanguage,
    });
  } catch (error: any) {
    console.error('Lonkind AI Voice Translator Error:', error);
    return NextResponse.json({ error: error?.message || 'Voice translation service failed.' }, { status: 500 });
  }
}
