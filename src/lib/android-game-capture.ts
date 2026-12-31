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
  startCapture: (options?: {
    maxLongEdge?: number;
    targetFps?: number;
    jpegQuality?: number;
    gameName?: string;
  }) => Promise<NativeGameCaptureResult>;
  stopCapture: () => Promise<{ stopped: boolean }>;
  launchGame?: (options: { packages: string[] }) => Promise<{
    launched: boolean;
    packageName?: string;
    minimized?: boolean;
  }>;
  minimizeApp?: () => Promise<{ minimized: boolean }>;
  setLivePipState?: (options: { active: boolean; shape?: 'square' | 'rect' }) => Promise<{ updated: boolean }>;
  enterPip?: (options?: { shape?: 'square' | 'rect' }) => Promise<{ entered: boolean }>;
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
  maxLongEdge?: number;
  targetFps?: number;
  jpegQuality?: number;
  gameName?: string;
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
 * Builds a standard Android Intent URI to launch an installed game package from Android Chrome/PWA.
 */
export function buildAndroidGameIntentUri(packageName: string): string {
  const clean = encodeURIComponent(String(packageName || '').trim());
  return `intent://#Intent;package=${clean};action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end`;
}

/**
 * Minimizes Lonkind cleanly into background so Android gamers can open CODM or any other game
 * while MediaProjection screen capture and WebRTC stay active.
 */
export async function minimizeAppForGame(): Promise<boolean> {
  const nativePlugin = getLonkindGameCapturePlugin();
  if (nativePlugin && typeof nativePlugin.minimizeApp === 'function') {
    try {
      const res = await nativePlugin.minimizeApp();
      if (res?.minimized) return true;
    } catch {}
  }
  if (typeof window !== 'undefined') {
    const capApp = (window as any)?.Capacitor?.Plugins?.App;
    if (capApp && typeof capApp.minimizeApp === 'function') {
      try {
        await capApp.minimizeApp();
        return true;
      } catch {}
    }
  }
  return false;
}

export async function syncAndroidLivePipState(
  active: boolean,
  shape: 'square' | 'rect' = 'rect'
): Promise<void> {
  const nativePlugin = getLonkindGameCapturePlugin();
  if (!nativePlugin || typeof nativePlugin.setLivePipState !== 'function') return;
  try {
    await nativePlugin.setLivePipState({ active, shape });
  } catch {}
}

export async function enterAndroidLivePip(
  shape: 'square' | 'rect' = 'rect'
): Promise<boolean> {
  const nativePlugin = getLonkindGameCapturePlugin();
  if (!nativePlugin || typeof nativePlugin.enterPip !== 'function') return false;
  try {
    const res = await nativePlugin.enterPip({ shape });
    return Boolean(res?.entered);
  } catch {
    return false;
  }
}

/**
 * Launches the user's selected Android mobile game directly (e.g. CODM, PUBG, Free Fire)
 * while keeping Lonkind Gaming Live running seamlessly in the background.
 * Falls back cleanly to Capacitor App minimize or shows explicit web launcher instructions.
 */
export async function launchGameOrMinimize(
  packages?: string[]
): Promise<{ launched: boolean; packageName?: string; minimized: boolean }> {
  const nativePlugin = getLonkindGameCapturePlugin();
  if (nativePlugin && typeof nativePlugin.launchGame === 'function' && packages && packages.length > 0) {
    try {
      const res = await nativePlugin.launchGame({ packages });
      if (res?.launched || res?.minimized) {
        return {
          launched: Boolean(res?.launched),
          packageName: res?.packageName,
          minimized: Boolean(res?.minimized ?? res?.launched),
        };
      }
    } catch {
      // Fall through to minimizeAppForGame
    }
  }
  const minimized = await minimizeAppForGame();
  return { launched: false, minimized };
}

/**
 * Applies low-latency gaming WebRTC bitrate and framerate pacing so 3D action games stay crisp
 * without stalling or saturating mobile uplinks.
 */
