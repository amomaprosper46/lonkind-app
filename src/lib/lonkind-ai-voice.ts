'use client';

export const LONKIND_STOP_AI_SPEECH_EVENT = 'lonkind:stop-ai-speech';
export const LONKIND_AI_VOICE_MODE_KEY = 'lonkind_ai_voice_mode_v1';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

export interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((event: Event) => void) | null;
  onend: ((event: Event) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionConstructor());
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Strips markdown tokens and formatting noise so AI voice replies sound natural.
 */
export function sanitizeTextForSpeech(rawText: string): string {
  if (!rawText) return '';
  return rawText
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
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Picks a clear, natural-sounding voice available in the user's browser.
 */
export function pickBestNaturalVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;

  const preferredNames = [
    'Google US English',
    'Google UK English Female',
    'Google UK English Male',
    'Microsoft Aria Online (Natural)',
    'Microsoft Jenny Online (Natural)',
    'Microsoft Guy Online (Natural)',
    'Microsoft Zira',
    'Samantha',
    'Karen',
    'Daniel',
    'Alex',
  ];

  for (const name of preferredNames) {
    const exact = voices.find((v) => v.name.toLowerCase().includes(name.toLowerCase()));
    if (exact) return exact;
  }

  const naturalEnglish = voices.find(
    (v) =>
      v.lang.toLowerCase().startsWith('en') &&
      /natural|neural|premium|enhanced|google|samantha/i.test(v.name)
  );
  if (naturalEnglish) return naturalEnglish;

  const defaultEnglish = voices.find((v) => v.default && v.lang.toLowerCase().startsWith('en'));
  if (defaultEnglish) return defaultEnglish;

  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) || voices[0] || null;
}

/**
 * Splits long replies into sentence-aligned chunks so desktop Chrome's speech engine
 * never stalls mid-sentence on longer responses.
 */
function chunkTextForSpeech(cleanText: string, maxLen = 220): string[] {
  if (cleanText.length <= maxLen) return [cleanText];
  const sentences = cleanText.match(/[^.!?]+[.!?]*/g) || [cleanText];
  const chunks: string[] = [];
  let current = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    if ((current + ' ' + sentence).trim().length <= maxLen) {
      current = (current ? `${current} ${sentence}` : sentence).trim();
    } else {
      if (current) chunks.push(current);
      if (sentence.length > maxLen) {
        for (let i = 0; i < sentence.length; i += maxLen) {
          chunks.push(sentence.slice(i, i + maxLen).trim());
        }
        current = '';
      } else {
        current = sentence;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

let activeSpeechSessionId = 0;

/**
 * Immediately stops any active Lonkind AI voice playback and broadcasts the stop event
 * so UI controls stay in sync across navigation, live streams, and voice input.
 */
export function stopLonkindAiSpeech(): void {
  activeSpeechSessionId += 1;
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors on restricted mobile browsers
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(LONKIND_STOP_AI_SPEECH_EVENT));
    } catch {
      // Ignore event dispatch issues
    }
  }
}

export interface SpeakCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}

export function speakLonkindAiText(rawText: string, callbacks: SpeakCallbacks = {}): boolean {
  if (!isSpeechSynthesisSupported()) {
    callbacks.onError?.('Voice playback is not supported in this browser.');
    return false;
  }

  const cleanText = sanitizeTextForSpeech(rawText);
  if (!cleanText) {
    callbacks.onEnd?.();
    return false;
  }

  // Cancel any prior speech cleanly before starting a new reply
  activeSpeechSessionId += 1;
  const sessionId = activeSpeechSessionId;

  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore
  }

  const chunks = chunkTextForSpeech(cleanText);
  const voice = pickBestNaturalVoice(window.speechSynthesis.getVoices());
  let started = false;

  const speakIndex = (idx: number) => {
    if (sessionId !== activeSpeechSessionId) return;
    if (idx >= chunks.length) {
      callbacks.onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[idx]);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || 'en-US';
    } else {
      utterance.lang = 'en-US';
    }
    utterance.rate = 1.02;
    utterance.pitch = 1.0;

    utterance.onstart = () => {
      if (sessionId !== activeSpeechSessionId) return;
      if (!started) {
        started = true;
        callbacks.onStart?.();
      }
    };

    utterance.onend = () => {
      if (sessionId !== activeSpeechSessionId) return;
      speakIndex(idx + 1);
    };

    utterance.onerror = (ev) => {
      if (sessionId !== activeSpeechSessionId) return;
      // 'canceled' and 'interrupted' are expected when user stops or switches
      if (ev.error === 'canceled' || ev.error === 'interrupted') {
        callbacks.onEnd?.();
        return;
      }
      callbacks.onError?.('Could not play voice reply on this device.');
      callbacks.onEnd?.();
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      callbacks.onError?.('Voice playback was blocked by browser audio settings.');
      callbacks.onEnd?.();
    }
  };

  speakIndex(0);
  return true;
}

export function pauseLonkindAiSpeech(): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  try {
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      return true;
    }
  } catch {
    // Some mobile WebViews do not support pause; caller can stop instead
  }
  return false;
}

export function resumeLonkindAiSpeech(): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  try {
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      return true;
    }
  } catch {
    // Ignore resume errors
  }
  return false;
}

export function loadVoiceModePreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(LONKIND_AI_VOICE_MODE_KEY);
    // Voice replies default to ON so voice chats naturally talk back unless muted
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveVoiceModePreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LONKIND_AI_VOICE_MODE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Generates real natural speech audio (`data:audio/wav;base64,...`) from Lonki's reply
 * via `/api/personal-ai/tts` so every device & mobile WebView hears Lonki speak.
 * Returns null cleanly if server TTS is unavailable so Web Speech fallback runs.
 */
export async function synthesizeLonkiVoiceAudio(
  rawText: string,
  postAuthed: (url: string, body: any) => Promise<{ ok: boolean; data: any }>
): Promise<string | null> {
  const cleanText = sanitizeTextForSpeech(rawText);
  if (!cleanText) return null;
  try {
    const res = await postAuthed('/api/personal-ai/tts', {
      text: cleanText.slice(0, 900),
      voice: 'Kore',
    });
    if (res.ok && typeof res.data?.audioDataUrl === 'string' && res.data.audioDataUrl.startsWith('data:audio/')) {
      return res.data.audioDataUrl;
    }
    return null;
  } catch {
    return null;
  }
}
