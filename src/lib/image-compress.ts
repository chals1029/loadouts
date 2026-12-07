'use client';

import { isScreenshotMimeType, MAX_SAVED_IMAGE_BYTES, MAX_SCAN_IMAGE_BYTES } from './types';

export interface CompressedUploadImages {
  fullDataUrl: string;
  thumbDataUrl: string;
  visionBase64: string;
  visionMimeType: 'image/jpeg';
  originalBytes: number;
  compressedBytes: number;
  thumbBytes: number;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

function dataUrlByteSize(dataUrl: string): number {
  const base64 = dataUrl.split(',')[1] ?? '';
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return (base64.length * 3) / 4 - padding;
}

function encodeUpload(canvas: HTMLCanvasElement, quality: number, { webpOnly = false } = {}): string {
  const encodings: Array<[string, number]> = [
    ['image/webp', quality],
    ['image/webp', 0.55],
  ];
  if (webpOnly) {
    encodings.push(['image/webp', 0.4], ['image/webp', 0.25]);
  } else {
    encodings.push(['image/jpeg', 0.6], ['image/jpeg', 0.4]);
  }
  for (const [mimeType, level] of encodings) {
    const dataUrl = canvas.toDataURL(mimeType, level);
    if (webpOnly && !dataUrl.startsWith('data:image/webp;base64,')) continue;
    const size = dataUrlByteSize(dataUrl);
    if (size > 0 && size <= MAX_SAVED_IMAGE_BYTES) return dataUrl;
  }
  throw new Error('Could not compress the screenshot to 600 KB.');
}

/**
 * Compresses a CODM Gunsmith screenshot in-browser to:
 * 1) Full compressed WebP (for lightbox inspection, ~60-140KB)
 * 2) Full-frame WebP thumbnail up to 960px wide
 * 3) Crisp JPEG payload for Google Gemini Vision extraction
 */
export async function compressGunsmithImage(file: File): Promise<CompressedUploadImages> {
  if (!isScreenshotMimeType(file.type)) {
    throw new Error('Please choose a PNG, JPG, or WebP screenshot.');
  }
  if (file.size === 0 || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a screenshot between 1 byte and 12 MB.');
  }

  const img = await loadImage(file);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  if (!srcW || !srcH || srcW > 8192 || srcH > 8192 || srcW * srcH > 32_000_000) {
    throw new Error('Screenshot dimensions are too large or invalid.');
  }

  // 1. Full compressed WebP (max 1280px wide)
  const fullScale = Math.min(1, 1280 / Math.max(srcW, srcH));
  const fullW = Math.max(1, Math.round(srcW * fullScale));
  const fullH = Math.max(1, Math.round(srcH * fullScale));
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = fullW;
  fullCanvas.height = fullH;
  const fullCtx = fullCanvas.getContext('2d');
  if (!fullCtx) throw new Error('Canvas unavailable.');
  fullCtx.drawImage(img, 0, 0, fullW, fullH);
  const fullDataUrl = encodeUpload(fullCanvas, 0.78);

  // 2. Full-frame thumbnail with the original aspect ratio
  const thumbScale = Math.min(1, 960 / srcW);
  const thumbW = Math.max(1, Math.round(srcW * thumbScale));
  const thumbH = Math.max(1, Math.round(srcH * thumbScale));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = thumbW;
  thumbCanvas.height = thumbH;
  const thumbCtx = thumbCanvas.getContext('2d');
  if (!thumbCtx) throw new Error('Canvas unavailable.');

  thumbCtx.imageSmoothingQuality = 'high';
  thumbCtx.drawImage(img, 0, 0, thumbW, thumbH);
  const thumbDataUrl = encodeUpload(thumbCanvas, 0.76, { webpOnly: true });

  // 3. Vision JPEG (max 1152px wide for razor-sharp OCR of stats & attachment names)
  const visScale = Math.min(1, 1152 / Math.max(srcW, srcH));
  const visW = Math.max(1, Math.round(srcW * visScale));
  const visH = Math.max(1, Math.round(srcH * visScale));
  const visCanvas = document.createElement('canvas');
  visCanvas.width = visW;
  visCanvas.height = visH;
  const visCtx = visCanvas.getContext('2d');
  if (!visCtx) throw new Error('Canvas unavailable.');
  visCtx.drawImage(img, 0, 0, visW, visH);
  const visDataUrl = visCanvas.toDataURL('image/jpeg', 0.84);
  if (!visDataUrl.startsWith('data:image/jpeg;base64,') || dataUrlByteSize(visDataUrl) > MAX_SCAN_IMAGE_BYTES) {
    throw new Error('Could not prepare the screenshot for scanning.');
  }
  const visionBase64 = visDataUrl.split(',')[1] ?? '';

  return {
    fullDataUrl,
    thumbDataUrl,
    visionBase64,
    visionMimeType: 'image/jpeg',
    originalBytes: file.size,
    compressedBytes: dataUrlByteSize(fullDataUrl),
    thumbBytes: dataUrlByteSize(thumbDataUrl),
  };
}
