'use server';
/**
 * @fileOverview Modular Lonki Genkit flows (Multimodal Vision + Search Grounding + Image Generation).
 *
 * - askPersonalAi - Multimodal Lonki chat flow (`gemini-2.5-flash` + Vision + Google Search grounding).
 * - generateLonkiImage - Dedicated Imagen image-generation flow (`imagen-3.0-generate-002` + fallbacks).
 */

import { ai } from '@/ai/genkit';
import { googleAI } from '@genkit-ai/google-genai';
import { z } from 'genkit';
import {
  buildLonkiSystemPrompt,
  LONKIND_HOST_MODULES,
  lonkindPolicyTool,
} from '@/ai/lonki-modules';

const PersonalAiInputSchema = z.object({
  question: z.string().describe('The prompt or question to ask Lonki.'),
  imageUrl: z.string().optional().describe('Optional photo URL or base64 data URI for Vision analysis.'),
  imageContentType: z.string().optional().describe('MIME type of the attached image (e.g. image/jpeg).'),
});
export type PersonalAiInput = z.infer<typeof PersonalAiInputSchema>;

const PersonalAiOutputSchema = z.object({
  answer: z.string().describe('The answer from Lonki.'),
});
export type PersonalAiOutput = z.infer<typeof PersonalAiOutputSchema>;

const GenerateImageInputSchema = z.object({
  prompt: z.string().describe('Description of the image to generate.'),
});
export type GenerateImageInput = z.infer<typeof GenerateImageInputSchema>;

const GenerateImageOutputSchema = z.object({
  imageUrl: z.string().describe('Generated image media URI.'),
});
export type GenerateImageOutput = z.infer<typeof GenerateImageOutputSchema>;

export async function askPersonalAi(input: PersonalAiInput): Promise<PersonalAiOutput> {
  return personalAiFlow(input);
}

export async function generateLonkiImage(
  input: GenerateImageInput
): Promise<GenerateImageOutput> {
  return lonkiImageFlow(input);
}

const LONKI_SYSTEM_PROMPT = buildLonkiSystemPrompt(LONKIND_HOST_MODULES);

const personalAiFlow = ai.defineFlow(
  {
    name: 'personalAiFlow',
    inputSchema: PersonalAiInputSchema,
    outputSchema: PersonalAiOutputSchema,
  },
  async ({ question, imageUrl, imageContentType }) => {
    const promptParts: Array<{ text: string } | { media: { url: string; contentType: string } }> = [
      { text: question },
    ];

    if (imageUrl) {
      promptParts.push({
        media: {
          url: imageUrl,
          contentType: imageContentType || 'image/jpeg',
        },
      });
    }

    try {
      const response = await ai.generate({
        model: googleAI.model('gemini-2.5-flash'),
        system: LONKI_SYSTEM_PROMPT,
        prompt: promptParts,
        config: {
          googleSearchRetrieval: {},
          safetySettings: [
            { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_LOW_AND_ABOVE' },
            { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_LOW_AND_ABOVE' },
          ],
        },
      });
      if (response.text?.trim()) {
        return { answer: response.text.trim() };
      }
    } catch {
      // Fallback cleanly without search grounding tool
    }

    const fallback = await ai.generate({
      model: googleAI.model('gemini-2.5-flash'),
      system: LONKI_SYSTEM_PROMPT,
      prompt: promptParts,
      tools: [lonkindPolicyTool],
      config: {
        safetySettings: [
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_LOW_AND_ABOVE' },
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_LOW_AND_ABOVE' },
        ],
      },
    });
    return { answer: (fallback.text || '').trim() };
  }
);

const lonkiImageFlow = ai.defineFlow(
  {
    name: 'lonkiImageFlow',
    inputSchema: GenerateImageInputSchema,
    outputSchema: GenerateImageOutputSchema,
  },
  async ({ prompt }) => {
    for (const modelName of ['imagen-3.0-generate-002', 'imagen-4.0-fast-generate-001'] as const) {
      try {
        const res = await ai.generate({
          model: googleAI.model(modelName),
          prompt,
          output: { format: 'media' },
        });
        if (res.media?.url) {
          return { imageUrl: res.media.url };
        }
      } catch {
        // Try next image model
      }
    }

    const nativeRes = await ai.generate({
      model: googleAI.model('gemini-2.5-flash-image'),
      prompt: `Create a high-quality, safe image: ${prompt}`,
      config: { responseModalities: ['TEXT', 'IMAGE'] },
    });
    return { imageUrl: nativeRes.media?.url || '' };
  }
);