export async function applyGameWebRtcEncoding(
  pc: RTCPeerConnection | null | undefined,
  options?: {
    maxVideoBitrateBps?: number;
    maxFramerate?: number;
    degradationPreference?: RTCDegradationPreference;
  }
): Promise<void> {
  if (!pc || typeof pc.getSenders !== 'function') return;
  const maxBitrate = Math.max(400_000, Number(options?.maxVideoBitrateBps || 1_500_000));
  const maxFramerate = Math.max(12, Math.min(60, Number(options?.maxFramerate || 24)));
  const degradationPreference: RTCDegradationPreference =
    options?.degradationPreference || 'maintain-framerate';

  try {
    const videoSenders = pc
      .getSenders()
      .filter((s) => s.track && s.track.kind === 'video');

    for (const sender of videoSenders) {
      if (typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
        continue;
      }
      const params = sender.getParameters();
      const encodings =
        params.encodings && params.encodings.length > 0 ? params.encodings : [{}];
      params.encodings = encodings.map((enc, idx) =>
        idx === 0
          ? {
              ...enc,
              maxBitrate,
              maxFramerate,
            }
          : enc
      );
      (params as any).degradationPreference = degradationPreference;
      await sender.setParameters(params).catch(() => {});
    }
  } catch {
    // Non-fatal on browsers/WebViews that lock sender parameters
  }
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
  const {
    includeMic = true,
    includeGameAudio = true,
    maxLongEdge = 720,
    targetFps = 24,
    jpegQuality = 60,
    gameName = 'Game',
    onEnded,
  } = options;
  const nativePlugin = getLonkindGameCapturePlugin();

  if (nativePlugin) {
    const startRes = await nativePlugin.startCapture({
      maxLongEdge,
      targetFps,
      jpegQuality,
      gameName,
    });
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

    // Use frame-on-demand captureStream(0) + requestFrame() so Chromium WebView
    // keeps pushing frames into WebRTC even when Lonkind is minimized behind CODM!
    const canvasStream = canvas.captureStream(0);
    const outStream = new MediaStream();
    const videoTracks = canvasStream.getVideoTracks();
    videoTracks.forEach((t) => outStream.addTrack(t));
    const primaryVideoTrack = videoTracks[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
    try {
      primaryVideoTrack?.requestFrame?.();
    } catch {}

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

    const decodeAndDrawFrame = async (blob: Blob) => {
      if (!ctx || closed) return;
      if (typeof createImageBitmap === 'function') {
        try {
          const bmp = await createImageBitmap(blob);
          if (!closed) {
            if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
              canvas.width = bmp.width;
              canvas.height = bmp.height;
            }
            ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
            try {
              primaryVideoTrack?.requestFrame?.();
            } catch {}
          }
          bmp.close();
          return;
        } catch {
          // Fall back to HTML Image decoder on Android WebViews where createImageBitmap rejects
        }
      }
      await new Promise<void>((resolve) => {
        const objUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          try {
            if (!closed && ctx) {
              if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
                canvas.width = img.naturalWidth || canvas.width;
                canvas.height = img.naturalHeight || canvas.height;
              }
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              try {
                primaryVideoTrack?.requestFrame?.();
              } catch {}
            }
          } finally {
            URL.revokeObjectURL(objUrl);
            resolve();
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(objUrl);
          resolve();
        };
        img.src = objUrl;
      });
    };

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
            await decodeAndDrawFrame(blob);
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

    try {
      await new Promise<void>((resolve, reject) => {
        if (ws.readyState === WebSocket.OPEN) {
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          reject(new Error('Timed out connecting to Android game screen recorder.'));
        }, 4000);
        ws.addEventListener(
          'open',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
        ws.addEventListener(
          'error',
          () => {
            clearTimeout(timer);
            reject(new Error('Unable to connect to Android screen capture stream.'));
          },
          { once: true }
        );
        ws.addEventListener(
          'close',
          () => {
            clearTimeout(timer);
            reject(new Error('Android screen capture stream closed unexpectedly.'));
          },
          { once: true }
        );
      });
    } catch (wsErr) {
      closed = true;
      try {
        ws.close();
      } catch {}
      outStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      canvasStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      micStream?.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
      await nativePlugin.stopCapture().catch(() => {});
      throw wsErr;
    }

    const keepAliveTimer = setInterval(() => {
      if (closed) return;
      try {
        primaryVideoTrack?.requestFrame?.();
      } catch {}
    }, 900);

    ws.onclose = () => {
      if (!closed) {
        closed = true;
        clearInterval(keepAliveTimer);
        onEnded?.();
      }
    };

    const stop = async () => {
      if (closed) return;
      closed = true;
      clearInterval(keepAliveTimer);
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
    video: {
      frameRate: { ideal: targetFps, max: Math.max(targetFps, 30) },
      height: { ideal: maxLongEdge },
    },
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
