import { PhotoItem, VideoItem, AppBannerConfig, CategoryType, UserProfile } from '../types';

export type MediaBlurMode = 'none' | 'blur' | 'coin';

/**
 * Storage and management of unlocked media items.
 * Tracks content unlocked via Google AdMob Rewarded Ads.
 * Complies with AdMob Reward policies:
 * - Unlocks ONLY after onUserEarnedReward is confirmed.
 * - Never unlocks private phone gallery videos (which are always free and private).
 * - Persists unlocked state based on configured unlock duration (Session, 24h, or Permanent).
 */

const UNLOCKED_ITEMS_STORAGE_KEY = 'suzika_unlocked_media_v1';

export interface UnlockedRecord {
  id: string;
  type: 'photo' | 'video';
  unlockedAt: number; // timestamp ms
  expiresAt: number | null; // null for permanent, or ms timestamp
}

// Memory cache for instantaneous sync checks
let memoryUnlockedMap = new Map<string, UnlockedRecord>();

function initStore(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(UNLOCKED_ITEMS_STORAGE_KEY);
    if (raw) {
      const records: UnlockedRecord[] = JSON.parse(raw);
      const now = Date.now();
      const valid = records.filter((r) => r.expiresAt === null || r.expiresAt > now);
      memoryUnlockedMap.clear();
      valid.forEach((r) => memoryUnlockedMap.set(r.id, r));
    }
  } catch (err) {
    console.warn('Failed to load unlocked media store:', err);
  }
}

// Initialize on module load
initStore();

function persistStore(): void {
  if (typeof window === 'undefined') return;
  try {
    const list = Array.from(memoryUnlockedMap.values());
    localStorage.setItem(UNLOCKED_ITEMS_STORAGE_KEY, JSON.stringify(list));
  } catch (err) {
    console.warn('Failed to persist unlocked media store:', err);
  }
}

/**
 * Record a reward-earned unlock for a photo or video
 */
export function recordMediaUnlocked(
  id: string,
  type: 'photo' | 'video',
  durationHours: number = 24
): void {
  const now = Date.now();
  const expiresAt = durationHours === 0 || durationHours > 720
    ? null // Permanent
    : now + durationHours * 60 * 60 * 1000;

  memoryUnlockedMap.set(id, {
    id,
    type,
    unlockedAt: now,
    expiresAt,
  });

  persistStore();
}

/**
 * Check if a specific ID is currently unlocked via rewarded ad
 */
export function isIdUnlocked(id: string): boolean {
  const record = memoryUnlockedMap.get(id);
  if (!record) return false;
  if (record.expiresAt !== null && record.expiresAt <= Date.now()) {
    memoryUnlockedMap.delete(id);
    persistStore();
    return false;
  }
  return true;
}

/**
 * Resolve configured coin price for a coin-locked photo or video
 */
export function getMediaCoinPrice(
  item?: { coinPrice?: number } | null,
  config?: AppBannerConfig
): number {
  const raw = Number(item?.coinPrice);
  if (Number.isFinite(raw) && raw >= 1) return Math.floor(raw);
  const fallback = Number(config?.defaultPrivateVideoCoins);
  if (Number.isFinite(fallback) && fallback >= 1) return Math.floor(fallback);
  return 50;
}

/**
 * Check if a photo or video was unlocked with Coins by the current user
 */
export function isMediaUnlockedWithCoins(
  id: string,
  userProfile?: UserProfile
): boolean {
  if (!id) return false;
  if (Array.isArray(userProfile?.unlockedPrivateVideoIds) && userProfile.unlockedPrivateVideoIds.includes(id)) {
    return true;
  }
  return false;
}

/**
 * Check if item specifically requires Coins to unlock (Coin Lock Blur)
 */
export function isCoinLockedPhoto(
  photo?: PhotoItem | null,
  userProfile?: UserProfile
): boolean {
  if (!photo) return false;
  return photo.blurMode === 'coin' && !isMediaUnlockedWithCoins(photo.id, userProfile);
}

export function isCoinLockedVideo(
  video?: VideoItem | null,
  userProfile?: UserProfile
): boolean {
  if (!video) return false;
  if (video.videoUrl?.startsWith('blob:') || video.isPrivatePhoneVideo === true) {
    return false;
  }
  return video.blurMode === 'coin' && !isMediaUnlockedWithCoins(video.id, userProfile);
}

/**
 * Check if a Photo should be locked inside the Lightbox (requires Coin or Rewarded Ad)
 * Note: blurMode === 'blur' (শুধু ব্লার) blurs the card thumbnail only and opens clearly without lock!
 */
export function isPhotoLocked(
  photo: PhotoItem,
  config?: AppBannerConfig,
  userProfile?: UserProfile
): boolean {
  if (!photo) return false;

  if (photo.blurMode === 'coin') {
    return !isMediaUnlockedWithCoins(photo.id, userProfile);
  }
  if (photo.blurMode === 'blur' || photo.blurMode === 'none') {
    return false;
  }

  // Legacy Ad-unlock flow
  if (isIdUnlocked(photo.id)) {
    return false;
  }
  if (photo.isLocked === true) {
    return true;
  }
  if (photo.isLocked === false) {
    return false;
  }

  const lockedCategories: CategoryType[] = config?.lockedCategories || ['Sexy', 'Call', 'Hot'];
  if (config?.requireAdForPremiumPhotos !== false && lockedCategories.includes(photo.category)) {
    return true;
  }

  return false;
}

