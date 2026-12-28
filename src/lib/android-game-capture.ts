'use client';

export interface NativeGameCaptureResult {
  port: number;
  token: string;
  width?: number;
  height?: number;
  hasGameAudio?: boolean;
}

interface LonkindGameCapturePlugin {
  isSupported?: () => Promise<{
    supported: boolean;
    platform?: string;
    sdkInt?: number;
    supportsGameAudio?: boolean;
  }>;
  startCapture: () => Promise<NativeGameCaptureResult>;
  stopCapture: () => Promise<{ stopped: boolean }>;
}

export interface GameCaptureSession {
  stream: MediaStream;
  source: 'android_native' | 'web_display';
  hasGameAudio: boolean;
  stop: () => Promise<void>;
}

export interface StartGameCaptureOptions {
  includeMic?: boolean;
  includeGameAudio?: boolean;
  onEnded?: () => void;
}

function getLonkindGameCapturePlugin(): LonkindGameCapturePlugin | null {
  if (typeof window === 'undefined') return null;
  const plugin = (window as any)?.Capacitor?.Plugins?.LonkindGameCapture;
  if (plugin && typeof plugin.startCapture === 'function' && typeof plugin.stopCapture === 'function') {
    return plugin as LonkindGameCapturePlugin;
  }
  return null;
}

export function getGameCaptureSupport(): {
  supported: boolean;
  nativeAndroid: boolean;
  webDisplay: boolean;
} {
  const nativeAndroid = Boolean(getLonkindGameCapturePlugin());
  const webDisplay =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  return {
    supported: nativeAndroid || webDisplay,
    nativeAndroid,
    webDisplay,
  };
}

/**
 * Starts live game screen capture (+ mic + internal game audio when available) and
 * returns a standard WebRTC-ready MediaStream with cleanup handle.
 * - On Lonkind Android APK: uses native `LonkindGameCapture` MediaProjection service over localhost binary WebSocket.
 * - On Desktop/Web browsers: uses `navigator.mediaDevices.getDisplayMedia`.
 */
