import { AppBannerConfig, PrivateVideoItem } from '../types';

export const FREE_PREVIEW_PRESETS = [0, 1, 2, 3, 4, 5, 10, 40, 60] as const;

export function parseDurationToSeconds(durationStr?: string | number | null, fallback = 60): number {
  if (typeof durationStr === 'number' && Number.isFinite(durationStr) && durationStr > 0) {
    return Math.max(1, Math.floor(durationStr));
  }
  const raw = String(durationStr || '').trim();
  if (!raw) return fallback;
  if (raw.includes(':')) {
    const parts = raw
      .split(':')
      .map((p) => Number(p.replace(/[^\d.]/g, '')))
      .filter((n) => Number.isFinite(n));
    if (parts.length === 2) {
      const total = Math.floor(parts[0] * 60 + parts[1]);
      return total > 0 ? total : fallback;
    }
    if (parts.length === 3) {
      const total = Math.floor(parts[0] * 3600 + parts[1] * 60 + parts[2]);
      return total > 0 ? total : fallback;
    }
  }
  const num = Number(raw.replace(/[^\d.]/g, ''));
  if (Number.isFinite(num) && num > 0) {
    return Math.max(1, Math.floor(num));
  }
  return fallback;
}

export function buildSecondOptions(maxSeconds: number): number[] {
  const limit = Math.max(1, Math.min(1800, Math.floor(maxSeconds || 60)));
  const arr: number[] = [];
  for (let i = 0; i <= limit; i++) {
    arr.push(i);
  }
  return arr;
}

const LEGACY_USED_PREVIEW_KEY = 'suzika_private_2s_used_v1';
const USED_PREVIEW_MAP_KEY = 'suzika_private_preview_used_v2';

export function getGlobalFreePreviewSeconds(bannerConfig?: AppBannerConfig): number {
  if (bannerConfig?.privateFreePreviewEnabled === false) return 0;
  if (
    typeof bannerConfig?.privateFreePreviewSeconds === 'number' &&
    Number.isFinite(bannerConfig.privateFreePreviewSeconds)
  ) {
    return Math.max(0, Math.floor(bannerConfig.privateFreePreviewSeconds));
  }
  return 2;
}

export function getEffectiveFreePreviewSeconds(
  video: Pick<PrivateVideoItem, 'freePreviewSeconds'> | null | undefined,
  bannerConfig?: AppBannerConfig
): number {
  if (
    video &&
    typeof video.freePreviewSeconds === 'number' &&
    Number.isFinite(video.freePreviewSeconds) &&
    video.freePreviewSeconds >= 0
  ) {
    return Math.floor(video.freePreviewSeconds);
  }
  return getGlobalFreePreviewSeconds(bannerConfig);
}

export function loadUsedPreviewMap(): Record<string, number> {
  const result: Record<string, number> = {};
  try {
    const legacyRaw = localStorage.getItem(LEGACY_USED_PREVIEW_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string' && id) {
            result[id] = 2;
          }
        }
      }
    }
  } catch {}

  try {
    const raw = localStorage.getItem(USED_PREVIEW_MAP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [id, secs] of Object.entries(parsed)) {
          if (typeof secs === 'number' && Number.isFinite(secs)) {
            result[id] = Math.max(result[id] || 0, secs);
          }
        }
      }
    }
  } catch {}

  return result;
}

export function isPreviewAlreadyUsed(videoId: string, effectiveSeconds: number): boolean {
  if (effectiveSeconds <= 0) return true;
  const usedMap = loadUsedPreviewMap();
  const usedSeconds = usedMap[videoId];
  return typeof usedSeconds === 'number' && usedSeconds >= effectiveSeconds;
}

export function markPreviewUsedSeconds(videoId: string, effectiveSeconds: number): void {
  try {
    const map = loadUsedPreviewMap();
    const prev = typeof map[videoId] === 'number' ? map[videoId] : 0;
    map[videoId] = Math.max(prev, Math.max(1, Math.floor(effectiveSeconds)));
    localStorage.setItem(USED_PREVIEW_MAP_KEY, JSON.stringify(map));

    const legacyRaw = localStorage.getItem(LEGACY_USED_PREVIEW_KEY);
    const legacyArr = legacyRaw ? JSON.parse(legacyRaw) : [];
    if (Array.isArray(legacyArr) && !legacyArr.includes(videoId)) {
      localStorage.setItem(LEGACY_USED_PREVIEW_KEY, JSON.stringify([...legacyArr, videoId]));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('suzika-preview-used-updated'));
    }
  } catch {}
}
