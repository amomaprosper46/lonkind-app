'use client';

import {
  addDoc,
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, functions, storage } from '@/lib/firebase';
import { compressImage } from '@/lib/image-compression';
import { safeErrorMessage } from '@/utils/safeErrorMessage';

export const AI_MESSAGES_PAGE_SIZE = 25;
export const AI_CONTEXT_WINDOW = 12;
export const LONKI_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export interface LonkindAiMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  imageUrl?: string | null;
  isGeneratedImage?: boolean;
  createdAt?: any;
  pending?: boolean;
}

export interface LonkiChatSession {
  id: string;
  userId: string;
  title: string;
  lastMessagePreview?: string;
  messageCount?: number;
  createdAt?: any;
  updatedAt?: any;
}

export interface LonkindAiRateLimitInfo {
  limit: number;
  remaining: number;
  isUnlimited: boolean;
}

export interface LonkindAiReplyResult {
  answer: string;
  sessionId?: string;
  rateLimit?: LonkindAiRateLimitInfo;
}

export interface LonkindAiGenerateImageResult {
  imageUrl: string;
  caption: string;
  sessionId?: string;
  rateLimit?: LonkindAiRateLimitInfo;
}

function getTimestampMillis(ts: any): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  if (ts instanceof Date) return ts.getTime();
  return 0;
}

export function getDefaultLonkiSessionId(uid: string): string {
  return `user_${uid}`;
}

export function createLonkiSessionId(uid: string): string {
  const uidPrefix = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'u';
  const rand = Math.random().toString(36).slice(2, 7);
  return `sess_${uidPrefix}_${Date.now()}_${rand}`;
}

/**
 * Loads all persistent Lonki chat sessions owned by `uid` from `lonki_sessions`,
 * sorted newest-first client-side so no composite Firestore index is required.
 */
export async function fetchLonkiSessions(uid: string): Promise<LonkiChatSession[]> {
  const q = query(
    collection(db, 'lonki_sessions'),
    where('userId', '==', uid),
    limit(50)
  );
  const snap = await getDocs(q);
  const sessions: LonkiChatSession[] = snap.docs.map((d) => {
    const data = d.data() || {};
    return {
      id: d.id,
      userId: typeof data.userId === 'string' ? data.userId : uid,
      title:
        typeof data.title === 'string' && data.title.trim()
          ? data.title.trim()
          : 'Lonki Conversation',
      lastMessagePreview:
        typeof data.lastMessagePreview === 'string' ? data.lastMessagePreview : '',
      messageCount: typeof data.messageCount === 'number' ? data.messageCount : 0,
      createdAt: data.createdAt || null,
      updatedAt: data.updatedAt || data.createdAt || null,
    };
  });

  sessions.sort(
    (a, b) => getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt)
  );
  return sessions;
}

/**
 * Loads up to 25 messages for a specific persistent Lonki session
 * (`lonki_sessions/{sessionId}/messages`), returned oldest -> newest.
 */
export async function fetchLonkiSessionMessagesPage(
  sessionId: string,
  olderCursorDoc?: QueryDocumentSnapshot<DocumentData> | null
): Promise<{
  messages: LonkindAiMessage[];
  oldestDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const msgsCol = collection(db, 'lonki_sessions', sessionId, 'messages');
  const q = olderCursorDoc
    ? query(
        msgsCol,
        orderBy('createdAt', 'desc'),
        startAfter(olderCursorDoc),
        limit(AI_MESSAGES_PAGE_SIZE)
      )
    : query(msgsCol, orderBy('createdAt', 'desc'), limit(AI_MESSAGES_PAGE_SIZE));

  const snap = await getDocs(q);
  const oldestDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;

  const messages: LonkindAiMessage[] = snap.docs
    .slice()
    .reverse()
    .map((d) => {
      const data = d.data() || {};
      const text =
        typeof data.text === 'string'
          ? data.text
          : typeof data.content === 'string'
          ? data.content
          : '';
      return {
        id: d.id,
        role: data.role === 'model' ? 'model' : 'user',
        content: text,
        imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : null,
        isGeneratedImage: Boolean(data.isGeneratedImage),
        createdAt: data.createdAt || null,
      };
    });

  return {
    messages,
    oldestDoc,
    hasMore: snap.docs.length === AI_MESSAGES_PAGE_SIZE,
  };
}