/**
 * Check if a Photo card thumbnail should be visually blurred on feed/grid
 */
export function isPhotoCardBlurred(
  photo: PhotoItem,
  config?: AppBannerConfig,
  userProfile?: UserProfile
): boolean {
  if (!photo) return false;
  if (photo.blurMode === 'blur') return true;
  if (photo.blurMode === 'coin') return !isMediaUnlockedWithCoins(photo.id, userProfile);
  if (photo.blurMode === 'none') return false;
  return isPhotoLocked(photo, config, userProfile);
}

/**
 * Check if a Video should be locked inside the Player (requires Coin or Rewarded Ad)
 * PRIVATE PHONE VIDEOS: NEVER LOCKED OR BLURRED.
 * Note: blurMode === 'blur' (শুধু ব্লার) blurs the card thumbnail only and opens clearly without lock!
 */
export function isVideoLocked(
  video: VideoItem,
  config?: AppBannerConfig,
  userProfile?: UserProfile
): boolean {
  if (!video) return false;

  if (video.videoUrl?.startsWith('blob:') || video.isPrivatePhoneVideo === true) {
    return false;
  }

  if (video.blurMode === 'coin') {
    return !isMediaUnlockedWithCoins(video.id, userProfile);
  }
  if (video.blurMode === 'blur' || video.blurMode === 'none') {
    return false;
  }

  if (isIdUnlocked(video.id)) {
    return false;
  }
  if (video.isLocked === false) {
    return false;
  }
  if (video.isLocked === true) {
    return true;
  }

  if (config?.lockOnlineVideosByDefault !== false) {
    return true;
  }

  return false;
}

/**
 * Check if a Video card thumbnail should be visually blurred on feed/grid
 */
export function isVideoCardBlurred(
  video: VideoItem,
  config?: AppBannerConfig,
  userProfile?: UserProfile
): boolean {
  if (!video) return false;
  if (video.videoUrl?.startsWith('blob:') || video.isPrivatePhoneVideo === true) {
    return false;
  }
  if (video.blurMode === 'blur') return true;
  if (video.blurMode === 'coin') return !isMediaUnlockedWithCoins(video.id, userProfile);
  if (video.blurMode === 'none') return false;
  return isVideoLocked(video, config, userProfile);
}

/**
 * Admin Panel configured blur mode for a Photo (ignoring user/device unlocks)
 */
export function getAdminPhotoBlurMode(
  photo: PhotoItem,
  config?: AppBannerConfig
): MediaBlurMode {
  if (!photo) return 'none';
  if (photo.blurMode === 'coin') return 'coin';
  if (photo.blurMode === 'blur') return 'blur';
  if (photo.blurMode === 'none') return 'none';
  if (photo.isLocked === true) return 'blur';
  if (photo.isLocked === false) return 'none';

  const lockedCategories: CategoryType[] = config?.lockedCategories || ['Sexy', 'Call', 'Hot'];
  if (config?.requireAdForPremiumPhotos !== false && lockedCategories.includes(photo.category)) {
    return 'blur';
  }
  return 'none';
}

/**
 * Admin Panel configured blur mode for a Video (ignoring user/device unlocks)
 */
export function getAdminVideoBlurMode(
  video: VideoItem,
  config?: AppBannerConfig
): MediaBlurMode {
  if (!video) return 'none';
  if (video.videoUrl?.startsWith('blob:') || video.isPrivatePhoneVideo === true) {
    return 'none';
  }
  if (video.blurMode === 'coin') return 'coin';
  if (video.blurMode === 'blur') return 'blur';
  if (video.blurMode === 'none') return 'none';
  if (video.isLocked === true) return 'blur';
  if (video.isLocked === false) return 'none';

  if (config?.lockOnlineVideosByDefault !== false) {
    return 'blur';
  }
  return 'none';
}

export function isAdminPhotoEffectivelyBlurred(
  photo: PhotoItem,
  config?: AppBannerConfig
): boolean {
  return getAdminPhotoBlurMode(photo, config) !== 'none';
}

export function isAdminVideoEffectivelyBlurred(
  video: VideoItem,
  config?: AppBannerConfig
): boolean {
  return getAdminVideoBlurMode(video, config) !== 'none';
}

/**
 * Revoke local unlock for a single item (e.g. when Admin turns Blur ON so they see it immediately too)
 */
export function revokeMediaUnlock(id: string): void {
  if (!id) return;
  if (memoryUnlockedMap.delete(id)) {
    persistStore();
  }
}

/**
 * Reset unlocked items (e.g. from Admin or Profile)
 */
export function clearUnlockedMedia(): void {
  memoryUnlockedMap.clear();
  persistStore();
}


