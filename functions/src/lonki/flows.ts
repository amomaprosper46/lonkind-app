/**
 * Modular Lonki Genkit Flows:
 * - `lonkiAssistantFlow`: Stateless multimodal Vision + Search Grounding chat flow
 * - `lonkiChatWithMemoryFlow`: Firestore-backed persistent session memory (`lonki_sessions/{sessionId}/messages`)
 * - `lonkiGenerateImageFlow`: Dedicated Imagen + Gemini native image generation flow
 *
 * Decoupled from Firebase Cloud Function wrappers and host-specific policies so
 * these flows can run inside Lonkind today or power a standalone Lonki backend tomorrow.
 */

import { z, type Genkit } from "genkit";
import { googleAI } from "@genkit-ai/google-genai";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import { HttpsError } from "firebase-functions/v2/https";
import { buildLonkiSystemPrompt, type LonkiPromptModule } from "./core-prompt";
import { createLonkindPolicyTool } from "./lonkind-module";

export const LONKI_MAX_OUTPUT_TOKENS = 900;
export const LONKI_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const LONKI_MEMORY_WINDOW = 12;

const ALLOWED_VISION_HOSTS = new Set([
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
]);

function isTrustedVisionHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return ALLOWED_VISION_HOSTS.has(lower) || lower.endsWith(".firebasestorage.app");
}

export function normalizeImageMimeType(raw?: string): string {
  const lower = (raw || "").split(";")[0].trim().toLowerCase();
  if (
    lower === "image/jpeg" ||
    lower === "image/jpg" ||
    lower === "image/png" ||
    lower === "image/webp" ||
    lower === "image/gif"
  ) {
    return lower === "image/jpg" ? "image/jpeg" : lower;
  }
  return "image/jpeg";
}

/**
 * Validates and resolves an uploaded photo (data URI or trusted Firebase Storage HTTPS URL)
 * into an inline `data:` URI so Gemini 2.5 Flash Vision reliably receives image bytes
 * without exposing the server to SSRF.
 */
export async function resolveSafeVisionMedia(
  imageUrl: string,
  imageContentType?: string
): Promise<{ url: string; contentType: string }> {
  const trimmed = imageUrl.trim();
  if (trimmed.startsWith("data:image/")) {
    const match = trimmed.match(
      /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i
    );
    if (!match) {
      throw new HttpsError(
        "invalid-argument",
        "Unsupported image format. Please upload a JPG, PNG, or WebP photo."
      );
    }
    const approxBytes = Math.floor((match[2].length * 3) / 4);
    if (approxBytes > LONKI_MAX_IMAGE_BYTES) {
      throw new HttpsError(
        "invalid-argument",
        "Photo is too large. Please upload an image under 5 MB."
      );
    }
    return {
      url: trimmed,
      contentType: normalizeImageMimeType(match[1]),
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpsError("invalid-argument", "Invalid image link. Please re-upload your photo.");
  }

  if (parsed.protocol !== "https:" || !isTrustedVisionHostname(parsed.hostname)) {
    throw new HttpsError(
      "invalid-argument",
      "Unsupported image source. Please upload your photo directly in Lonki chat."
    );
  }

  const res = await fetch(parsed.toString(), { method: "GET" });
  if (!res.ok) {
    throw new HttpsError(
      "invalid-argument",
      "Could not read your uploaded photo. Please try uploading it again."
    );
  }

  const contentLength = Number(res.headers.get("content-length") || 0);
  if (contentLength > LONKI_MAX_IMAGE_BYTES) {
    throw new HttpsError(
      "invalid-argument",
      "Photo is too large. Please upload an image under 5 MB."
    );
  }

  const arrayBuf = await res.arrayBuffer();
  if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > LONKI_MAX_IMAGE_BYTES) {
    throw new HttpsError("invalid-argument", "Photo must be a valid image under 5 MB.");
  }

  const detectedMime = normalizeImageMimeType(res.headers.get("content-type") || imageContentType);
  const base64 = Buffer.from(arrayBuf).toString("base64");
  return {
    url: `data:${detectedMime};base64,${base64}`,
    contentType: detectedMime,
  };
}

/**
 * Persists a Lonki Image Studio turn (user prompt + AI-generated image) into
 * `lonki_sessions/{sessionId}/messages` so session memory & future datasets remain complete.
 */
