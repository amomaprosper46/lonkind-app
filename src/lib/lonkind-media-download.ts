'use client';

export interface DownloadLonkindMediaParams {
  url: string;
  mediaType: 'image' | 'video';
  authorHandle?: string;
  postId?: string;
  onStatus?: (message: string) => void;
}

const SHORT_VIDEO_WATERMARK_MAX_SEC = 30;

function buildSafeHandleSlug(handle?: string): string {
  const cleaned = String(handle || 'creator')
    .replace(/^@/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || 'creator';
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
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

  // Pill background with subtle shadow
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(10, 14, 24, 0.72)';
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, radius);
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

async function watermarkShortVideoBlob(
  sourceBlob: Blob
): Promise<{ blob: Blob; ext: 'webm' | 'mp4'; watermarked: boolean }> {
  if (
    typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined'
  ) {
    return { blob: sourceBlob, ext: 'mp4', watermarked: false };
  }

  const objectUrl = URL.createObjectURL(sourceBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Video metadata timeout')), 7000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Video decode error'));
      };
    });

    if (
      !Number.isFinite(video.duration) ||
      video.duration <= 0 ||
      video.duration > SHORT_VIDEO_WATERMARK_MAX_SEC
    ) {
      return { blob: sourceBlob, ext: 'mp4', watermarked: false };
    }

    const srcW = video.videoWidth || 720;
    const srcH = video.videoHeight || 1280;
    const scale = Math.min(1, 1080 / Math.max(srcW, srcH));
    const width = Math.max(320, Math.round(srcW * scale));
    const height = Math.max(320, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      return { blob: sourceBlob, ext: 'mp4', watermarked: false };
    }

    const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    if (!mimeType) {
      return { blob: sourceBlob, ext: 'mp4', watermarked: false };
    }

    const canvasStream = canvas.captureStream(24);
    const recorder = new MediaRecorder(canvasStream, {
      mimeType,
      videoBitsPerSecond: 2_200_000,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const recordedPromise = new Promise<Blob>((resolve, reject) => {
      const guardTimer = setTimeout(() => {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {}
        reject(new Error('Watermark render timed out'));
      }, (SHORT_VIDEO_WATERMARK_MAX_SEC + 8) * 1000);

      recorder.onstop = () => {
        clearTimeout(guardTimer);
        resolve(new Blob(chunks, { type: mimeType }));
      };
      recorder.onerror = () => {
        clearTimeout(guardTimer);
        reject(new Error('MediaRecorder failed'));
      };
    });

    recorder.start(250);
    await video.play();

    const renderFrame = () => {
      if (video.paused || video.ended) return;
      ctx.drawImage(video, 0, 0, width, height);
      drawLonkindWatermark(ctx, width, height);
      requestAnimationFrame(renderFrame);
    };
    renderFrame();

    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
    });
    ctx.drawImage(video, 0, 0, width, height);
    drawLonkindWatermark(ctx, width, height);
    if (recorder.state !== 'inactive') recorder.stop();

    const outBlob = await recordedPromise;
    if (outBlob.size < 2048) {
      return { blob: sourceBlob, ext: 'mp4', watermarked: false };
    }
    return { blob: outBlob, ext: 'webm', watermarked: true };
  } catch {
    return { blob: sourceBlob, ext: 'mp4', watermarked: false };
  } finally {
    try {
      video.pause();
    } catch {}
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Downloads a Lonkind photo or video cleanly via `/api/media/download`, applying a
 * visible "Lonkind" watermark onto Photos and short (<30s) Videos, and streaming longer
 * videos fast with a clear `Lonkind-...` filename.
 */
export async function downloadLonkindMediaWithWatermark({
  url,
  mediaType,
  authorHandle,
  postId,
  onStatus,
}: DownloadLonkindMediaParams): Promise<{ watermarked: boolean; filename: string }> {
  const handleSlug = buildSafeHandleSlug(authorHandle);
  const shortId = String(postId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
  const defaultExt = mediaType === 'video' ? 'mp4' : 'jpg';
  const baseName = `Lonkind-${handleSlug}-${shortId}`;
  const proxyUrl = `/api/media/download?url=${encodeURIComponent(url)}&name=${encodeURIComponent(
    `${baseName}.${defaultExt}`
  )}`;

  onStatus?.(
    mediaType === 'video'
      ? 'Preparing Lonkind video download...'
      : 'Adding Lonkind label & saving photo...'
  );

  const res = await fetch(proxyUrl);
  if (!res.ok) {
    throw new Error('Could not download this media file right now.');
  }

  const rawBlob = await res.blob();

  if (mediaType === 'image') {
    const labeledBlob = await watermarkImageBlob(rawBlob).catch(() => rawBlob);
    const filename = `${baseName}.jpg`;
    triggerBlobDownload(labeledBlob, filename);
    return { watermarked: true, filename };
  }

  const processed = await watermarkShortVideoBlob(rawBlob);
  const filename = `${baseName}.${processed.ext}`;
  triggerBlobDownload(processed.blob, filename);
  return { watermarked: processed.watermarked, filename };
}
