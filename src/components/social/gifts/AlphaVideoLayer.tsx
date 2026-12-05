'use client';

import React, { useEffect, useRef, useState } from 'react';
import { giftAssetCache } from '@/lib/gift-asset-cache';

export type AlphaVideoMode = 'native_alpha' | 'stacked_alpha' | 'luma_key';

export interface AlphaVideoLayerProps {
  /** WebM VP9/VP8 with alpha channel (Chrome, Edge, Firefox, Android) */
  webmAlphaUrl?: string;
  /** HEVC with Alpha .mov (iOS/macOS Safari) */
  hevcAlphaUrl?: string;
  /** Standard MP4/WebM (used for stacked_alpha top=RGB / bottom=alpha or luma_key fallback) */
  videoUrl?: string;
  /** Rendering mode: auto-detects native alpha if webmAlphaUrl/hevcAlphaUrl provided */
  mode?: AlphaVideoMode;
  /** Max device pixel ratio from adaptive quality profile */
  maxDpr?: number;
  /** Allow prefetch/LRU cache (disabled in Lite / Data Saver mode) */
  allowCache?: boolean;
  /** Overall opacity envelope (0..1) driven by 3-Act choreography */
  opacity?: number;
  muted?: boolean;
  loop?: boolean;
  className?: string;
  onReady?: () => void;
  onEnded?: () => void;
  onError?: () => void;
}

/**
 * Detects whether the current browser supports native HEVC-with-Alpha (Safari/iOS)
 * vs WebM VP9-with-Alpha (Chromium/Firefox/Android).
 */
export function detectNativeAlphaSupport(): { supportsHevcAlpha: boolean; supportsWebmAlpha: boolean } {
  if (typeof document === 'undefined') {
    return { supportsHevcAlpha: false, supportsWebmAlpha: false };
  }
  const v = document.createElement('video');
  const supportsHevcAlpha =
    Boolean(v.canPlayType('video/mp4; codecs="hvc1"')) ||
    Boolean(v.canPlayType('video/quicktime; codecs="hvc1"'));
  const supportsWebmAlpha =
    Boolean(v.canPlayType('video/webm; codecs="vp9"')) ||
    Boolean(v.canPlayType('video/webm; codecs="vp8"'));
  return { supportsHevcAlpha, supportsWebmAlpha };
}

/**
 * Self-contained Transparent-Background Video Player.
 * - Supports native WebM VP9 Alpha & Safari HEVC Alpha `.mov` via direct GPU compositing.
 * - Supports Dual-Track Stacked Alpha (top half RGB, bottom half alpha matte) via WebGL shader
 *   for pixel-perfect transparency across all mobile & desktop browsers without halo artifacts.
 * - Supports refined soft-edge luma/chroma key fallback.
 * - Guarantees deterministic WebGL cleanup (deleteTexture, deleteBuffer, deleteShader,
 *   deleteProgram, and WEBGL_lose_context) on unmount to prevent mobile context exhaustion.
 */