export async function appendLonkiImageTurnToSession(
  firestore: admin.firestore.Firestore,
  params: {
    userId: string;
    sessionId: string;
    prompt: string;
    imageUrl: string;
    caption: string;
  }
): Promise<void> {
  const { userId, sessionId, prompt, imageUrl, caption } = params;
  const sessionRef = firestore.collection("lonki_sessions").doc(sessionId);
  const existingSnap = await sessionRef.get();
  if (existingSnap.exists && existingSnap.data()?.userId && existingSnap.data()?.userId !== userId) {
    throw new HttpsError("permission-denied", "You do not have access to this Lonki session.");
  }

  const messagesRef = sessionRef.collection("messages");
  const nowMs = Date.now();
  const hasTitle = Boolean(existingSnap.exists && existingSnap.data()?.title);
  const autoTitle = `Image: ${prompt.replace(/\s+/g, " ").trim().slice(0, 48)}`;
  const batch = firestore.batch();
  batch.set(
    sessionRef,
    {
      userId,
      ...(hasTitle ? {} : { title: autoTitle }),
      lastMessagePreview: caption.slice(0, 90),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...(existingSnap.exists ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() }),
      messageCount: admin.firestore.FieldValue.increment(2),
    },
    { merge: true }
  );
  batch.set(messagesRef.doc(), {
    role: "user",
    text: `Create image: ${prompt}`,
    imageUrl: null,
    isGeneratedImage: false,
    createdAt: admin.firestore.Timestamp.fromMillis(nowMs),
  });
  batch.set(messagesRef.doc(), {
    role: "model",
    text: caption,
    imageUrl,
    isGeneratedImage: true,
    createdAt: admin.firestore.Timestamp.fromMillis(nowMs + 1),
  });
  await batch.commit();
}

export interface CreateLonkiFlowsOptions {
  /** Firestore instance for `lonkiChatWithMemoryFlow` (defaults to `admin.firestore()`). */
  db?: admin.firestore.Firestore;
  /** Optional host-platform prompt modules (pass `[]` for standalone Lonki mode). */
  hostModules?: LonkiPromptModule[];
  /** Whether to register the modular Lonkind policy lookup tool. */
  includeLonkindPolicyTool?: boolean;
}

