import { fetchOriginalPhotoBlobFromFirestoreChunks, isBackendStreamAvailable } from './cloudMediaStore';

export const DEFAULT_PHOTO_WATERMARK_TEXT = '01632067905 ইমু নাম্বার';

/**
 * Utility to reliably trigger downloads for images and videos
 * Handles Base64 data URLs, Blob URLs, and cross-origin media files
 */
export async function triggerMediaDownload(url: string, filename: string): Promise<boolean> {
  if (!url) {
    console.error('Download failed: URL is empty');
    return false;
  }

  try {
    // 1. If it's a data URL or blob URL, directly download via <a> tag
    if (url.startsWith('data:') || url.startsWith('blob:')) {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try {
          document.body.removeChild(a);
        } catch {}
      }, 200);
      return true;
    }

    // 2. For external HTTP/HTTPS files, attempt fetching as blob so browser triggers a save file prompt
    try {
      const res = await fetch(url, { mode: 'cors' });
      if (res.ok) {
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          try {
            document.body.removeChild(a);
            URL.revokeObjectURL(blobUrl);
          } catch {}
        }, 5000);
        return true;
      }
    } catch {
      // CORS or network failure fallback
    }

    // 3. Fallback anchor click with target blank
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        document.body.removeChild(a);
      } catch {}
    }, 200);
    return true;
  } catch (err) {
    console.error('Media download trigger failed:', err);
    return false;
  }
}

function loadImageElement(src: string, useCors = false): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useCors) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draws the transparent SUZIKA PNG logo (neon Z emblem + SUZIKA wordmark)
 * directly on top of the photo with NO opaque background box or dark strip.
 */
function drawTransparentPngLogoOnPhoto(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
) {
  const minDim = Math.min(w, h);
  const marginX = Math.max(12, Math.round(w * 0.034));
  const marginTop = Math.max(12, Math.round(h * 0.034));

  // Scale neon Z emblem and wordmark proportionally and clamp to <= 42% width so it never clips on narrow images
  let zSize = Math.max(22, Math.round(minDim * 0.078));
  let textSize = Math.max(14, Math.round(zSize * 0.62));
  let gap = Math.max(6, Math.round(zSize * 0.24));
  const brandText = 'SUZIKA';
  const maxAllowedWidth = Math.max(80, Math.round(w * 0.42));

  ctx.save();
  ctx.font = `900 ${textSize}px 'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif`;
  let textWidth = ctx.measureText(brandText).width;
  let totalLogoWidth = zSize + gap + textWidth;

  if (totalLogoWidth > maxAllowedWidth) {
    const shrink = maxAllowedWidth / totalLogoWidth;
    zSize = Math.max(16, Math.round(zSize * shrink));
    textSize = Math.max(11, Math.round(textSize * shrink));
    gap = Math.max(4, Math.round(gap * shrink));
    ctx.font = `900 ${textSize}px 'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif`;
    textWidth = ctx.measureText(brandText).width;
    totalLogoWidth = zSize + gap + textWidth;
  }

  // Position cleanly at top-right on top of the photo
  const startX = Math.max(marginX, w - marginX - totalLogoWidth);
  const startY = marginTop;

  // Neon gradient for the Z emblem (no background fill behind it)
  const neonGrad = ctx.createLinearGradient(startX, startY + zSize, startX + zSize, startY);
  neonGrad.addColorStop(0, '#ff35bb');
  neonGrad.addColorStop(0.5, '#8b4dff');
  neonGrad.addColorStop(1, '#00d2ff');

  // Subtle shadow so the transparent PNG logo stands out over any photo background
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = Math.max(6, Math.round(zSize * 0.28));
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(2, Math.round(zSize * 0.08));

  // Draw crisp transparent neon Z stroke (zero square/card background)
  const pad = zSize * 0.12;
  ctx.strokeStyle = neonGrad;
  ctx.lineWidth = Math.max(3, Math.round(zSize * 0.19));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(startX + pad, startY + pad);
  ctx.lineTo(startX + zSize - pad, startY + pad);
  ctx.lineTo(startX + pad, startY + zSize - pad);
  ctx.lineTo(startX + zSize - pad, startY + zSize - pad);
  ctx.stroke();

  // Draw crisp transparent "SUZIKA" wordmark next to Z (with subtle dark outline for bright backgrounds)
  const textX = startX + zSize + gap;
  const textCenterY = startY + zSize / 2 + textSize * 0.04;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(2, Math.round(textSize * 0.14));
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.strokeText(brandText, textX, textCenterY);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(brandText, textX, textCenterY);

  ctx.restore();
}

