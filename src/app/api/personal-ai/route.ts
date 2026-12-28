import { NextRequest, NextResponse } from 'next/server';
import { ai } from '@/ai/genkit';
import { googleAI } from '@genkit-ai/google-genai';
import { z } from 'zod';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { guardGeminiAiEndpoint } from '@/lib/app-check-server';
import { consumeDailyLonkiAiQuota } from '@/lib/ai-quota-server';
import { adminDb } from '@/lib/firebase-admin';
import { buildLonkiSystemPrompt, LONKIND_HOST_MODULES } from '@/ai/lonki-modules';

const PersonalAiInputSchema = z.object({
  mode: z.enum(['chat', 'generate_image']).optional().default('chat'),
  question: z.string().trim().max(2000).optional().default(''),
  sessionId: z.string().trim().regex(/^[a-zA-Z0-9_-]{3,96}$/).optional(),
  imageUrl: z.string().optional(),
  imageContentType: z.string().optional(),
  audioUrl: z.string().optional(),
  audioContentType: z.string().optional(),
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

function isTrustedStorageImageUrl(rawUrl: string): boolean {
  if (rawUrl.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'firebasestorage.googleapis.com' ||
      host === 'storage.googleapis.com' ||
      host.endsWith('.firebasestorage.app')
    );
  } catch {
    return false;
  }
}

function isAllowedInlineAudio(rawUrl: string): boolean {
  return /^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9=._-]+)?;base64,[A-Za-z0-9+/=\s]+$/i.test(
    rawUrl.trim()
  );
}

const LONKI_SYSTEM_PROMPT = buildLonkiSystemPrompt(LONKIND_HOST_MODULES);

/**
 * POST: Modular Multimodal Lonki Conversational Route (Vision + Native Audio Voice + Live Search Grounding)
 */