export function createLonkiFlows(ai: Genkit, options: CreateLonkiFlowsOptions = {}) {
  const firestore = options.db || admin.firestore();
  const systemPrompt = buildLonkiSystemPrompt(options.hostModules || []);
  const lonkindPolicyTool = options.includeLonkindPolicyTool
    ? createLonkindPolicyTool(ai)
    : null;

  const baseGenerationConfig = {
    maxOutputTokens: LONKI_MAX_OUTPUT_TOKENS,
    temperature: 0.7,
    safetySettings: [
      {
        category: "HARM_CATEGORY_HATE_SPEECH" as const,
        threshold: "BLOCK_MEDIUM_AND_ABOVE" as const,
      },
      {
        category: "HARM_CATEGORY_HARASSMENT" as const,
        threshold: "BLOCK_MEDIUM_AND_ABOVE" as const,
      },
    ],
  };

  async function generateLonkiReply(params: {
    history: Array<{ role: "user" | "model"; content: Array<{ text: string }> }>;
    prompt: string;
    imageUrl?: string;
    imageContentType?: string;
  }): Promise<string> {
    const currentParts: Array<
      { text: string } | { media: { url: string; contentType: string } }
    > = [{ text: params.prompt }];

    if (params.imageUrl) {
      const resolvedMedia = await resolveSafeVisionMedia(
        params.imageUrl,
        params.imageContentType
      );
      currentParts.push({
        media: {
          url: resolvedMedia.url,
          contentType: resolvedMedia.contentType,
        },
      });
    }

    const messages = [
      ...params.history,
      {
        role: "user" as const,
        content: currentParts,
      },
    ];

    const extractSafeText = (resp: any): { text: string; blocked: boolean } => {
      const text = typeof resp?.text === "string" ? resp.text.trim() : "";
      if (text) return { text, blocked: false };
      const reason = String(resp?.finishReason || resp?.candidates?.[0]?.finishReason || "").toUpperCase();
      const blocked = reason.includes("SAFETY") || reason.includes("BLOCK") || reason.includes("PROHIBITED");
      return { text: "", blocked };
    };

    try {
      // Live Google Search grounding for factual, up-to-date world & space knowledge
      const response = await ai.generate({
        model: googleAI.model("gemini-helium"),
        system: systemPrompt,
        messages,
        config: {
          ...baseGenerationConfig,
          googleSearchRetrieval: {},
        },
      });

      const parsed = extractSafeText(response);
      if (parsed.text) return parsed.text;
      if (parsed.blocked) {
        return "I can't answer that specific wording directly, but feel free to rephrase or ask about another angle!";
      }
    } catch (searchErr: any) {
      logger.warn(
        "[Lonki] Search-grounded generation fallback triggered:",
        searchErr?.message || searchErr
      );
    }

    // Graceful fallback without search tool (can still leverage modular policy tool if registered)
    try {
      const fallbackResponse = await ai.generate({
        model: googleAI.model("gemini-3.5-flash-lite"),
        system: systemPrompt,
        messages,
        ...(lonkindPolicyTool ? { tools: [lonkindPolicyTool] } : {}),
        config: baseGenerationConfig,
      });

      const parsedFallback = extractSafeText(fallbackResponse);
      if (parsedFallback.text) return parsedFallback.text;
      if (parsedFallback.blocked) {
        return "I can't answer that specific wording directly, but feel free to rephrase or ask about another angle!";
      }
    } catch (fallbackErr: any) {
      logger.warn(
        "[Lonki] Policy-tool fallback failed, retrying plain reply:",
        fallbackErr?.message || fallbackErr
      );
      const plainResponse = await ai.generate({
        model: googleAI.model("gemini-3.5-flash-lite"),
        system: systemPrompt,
        messages,
        config: baseGenerationConfig,
      });
      const parsedPlain = extractSafeText(plainResponse);
      if (parsedPlain.text) return parsedPlain.text;
      if (parsedPlain.blocked) {
        return "I can't answer that specific wording directly, but feel free to rephrase or ask about another angle!";
      }
    }

    return "";
  }

  // 1. Stateless Lonki Chat + Multimodal Vision + Real-World Knowledge Flow
  const lonkiAssistantFlow = ai.defineFlow(
    {
      name: "lonkiAssistantFlow",
      inputSchema: z.object({
        prompt: z.string(),
        imageUrl: z.string().optional(),
        imageContentType: z.string().optional(),
        history: z
          .array(
            z.object({
              role: z.enum(["user", "model"]),
              content: z.string(),
            })
          )
          .optional(),
      }),
      outputSchema: z.string(),
    },
    async ({ prompt, imageUrl, imageContentType, history }) => {
      const normalizedHistory = (history || []).slice(-LONKI_MEMORY_WINDOW).map((m) => ({
        role: m.role,
        content: [{ text: m.content }],
      }));
      return generateLonkiReply({
        history: normalizedHistory,
        prompt,
        imageUrl,
        imageContentType,
      });
    }
  );

  // 2. Persistent Memory Lonki Chat Flow (`lonki_sessions/{sessionId}/messages`)
  //    Reads last 12 turns server-side, generates reply with Vision + Search grounding,
  //    and atomically saves both turns for future memory & dataset readiness.
  const lonkiChatWithMemoryFlow = ai.defineFlow(
    {
      name: "lonkiChatWithMemoryFlow",
      inputSchema: z.object({
        userId: z.string(),
        sessionId: z.string(),
        prompt: z.string(),
        imageUrl: z.string().optional(),
        imageContentType: z.string().optional(),
        fallbackHistory: z
          .array(
            z.object({
              role: z.enum(["user", "model"]),
              content: z.string(),
            })
          )
          .optional(),
      }),
      outputSchema: z.string(),
    },
    async ({ userId, sessionId, prompt, imageUrl, imageContentType, fallbackHistory }) => {
      const sessionRef = firestore.collection("lonki_sessions").doc(sessionId);
      const messagesRef = sessionRef.collection("messages");

      // Enforce strict session ownership so no user can read or overwrite another user's memory
      const sessionSnap = await sessionRef.get();
      if (sessionSnap.exists && sessionSnap.data()?.userId && sessionSnap.data()?.userId !== userId) {
        throw new HttpsError("permission-denied", "You do not have access to this Lonki session.");
      }

      // 1. Fetch the last 12 messages server-side for consistent context
      const snapshot = await messagesRef
        .orderBy("createdAt", "desc")
        .limit(LONKI_MEMORY_WINDOW)
        .get();

      const storedHistory = snapshot.docs
        .reverse()
        .map((doc) => {
          const data = doc.data() || {};
          const text = typeof data.text === "string" ? data.text.trim() : "";
          const role: "user" | "model" = data.role === "model" ? "model" : "user";
          return text ? { role, content: [{ text }] } : null;
        })
        .filter((item): item is { role: "user" | "model"; content: Array<{ text: string }> } =>
          Boolean(item)
        );

      // Seamless transition: if a legacy user has not written to `lonki_sessions` yet,
      // bootstrap context from their last few existing messages on this turn.
      const effectiveHistory =
        storedHistory.length > 0
          ? storedHistory
          : (fallbackHistory || []).slice(-LONKI_MEMORY_WINDOW).map((m) => ({
              role: m.role,
              content: [{ text: m.content }],
            }));

      // 2 & 3. Generate reply with conversation history, optional Vision photo & Google Search grounding
      const replyText = await generateLonkiReply({
        history: effectiveHistory,
        prompt,
        imageUrl,
        imageContentType,
      });

      if (!replyText) {
        throw new Error("Empty model response");
      }

      // 4. Atomically save both turns with deterministic 1ms ordering for memory & dataset readiness
      const nowMs = Date.now();
      const persistedImageUrl =
        imageUrl && imageUrl.startsWith("https://") ? imageUrl : null;
      const hasTitle = Boolean(sessionSnap.exists && sessionSnap.data()?.title);
      const cleanPromptTitle = prompt.replace(/\s+/g, " ").trim();
      const autoTitle =
        cleanPromptTitle.length > 54
          ? `${cleanPromptTitle.slice(0, 54)}...`
          : cleanPromptTitle || "Photo Analysis";
      const batch = firestore.batch();
      batch.set(
        sessionRef,
        {
          userId,
          ...(hasTitle ? {} : { title: autoTitle }),
          lastMessagePreview: replyText.replace(/\s+/g, " ").trim().slice(0, 90),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          ...(sessionSnap.exists ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() }),
          messageCount: admin.firestore.FieldValue.increment(2),
        },
        { merge: true }
      );
      batch.set(messagesRef.doc(), {
        role: "user",
        text: prompt,
        imageUrl: persistedImageUrl,
        createdAt: admin.firestore.Timestamp.fromMillis(nowMs),
      });
      batch.set(messagesRef.doc(), {
        role: "model",
        text: replyText,
        createdAt: admin.firestore.Timestamp.fromMillis(nowMs + 1),
      });
      await batch.commit();

      return replyText;
    }
  );

  // 3. Dedicated Lonki Image Generation Flow (Imagen + Gemini Native Image Fallback)
  const lonkiGenerateImageFlow = ai.defineFlow(
    {
      name: "lonkiGenerateImageFlow",
      inputSchema: z.object({
        prompt: z.string(),
      }),
      outputSchema: z.string(),
    },
    async ({ prompt }) => {
      const imagenModels = [
        "imagen-3.0-generate-002",
        "imagen-4.0-fast-generate-001",
      ] as const;

      let lastError: any = null;
      for (const modelName of imagenModels) {
        try {
          const response = await ai.generate({
            model: googleAI.model(modelName),
            prompt,
            output: { format: "media" },
          });
          const mediaUrl = response.media?.url || "";
          if (mediaUrl) {
            return mediaUrl;
          }
        } catch (err: any) {
          lastError = err;
          logger.warn(
            `[Lonki] Image model ${modelName} failed, trying fallback:`,
            err?.message || err
          );
        }
      }

      // Final fallback: Gemini 2.5 Flash native image generation
      try {
        const response = await ai.generate({
          model: googleAI.model("gemini-2.5-flash-image"),
          prompt: `Create a high-quality, safe image for this request: ${prompt}`,
          config: {
            responseModalities: ["TEXT", "IMAGE"],
          },
        });
        const mediaUrl = response.media?.url || "";
        if (mediaUrl) {
          return mediaUrl;
        }
      } catch (err: any) {
        lastError = err;
        logger.error("[Lonki] Gemini native image fallback failed:", err?.message || err);
      }

      throw lastError || new Error("No image generated");
    }
  );

  return {
    lonkiAssistantFlow,
    lonkiChatWithMemoryFlow,
    lonkiGenerateImageFlow,
    lonkindPolicyTool,
  };
}
