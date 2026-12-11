import { copyToClipboard } from './clipboard';

export interface ShareAppResult {
  method: 'native-with-logo' | 'native-url' | 'clipboard' | 'cancelled';
  ok: boolean;
}

/**
 * Builds the public user share URL ending in `/xx` (strips stale query params like `?v=18`)
 * and appends a single fresh `?v=<linkPreviewUpdatedAt>` cache-buster when set.
 */
export function buildPublicShareUrl(
  configuredShareUrl?: string,
  previewUpdatedAt?: number
): string {
  const win = typeof window !== 'undefined' ? window : null;
  const originUrl = win ? win.location.origin : 'https://suzika-call-pic.web.app';
  const isCustomHostedDomain =
    Boolean(win) &&
    !win!.location.hostname.includes('.run.app') &&
    win!.location.hostname !== 'localhost' &&
    win!.location.hostname !== '127.0.0.1';

  let rawPublicUrl = '';
  const cfg = (configuredShareUrl || '').trim();
  if (cfg && !cfg.includes('vercel.app') && !(isCustomHostedDomain && cfg.includes('ais-pre-'))) {
    rawPublicUrl = cfg.includes('ais-dev-') ? cfg.replace('ais-dev-', 'ais-pre-') : cfg;
  } else {
    rawPublicUrl = originUrl.includes('ais-dev-') ? originUrl.replace('ais-dev-', 'ais-pre-') : originUrl;
  }

  try {
    const u = new URL(rawPublicUrl);
    u.searchParams.delete('v');
    if (!u.pathname || u.pathname === '/') {
      u.pathname = '/xx';
    } else {
      u.pathname = u.pathname.replace(/\/+$/, '') || '/xx';
    }
    const ver = previewUpdatedAt ? Number(previewUpdatedAt) : 0;
    if (ver > 0) {
      u.searchParams.set('v', String(ver));
    }
    return u.toString();
  } catch {
    const cleaned = rawPublicUrl.split('?')[0].replace(/\/+$/, '');
    const withPath = cleaned.endsWith('/xx') ? cleaned : `${cleaned}/xx`;
    const ver = previewUpdatedAt ? Number(previewUpdatedAt) : 0;
    return ver > 0 ? `${withPath}?v=${ver}` : withPath;
  }
}

/**
 * Builds the dedicated IMO-optimized share URL (`/imo`) that serves a clean
 * 1200x630 landscape preview card and avoids imo's stale root-URL cache.
 */
export function buildImoShareUrl(configuredShareUrl?: string): string {
  const win = typeof window !== 'undefined' ? window : null;
  const originUrl = win ? win.location.origin : 'https://suzikacallpic-live.web.app';
  const isCustomHostedDomain =
    Boolean(win) &&
    !win!.location.hostname.includes('.run.app') &&
    win!.location.hostname !== 'localhost' &&
    win!.location.hostname !== '127.0.0.1';

  let baseOrigin = '';
  const cfg = (configuredShareUrl || '').trim();
  if (cfg && !cfg.includes('vercel.app') && !(isCustomHostedDomain && cfg.includes('ais-pre-'))) {
    try {
      const normalizedCfg = cfg.includes('ais-dev-') ? cfg.replace('ais-dev-', 'ais-pre-') : cfg;
      baseOrigin = new URL(normalizedCfg).origin;
    } catch {}
  }
  if (!baseOrigin) {
    baseOrigin = originUrl.includes('ais-dev-') ? originUrl.replace('ais-dev-', 'ais-pre-') : originUrl;
  }
  return `${baseOrigin.replace(/\/+$/, '')}/imo`;
}

/**
 * Builds a unique per-picture share URL (`/s/<linkId>`) so each saved preview image
 * gets its own dedicated OpenGraph image & link.
 */