/**
 * Legacy fallback reader for pre-session messages stored in `users/{uid}/lonkind_ai_messages`.
 */
export async function fetchLonkindAiMessagesPage(
  uid: string,
  olderCursorDoc?: QueryDocumentSnapshot<DocumentData> | null
): Promise<{
  messages: LonkindAiMessage[];
  oldestDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const msgsCol = collection(db, 'users', uid, 'lonkind_ai_messages');
  const q = olderCursorDoc
    ? query(
        msgsCol,
        orderBy('createdAt', 'desc'),
        startAfter(olderCursorDoc),
        limit(AI_MESSAGES_PAGE_SIZE)
      )
    : query(msgsCol, orderBy('createdAt', 'desc'), limit(AI_MESSAGES_PAGE_SIZE));

  const snap = await getDocs(q);
  const oldestDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;

  const messages: LonkindAiMessage[] = snap.docs
    .slice()
    .reverse()
    .map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        role: data.role === 'model' ? 'model' : 'user',
        content: typeof data.content === 'string' ? data.content : '',
        imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : null,
        isGeneratedImage: Boolean(data.isGeneratedImage),
        createdAt: data.createdAt || null,
      };
    });

  return {
    messages,
    oldestDoc,
    hasMore: snap.docs.length === AI_MESSAGES_PAGE_SIZE,
  };
}

/**
 * Legacy helper kept for compatibility.
 */
export async function appendLonkindAiMessage(
  uid: string,
  role: 'user' | 'model',
  content: string,
  options?: {
    imageUrl?: string | null;
    isGeneratedImage?: boolean;
  }
): Promise<string> {
  const msgsCol = collection(db, 'users', uid, 'lonkind_ai_messages');
  const payload: Record<string, any> = {
    role,
    content,
    createdAt: serverTimestamp(),
  };
  if (options?.imageUrl) {
    payload.imageUrl = options.imageUrl;
  }
  if (options?.isGeneratedImage) {
    payload.isGeneratedImage = true;
  }
  const msgRef = await addDoc(msgsCol, payload);
  return msgRef.id;
}

/**
 * Sanitizes a user filename for safe Storage object naming (`{timestamp}_{filename}`).
 */
function sanitizeUploadFilename(rawName: string, contentType: string): string {
  const fallbackExt =
    contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const cleaned = (rawName || `photo.${fallbackExt}`)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 64);
  if (!cleaned || !cleaned.includes('.')) {
    return `${cleaned || 'photo'}.${fallbackExt}`;
  }
  return cleaned;
}

/**
 * Validates `image/*` + max 5 MB client-side, compresses if helpful, and uploads to
 * `lonki_uploads/{userId}/{timestamp}_{filename}` in Firebase Storage.
 */
export async function uploadLonkindAiPhoto(
  uid: string,
  file: File
): Promise<{ imageUrl: string; contentType: string }> {
  if (!storage) {
    throw new Error('Media upload service is initializing. Please try again in a moment.');
  }
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Only image files (JPG, PNG, WebP, or GIF) can be uploaded to Lonki.');
  }

  try {
    // Compress large photos gracefully before final 5 MB client validation
    const prepared =
      file.size >= LONKI_MAX_UPLOAD_BYTES ? await compressImage(file, 1280, 0.8) : await compressImage(file, 1280, 0.85);

    if (!prepared.type.startsWith('image/')) {
      throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
    }
    if (prepared.size >= LONKI_MAX_UPLOAD_BYTES) {
      throw new Error('Photo must be smaller than 5 MB. Please choose a smaller photo.');
    }

    const contentType = prepared.type || 'image/jpeg';
    const safeName = sanitizeUploadFilename(file.name, contentType);
    const storagePath = `lonki_uploads/${uid}/${Date.now()}_${safeName}`;
    const fileRef = ref(storage, storagePath);
    await uploadBytes(fileRef, prepared, { contentType });
    const imageUrl = await getDownloadURL(fileRef);
    return { imageUrl, contentType };
  } catch (err: any) {
    throw new Error(
      safeErrorMessage(err, 'Could not upload your photo right now. Please try again.')
    );
  }
}

/**
 * Deletes a single server-managed Lonki chat session (`lonki_sessions/{sessionId}`)
 * securely via the backend `lonkindAiClearSession` callable (respecting `allow write: if false`).
 */