export function AlphaVideoLayer({
  webmAlphaUrl,
  hevcAlphaUrl,
  videoUrl,
  mode,
  maxDpr = 1.5,
  allowCache = true,
  opacity = 1,
  muted = true,
  loop = false,
  className = '',
  onReady,
  onEnded,
  onError,
}: AlphaVideoLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [resolvedMode, setResolvedMode] = useState<AlphaVideoMode>('native_alpha');

  // Negotiate best compatible format & optional LRU cache
  useEffect(() => {
    const controller = new AbortController();
    const { supportsHevcAlpha, supportsWebmAlpha } = detectNativeAlphaSupport();

    let chosenUrl = '';
    let chosenMode: AlphaVideoMode = mode || 'native_alpha';

    if (mode === 'stacked_alpha' && videoUrl) {
      chosenUrl = videoUrl;
      chosenMode = 'stacked_alpha';
    } else if (mode === 'luma_key' && (videoUrl || webmAlphaUrl)) {
      chosenUrl = videoUrl || webmAlphaUrl || '';
      chosenMode = 'luma_key';
    } else if (hevcAlphaUrl && supportsHevcAlpha && !supportsWebmAlpha) {
      chosenUrl = hevcAlphaUrl;
      chosenMode = 'native_alpha';
    } else if (webmAlphaUrl && supportsWebmAlpha) {
      chosenUrl = webmAlphaUrl;
      chosenMode = 'native_alpha';
    } else if (hevcAlphaUrl && supportsHevcAlpha) {
      chosenUrl = hevcAlphaUrl;
      chosenMode = 'native_alpha';
    } else if (videoUrl) {
      chosenUrl = videoUrl;
      chosenMode = videoUrl.endsWith('.webm') && supportsWebmAlpha ? 'native_alpha' : mode || 'luma_key';
    }

    setResolvedMode(chosenMode);
    if (!chosenUrl) {
      setResolvedUrl('');
      return;
    }

    // Use cached Blob URL if already warm or prefetchable; otherwise stream directly
    const cached = giftAssetCache.get(chosenUrl);
    if (cached && cached.kind === 'video_blob_url' && typeof cached.data === 'string') {
      setResolvedUrl(cached.data);
      return;
    }

    setResolvedUrl(chosenUrl);
    if (allowCache && !chosenUrl.startsWith('blob:')) {
      void giftAssetCache.prefetchTransparentVideo(chosenUrl, true, controller.signal);
    }

    return () => {
      controller.abort();
    };
  }, [webmAlphaUrl, hevcAlphaUrl, videoUrl, mode, allowCache]);

  // WebGL Pipeline for `stacked_alpha` and `luma_key` modes (with 100% deterministic disposal)
  useEffect(() => {
    if (!resolvedUrl || resolvedMode === 'native_alpha') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let rafId = 0;

    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = muted;
    video.loop = loop;
    video.playsInline = true;
    video.autoplay = true;
    video.src = resolvedUrl;

    const handleCanPlay = () => {
      if (disposed) return;
      onReady?.();
      video.play().catch(() => {
        if (!disposed) {
          video.muted = true;
          video.play().catch(() => {});
        }
      });
    };
    const handleEnded = () => {
      if (!disposed) onEnded?.();
    };
    const handleError = () => {
      if (!disposed) onError?.();
    };

    video.addEventListener('canplay', handleCanPlay, { once: true });
    video.addEventListener('ended', handleEnded);
    video.addEventListener('error', handleError);

    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true,
      powerPreference: 'default',
    });

    if (!gl) {
      onError?.();
      return () => {
        disposed = true;
        video.pause();
        video.removeAttribute('src');
        video.load();
      };
    }

    const vsSource = `
      attribute vec2 aPosition;
      varying vec2 vUv;
      void main() {
        vUv = aPosition * 0.5 + 0.5;
        vUv.y = 1.0 - vUv.y;
        gl_Position = vec4(aPosition, 0.0, 1.0);
      }
    `;

    const fsSource =
      resolvedMode === 'stacked_alpha'
        ? `
          precision mediump float;
          varying vec2 vUv;
          uniform sampler2D uTexture;
          void main() {
            vec2 rgbUv = vec2(vUv.x, vUv.y * 0.5);
            vec2 alphaUv = vec2(vUv.x, 0.5 + vUv.y * 0.5);
            vec3 rgb = texture2D(uTexture, rgbUv).rgb;
            float alpha = texture2D(uTexture, alphaUv).r;
            gl_FragColor = vec4(rgb, clamp(alpha, 0.0, 1.0));
          }
        `
        : `
          precision mediump float;
          varying vec2 vUv;
          uniform sampler2D uTexture;
          void main() {
            vec4 tex = texture2D(uTexture, vUv);
            float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
            float maxCh = max(tex.r, max(tex.g, tex.b));
            float keyAlpha = smoothstep(0.06, 0.22, max(luma, maxCh * 0.9));
            vec2 centered = (vUv - vec2(0.5)) * vec2(1.04, 1.08);
            float radial = smoothstep(0.50, 0.26, length(centered));
            gl_FragColor = vec4(min(vec3(1.0), tex.rgb * 1.12), tex.a * keyAlpha * radial);
          }
        `;

    const compile = (type: number, source: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSource);
    const fs = compile(gl.FRAGMENT_SHADER, fsSource);
    const program = vs && fs ? gl.createProgram() : null;
    if (!vs || !fs || !program) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      onError?.();
      return () => {
        disposed = true;
        video.pause();
        video.removeAttribute('src');
        video.load();
      };
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.useProgram(program);

    const quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const renderFrame = () => {
      if (disposed) return;
      const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
      const targetW = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const targetH = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        gl.viewport(0, 0, targetW, targetH);
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (video.readyState >= 2 && video.videoWidth > 0) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('error', handleError);
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore media teardown errors
      }
      try {
        if (texture) gl.deleteTexture(texture);
        if (quadBuffer) gl.deleteBuffer(quadBuffer);
        gl.deleteProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        const loseCtx = gl.getExtension('WEBGL_lose_context');
        loseCtx?.loseContext();
      } catch {
        // Ignore WebGL disposal errors
      }
    };
  }, [resolvedUrl, resolvedMode, maxDpr, muted, loop, onReady, onEnded, onError]);

  if (!resolvedUrl) return null;

  if (resolvedMode === 'native_alpha') {
    return (
      <video
        ref={nativeVideoRef}
        src={resolvedUrl}
        autoPlay
        playsInline
        muted={muted}
        loop={loop}
        crossOrigin="anonymous"
        onCanPlay={() => onReady?.()}
        onEnded={() => onEnded?.()}
        onError={() => onError?.()}
        style={{ opacity }}
        className={`pointer-events-none object-contain transition-opacity duration-300 ${className}`}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      style={{ opacity }}
      className={`pointer-events-none transition-opacity duration-300 ${className}`}
    />
  );
}