export function buildPreviewVariantUrl(
  linkId: string,
  configuredShareUrl?: string
): string {
  const safeId = encodeURIComponent(String(linkId || '').trim());
  const win = typeof window !== 'undefined' ? window : null;
  const originUrl = win ? win.location.origin : 'https://suzika-call-pic.web.app';
  const isCustomHostedDomain =
    Boolean(win) &&
    !win!.location.hostname.includes('.run.app') &&
    win!.location.hostname !== 'localhost' &&
    win!.location.hostname !== '127.0.0.1';

  let baseOrigin = '';
  const cfg = (configuredShareUrl || '').trim();
  if (cfg && !cfg.includes('vercel.app') && !(isCustomHostedDomain && cfg.includes('ais-pre-'))) {
    try {
      const normalizedCfg = cfg.includes('ais-dev-') ? cfg.replace('ais-dev-', 'ais-pre-') : cfg;
      baseOrigin = new URL(normalizedCfg).origin;
    } catch {}
  }
  if (!baseOrigin) {
    baseOrigin = originUrl.includes('ais-dev-') ? originUrl.replace('ais-dev-', 'ais-pre-') : originUrl;
  }
  return `${baseOrigin.replace(/\/+$/, '')}/s/${safeId}`;
}

let cachedLogoFile: File | null = null;
let cachedPreviewKey = '';
let preloadPromise: Promise<File | null> | null = null;

/**
 * Generates a crisp JPEG SUZIKA Call Pic branded logo card directly in-memory
 * if the static /link-preview-v5.jpg fetch isn't cached yet, guaranteeing zero async delay
 * so mobile browsers never drop the user-gesture token before navigator.share().
 */
function buildInstantCanvasLogoFile(): Promise<File | null> {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 630;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);

      // Dark neon background
      const bg = ctx.createLinearGradient(0, 0, 1200, 630);
      bg.addColorStop(0, '#0c0f1d');
      bg.addColorStop(0.5, '#080a12');
      bg.addColorStop(1, '#120b24');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1200, 630);

      // Outer border glow
      const borderGrad = ctx.createLinearGradient(0, 0, 1200, 0);
      borderGrad.addColorStop(0, '#ff35bb');
      borderGrad.addColorStop(0.5, '#8b4dff');
      borderGrad.addColorStop(1, '#00d2ff');
      ctx.strokeStyle = borderGrad;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(24, 24, 1152, 582, 36);
      ctx.stroke();

      // Z Badge box
      ctx.fillStyle = '#0d101b';
      ctx.beginPath();
      ctx.roundRect(120, 185, 260, 260, 56);
      ctx.fill();
      ctx.lineWidth = 14;
      ctx.strokeStyle = borderGrad;
      ctx.stroke();

      // Z Path
      ctx.strokeStyle = borderGrad;
      ctx.lineWidth = 34;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(190, 255);
      ctx.lineTo(310, 255);
      ctx.lineTo(195, 375);
      ctx.lineTo(310, 375);
      ctx.stroke();

      // Title
      ctx.fillStyle = '#ff35bb';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('OFFICIAL APP • LINK PREVIEW', 435, 225);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 72px sans-serif';
      ctx.fillText('SUZIKA Call Pic', 435, 315);

      ctx.fillStyle = '#b4bdd6';
      ctx.font = '500 30px sans-serif';
      ctx.fillText('HD Photo Gallery • Full-Screen Video Reels', 435, 372);

      ctx.fillStyle = '#00d2ff';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText('Home  ·  Gallery  ·  Videos  ·  Private  ·  Profile', 435, 424);

      canvas.toBlob((blob) => {
        if (!blob) return resolve(null);
        resolve(new File([blob], 'suzika-call-pic-preview.jpg', { type: 'image/jpeg' }));
      }, 'image/jpeg', 0.9);
    } catch {
      resolve(null);
    }
  });
}

function dataUrlToFile(dataUrl: string, filename = 'suzika-call-pic-preview.jpg'): File | null {
  try {
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(parts[1]);
    let n = bstr.length;
    const u8 = new Uint8Array(n);
    while (n--) u8[n] = bstr.charCodeAt(n);
    return new File([u8], filename, { type: mime });
  } catch {
    return null;
  }
}

/**
 * Preloads the Admin-configured preview image (or /link-preview-v5.jpg) into memory
 * so tapping Share has 0 network wait and preserves navigator.share({ files }) gesture.
 */
