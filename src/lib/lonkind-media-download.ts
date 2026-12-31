'use client';

import { LONKIND_PUBLIC_ORIGIN, resolveLonkindRemoteUrl } from '@/lib/capacitor-api-bridge';

export interface DownloadLonkindMediaParams {
  url: string;
  mediaType: 'image' | 'video';
  authorHandle?: string;
  postId?: string;
  onStatus?: (message: string) => void;
}

interface LonkindMediaSaverPlugin {
  saveBase64Media: (opts: {
    base64Data: string;
    filename: string;
    mimeType: string;
    mediaType: 'image' | 'video';
  }) => Promise<{ saved: boolean; filename: string }>;
  downloadFromUrl: (opts: {
    url: string;
    filename: string;
    mimeType: string;
    mediaType?: 'image' | 'video';
  }) => Promise<{ queued?: boolean; savedToGallery?: boolean; downloadId?: number; filename: string }>;
}

function getLonkindMediaSaverPlugin(): LonkindMediaSaverPlugin | null {
  if (typeof window === 'undefined') return null;
  const plugin = (window as any)?.Capacitor?.Plugins?.LonkindMediaSaver;
  if (plugin && typeof plugin.saveBase64Media === 'function') {
    return plugin as LonkindMediaSaverPlugin;
  }
  return null;
}

function buildSafeHandleSlug(handle?: string): string {
  const cleaned = String(handle || 'creator')
    .replace(/^@/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || 'creator';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode media.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not encode media.'));
    reader.readAsDataURL(blob);
  });
}

function triggerBrowserUrlDownload(href: string, filename: string, isBlob = false): void {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  if (isBlob) {
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  triggerBrowserUrlDownload(blobUrl, filename, true);
}

function drawLonkindWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const minDim = Math.max(240, Math.min(width, height));
  const fontSize = Math.max(15, Math.min(38, Math.round(minDim * 0.036)));
  const padX = Math.round(fontSize * 0.72);
  const padY = Math.round(fontSize * 0.42);
  const margin = Math.max(12, Math.round(minDim * 0.03));
  const text = 'Lonkind';

  ctx.save();
  ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const textWidth = ctx.measureText(text).width;
  const dotRadius = Math.max(3.5, fontSize * 0.22);
  const gap = Math.round(fontSize * 0.36);

  const boxW = Math.round(padX * 2 + dotRadius * 2 + gap + textWidth);
  const boxH = Math.round(fontSize + padY * 2);
  const x = Math.max(8, width - boxW - margin);
  const y = Math.max(8, height - boxH - margin);
  const radius = Math.round(boxH / 2);

  // Pill background with subtle shadow (explicit arc fallback for older Android WebViews)
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(10, 14, 24, 0.74)';
  ctx.beginPath();
  if (typeof (ctx as any).roundRect === 'function') {
    (ctx as any).roundRect(x, y, boxW, boxH, radius);
  } else {
    const r = Math.min(radius, boxW / 2, boxH / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + boxW, y, x + boxW, y + boxH, r);
    ctx.arcTo(x + boxW, y + boxH, x, y + boxH, r);
    ctx.arcTo(x, y + boxH, x, y, r);
    ctx.arcTo(x, y, x + boxW, y, r);
    ctx.closePath();
  }
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.lineWidth = Math.max(1, fontSize * 0.07);
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.65)';
  ctx.stroke();

  // Brand dot accent
  const cx = x + padX + dotRadius;
  const cy = y + boxH / 2;
  const grad = ctx.createLinearGradient(cx - dotRadius, cy - dotRadius, cx + dotRadius, cy + dotRadius);
  grad.addColorStop(0, '#6366f1');
  grad.addColorStop(1, '#06b6d4');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, dotRadius, 0, Math.PI * 2);
  ctx.fill();

  // White Lonkind label
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx + dotRadius + gap, cy + 0.5);
  ctx.restore();
}

async function watermarkImageBlob(sourceBlob: Blob): Promise<Blob> {
  const objectUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image.'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width || 1080;
    const height = img.naturalHeight || img.height || 1080;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return sourceBlob;

    ctx.drawImage(img, 0, 0, width, height);
    drawLonkindWatermark(ctx, width, height);

    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
    );
    return outBlob || sourceBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function fetchMediaBlob(proxyUrl: string, originalUrl: string): Promise<Blob> {
  try {
    const res = await fetch(proxyUrl);
    if (res.ok) return await res.blob();
  } catch {}
  const direct = await fetch(originalUrl);
  if (!direct.ok) {
    throw new Error('Could not download this media file right now.');
  }
  return await direct.blob();
}

/**
 * Downloads a Lonkind photo or video reliably across Web browsers AND Android APK WebView:
 * - Photos get the crisp "Lonkind" pill watermarked directly onto the JPEG and save cleanly
 *   into Android Gallery (`Pictures/Lonkind`) or browser Downloads.
 * - Videos stream directly via `/api/media/download` (or Android native `DownloadManager` inside APK)
 *   so downloads start immediately without stalling.
 */
function resolveAbsoluteMediaUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith('https://') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }
  if (/^http:/i.test(trimmed)) {
    return trimmed.replace(/^http:/i, 'https:');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return new URL(trimmed, window.location.origin).toString();
  }
  return `https://lonkind.com${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

export async function downloadLonkindMediaWithWatermark({
  url,
  mediaType,
  authorHandle,
  postId,
  onStatus,
}: DownloadLonkindMediaParams): Promise<{ watermarked: boolean; filename: string }> {
  const resolvedUrl = resolveAbsoluteMediaUrl(url);
  const handleSlug = buildSafeHandleSlug(authorHandle);
  const shortId = String(postId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
  const defaultExt = mediaType === 'video' ? 'mp4' : 'jpg';
  const baseName = `Lonkind-${handleSlug}-${shortId}`;
  const filename = `${baseName}.${defaultExt}`;
  const proxyPath = `/api/media/download?url=${encodeURIComponent(resolvedUrl)}&name=${encodeURIComponent(filename)}`;
  const proxyUrl = resolveLonkindRemoteUrl(proxyPath);
  const nativeSaver = getLonkindMediaSaverPlugin();

  onStatus?.(
    mediaType === 'video'
      ? 'Saving Lonkind video to your Gallery...'
      : 'Adding Lonkind watermark & saving photo...'
  );

  if (mediaType === 'image') {
    if (resolvedUrl.startsWith('data:image/')) {
      const dataRes = await fetch(resolvedUrl);
      const dataBlob = await dataRes.blob();
      const labeledBlob = await watermarkImageBlob(dataBlob).catch(() => dataBlob);
      if (nativeSaver) {
        const base64Data = await blobToBase64(labeledBlob);
        await nativeSaver.saveBase64Media({
          base64Data,
          filename,
          mimeType: 'image/jpeg',
          mediaType: 'image',
        });
        return { watermarked: true, filename };
      }
      triggerBlobDownload(labeledBlob, filename);
      return { watermarked: true, filename };
    }

    try {
      const rawBlob = await fetchMediaBlob(proxyUrl, resolvedUrl);
      const labeledBlob = await watermarkImageBlob(rawBlob).catch(() => rawBlob);

      if (nativeSaver) {
        if (labeledBlob.size <= 4 * 1024 * 1024) {
          const base64Data = await blobToBase64(labeledBlob);
          await nativeSaver.saveBase64Media({
            base64Data,
            filename,
            mimeType: 'image/jpeg',
            mediaType: 'image',
          });
          return { watermarked: true, filename };
        }
        // Oversized photos fall through to native streaming URL saver
        await nativeSaver.downloadFromUrl({
          url: resolvedUrl.startsWith('https://') ? resolvedUrl : `${LONKIND_PUBLIC_ORIGIN}${proxyPath}`,
          filename,
          mimeType: 'image/jpeg',
          mediaType: 'image',
        });
        return { watermarked: false, filename };
      }

      triggerBlobDownload(labeledBlob, filename);
      return { watermarked: true, filename };
    } catch {
      if (nativeSaver && resolvedUrl.startsWith('https://')) {
        await nativeSaver.downloadFromUrl({
          url: resolvedUrl,
          filename,
          mimeType: 'image/jpeg',
          mediaType: 'image',
        });
        return { watermarked: false, filename };
      }
      triggerBrowserUrlDownload(proxyUrl, filename, false);
      return { watermarked: false, filename };
    }
  }

  // Video download directly into Android Gallery (`Movies/Lonkind`) or Web/Mobile browser save
  if (nativeSaver) {
    const directOrProxyUrl = resolvedUrl.startsWith('https://')
      ? resolvedUrl
      : proxyUrl.startsWith('https://')
      ? proxyUrl
      : typeof window !== 'undefined' && window.location.origin.startsWith('https://')
      ? `${window.location.origin}${proxyPath}`
      : resolvedUrl;
    await nativeSaver.downloadFromUrl({
      url: directOrProxyUrl,
      filename,
      mimeType: 'video/mp4',
      mediaType: 'video',
    });
    return { watermarked: false, filename };
  }

  // On mobile/desktop browsers: stream through attachment endpoint so OS saves video straight to Downloads/Gallery
  try {
    const blob = await fetchMediaBlob(proxyUrl, resolvedUrl);
    const typedBlob = blob.type?.startsWith('video/') ? blob : new Blob([blob], { type: 'video/mp4' });
    triggerBlobDownload(typedBlob, filename);
  } catch {
    triggerBrowserUrlDownload(proxyUrl, filename, false);
  }
  return { watermarked: false, filename };
}