export async function POST(req: NextRequest) {
  const aiGuard = await guardGeminiAiEndpoint(req, 'personal_ai', 20, 10 * 60 * 1000);
  if (!aiGuard.ok) return aiGuard.response;

  let quotaMeta: { used: number; limit: number; remaining: number; isPro: boolean } | null = null;
  let uid = '';
  if (aiGuard.actorKey.startsWith('uid:')) {
    uid = aiGuard.actorKey.slice(4);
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

    const { mode, question, sessionId, imageUrl, imageContentType, audioUrl, audioContentType, history = [] } = parsed.data;

    if (mode === 'generate_image') {
      const prompt = question.trim().slice(0, 600);
      if (!prompt) {
        return NextResponse.json(
          { error: 'Please describe the image you want Lonki to create.' },
          { status: 400 }
        );
      }

      const imageModels = [
        'gemini-3.1-flash-lite-image',
        'gemini-nano-banana-2.1',
        'imagen-4.0-fast-generate-001',
      ] as const;

      let generatedMediaUrl = '';
      for (const imgModel of imageModels) {
        try {
          const isImagen = imgModel.startsWith('imagen-');
          const imgResp = await ai.generate(
            isImagen
              ? {
                  model: googleAI.model(imgModel),
                  prompt,
                  output: { format: 'media' as const },
                }
              : {
                  model: googleAI.model(imgModel),
                  prompt: `Create a clean, vibrant visual image for: ${prompt}`,
                  config: { responseModalities: ['TEXT', 'IMAGE'] as any },
                }
          );
          if (imgResp.media?.url) {
            generatedMediaUrl = imgResp.media.url;
            break;
          }
        } catch {
          // Try next image model
        }
      }

      if (!generatedMediaUrl) {
        return NextResponse.json(
          { error: 'Could not generate that image right now. Please try another description.' },
          { status: 500 }
        );
      }

      const caption = `Here is the image I created for "${prompt.slice(0, 120)}${prompt.length > 120 ? '...' : ''}".`;
      return NextResponse.json({
        imageUrl: generatedMediaUrl,
        caption,
        sessionId,
        quota: quotaMeta,
      });
    }

    const hasAudio = Boolean(audioUrl && isAllowedInlineAudio(audioUrl));
    const hasImage = Boolean(imageUrl && isTrustedStorageImageUrl(imageUrl));

    const effectiveQuestion =
      question.trim() ||
      (hasAudio
        ? 'Listen carefully to my voice message and respond warmly and helpfully in conversation.'
        : hasImage
        ? 'Please examine this photo and describe what you see in a helpful way.'
        : '');

    if (!effectiveQuestion) {
      return NextResponse.json(
        { error: 'Please type a question, record a voice note, or attach a photo.' },
        { status: 400 }
      );
    }

    const sanitizedHistory = history.slice(-12).map((message) => ({
      role: message.role,
      content: normalizeContent(message.content),
    }));

    const userParts: Array<{ text: string } | { media: { url: string; contentType: string } }> = [
      { text: effectiveQuestion },
    ];

    if (hasImage && imageUrl) {
      userParts.push({
        media: {
          url: imageUrl,
          contentType: (imageContentType || 'image/jpeg').split(';')[0].trim(),
        },
      });
    }

    if (hasAudio && audioUrl) {
      const safeAudioMime = (audioContentType || 'audio/webm').split(';')[0].trim();
      userParts.push({
        media: {
          url: audioUrl,
          contentType: safeAudioMime,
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
      { category: 'HARM_CATEGORY_HATE_SPEECH' as const, threshold: 'BLOCK_MEDIUM_AND_ABOVE' as const },
      { category: 'HARM_CATEGORY_HARASSMENT' as const, threshold: 'BLOCK_MEDIUM_AND_ABOVE' as const },
    ];

    const extractSafe = (resp: any): { text: string; blocked: boolean } => {
      const t = typeof resp?.text === 'string' ? resp.text.trim() : '';
      if (t) return { text: t, blocked: false };
      const reason = String(resp?.finishReason || resp?.candidates?.[0]?.finishReason || '').toUpperCase();
      return {
        text: '',
        blocked: reason.includes('SAFETY') || reason.includes('BLOCK') || reason.includes('PROHIBITED'),
      };
    };

    let answer = '';
    const candidateModels = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'] as const;

    const callDirectAudioGenerateContent = async (): Promise<string> => {
      if (!hasAudio || !audioUrl) return '';
      const apiKey = (
        process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_GENAI_API_KEY ||
        ''
      ).trim();
      if (!apiKey) return '';

      const commaIdx = audioUrl.indexOf(',');
      if (commaIdx < 0) return '';
      const rawBase64 = audioUrl.slice(commaIdx + 1).replace(/\s+/g, '');
      const cleanMime = (audioContentType || 'audio/wav').split(';')[0].trim() || 'audio/wav';

      const contents = [
        ...sanitizedHistory.map((m) => ({
          role: m.role,
          parts: normalizeContent(m.content).map((p: any) => ({ text: String(p?.text || '') })),
        })),
        {
          role: 'user',
          parts: [
            { text: effectiveQuestion },
            ...(hasImage && imageUrl && imageUrl.startsWith('data:image/')
              ? [
                  {
                    inlineData: {
                      mimeType: (imageContentType || 'image/jpeg').split(';')[0].trim(),
                      data: imageUrl.slice(imageUrl.indexOf(',') + 1).replace(/\s+/g, ''),
                    },
                  },
                ]
              : []),
            {
              inlineData: {
                mimeType: cleanMime,
                data: rawBase64,
              },
            },
          ],
        },
      ];

      for (const modelName of candidateModels) {
        try {
          const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
            {
              method: 'POST',
              headers: {
                'x-goog-api-key': apiKey,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: LONKI_SYSTEM_PROMPT }] },
                contents,
              }),
            }
          );
          if (!resp.ok) continue;
          const json = await resp.json().catch(() => null);
          const parts = json?.candidates?.[0]?.content?.parts;
          const textOut = Array.isArray(parts)
            ? parts
                .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
                .join('\n')
                .trim()
            : '';
          if (textOut) return textOut;
        } catch {
          // Try next model
        }
      }
      return '';
    };

    // 1. Direct REST native audio call first when voice audio is attached
    if (hasAudio) {
      answer = await callDirectAudioGenerateContent();
    }

    // 2. Search-grounded call for text/image-only prompts
    if (!answer && !hasAudio) {
      try {
        const response = await ai.generate({
          model: googleAI.model(candidateModels[0]),
          messages,
          system: LONKI_SYSTEM_PROMPT,
          config: {
            googleSearchRetrieval: {},
            safetySettings,
          },
        });
        const ext = extractSafe(response);
        if (ext.text) answer = ext.text;
        else if (ext.blocked) {
          answer = "I can't answer that specific wording directly, but feel free to rephrase or ask about another topic!";
        }
      } catch {
        // Fall through to non-search fallback models
      }
    }

    // 3. Genkit fallback across verified active models
    if (!answer) {
      for (const modelName of candidateModels) {
        try {
          const fallback = await ai.generate({
            model: googleAI.model(modelName),
            messages,
            system: LONKI_SYSTEM_PROMPT,
            config: { safetySettings },
          });
          const ext = extractSafe(fallback);
          if (ext.text) {
            answer = ext.text;
            break;
          }
          if (ext.blocked) {
            answer = "I can't answer that specific wording directly, but feel free to rephrase or ask about another topic!";
            break;
          }
        } catch {
          // Try next fallback model
        }
      }
    }

    if (!answer) {
      answer = 'I had a brief hiccup processing that prompt — please try rephrasing or ask again!';
    }

    // Persist turn into `lonki_sessions/{sessionId}/messages` when uid & sessionId are available
    if (uid && sessionId) {
      try {
        const sessionRef = adminDb.collection('lonki_sessions').doc(sessionId);
        const sessionSnap = await sessionRef.get();
        if (!sessionSnap.exists || sessionSnap.data()?.userId === uid) {
          const msgsRef = sessionRef.collection('messages');
          const nowMs = Date.now();
          const hasTitle = Boolean(sessionSnap.exists && sessionSnap.data()?.title);
          const cleanTitle = (hasAudio ? 'Voice Chat with Lonki' : effectiveQuestion)
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 54);
          const batch = adminDb.batch();
          batch.set(
            sessionRef,
            {
              userId: uid,
              ...(hasTitle ? {} : { title: cleanTitle || 'Lonki Conversation' }),
              lastMessagePreview: answer.replace(/\s+/g, ' ').trim().slice(0, 90),
              updatedAt: FieldValue.serverTimestamp(),
              ...(sessionSnap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
              messageCount: FieldValue.increment(2),
            },
            { merge: true }
          );
          batch.set(msgsRef.doc(), {
            role: 'user',
            text: hasAudio ? (question.trim() || 'Voice message') : effectiveQuestion,
            imageUrl: hasImage && imageUrl?.startsWith('https://') ? imageUrl : null,
            createdAt: Timestamp.fromMillis(nowMs),
          });
          batch.set(msgsRef.doc(), {
            role: 'model',
            text: answer,
            createdAt: Timestamp.fromMillis(nowMs + 1),
          });
          await batch.commit();
        }
      } catch (persistErr: any) {
        console.warn('[POST /api/personal-ai] Non-fatal session persistence error:', persistErr?.message);
      }
    }

    const updatedHistory = [
      ...sanitizedHistory,
      { role: 'user' as const, content: [{ text: effectiveQuestion }] },
      { role: 'model' as const, content: [{ text: answer }] },
    ];

    return NextResponse.json({
      answer,
      sessionId,
      history: updatedHistory,
      quota: quotaMeta,
    });
  } catch (error: any) {
    console.error('AI route failure:', error);

    return NextResponse.json(
      {
        error: 'Lonki had trouble answering that question right now. Please try again or rephrase.',
      },
      { status: 500 }
    );
  }
}