export async function startGameLiveCaptureStream(
  options: StartGameCaptureOptions = {}
): Promise<GameCaptureSession> {
  const { includeMic = true, includeGameAudio = true, onEnded } = options;
  const nativePlugin = getLonkindGameCapturePlugin();

  if (nativePlugin) {
    const startRes = await nativePlugin.startCapture();
    const width = Math.max(240, Number(startRes.width || 540));
    const height = Math.max(240, Number(startRes.height || 960));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Lonkind Gaming Live Active', canvas.width / 2, canvas.height / 2);
    }

    const canvasStream = canvas.captureStream(24);
    const outStream = new MediaStream();
    canvasStream.getVideoTracks().forEach((t) => outStream.addTrack(t));

    // Audio mixer (Microphone + Android 10+ Internal Game Audio PCM)
    let audioCtx: AudioContext | null = null;
    let micStream: MediaStream | null = null;
    let nextAudioPlayTime = 0;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx({ sampleRate: 44100 });
        const dest = audioCtx.createMediaStreamDestination();

        if (includeMic && navigator.mediaDevices?.getUserMedia) {
          try {
            micStream = await navigator.mediaDevices.getUserMedia({
              video: false,
              audio: { echoCancellation: true, noiseSuppression: true },
            });
            const micSource = audioCtx.createMediaStreamSource(micStream);
            micSource.connect(dest);
          } catch {
            // Continue silently if mic denied or busy
          }
        }

        dest.stream.getAudioTracks().forEach((t) => outStream.addTrack(t));
        // Store destination reference on ctx for incoming PCM frames
        (audioCtx as any).__lonkindDest = dest;
      } else if (includeMic && navigator.mediaDevices?.getUserMedia) {
        micStream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        micStream.getAudioTracks().forEach((t) => outStream.addTrack(t));
      }
    } catch {
      // Proceed video-only if audio graph fails
    }

    const wsUrl = `ws://127.0.0.1:${startRes.port}/capture?token=${encodeURIComponent(startRes.token)}`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';

    let closed = false;
    let isDecodingVideo = false;

    ws.onmessage = (event) => {
      if (closed || !(event.data instanceof ArrayBuffer) || event.data.byteLength < 2) return;
      const bytes = new Uint8Array(event.data);
      const frameType = bytes[0];
      const payload = bytes.subarray(1);

      if (frameType === 0x01 && ctx && !isDecodingVideo) {
        isDecodingVideo = true;
        const blob = new Blob([payload], { type: 'image/jpeg' });
        const drawBitmap = async () => {
          try {
            if (typeof createImageBitmap === 'function') {
              const bmp = await createImageBitmap(blob);
              if (!closed) {
                if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
                  canvas.width = bmp.width;
                  canvas.height = bmp.height;
                }
                ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
              }
              bmp.close();
            }
          } catch {
            // Skip malformed frame
          } finally {
            isDecodingVideo = false;
          }
        };
        void drawBitmap();
      } else if (frameType === 0x02 && includeGameAudio && audioCtx && (audioCtx as any).__lonkindDest) {
        try {
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
          const sampleCount = Math.floor(payload.byteLength / 2);
          if (sampleCount <= 0) return;
          const pcmView = new DataView(payload.buffer, payload.byteOffset, sampleCount * 2);
          const buffer = audioCtx.createBuffer(1, sampleCount, 44100);
          const channel = buffer.getChannelData(0);
          for (let i = 0; i < sampleCount; i++) {
            channel[i] = pcmView.getInt16(i * 2, true) / 32768;
          }
          const src = audioCtx.createBufferSource();
          src.buffer = buffer;
          src.connect((audioCtx as any).__lonkindDest);
          const now = audioCtx.currentTime;
          if (nextAudioPlayTime < now || nextAudioPlayTime > now + 0.35) {
            nextAudioPlayTime = now + 0.03;
          }
          src.start(nextAudioPlayTime);
          nextAudioPlayTime += buffer.duration;
        } catch {
          // Ignore transient audio glitch
        }
      }
    };

    ws.onclose = () => {
      if (!closed) {
        closed = true;
        onEnded?.();
      }
    };

    const stop = async () => {
      if (closed) return;
      closed = true;
      try {
        ws.close();
      } catch {}
      outStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      canvasStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      micStream?.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      if (audioCtx) {
        audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      await nativePlugin.stopCapture().catch(() => {});
    };

    return {
      stream: outStream,
      source: 'android_native',
      hasGameAudio: Boolean(startRes.hasGameAudio && includeGameAudio),
      stop,
    };
  }

  // Fallback for Desktop / Browser gamers
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    throw new Error('Game screen capture requires the Lonkind Android app or a desktop browser.');
  }

  const displayStream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 30 } },
    audio: includeGameAudio,
  });

  const outStream = new MediaStream();
  const displayVideoTrack = displayStream.getVideoTracks()[0];
  if (displayVideoTrack) {
    outStream.addTrack(displayVideoTrack);
    displayVideoTrack.addEventListener('ended', () => onEnded?.());
  }

  let micStream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  const displayAudioTracks = displayStream.getAudioTracks();

  if (includeMic && navigator.mediaDevices?.getUserMedia) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {}
  }

  if (displayAudioTracks.length > 0 && micStream && micStream.getAudioTracks().length > 0) {
    try {
      const AudioCtx = window.AudioContext;
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      audioCtx.createMediaStreamSource(displayStream).connect(dest);
      audioCtx.createMediaStreamSource(micStream).connect(dest);
      dest.stream.getAudioTracks().forEach((t) => outStream.addTrack(t));
    } catch {
      displayAudioTracks.forEach((t) => outStream.addTrack(t));
    }
  } else if (displayAudioTracks.length > 0) {
    displayAudioTracks.forEach((t) => outStream.addTrack(t));
  } else if (micStream) {
    micStream.getAudioTracks().forEach((t) => outStream.addTrack(t));
  }

  const stop = async () => {
    displayStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
    micStream?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
    outStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  };

  return {
    stream: outStream,
    source: 'web_display',
    hasGameAudio: displayAudioTracks.length > 0,
    stop,
  };
}
