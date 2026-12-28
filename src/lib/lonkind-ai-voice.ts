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

function encodeMonoWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

/**
 * Converts recorded browser audio (`webm`/`mp4`/`ogg`) into compact 16kHz mono PCM WAV
 * so Gemini speech/audio understanding never hits codec-container rejections across mobile browsers.
 */
export async function convertAudioBlobToWavDataUrl(
  blob: Blob
): Promise<{ dataUrl: string; mimeType: string } | null> {
  if (typeof window === 'undefined' || !blob || blob.size === 0) return null;

  const fallbackRead = async () => {
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    if (!dataUrl) return null;
    const baseMime = (blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const commaIdx = dataUrl.indexOf(',');
    const normalizedDataUrl =
      commaIdx >= 0 ? `data:${baseMime};base64,${dataUrl.slice(commaIdx + 1)}` : dataUrl;
    return { dataUrl: normalizedDataUrl, mimeType: baseMime };
  };

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return fallbackRead();

    const rawBuffer = await blob.arrayBuffer();
    const decodeCtx = new AudioCtx();
    let decoded: AudioBuffer;
    try {
      decoded = await decodeCtx.decodeAudioData(rawBuffer.slice(0));
    } finally {
      decodeCtx.close().catch(() => {});
    }

    const targetRate = 16000;
    const lengthInSamples = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, lengthInSamples, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();

    const monoSamples = rendered.getChannelData(0);
    const wavBuffer = encodeMonoWavBuffer(monoSamples, targetRate);
    const bytes = new Uint8Array(wavBuffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return {
      dataUrl: `data:audio/wav;base64,${btoa(binary)}`,
      mimeType: 'audio/wav',
    };
  } catch {
    return fallbackRead();
  }
}