export function preloadShareLogoFile(customPreviewUrl?: string): Promise<File | null> {
  const targetSrc = (customPreviewUrl || '').trim() || '/link-preview-v5.jpg';
  if (cachedLogoFile && cachedPreviewKey === targetSrc) {
    return Promise.resolve(cachedLogoFile);
  }
  if (preloadPromise && cachedPreviewKey === targetSrc) {
    return preloadPromise;
  }

  cachedPreviewKey = targetSrc;
  cachedLogoFile = null;

  preloadPromise = (async () => {
    if (targetSrc.startsWith('data:image/')) {
      const f = dataUrlToFile(targetSrc);
      if (f) {
        cachedLogoFile = f;
        return f;
      }
    }

    const candidates = targetSrc === '/link-preview-v5.jpg'
      ? ['/link-preview-v5.jpg']
      : [targetSrc, '/link-preview-v5.jpg'];

    for (const url of candidates) {
      try {
        const res = await fetch(url, { credentials: url.startsWith('/') ? 'include' : 'omit' });
        if (res.ok) {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('text/html')) {
            const blob = await res.blob();
            cachedLogoFile = new File([blob], 'suzika-call-pic-preview.jpg', {
              type: blob.type || 'image/jpeg',
            });
            return cachedLogoFile;
          }
        }
      } catch {
        // try next candidate
      }
    }

    const fallbackFile = await buildInstantCanvasLogoFile();
    if (fallbackFile) cachedLogoFile = fallbackFile;
    return cachedLogoFile;
  })();

  return preloadPromise;
}

if (typeof window !== 'undefined') {
  preloadShareLogoFile().catch(() => {});
}

/**
 * Downloads the current share preview image directly to phone storage
 * so users can attach it directly in IMO/Messenger if their browser restricts Web Share files.
 */
export async function downloadShareLogoCard(customPreviewUrl?: string): Promise<boolean> {
  try {
    const targetSrc = (customPreviewUrl || '').trim() || '/link-preview-v5.jpg';
    const file =
      cachedLogoFile && cachedPreviewKey === targetSrc
        ? cachedLogoFile
        : await preloadShareLogoFile(targetSrc);
    if (!file) return false;
    const blobUrl = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = 'SUZIKA-Call-Pic-Preview.jpg';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Shares the SUZIKA link preview image + link via Android Web Share API.
 * Crucially omits `url` when passing `files` because Android Chrome/IMO drops or rejects
 * attached images when `url` is passed alongside `files`.
 */
export async function shareAppWithLogo(
  appUrl: string,
  customPreviewUrl?: string,
  customTitle?: string
): Promise<ShareAppResult> {
  const shareTitle = customTitle?.trim() || 'SUZIKA Call Pic';
  const shareTextWithLink = `${shareTitle} — HD ছবি ও ফুল-স্ক্রিন ভিডিও রিলস দেখতে নিচের লিংকে ক্লিক করুন:\n${appUrl}`;
  const targetSrc = (customPreviewUrl || '').trim() || '/link-preview-v5.jpg';

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    // 1. Try attaching preloaded preview File synchronously within the user-gesture window
    try {
      const logoFile =
        cachedLogoFile && cachedPreviewKey === targetSrc
          ? cachedLogoFile
          : await preloadShareLogoFile(targetSrc);
      if (logoFile && typeof navigator.canShare === 'function') {
        const mediaPayload: ShareData = {
          title: shareTitle,
          text: shareTextWithLink,
          files: [logoFile],
        };
        if (navigator.canShare(mediaPayload)) {
          await navigator.share(mediaPayload);
          return { method: 'native-with-logo', ok: true };
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { method: 'cancelled', ok: false };
      }
      // Continue to URL-only fallback
    }

    // 2. Standard Web Share fallback (title + text + url)
    try {
      await navigator.share({
        title: shareTitle,
        text: 'SUZIKA Call Pic — HD Photo Gallery & Video Reels',
        url: appUrl,
      });
      return { method: 'native-url', ok: true };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { method: 'cancelled', ok: false };
      }
    }
  }

  // 3. Clipboard fallback
  const copied = await copyToClipboard(appUrl);
  return { method: 'clipboard', ok: copied };
}
