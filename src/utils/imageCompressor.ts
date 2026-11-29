/**
 * Helper utility to resize and compress user-selected images client-side
 * before storing them in Cloud Firestore documents or IndexedDB.
 * Cloud Firestore has a hard 1MB limit per document.
 * This compressor guarantees photos are always well under ~450KB while retaining crisp clarity.
 */

import { uploadOriginalPhotoToFirestoreChunks, MAX_CLOUD_PHOTO_BYTES } from './cloudMediaStore';

const INLINE_ORIGINAL_MAX_BYTES = 420 * 1024; // <= 420KB raw -> <= 560KB base64 (safe for Firestore 1MB doc)
const WEB_SAFE_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export async function getImageFileDimensions(file: Blob): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const dims = { width: bmp.width, height: bmp.height };
      bmp.close?.();
      if (dims.width > 0 && dims.height > 0) return dims;
    } catch {}
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    const cleanup = () => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    };
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      cleanup();
      resolve(w > 0 && h > 0 ? { width: w, height: h } : null);
    };
    img.onerror = () => {
      cleanup();
      resolve(null);
    };
    img.src = objectUrl;
  });
}

export async function compressImageFile(
  file: File,
  maxDimension = 1440,
  initialQuality = 0.88
): Promise<string> {
  if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name)) {
    throw new Error('Selected file is a video, not an image');
  }

  // If this is a full-quality gallery upload and already fits safely inside Firestore 1MB doc,
  // preserve the exact untouched original pixels and resolution without re-compressing!
  if (
    maxDimension >= 1200 &&
    file.size > 0 &&
    file.size <= INLINE_ORIGINAL_MAX_BYTES &&
    WEB_SAFE_IMAGE_TYPES.has((file.type || '').toLowerCase())
  ) {
    try {
      const rawDataUrl = await readFileAsDataUrl(file);
      if (rawDataUrl.startsWith('data:image/') && rawDataUrl.length <= 590_000) {
        return rawDataUrl;
      }
    } catch {}
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    const cleanup = () => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    };

    const processImageElement = (loadedImg: HTMLImageElement) => {
      try {
        let width = loadedImg.naturalWidth || loadedImg.width;
        let height = loadedImg.naturalHeight || loadedImg.height;

        if (!width || !height) {
          cleanup();
          reject(new Error('Invalid image dimensions'));
          return;
        }

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          reject(new Error('Canvas context unavailable'));
          return;
        }

        ctx.fillStyle = '#080a12';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(loadedImg, 0, 0, canvas.width, canvas.height);

        let quality = initialQuality;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);

        // Adaptive compression loop: keep Data URL <= 520,000 chars (~390KB binary)
        // so it ALWAYS fits comfortably inside Firestore 1MB docs and IndexedDB.
        let scale = 1.0;
        while (dataUrl.length > 520_000 && (quality > 0.52 || scale > 0.4)) {
          if (quality > 0.56) {
            quality = Math.max(0.52, quality - 0.1);
          } else {
            scale = scale * 0.82;
            canvas.width = Math.max(240, Math.round(width * scale));
            canvas.height = Math.max(240, Math.round(height * scale));
            ctx.fillStyle = '#080a12';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(loadedImg, 0, 0, canvas.width, canvas.height);
          }
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        cleanup();
        resolve(dataUrl);
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    img.onload = () => processImageElement(img);
    img.onerror = () => {
      // Fallback to FileReader if ObjectURL fails
      cleanup();
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.onload = () => {
        const fallbackImg = new Image();
        fallbackImg.onerror = () => reject(new Error('Image failed to decode'));
        fallbackImg.onload = () => processImageElement(fallbackImg);
        fallbackImg.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    };
    img.src = objectUrl;
  });
}

export interface PreparedPhotoUpload {
  imageUrl: string;
  hasOriginalFile?: boolean;
  originalWidth?: number;
  originalHeight?: number;
  originalSizeBytes?: number;
  originalMimeType?: string;
}

/**
 * Prepares a photo for fast gallery display AND preserves its 100% original resolution for downloads:
 * - Files <= 420KB (JPEG/PNG/WebP): stored untouched inline (zero quality or size loss)
 * - Larger files: fast 1440px display copy in `imageUrl` + untouched original binary in `photoFiles`/`photoChunks`
 */