export async function deleteLonkiSession(sessionId: string): Promise<void> {
  if (!functions) {
    throw new Error('Lonkind AI service is initializing. Please try again in a moment.');
  }
  const clearSession = httpsCallable<{ sessionId?: string }, { ok: boolean }>(
    functions,
    'lonkindAiClearSession'
  );
  await clearSession({ sessionId });
}

/**
 * Clears the active Lonki chat session (or legacy messages) cleanly.
 */
export async function clearLonkindAiHistory(uid: string, sessionId?: string): Promise<void> {
  if (sessionId && functions) {
    try {
      await deleteLonkiSession(sessionId);
    } catch {
      // Non-fatal if session has not been persisted yet
    }
  }

  // Also clear legacy collection if the user clears the legacy view
  if (!sessionId) {
    const msgsCol = collection(db, 'users', uid, 'lonkind_ai_messages');
    while (true) {
      const snap = await getDocs(query(msgsCol, limit(400)));
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      if (snap.size < 400) break;
    }
  }
}

/**
 * Calls the App-Check-protected Firebase Cloud Function `lonkindAiChat`
 * backed by `lonkiChatWithMemoryFlow` (`lonki_sessions/{sessionId}/messages`).
 */
export async function requestLonkindAiReply(params: {
  question: string;
  sessionId: string;
  history: Array<{ role: 'user' | 'model'; content: string }>;
  imageUrl?: string | null;
  imageContentType?: string | null;
}): Promise<LonkindAiReplyResult> {
  if (!functions) {
    throw new Error('Lonkind AI service is initializing. Please try again in a moment.');
  }

  const callable = httpsCallable<
    {
      question: string;
      sessionId: string;
      history: Array<{ role: 'user' | 'model'; content: string }>;
      imageUrl?: string;
      imageContentType?: string;
    },
    LonkindAiReplyResult
  >(functions, 'lonkindAiChat');

  const trimmedHistory = params.history.slice(-AI_CONTEXT_WINDOW).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  try {
    const result = await callable({
      question: params.question,
      sessionId: params.sessionId,
      history: trimmedHistory,
      ...(params.imageUrl ? { imageUrl: params.imageUrl } : {}),
      ...(params.imageContentType ? { imageContentType: params.imageContentType } : {}),
    });

    if (!result.data?.answer) {
      throw new Error('Lonkind AI returned an empty response. Please try again.');
    }
    return result.data;
  } catch (err: any) {
    const code = String(err?.code || '');
    const rawMsg = String(err?.message || '');

    if (code === 'functions/resource-exhausted') {
      throw new Error(
        rawMsg && !rawMsg.includes('functions/')
          ? rawMsg
          : 'Too many attempts. Please wait a moment and try again.'
      );
    }
    if (code === 'functions/unauthenticated') {
      throw new Error('Please sign in to chat with Lonkind AI.');
    }
    throw new Error(safeErrorMessage(err));
  }
}

/**
 * Calls the App-Check-protected Firebase Cloud Function `lonkindAiGenerateImage`
 * to generate a custom image via Imagen and persist the turn in `lonki_sessions/{sessionId}`.
 */
export async function requestLonkindAiImage(
  prompt: string,
  sessionId: string
): Promise<LonkindAiGenerateImageResult> {
  if (!functions) {
    throw new Error('Lonkind AI image studio is initializing. Please try again in a moment.');
  }

  const callable = httpsCallable<
    { prompt: string; sessionId: string },
    LonkindAiGenerateImageResult
  >(functions, 'lonkindAiGenerateImage');

  try {
    const result = await callable({ prompt, sessionId });
    if (!result.data?.imageUrl) {
      throw new Error('Could not create that image right now. Please try again.');
    }
    return result.data;
  } catch (err: any) {
    const code = String(err?.code || '');
    const rawMsg = String(err?.message || '');

    if (code === 'functions/resource-exhausted') {
      throw new Error(
        rawMsg && !rawMsg.includes('functions/')
          ? rawMsg
          : 'Too many image requests right now. Please wait a bit and try again.'
      );
    }
    if (code === 'functions/unauthenticated') {
      throw new Error('Please sign in to create images with Lonkind AI.');
    }
    throw new Error(
      safeErrorMessage(err, 'Could not create that image right now. Please try again.')
    );
  }
}
