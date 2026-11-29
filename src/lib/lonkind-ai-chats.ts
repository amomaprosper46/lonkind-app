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
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/lib/firebase';

export const AI_MESSAGES_PAGE_SIZE = 25;
export const AI_CONTEXT_WINDOW = 12;

export interface LonkindAiMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  createdAt?: any;
  pending?: boolean;
}

export interface LonkindAiRateLimitInfo {
  limit: number;
  remaining: number;
  isUnlimited: boolean;
}

export interface LonkindAiReplyResult {
  answer: string;
  rateLimit?: LonkindAiRateLimitInfo;
}

/**
 * Loads up to 25 messages from the user's single continuous Lonkind AI history
 * (`users/{uid}/lonkind_ai_messages`), ordered newest-first for pagination and
 * returned in chronological order (`oldest -> newest`) for WhatsApp-style display.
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

  // Reverse descending query docs into chronological order (oldest -> newest)
  const messages: LonkindAiMessage[] = snap.docs
    .slice()
    .reverse()
    .map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        role: data.role === 'model' ? 'model' : 'user',
        content: typeof data.content === 'string' ? data.content : '',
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
 * Appends a single message to `users/{uid}/lonkind_ai_messages/{messageId}`.
 */
export async function appendLonkindAiMessage(
  uid: string,
  role: 'user' | 'model',
  content: string
): Promise<string> {
  const msgsCol = collection(db, 'users', uid, 'lonkind_ai_messages');
  const msgRef = await addDoc(msgsCol, {
    role,
    content,
    createdAt: serverTimestamp(),
  });
  return msgRef.id;
}

/**
 * Clears all messages inside the user's continuous Lonkind AI history in safe batches.
 */
export async function clearLonkindAiHistory(uid: string): Promise<void> {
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

/**
 * Calls the App-Check-protected Firebase Cloud Function `lonkindAiChat`,
 * sending only the last 10–12 messages from the continuous thread to keep token costs low.
 */
export async function requestLonkindAiReply(params: {
  question: string;
  history: Array<{ role: 'user' | 'model'; content: string }>;
}): Promise<LonkindAiReplyResult> {
  if (!functions) {
    throw new Error('Lonkind AI service is initializing. Please try again in a moment.');
  }

  const callable = httpsCallable<
    {
      question: string;
      history: Array<{ role: 'user' | 'model'; content: string }>;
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
      history: trimmedHistory,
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
        rawMsg ||
          'You have reached the hourly limit of 20 Lonkind AI messages. Please try again shortly.'
      );
    }
    if (code === 'functions/unauthenticated') {
      throw new Error('Please sign in to chat with Lonkind AI.');
    }
    if (code === 'functions/failed-precondition' || code === 'functions/permission-denied') {
      throw new Error('App verification is required to use Lonkind AI. Please refresh and try again.');
    }
    throw new Error(rawMsg || 'Lonkind AI is temporarily unavailable. Please try again in a moment.');
  }
}