function drawWatermarkPillOnPhoto(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  label: string
) {
  if (!label) return;
  const marginX = Math.max(12, Math.round(w * 0.036));
  const marginBottom = Math.max(12, Math.round(h * 0.038));
  const maxBadgeW = w - marginX * 2;
  let fontSize = Math.max(14, Math.round(Math.min(w, h) * 0.036));

  ctx.font = `700 ${fontSize}px 'Noto Sans Bengali', 'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif`;
  let padX = Math.round(fontSize * 0.72);
  let iconSize = Math.round(fontSize * 0.48);
  let iconGap = Math.round(fontSize * 0.45);
  let textWidth = ctx.measureText(label).width;

  while (textWidth + padX * 2 + iconSize + iconGap > maxBadgeW && fontSize > 10) {
    fontSize -= 1;
    ctx.font = `700 ${fontSize}px 'Noto Sans Bengali', 'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif`;
    padX = Math.round(fontSize * 0.72);
    iconSize = Math.round(fontSize * 0.48);
    iconGap = Math.round(fontSize * 0.45);
    textWidth = ctx.measureText(label).width;
  }

  const padY = Math.round(fontSize * 0.44);
  const badgeW = Math.min(maxBadgeW, Math.ceil(textWidth + padX * 2 + iconSize + iconGap));
  const badgeH = Math.ceil(fontSize + padY * 2);
  const boxX = marginX;
  const boxY = h - badgeH - marginBottom;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = Math.max(6, Math.round(fontSize * 0.5));
  ctx.shadowOffsetY = Math.max(2, Math.round(fontSize * 0.14));
  drawRoundedRectPath(ctx, boxX, boxY, badgeW, badgeH, Math.round(badgeH / 2));
  ctx.fillStyle = 'rgba(8, 10, 18, 0.84)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRectPath(ctx, boxX, boxY, badgeW, badgeH, Math.round(badgeH / 2));
  ctx.lineWidth = Math.max(1.5, fontSize * 0.08);
  ctx.strokeStyle = 'rgba(255, 53, 187, 0.9)';
  ctx.stroke();

  const dotX = boxX + padX + iconSize / 2;
  const dotY = boxY + badgeH / 2;
  ctx.beginPath();
  ctx.arc(dotX, dotY, iconSize / 2, 0, Math.PI * 2);
  ctx.fillStyle = '#00d2ff';
  ctx.fill();

  ctx.font = `700 ${fontSize}px 'Noto Sans Bengali', 'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, boxX + padX + iconSize + iconGap, boxY + badgeH / 2 + fontSize * 0.04);
  ctx.restore();
}

function resolveOutputFormat(
  sourceMime: string,
  sourceUrl: string,
  baseFilename: string
): { outputMime: 'image/png' | 'image/jpeg'; finalFilename: string } {
  const mime = (sourceMime || '').toLowerCase();
  const cleanUrl = (sourceUrl || '').toLowerCase().split('?')[0];
  const isPng =
    mime === 'image/png' ||
    mime === 'image/gif' ||
    cleanUrl.startsWith('data:image/png') ||
    cleanUrl.endsWith('.png');

  const stem = baseFilename.replace(/\.(png|jpe?g|webp|gif|bmp)$/i, '') || 'SUZIKA_Photo';
  if (isPng) {
    return { outputMime: 'image/png', finalFilename: `${stem}.png` };
  }
  return { outputMime: 'image/jpeg', finalFilename: `${stem}.jpg` };
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg',
  quality = 0.95
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, mimeType === 'image/jpeg' ? quality : undefined);
    } catch {
      resolve(null);
    }
  });
}

async function resolveImageBlobForDownload(url: string): Promise<Blob | null> {
  if (!url) return null;

  if (url.startsWith('data:') || url.startsWith('blob:')) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) return blob;
      }
    } catch {}
    return null;
  }

  if (url.startsWith('/')) {
    try {
      const res = await fetch(url);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && !ct.includes('text/html') && !ct.includes('application/json')) {
        const blob = await res.blob();
        if (blob.size > 0) return blob;
      }
    } catch {}
    return null;
  }

  // External HTTP/HTTPS URL: try direct CORS fetch first
  try {
    const res = await fetch(url, { mode: 'cors' });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && (ct.startsWith('image/') || !ct.includes('text/html'))) {
      const blob = await res.blob();
      if (blob.size > 0) return blob;
    }
  } catch {}

  // Fallback through same-origin proxy when Express backend is running
  if (await isBackendStreamAvailable().catch(() => false)) {
    try {
      const res = await fetch(`/api/proxy-image?url=${encodeURIComponent(url)}`);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.startsWith('image/')) {
        const blob = await res.blob();
        if (blob.size > 0) return blob;
      }
    } catch {}
  }

  return null;
}

/**
 * Stamps the transparent SUZIKA logo + IMO number watermark directly on the FULL ORIGINAL SIZE photo
 * with EXIF orientation respected, lossless/near-lossless quality, and matching file extension so nothing corrupts.
 */
export async function triggerPhotoDownloadWithWatermark(
  url: string,
  filename: string,
  watermarkText: string = DEFAULT_PHOTO_WATERMARK_TEXT,
  options?: { photoId?: string; hasOriginalFile?: boolean }
): Promise<boolean> {
  if (!url && !(options?.photoId && options?.hasOriginalFile)) return false;
  const label = (watermarkText || DEFAULT_PHOTO_WATERMARK_TEXT).trim();

  let tempBlobUrl: string | null = null;
  let bitmap: ImageBitmap | null = null;
  try {
    // 1. Prefer 100% untouched original file stored in Cloud Firestore chunks if available
    let sourceBlob: Blob | null = null;
    if (options?.photoId && options?.hasOriginalFile) {
      sourceBlob = await fetchOriginalPhotoBlobFromFirestoreChunks(options.photoId).catch(() => null);
    }

    if (!sourceBlob && url) {
      sourceBlob = await resolveImageBlobForDownload(url);
    }

    let drawable: CanvasImageSource | null = null;
    let w = 0;
    let h = 0;

    // 2. Decode with EXIF orientation preserved and exact natural pixel dimensions
    if (sourceBlob && typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
        w = bitmap.width;
        h = bitmap.height;
        drawable = bitmap;
      } catch {
        bitmap = null;
      }
    }

    if (!drawable) {
      let img: HTMLImageElement;
      if (sourceBlob) {
        tempBlobUrl = URL.createObjectURL(sourceBlob);
        img = await loadImageElement(tempBlobUrl, false);
      } else {
        img = await loadImageElement(url, !url.startsWith('data:') && !url.startsWith('blob:') && !url.startsWith('/'));
      }
      w = img.naturalWidth || img.width;
      h = img.naturalHeight || img.height;
      drawable = img;
    }

    const { outputMime, finalFilename } = resolveOutputFormat(sourceBlob?.type || '', url, filename);

    if (!w || !h || !drawable) {
      return url ? triggerMediaDownload(url, finalFilename) : false;
    }

    const renderWatermarkedBlob = async (targetW: number, targetH: number): Promise<Blob | null> => {
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (outputMime === 'image/jpeg') {
        ctx.fillStyle = '#080a12';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.drawImage(drawable!, 0, 0, targetW, targetH);
      drawTransparentPngLogoOnPhoto(ctx, targetW, targetH);
      drawWatermarkPillOnPhoto(ctx, targetW, targetH, label);

      return canvasToBlobAsync(canvas, outputMime, 0.95);
    };

    // 3. Export at exact 1:1 original pixel resolution (w x h)
    let outBlob = await renderWatermarkedBlob(w, h);

    // Memory guard ONLY for extreme >16MP mobile canvases where canvas.toBlob returns null
    if (!outBlob && Math.max(w, h) > 3840) {
      const ratio = 3840 / Math.max(w, h);
      outBlob = await renderWatermarkedBlob(Math.round(w * ratio), Math.round(h * ratio));
    }

    if (!outBlob) {
      return url ? triggerMediaDownload(url, finalFilename) : false;
    }

    const outUrl = URL.createObjectURL(outBlob);
    const ok = await triggerMediaDownload(outUrl, finalFilename);
    setTimeout(() => {
      try {
        URL.revokeObjectURL(outUrl);
      } catch {}
    }, 6000);
    return ok;
  } catch (err) {
    console.warn('Watermarked photo export fell back to direct download:', err);
    if (!url) return false;
    const { finalFilename } = resolveOutputFormat('', url, filename);
    return triggerMediaDownload(url, finalFilename);
  } finally {
    if (bitmap) {
      try {
        bitmap.close?.();
      } catch {}
    }
    if (tempBlobUrl) {
      setTimeout(() => {
        try {
          URL.revokeObjectURL(tempBlobUrl!);
        } catch {}
      }, 2000);
    }
  }
}