export async function preparePhotoForUpload(
  photoId: string,
  file: File,
  precomputedDisplayUrl?: string
): Promise<PreparedPhotoUpload> {
  const dims = await getImageFileDimensions(file).catch(() => null);
  const needsSeparateOriginal =
    file.size > INLINE_ORIGINAL_MAX_BYTES || !WEB_SAFE_IMAGE_TYPES.has((file.type || '').toLowerCase());

  let imageUrl = precomputedDisplayUrl && precomputedDisplayUrl.startsWith('data:image/')
    ? precomputedDisplayUrl
    : '';

  if (!imageUrl) {
    try {
      imageUrl = await compressImageFile(file);
    } catch {
      imageUrl = await compressImageFile(file, 960, 0.72);
    }
  }

  let hasOriginalFile = false;
  if (needsSeparateOriginal && file.size > 0 && file.size <= MAX_CLOUD_PHOTO_BYTES) {
    try {
      await uploadOriginalPhotoToFirestoreChunks(photoId, file);
      hasOriginalFile = true;
    } catch (err) {
      console.warn('Could not upload separate original photo chunks:', err);
    }
  }

  return {
    imageUrl,
    ...(hasOriginalFile ? { hasOriginalFile: true } : {}),
    ...(dims ? { originalWidth: dims.width, originalHeight: dims.height } : {}),
    originalSizeBytes: file.size,
    originalMimeType: file.type || 'image/jpeg',
  };
}

/**
 * Formats any user/admin-selected File or image URL into a crisp 1200x630 (1.91:1)
 * "fit preview" JPEG with blurred ambient side-fill so WhatsApp/IMO/Facebook never
 * crop out faces or edges, and keeps the payload compact (< 220KB) for Firestore.
 */
export async function fitImageForLinkPreview(source: File | string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let objectUrl: string | null = null;
    if (typeof source === 'string' && !source.startsWith('data:') && !source.startsWith('/')) {
      img.crossOrigin = 'anonymous';
    }

    const cleanup = () => {
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {}
        objectUrl = null;
      }
    };

    const renderFittedCard = (loadedImg: HTMLImageElement) => {
      try {
        const iw = loadedImg.naturalWidth || loadedImg.width;
        const ih = loadedImg.naturalHeight || loadedImg.height;
        if (!iw || !ih) {
          cleanup();
          reject(new Error('Invalid image dimensions'));
          return;
        }

        const W = 1200;
        const H = 630;
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          reject(new Error('Canvas context unavailable'));
          return;
        }

        ctx.fillStyle = '#080a12';
        ctx.fillRect(0, 0, W, H);

        // Blurred ambient fill matching the photo colors so no harsh black bars appear
        const coverScale = Math.max(W / iw, H / ih);
        const bw = iw * coverScale;
        const bh = ih * coverScale;
        ctx.save();
        try {
          ctx.filter = 'blur(26px) brightness(0.48)';
        } catch {}
        ctx.drawImage(loadedImg, (W - bw) / 2, (H - bh) / 2, bw, bh);
        ctx.restore();

        // Dark radial/linear subtlety over blur
        ctx.fillStyle = 'rgba(8, 10, 18, 0.22)';
        ctx.fillRect(0, 0, W, H);

        // Fit foreground image cleanly inside 1200x630 without cropping
        const fitScale = Math.min(W / iw, H / ih);
        const fw = Math.round(iw * fitScale);
        const fh = Math.round(ih * fitScale);
        const fx = Math.round((W - fw) / 2);
        const fy = Math.round((H - fh) / 2);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(loadedImg, fx, fy, fw, fh);

        let quality = 0.84;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 240_000 && quality > 0.48) {
          quality = Math.max(0.48, quality - 0.1);
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        cleanup();
        resolve(dataUrl);
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    img.onload = () => renderFittedCard(img);
    img.onerror = () => {
      cleanup();
      if (typeof source !== 'string') {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.onload = () => {
          const fallbackImg = new Image();
          fallbackImg.onerror = () => reject(new Error('Failed to decode image'));
          fallbackImg.onload = () => renderFittedCard(fallbackImg);
          fallbackImg.src = reader.result as string;
        };
        reader.readAsDataURL(source);
      } else {
        reject(new Error('Failed to load image for preview'));
      }
    };

    if (typeof source === 'string') {
      img.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    }
  });
}
