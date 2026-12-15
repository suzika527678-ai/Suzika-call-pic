/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, Suspense } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import {
  TabType,
  CategoryType,
  PhotoItem,
  VideoItem,
  CommunityComment,
  UserProfile,
  AdminMessage,
  AppBannerConfig,
  UserAccount,
  GuestVisitor,
  PrivateGalleryName,
  PrivateVideoItem,
  CoinPackage,
  CoinRechargeRequest,
  PaymentNumberRequest,
  SmartChatMessage,
  SmartChatParticipantStatus,
  FeaturedAppLinkConfig,
} from './types';
import { INITIAL_PHOTOS, INITIAL_VIDEOS, INITIAL_COMMENTS, INITIAL_PROFILE, INITIAL_MESSAGES, DEFAULT_BANNER_CONFIG, REAL_ADMOB_CONFIG, COIN_PACKAGES } from './data/initialData';
import { db, firebaseConfig, collection, doc, featuredAppLinkDoc, handleFirestoreError, OperationType, onSnapshot, setDoc, updateDoc, deleteDoc, query, where, orderBy, limit } from './firebase';
import { Header } from './components/Header';
import { Navigation } from './components/Navigation';
import { HomeView } from './views/HomeView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SmartChatWidget } from './components/SmartChatWidget';
import { formatExactDateTime } from './utils/formatters';
import { computeHumanReplyDelayMs } from './utils/chatTiming';
import {
  GUEST_FREE_SMS_LIMIT,
  ACCOUNT_FREE_SMS_LIMIT,
  COIN_COST_PER_SMS,
  DeviceChatQuotaDoc,
  StoredDeviceBoundAccount,
  ChatQuotaStatus,
  UserLoginResult,
  getOrCreateDeviceId,
  saveStoredDeviceBoundAccount,
  getStoredGuestSmsUsed,
  saveStoredGuestSmsUsed,
  getStoredAccountFreeSmsUsed,
  saveStoredAccountFreeSmsUsed,
  resolveDeviceBoundAccount,
} from './utils/deviceAccountGuard';

import { GalleryView } from './views/GalleryView';
import { VideoView } from './views/VideoView';
import { PrivateGalleryView } from './views/PrivateGalleryView';
import { CommentsView } from './views/CommentsView';
import { ProfileView } from './views/ProfileView';
const AdminDashboardView = lazyWithRetry(() => import('./views/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView })));

const PhotoLightbox = lazyWithRetry(() => import('./components/PhotoLightbox').then((m) => ({ default: m.PhotoLightbox })));
const VideoPlayerModal = lazyWithRetry(() => import('./components/VideoPlayerModal').then((m) => ({ default: m.VideoPlayerModal })));
const UploadModal = lazyWithRetry(() => import('./components/UploadModal').then((m) => ({ default: m.UploadModal })));
const NotificationDrawer = lazyWithRetry(() => import('./components/NotificationDrawer').then((m) => ({ default: m.NotificationDrawer })));
const LoginModal = lazyWithRetry(() => import('./components/LoginModal').then((m) => ({ default: m.LoginModal })));
const RewardedAdModal = lazyWithRetry(() => import('./components/RewardedAdModal').then((m) => ({ default: m.RewardedAdModal })));
const MobileInstallModal = lazyWithRetry(() => import('./components/MobileInstallModal').then((m) => ({ default: m.MobileInstallModal })));
const TimedFullscreenAdModal = lazyWithRetry(() => import('./components/TimedFullscreenAdModal').then((m) => ({ default: m.TimedFullscreenAdModal })));
const AdsterraInterstitialModal = lazyWithRetry(() => import('./components/AdsterraInterstitialModal').then((m) => ({ default: m.AdsterraInterstitialModal })));
const DownloadFullscreenAdModal = lazyWithRetry(() => import('./components/DownloadFullscreenAdModal').then((m) => ({ default: m.DownloadFullscreenAdModal })));
const PrivateVideoModal = lazyWithRetry(() => import('./components/PrivateVideoModal').then((m) => ({ default: m.PrivateVideoModal })));
const CoinRechargeModal = lazyWithRetry(() => import('./components/CoinRechargeModal').then((m) => ({ default: m.CoinRechargeModal })));
const AdminPinModal = lazyWithRetry(() => import('./components/AdminPinModal').then((m) => ({ default: m.AdminPinModal })));
import { usePWAInstall } from './hooks/usePWAInstall';
import { shouldShowAndroidApkPopup, dismissAndroidApkPopup } from './utils/deviceDetection';
import { soundFX } from './utils/audio';
import { LogOut, Crown } from 'lucide-react';
import { BannerAd320x50 } from './components/BannerAd320x50';
import { deleteLocalVideoBlob, saveLocalVideoBlob } from './utils/videoStorage';
import { formatLikes } from './utils/formatters';
import {
  savePersistentPhoto,
  saveMultiplePersistentPhotos,
  getAllPersistentPhotos,
  deletePersistentPhoto,
  savePersistentVideo,
  saveMultiplePersistentVideos,
  getAllPersistentVideos,
  deletePersistentVideo,
  getAllPersistentPrivateVideos,
  saveMultiplePersistentPrivateVideos,
  deletePersistentPrivateVideo,
  isAuthenticUserPhoto,
  isAuthenticUserVideo,
  purgeAllLegacyMediaCaches,
} from './utils/persistentMediaStore';
import { cleanFirestoreDoc } from './utils/cleanFirestoreDoc';
import {
  sortMediaNewestFirst,
  deleteVideoChunksFromFirestore,
  deleteOriginalPhotoChunksFromFirestore,
  isBackendStreamAvailable,
  fetchTopMediaFastFromFirestore,
  fetchAllMediaPaginatedFromFirestore,
  saveDocToFirestoreReliable,
  fetchBannerConfigFromFirestore,
  fetchFeaturedAppLinkFromFirestore,
} from './utils/cloudMediaStore';
import {
  DEFAULT_FEATURED_APP_LINK,
  isSafeImageSource,
  normalizeFeaturedAppLinkConfig,
  normalizeSafeHttpUrl,
} from './utils/safeUrl';
import { preloadShareLogoFile } from './utils/share';
import { isVideoLocked, isCoinLockedVideo, getMediaCoinPrice } from './utils/unlockStore';
import { isLikelyVastUrl, parseAdsterraTag } from './utils/adsterraTagParser';
import {
  syncAdMobConfig,
  trackMediaViewAndMaybeShowInterstitial,
  triggerTimedNativeInterstitial,
  showImmediateNativeInterstitial,
  showAppOpenAdIfEnabled,
  isNativeAndroidAdMobAvailable,
} from './utils/admobBridge';

// Cache ONLY photos that actually have a real imageUrl (never store hollow blank-image entries)
function safeCachePhotosLight(key: string, items: PhotoItem[]): void {
  const withImg = items.filter((p) => p && typeof p.imageUrl === 'string' && p.imageUrl.trim() !== '');
  const counts = [16, 10, 6, 3, 1];
  for (const count of counts) {
    try {
      const slim = withImg
        .slice(0, count)
        .filter((p) => !p.imageUrl.startsWith('data:') || p.imageUrl.length <= 360_000);
      localStorage.setItem(key, JSON.stringify(slim));
      return;
    } catch {}
  }
}

// Smart localStorage cache for videos & privateVideos: preserves up to 120 items' metadata + top thumbnails
function safeCacheMediaLight<T extends Record<string, any>>(key: string, items: T[], maxItems = 120): void {
  const attempts = [10, 5, 2, 0];
  for (const keepMediaCount of attempts) {
    try {
      const slim = items.slice(0, maxItems).map((item, idx) => {
        const copy: Record<string, any> = { ...item };
        const maxInlineImg = idx < keepMediaCount ? 220_000 : 24_000;
        if (typeof copy.imageUrl === 'string' && copy.imageUrl.startsWith('data:') && copy.imageUrl.length > maxInlineImg) {
          copy.imageUrl = '';
        }
        if (typeof copy.videoUrl === 'string' && copy.videoUrl.startsWith('data:') && copy.videoUrl.length > 24_000) {
          copy.videoUrl = '';
        }
        if (typeof copy.thumbnailUrl === 'string' && copy.thumbnailUrl.startsWith('data:') && copy.thumbnailUrl.length > maxInlineImg) {
          copy.thumbnailUrl = '';
        }
        return copy;
      });
      localStorage.setItem(key, JSON.stringify(slim));
      return;
    } catch {}
  }
}

function normalizePhoneDigits(raw: string): string {
  const bengaliDigits = '০১২৩৪৫৬৭৮৯';
  const ascii = String(raw || '').replace(/[০-৯]/g, (ch) => String(bengaliDigits.indexOf(ch)));
  return ascii.replace(/[^0-9]/g, '');
}

function detectVisitorDevice(): { device: string; platform: string } {
  if (typeof navigator === 'undefined') return { device: 'Unknown', platform: 'Web' };
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return { device: 'Android Mobile', platform: 'Android' };
  if (/iPhone|iPad|iPod/i.test(ua)) return { device: 'iPhone / iOS', platform: 'iOS' };
  if (/Mobile/i.test(ua)) return { device: 'Mobile Browser', platform: 'Mobile' };
  if (/Windows/i.test(ua)) return { device: 'Windows PC', platform: 'Windows' };
  if (/Mac/i.test(ua)) return { device: 'Mac Desktop', platform: 'macOS' };
  if (/Linux/i.test(ua)) return { device: 'Linux PC', platform: 'Linux' };
  return { device: 'Desktop / Web', platform: 'Web' };
}

export default function App() {
  // Navigation & View Mode - Supports direct PC admin URL (/admin or ?tab=admin)
  const [currentTab, setCurrentTab] = useState<TabType>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (
        path.includes('/admin') ||
        tabParam === 'admin' ||
        params.get('admin') === 'true' ||
        window.location.hash === '#admin'
      ) {
        return 'admin';
      }
      if (tabParam === 'gallery' || tabParam === 'videos' || tabParam === 'private' || tabParam === 'comments' || tabParam === 'profile') {
        return tabParam;
      }
    }
    return 'home';
  });

  const [viewMode, setViewMode] = useState<'mobile' | 'wide'>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      if (path.includes('/admin') || params.get('tab') === 'admin' || params.get('admin') === 'true') {
        return 'wide'; // Always open desktop PC view for admin
      }
      return window.innerWidth > 768 ? 'wide' : 'mobile';
    }
    return 'wide';
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CategoryType | 'Favorites'>('All');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [firebaseConnected, setFirebaseConnected] = useState<boolean>(true);
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState<boolean>(false);
  const [isAdminPinModalOpen, setIsAdminPinModalOpen] = useState<boolean>(false);
  const [adminThemeColor, setAdminThemeColor] = useState<'gold' | 'ruby' | 'emerald' | 'cyber'>(() => {
    try {
      return (localStorage.getItem('zuzika_admin_theme') as any) || 'gold';
    } catch {
      return 'gold';
    }
  });

  const handleSelectAdminTheme = (theme: 'gold' | 'ruby' | 'emerald' | 'cyber') => {
    soundFX.playPop();
    setAdminThemeColor(theme);
    localStorage.setItem('zuzika_admin_theme', theme);
  };

  const handleExitAdminMode = () => {
    soundFX.playPop();
    sessionStorage.removeItem('zuzika_admin_auth');
    setIsAdminLoggedIn(false);
    setCurrentTab('home');
  };

  // Modals & Drawers
  const [selectedPhoto, setSelectedPhoto] = useState<PhotoItem | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<VideoItem | null>(null);
  const [selectedPrivateVideo, setSelectedPrivateVideo] = useState<PrivateVideoItem | null>(null);
  const [selectedPrivateGallery, setSelectedPrivateGallery] = useState<PrivateGalleryName | 'All'>('Global Adult');
  const [isCoinRechargeOpen, setIsCoinRechargeOpen] = useState(false);
  const [adminRequestedSection, setAdminRequestedSection] = useState<'overview' | 'private' | 'telegram' | 'featured_link' | undefined>(undefined);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isSmartChatOpen, setIsSmartChatOpen] = useState(false);
  const [smartChatMessages, setSmartChatMessages] = useState<SmartChatMessage[]>([]);
  const [smartChatStatuses, setSmartChatStatuses] = useState<SmartChatParticipantStatus[]>([]);
  const [aiReplyingRoomId, setAiReplyingRoomId] = useState<string | null>(null);
  const [aiReplyError, setAiReplyError] = useState<string | null>(null);
  const inFlightAiMsgIdsRef = React.useRef<Set<string>>(new Set());
  const inFlightAiByRoomRef = React.useRef<Map<string, Set<string>>>(new Map());
  const aiRoomQueueRef = React.useRef<Map<string, Promise<void>>>(new Map());
  const recentChatSendSigRef = React.useRef<{ sig: string; ts: number }>({ sig: '', ts: 0 });
  const isSmartChatOpenRef = React.useRef(isSmartChatOpen);
  isSmartChatOpenRef.current = isSmartChatOpen;
  const smartChatMessagesRef = React.useRef(smartChatMessages);
  smartChatMessagesRef.current = smartChatMessages;
  const [requestedSmartChatTarget, setRequestedSmartChatTarget] = useState<{
    roomId: string;
    displayName?: string;
    avatarUrl?: string;
    avatarText?: string;
    phone?: string;
    seq: number;
  } | null>(null);
  const [isGlobalLoginModalOpen, setIsGlobalLoginModalOpen] = useState(false);
  const [loginPromptReason, setLoginPromptReason] = useState<string | null>(null);
  const pendingLoginActionRef = React.useRef<(() => void) | null>(null);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isTimedAdOpen, setIsTimedAdOpen] = useState(false);
  const [pendingInterstitialAd, setPendingInterstitialAd] = useState<{
    placement: 'gallery_image' | 'video_play';
    mediaTitle?: string;
    onProceed: () => void;
  } | null>(null);
  const [pendingDownloadAd, setPendingDownloadAd] = useState<{
    mediaTitle: string;
    mediaType: 'photo' | 'video';
    onDownload: () => void;
  } | null>(null);
  const activeUsageSecondsRef = React.useRef(0);
  const galleryPhotoOpenCountRef = React.useRef(0);
  const lastGalleryAdShownAtRef = React.useRef(0);
  const lastVideoPlayAdShownAtRef = React.useRef(0);
  const deletedPhotoIdsRef = React.useRef<Set<string>>(new Set());
  const deletedVideoIdsRef = React.useRef<Set<string>>(new Set());
  const {
    deferredPrompt,
    isInstallable,
    isInstalled: isPwaInstalled,
    install: handleTriggerPwaInstall,
  } = usePWAInstall();
  const [rewardedAdTarget, setRewardedAdTarget] = useState<{
    mediaId: string;
    mediaTitle: string;
    mediaType: 'photo' | 'video';
    purpose?: 'unlock' | 'download';
    onSuccess?: () => void;
  } | null>(null);
  const [unlockRevision, setUnlockRevision] = useState(0);

  // Photos Data - ONLY actual user-uploaded photos (purges legacy v1/v2/v3 caches)
  const [photos, setPhotos] = useState<PhotoItem[]>(() => {
    try {
      if (typeof window !== 'undefined' && localStorage.getItem('zuzika_purged_old_dummy_v4') !== 'true') {
        purgeAllLegacyMediaCaches();
        localStorage.setItem('zuzika_purged_old_dummy_v4', 'true');
      }
      const saved = localStorage.getItem('zuzika_photos_v4');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const userOnly = parsed.filter(
            (p) => isAuthenticUserPhoto(p) && typeof p.imageUrl === 'string' && p.imageUrl.trim() !== ''
          );
          if (userOnly.length > 0) return userOnly;
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  const [videos, setVideos] = useState<VideoItem[]>(() => {
    try {
      const saved = localStorage.getItem('zuzika_videos_v4');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter(isAuthenticUserVideo);
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  const [comments, setComments] = useState<CommunityComment[]>(() => {
    try {
      const saved = localStorage.getItem('zuzika_comments_v1');
      return saved ? JSON.parse(saved) : INITIAL_COMMENTS;
    } catch {
      return INITIAL_COMMENTS;
    }
  });

  const [adminMessages, setAdminMessages] = useState<AdminMessage[]>(() => {
    try {
      const saved = localStorage.getItem('zuzika_messages_v1');
      return saved ? JSON.parse(saved) : INITIAL_MESSAGES;
    } catch {
      return INITIAL_MESSAGES;
    }
  });

  const [bannerConfig, setBannerConfig] = useState<AppBannerConfig>(() => {
    try {
      const saved = localStorage.getItem('zuzika_banner_config_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.customShareUrl && parsed.customShareUrl.includes('suzika.vercel.app')) {
          parsed.customShareUrl = 'https://ais-pre-xxnlcelsjsskkuifh3xj2g-772740332293.asia-northeast1.run.app';
        }
        const merged: AppBannerConfig = {
          ...DEFAULT_BANNER_CONFIG,
          ...parsed,
          admobAppId: parsed.admobAppId && !parsed.admobAppId.includes('3940256099942544')
            ? parsed.admobAppId
            : REAL_ADMOB_CONFIG.appId,
          admobBannerUnitId: parsed.admobBannerUnitId && !parsed.admobBannerUnitId.includes('3940256099942544')
            ? parsed.admobBannerUnitId
            : REAL_ADMOB_CONFIG.bannerUnitId,
          admobInterstitialUnitId: parsed.admobInterstitialUnitId && !parsed.admobInterstitialUnitId.includes('3940256099942544')
            ? parsed.admobInterstitialUnitId
            : REAL_ADMOB_CONFIG.interstitialUnitId,
          admobRewardedUnitId: parsed.admobRewardedUnitId && !parsed.admobRewardedUnitId.includes('3940256099942544')
            ? parsed.admobRewardedUnitId
            : REAL_ADMOB_CONFIG.rewardedUnitId,
          admobAppOpenUnitId: parsed.admobAppOpenUnitId && !parsed.admobAppOpenUnitId.includes('3940256099942544')
            ? parsed.admobAppOpenUnitId
            : REAL_ADMOB_CONFIG.bannerUnitId,
          admobNativeUnitId: parsed.admobNativeUnitId && !parsed.admobNativeUnitId.includes('3940256099942544')
            ? parsed.admobNativeUnitId
            : REAL_ADMOB_CONFIG.bannerUnitId,
          adsenseClientId: parsed.adsenseClientId || DEFAULT_BANNER_CONFIG.adsenseClientId,
          adsenseBannerSlot: parsed.adsenseBannerSlot || DEFAULT_BANNER_CONFIG.adsenseBannerSlot,
          adsenseInfeedSlot: parsed.adsenseInfeedSlot || DEFAULT_BANNER_CONFIG.adsenseInfeedSlot,
          adsterraBanner320Tag: (parsed.adsterraBanner320Tag || '').trim() || DEFAULT_BANNER_CONFIG.adsterraBanner320Tag,
          heroPromotions: Array.isArray(parsed.heroPromotions) ? parsed.heroPromotions : [],
        };
        return merged;
      }
      return DEFAULT_BANNER_CONFIG;
    } catch {
      return DEFAULT_BANNER_CONFIG;
    }
  });

  const [featuredAppLink, setFeaturedAppLink] = useState<FeaturedAppLinkConfig>(() => {
    try {
      const saved = localStorage.getItem('zuzika_featured_app_link_v1');
      if (saved) {
        return normalizeFeaturedAppLinkConfig(JSON.parse(saved), DEFAULT_FEATURED_APP_LINK);
      }
      return DEFAULT_FEATURED_APP_LINK;
    } catch {
      return DEFAULT_FEATURED_APP_LINK;
    }
  });

  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem('zuzika_profile_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...INITIAL_PROFILE,
          ...parsed,
          likedPhotoIds: Array.isArray(parsed.likedPhotoIds) ? parsed.likedPhotoIds : [],
          likedVideoIds: Array.isArray(parsed.likedVideoIds) ? parsed.likedVideoIds : [],
          isLoggedIn: Boolean(parsed.isLoggedIn && (parsed.phone || parsed.name)),
          name: parsed.name || '',
          phone: parsed.phone || '',
          avatarUrl: parsed.avatarUrl || '',
          avatarText: parsed.avatarText || (parsed.name ? parsed.name.charAt(0).toUpperCase() : 'U'),
        };
      }
      return INITIAL_PROFILE;
    } catch {
      return INITIAL_PROFILE;
    }
  });

  const [registeredUsers, setRegisteredUsers] = useState<UserAccount[]>(() => {
    try {
      const saved = localStorage.getItem('zuzika_registered_users_v1');
      const parsed: UserAccount[] = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed)
        ? [...parsed].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
        : [];
    } catch {
      return [];
    }
  });

  const [guestVisitors, setGuestVisitors] = useState<GuestVisitor[]>([]);

  const [privateVideos, setPrivateVideos] = useState<PrivateVideoItem[]>(() => {
    try {
      const saved = localStorage.getItem('zuzika_private_videos_v1');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [coinRechargeRequests, setCoinRechargeRequests] = useState<CoinRechargeRequest[]>(() => {
    try {
      const saved = localStorage.getItem('zuzika_coin_requests_v1');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [paymentNumberRequests, setPaymentNumberRequests] = useState<PaymentNumberRequest[]>(() => {
    try {
      const saved = localStorage.getItem('zuzika_payment_num_requests_v1');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const deviceId = React.useMemo(() => getOrCreateDeviceId(), []);
  const [cloudDeviceQuota, setCloudDeviceQuota] = useState<DeviceChatQuotaDoc | null>(null);
  const [guestSmsUsed, setGuestSmsUsed] = useState<number>(() => getStoredGuestSmsUsed());
  const [accountFreeSmsUsed, setAccountFreeSmsUsed] = useState<number>(() =>
    getStoredAccountFreeSmsUsed()
  );

  const deviceBoundAccount = React.useMemo(
    () => resolveDeviceBoundAccount(deviceId, cloudDeviceQuota, registeredUsers),
    [deviceId, cloudDeviceQuota, registeredUsers]
  );

  const [notifications, setNotifications] = useState<Array<{ id: string; type: 'admin' | 'comment' | 'like'; title: string; message: string; time: string }>>([
    {
      id: 'notif-1',
      type: 'admin',
      title: 'Firebase Connected',
      message: 'Cloud Firestore is live on suzika-call-pic. All photos and comments sync in real time!',
      time: 'Just now'
    }
  ]);

  // Real-time Cloud Firestore + Server SSE Sync Listeners
  useEffect(() => {
    let active = true;
    let feedSyncTimer: number | null = null;

    const normalizeBannerConfig = (
      raw: Partial<AppBannerConfig>,
      prev?: AppBannerConfig,
      isAuthoritativeServer = false
    ): AppBannerConfig => {
      if (
        !isAuthoritativeServer &&
        prev &&
        typeof prev.updatedAtMs === 'number' &&
        typeof raw.updatedAtMs === 'number' &&
        raw.updatedAtMs < prev.updatedAtMs
      ) {
        return prev;
      }
      const isProd = raw.isTestMode !== true;
      return {
        ...DEFAULT_BANNER_CONFIG,
        ...(prev || {}),
        ...raw,
        adsterraBanner320Tag: (raw.adsterraBanner320Tag || '').trim() || DEFAULT_BANNER_CONFIG.adsterraBanner320Tag,
        admobAppId: isProd && raw.admobAppId?.includes('3940256099942544') ? REAL_ADMOB_CONFIG.appId : (raw.admobAppId || REAL_ADMOB_CONFIG.appId),
        admobBannerUnitId: isProd && raw.admobBannerUnitId?.includes('3940256099942544') ? REAL_ADMOB_CONFIG.bannerUnitId : (raw.admobBannerUnitId || REAL_ADMOB_CONFIG.bannerUnitId),
        admobInterstitialUnitId: isProd && raw.admobInterstitialUnitId?.includes('3940256099942544') ? REAL_ADMOB_CONFIG.interstitialUnitId : (raw.admobInterstitialUnitId || REAL_ADMOB_CONFIG.interstitialUnitId),
        admobRewardedUnitId: isProd && raw.admobRewardedUnitId?.includes('3940256099942544') ? REAL_ADMOB_CONFIG.rewardedUnitId : (raw.admobRewardedUnitId || REAL_ADMOB_CONFIG.rewardedUnitId),
        admobAppOpenUnitId: isProd && raw.admobAppOpenUnitId?.includes('3940256099942544') ? REAL_ADMOB_CONFIG.bannerUnitId : (raw.admobAppOpenUnitId || REAL_ADMOB_CONFIG.bannerUnitId),
        admobNativeUnitId: isProd && raw.admobNativeUnitId?.includes('3940256099942544') ? REAL_ADMOB_CONFIG.bannerUnitId : (raw.admobNativeUnitId || REAL_ADMOB_CONFIG.bannerUnitId),
        heroPromotions: Array.isArray(raw.heroPromotions)
          ? raw.heroPromotions
          : Array.isArray(prev?.heroPromotions)
          ? prev.heroPromotions
          : [],
      };
    };

    const purgeDeletedFromLocalState = (delPhotos: string[], delVideos: string[]) => {
      if (delPhotos.length > 0) {
        const delSet = new Set(delPhotos);
        delPhotos.forEach((id) => {
          deletedPhotoIdsRef.current.add(id);
          deletePersistentPhoto(id).catch(() => {});
        });
        setPhotos((prev) => prev.filter((p) => !delSet.has(p.id)));
      }
      if (delVideos.length > 0) {
        const delSet = new Set(delVideos);
        delVideos.forEach((id) => {
          deletedVideoIdsRef.current.add(id);
          deletePersistentVideo(id).catch(() => {});
          deleteLocalVideoBlob(id);
        });
        setVideos((prev) => prev.filter((v) => !delSet.has(v.id)));
        setPrivateVideos((prev) => prev.filter((pv) => !delSet.has(pv.id)));
      }
    };

    const syncFromFeedEndpoint = (limitCount?: number) => {
      const feedUrl = limitCount ? `/api/feed?limit=${limitCount}` : '/api/feed';
      fetch(feedUrl, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!active || !data) return;

          if (Array.isArray(data.deletedPhotoIds) || Array.isArray(data.deletedVideoIds)) {
            purgeDeletedFromLocalState(
              Array.isArray(data.deletedPhotoIds) ? data.deletedPhotoIds : [],
              Array.isArray(data.deletedVideoIds) ? data.deletedVideoIds : []
            );
          }

          if (data.bannerConfig && typeof data.bannerConfig === 'object') {
            const raw = data.bannerConfig as Partial<AppBannerConfig>;
            setBannerConfig((prev) => normalizeBannerConfig(raw, prev));
          }

          if (Array.isArray(data.photos)) {
            const authenticPhotos = data.photos.filter(
              (p: PhotoItem) => isAuthenticUserPhoto(p) && !deletedPhotoIdsRef.current.has(p.id)
            );
            if (authenticPhotos.length > 0) {
              setPhotos((prev) => {
                const map = new Map<string, PhotoItem>();
                authenticPhotos.forEach((p: PhotoItem) => map.set(p.id, p));
                prev.forEach((p) => {
                  if (!map.has(p.id) && !deletedPhotoIdsRef.current.has(p.id)) map.set(p.id, p);
                });
                const merged = Array.from(map.values()).filter(isAuthenticUserPhoto);
                merged.sort(sortMediaNewestFirst);
                return merged;
              });
            }
          }

          if (Array.isArray(data.videos)) {
            const authenticVideos = data.videos
              .filter((v: VideoItem) => isAuthenticUserVideo(v) && !deletedVideoIdsRef.current.has(v.id))
              .map((v: VideoItem) => {
                const url = (v.videoUrl || '').trim();
                const hasPublicUrl = Boolean(url && (url.startsWith('/') || url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')));
                return hasPublicUrl ? { ...v, isLocalIndexedDB: false } : v;
              });
            if (authenticVideos.length > 0) {
              setVideos((prev) => {
                const map = new Map<string, VideoItem>();
                authenticVideos.forEach((v: VideoItem) => map.set(v.id, v));
                prev.forEach((v) => {
                  if (!map.has(v.id) && !deletedVideoIdsRef.current.has(v.id)) map.set(v.id, v);
                });
                const merged = Array.from(map.values()).filter(isAuthenticUserVideo);
                merged.sort(sortMediaNewestFirst);
                return merged;
              });
            }
          }

          if (Array.isArray(data.privateVideos) && data.privateVideos.length > 0) {
            const feedPv = (data.privateVideos as PrivateVideoItem[]).filter(
              (pv) => pv && pv.id && !deletedVideoIdsRef.current.has(pv.id)
            );
            if (feedPv.length > 0) {
              setPrivateVideos((prev) => {
                const map = new Map<string, PrivateVideoItem>();
                prev.forEach((pv) => {
                  if (!deletedVideoIdsRef.current.has(pv.id)) map.set(pv.id, pv);
                });
                feedPv.forEach((pv) => {
                  const existing = map.get(pv.id);
                  if (!existing || (Number(pv.updatedAtMs) || 0) >= (Number(existing.updatedAtMs) || 0)) {
                    map.set(pv.id, pv);
                  }
                });
                const merged = Array.from(map.values());
                merged.sort(sortMediaNewestFirst);
                return merged;
              });
            }
          }
        })
        .catch(() => {});
    };

    const scheduleFeedSync = () => {
      if (feedSyncTimer !== null) {
        window.clearTimeout(feedSyncTimer);
      }
      feedSyncTimer = window.setTimeout(() => {
        feedSyncTimer = null;
        if (active) syncFromFeedEndpoint();
      }, 250);
    };

    // Only hit /api/feed and /api/events when an Express backend exists (skipped immediately on Firebase Hosting)
    let eventSource: EventSource | null = null;
    let sseOpenedOnce = false;
    isBackendStreamAvailable().then((hasBackend) => {
      if (!active || !hasBackend) return;
      syncFromFeedEndpoint(24); // Lightweight top-24 bootstrap (~400KB; full data streams via paginated REST & Firestore)
      try {
        if (typeof window !== 'undefined' && typeof EventSource !== 'undefined') {
          eventSource = new EventSource('/api/events');
          eventSource.onopen = () => {
            if (sseOpenedOnce && active) {
              scheduleFeedSync();
            }
            sseOpenedOnce = true;
          };
          eventSource.addEventListener('sync', (evt: MessageEvent) => {
            if (!active) return;
            try {
              const payload = JSON.parse(evt.data || '{}');
              if (payload.type === 'banner_updated' && payload.bannerConfig) {
                const raw = payload.bannerConfig as Partial<AppBannerConfig>;
                setBannerConfig((prev) => normalizeBannerConfig(raw, prev, true));
              } else if (payload.type === 'photo_deleted' && payload.id) {
                purgeDeletedFromLocalState([payload.id], []);
              } else if (payload.type === 'video_deleted' && payload.id) {
                purgeDeletedFromLocalState([], [payload.id]);
              } else if (payload.type === 'private_video_deleted' && payload.id) {
                purgeDeletedFromLocalState([], [payload.id]);
              } else if (payload.type === 'sync_meta_updated') {
                purgeDeletedFromLocalState(
                  Array.isArray(payload.deletedPhotoIds) ? payload.deletedPhotoIds : [],
                  Array.isArray(payload.deletedVideoIds) ? payload.deletedVideoIds : []
                );
              } else if (
                payload.type === 'photo_saved' ||
                payload.type === 'video_saved' ||
                payload.type === 'private_video_saved' ||
                payload.type === 'feed_updated'
              ) {
                scheduleFeedSync();
              }
            } catch {}
          });
        }
      } catch {}
    }).catch(() => {});

    let photosSnapshotFromServer = false;
    let videosSnapshotFromServer = false;

    const photosCol = collection(db, 'photos');
    const videosCol = collection(db, 'videos');
    const privateVideosCol = collection(db, 'privateVideos');

    const normalizePhotoItem = (data: Record<string, any>, fallbackId = ''): PhotoItem => ({
      ...data,
      id: data.id || fallbackId,
      slotNumber: typeof data.slotNumber === 'number' ? data.slotNumber : 1,
      category: data.category || 'Style',
      title: data.title || 'Slot Photo',
      fallbackGradient: data.fallbackGradient || 'linear-gradient(135deg, #ff35bb, #8b4dff)',
      author: data.author || 'Suzika Creator',
      likes: typeof data.likes === 'number' ? data.likes : 0,
      views: typeof data.views === 'number' ? data.views : 1,
      tags: Array.isArray(data.tags) ? data.tags : [],
      comments: Array.isArray(data.comments) ? data.comments : [],
      createdAt: data.createdAt || 'Recent',
    } as PhotoItem);

    const normalizeVideoItem = (data: Record<string, any>, fallbackId = ''): VideoItem => {
      const rawUrl = String(data.videoUrl || '').trim();
      const hasPublicUrl = Boolean(rawUrl && (rawUrl.startsWith('/') || rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('data:')));
      return {
        ...data,
        id: data.id || fallbackId,
        slotNumber: typeof data.slotNumber === 'number' ? data.slotNumber : 1,
        category: data.category || 'Cinematic',
        title: data.title || 'Video Reel',
        duration: data.duration || '0:30',
        fallbackGradient: data.fallbackGradient || 'linear-gradient(135deg, #8b4dff, #00d2ff)',
        author: data.author || 'SUZIKA User',
        likes: typeof data.likes === 'number' ? data.likes : 0,
        views: typeof data.views === 'number' ? data.views : 1,
        tags: Array.isArray(data.tags) ? data.tags : [],
        createdAt: data.createdAt || 'Recent',
        isLocalIndexedDB: hasPublicUrl ? false : Boolean(data.isLocalIndexedDB),
      } as VideoItem;
    };

    const normalizePrivateVideoItem = (data: Record<string, any>, fallbackId = ''): PrivateVideoItem => ({
      ...data,
      id: data.id || fallbackId,
      gallery: data.gallery || 'Global Adult',
      galleries: Array.isArray(data.galleries) ? data.galleries : undefined,
      coinPrice: typeof data.coinPrice === 'number' ? data.coinPrice : 50,
      freePreviewSeconds:
        typeof data.freePreviewSeconds === 'number' && data.freePreviewSeconds >= 0
          ? Math.floor(data.freePreviewSeconds)
          : undefined,
      slotNumber: typeof data.slotNumber === 'number' ? data.slotNumber : 1,
    } as PrivateVideoItem);

    let privateVideosSnapshotFromServer = false;
    let lastServerSyncAt = 0;

    const markServerAlive = () => {
      lastServerSyncAt = Date.now();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('suzika-network-alive'));
      }
    };

    const mergeTopPhotos = (docs: Record<string, any>[]) => {
      if (!active || docs.length === 0) return;
      const fastPhotos = docs
        .map((d) => normalizePhotoItem(d, d.id))
        .filter((p) => isAuthenticUserPhoto(p) && !deletedPhotoIdsRef.current.has(p.id));
      if (fastPhotos.length === 0) return;
      setPhotos((prev) => {
        const map = new Map<string, PhotoItem>();
        prev.forEach((p) => {
          if (!deletedPhotoIdsRef.current.has(p.id)) map.set(p.id, p);
        });
        fastPhotos.forEach((p) => {
          const existing = map.get(p.id);
          if (!existing || (Number(p.updatedAtMs) || 0) >= (Number(existing.updatedAtMs) || 0)) {
            map.set(p.id, existing && !p.imageUrl && existing.imageUrl ? { ...p, imageUrl: existing.imageUrl } : p);
          }
        });
        const merged = Array.from(map.values()).filter(isAuthenticUserPhoto);
        merged.sort(sortMediaNewestFirst);
        return merged;
      });
    };

    const mergeTopVideos = (docs: Record<string, any>[]) => {
      if (!active || docs.length === 0) return;
      const fastVideos = docs
        .map((d) => normalizeVideoItem(d, d.id))
        .filter((v) => isAuthenticUserVideo(v) && !deletedVideoIdsRef.current.has(v.id));
      if (fastVideos.length === 0) return;
      setVideos((prev) => {
        const map = new Map<string, VideoItem>();
        prev.forEach((v) => {
          if (!deletedVideoIdsRef.current.has(v.id)) map.set(v.id, v);
        });
        fastVideos.forEach((v) => {
          const existing = map.get(v.id);
          if (!existing || (Number(v.updatedAtMs) || 0) >= (Number(existing.updatedAtMs) || 0)) {
            map.set(v.id, v);
          }
        });
        const merged = Array.from(map.values()).filter(isAuthenticUserVideo);
        merged.sort(sortMediaNewestFirst);
        return merged;
      });
    };

    // STAGE 1: Only run REST bootstrap on cold first-ever visit (when local cache is empty)
    // so repeat visits rely on Firestore SDK persistentLocalCache + delta onSnapshot (saves ~85% daily quota reads).
    let hasCachedPhotos = false;
    let hasRecentPhotoArchive = false;
    let hasCachedVideos = false;
    let hasCachedPrivateVideos = false;
    try {
      hasCachedPhotos = Boolean(localStorage.getItem('zuzika_photos_v4'));
      const photoSyncedAt = Number(localStorage.getItem('zuzika_photos_archive_synced_v1') || '0');
      hasRecentPhotoArchive =
        hasCachedPhotos && photoSyncedAt > 0 && Date.now() - photoSyncedAt < 2 * 60 * 60 * 1000;
      hasCachedVideos = Boolean(localStorage.getItem('zuzika_videos_v4'));
      const pvSyncedAt = Number(localStorage.getItem('zuzika_pv_archive_synced_v1') || '0');
      hasCachedPrivateVideos = pvSyncedAt > 0 && Date.now() - pvSyncedAt < 15 * 60 * 1000;
    } catch {}

    // Instant 150ms Cloud REST sync on boot for Admin settings & newest media
    // (critical for in-app browsers like imo/Facebook where WebChannel takes longer)
    fetchBannerConfigFromFirestore()
      .then((rawBanner) => {
        if (!active || !rawBanner) return;
        markServerAlive();
        setBannerConfig((prev) => normalizeBannerConfig(rawBanner as Partial<AppBannerConfig>, prev, true));
      })
      .catch(() => {});

    fetchFeaturedAppLinkFromFirestore()
      .then((rawFeatured) => {
        if (!active || !rawFeatured) return;
        markServerAlive();
        setFeaturedAppLink((prev) =>
          normalizeFeaturedAppLinkConfig(rawFeatured as Partial<FeaturedAppLinkConfig>, prev, true)
        );
      })
      .catch(() => {});

    fetchTopMediaFastFromFirestore<Record<string, any>>('photos', !hasCachedPhotos ? 12 : 6)
      .then((docs) => {
        if (!photosSnapshotFromServer) mergeTopPhotos(docs);
      })
      .catch(() => {});

    fetchTopMediaFastFromFirestore<Record<string, any>>('videos', !hasCachedVideos ? 12 : 6)
      .then((docs) => {
        if (!videosSnapshotFromServer) mergeTopVideos(docs);
      })
      .catch(() => {});

    // Paginated REST fetch loads the full photo archive smoothly in 25-doc chunks
    // after the initial Watch handshake completes (avoids multi-megabyte Watch stalls)
    const paginatedPhotosTimer = window.setTimeout(() => {
      if (!active || hasRecentPhotoArchive) return;
      const accumulatedIds = new Set<string>();
      fetchAllMediaPaginatedFromFirestore<Record<string, any>>(
        'photos',
        25,
        (pageDocs, isDone) => {
          if (!active) return;
          const pagePhotos = pageDocs
            .map((d) => normalizePhotoItem(d, d.id))
            .filter((p) => isAuthenticUserPhoto(p) && !deletedPhotoIdsRef.current.has(p.id));
          pagePhotos.forEach((p) => accumulatedIds.add(p.id));
          if (pagePhotos.length === 0 && !isDone) return;
          setPhotos((prev) => {
            const map = new Map<string, PhotoItem>();
            prev.forEach((p) => {
              if (!deletedPhotoIdsRef.current.has(p.id)) {
                if (!isDone || accumulatedIds.has(p.id) || (Number(p.slotNumber) || 0) >= 300) {
                  map.set(p.id, p);
                }
              }
            });
            pagePhotos.forEach((p) => {
              const existing = map.get(p.id);
              if (
                !existing ||
                (Number(p.updatedAtMs) || 0) >= (Number(existing.updatedAtMs) || 0)
              ) {
                map.set(
                  p.id,
                  existing && !p.imageUrl && existing.imageUrl
                    ? { ...p, imageUrl: existing.imageUrl }
                    : p
                );
              }
            });
            const merged = Array.from(map.values()).filter(isAuthenticUserPhoto);
            merged.sort(sortMediaNewestFirst);
            if (isDone) {
              saveMultiplePersistentPhotos(merged.slice(0, 150)).catch(() => {});
              try {
                localStorage.setItem('zuzika_photos_archive_synced_v1', String(Date.now()));
              } catch {}
            }
            return merged;
          });
        },
        () => !active
      ).catch(() => {});
    }, 1200);

    // Paginated REST backfill for full privateVideos archive (live Watch only streams top 25)
    const paginatedPrivateVideosTimer = window.setTimeout(() => {
      if (!active || hasCachedPrivateVideos) return;
      const accumulatedPvIds = new Set<string>();
      fetchAllMediaPaginatedFromFirestore<Record<string, any>>(
        'privateVideos',
        25,
        (pageDocs, isDone) => {
          if (!active) return;
          const pagePv = pageDocs
            .map((d) => normalizePrivateVideoItem(d, d.id))
            .filter((pv) => pv && pv.id && !deletedVideoIdsRef.current.has(pv.id));
          pagePv.forEach((pv) => accumulatedPvIds.add(pv.id));
          if (pagePv.length === 0 && !isDone) return;
          setPrivateVideos((prev) => {
            const map = new Map<string, PrivateVideoItem>();
            prev.forEach((pv) => {
              if (!deletedVideoIdsRef.current.has(pv.id)) {
                if (!isDone || accumulatedPvIds.has(pv.id)) {
                  map.set(pv.id, pv);
                }
              }
            });
            pagePv.forEach((pv) => {
              const existing = map.get(pv.id);
              map.set(
                pv.id,
                existing && !pv.thumbnailUrl && existing.thumbnailUrl
                  ? { ...pv, thumbnailUrl: existing.thumbnailUrl }
                  : pv
              );
            });
            const merged = Array.from(map.values());
            merged.sort(sortMediaNewestFirst);
            if (isDone) {
              saveMultiplePersistentPrivateVideos(merged).catch(() => {});
              try {
                localStorage.setItem('zuzika_pv_archive_synced_v1', String(Date.now()));
              } catch {}
            }
            return merged;
          });
        },
        () => !active
      ).catch(() => {});
    }, 1800);

    let lastForceRefreshAt = 0;
    const forceLiveRefresh = (forceBackend = false) => {
      if (!active) return;
      const now = Date.now();
      if (now - lastForceRefreshAt < 4000) return;
      lastForceRefreshAt = now;

      fetchBannerConfigFromFirestore()
        .then((rawBanner) => {
          if (!active || !rawBanner) return;
          markServerAlive();
          setBannerConfig((prev) => normalizeBannerConfig(rawBanner as Partial<AppBannerConfig>, prev, true));
        })
        .catch(() => {});

      fetchFeaturedAppLinkFromFirestore()
        .then((rawFeatured) => {
          if (!active || !rawFeatured) return;
          markServerAlive();
          setFeaturedAppLink((prev) =>
            normalizeFeaturedAppLinkConfig(rawFeatured as Partial<FeaturedAppLinkConfig>, prev, true)
          );
        })
        .catch(() => {});

      fetchTopMediaFastFromFirestore<Record<string, any>>('photos', 12)
        .then(mergeTopPhotos)
        .catch(() => {});

      fetchTopMediaFastFromFirestore<Record<string, any>>('videos', 12)
        .then(mergeTopVideos)
        .catch(() => {});

      fetchTopMediaFastFromFirestore<Record<string, any>>('privateVideos', 10)
        .then((docs) => {
          if (!active || docs.length === 0) return;
          const fastPv = docs
            .map((d) => normalizePrivateVideoItem(d, d.id))
            .filter((pv) => pv && pv.id && !deletedVideoIdsRef.current.has(pv.id));
          if (fastPv.length === 0) return;
          setPrivateVideos((prev) => {
            const map = new Map<string, PrivateVideoItem>();
            prev.forEach((pv) => {
              if (!deletedVideoIdsRef.current.has(pv.id)) map.set(pv.id, pv);
            });
            fastPv.forEach((pv) => map.set(pv.id, pv));
            const merged = Array.from(map.values());
            merged.sort(sortMediaNewestFirst);
            return merged;
          });
        })
        .catch(() => {});

      if (forceBackend) {
        isBackendStreamAvailable()
          .then((ok) => {
            if (ok && active) scheduleFeedSync();
          })
          .catch(() => {});
      }
    };

    let hiddenAtMs = 0;
    const handleVisibilityLiveRefresh = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtMs = Date.now();
        return;
      }
      if (document.visibilityState === 'visible') {
        const awayMs = hiddenAtMs > 0 ? Date.now() - hiddenAtMs : 0;
        const staleMs = Date.now() - lastServerSyncAt;
        if (awayMs > 10_000 && staleMs > 10_000) {
          forceLiveRefresh(true);
        }
      }
    };

    const handleOnlineLiveRefresh = () => {
      forceLiveRefresh(true);
    };

    const handleForceLiveSyncEvent = () => {
      forceLiveRefresh(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityLiveRefresh);
    window.addEventListener('online', handleOnlineLiveRefresh);
    window.addEventListener('suzika-force-live-sync', handleForceLiveSyncEvent);

    // Lightweight immediate listeners (bounded videos, bannerConfig, syncMeta)
    const unsubVideos = onSnapshot(query(videosCol, limit(50)), async (snapshot) => {
      if (!active) return;
      if (!snapshot.metadata.fromCache) {
        videosSnapshotFromServer = true;
        markServerAlive();
      }
      const removedVideoIds: string[] = [];
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'removed') {
          removedVideoIds.push(change.doc.id);
          deletedVideoIdsRef.current.add(change.doc.id);
          deletePersistentVideo(change.doc.id).catch(() => {});
          deleteLocalVideoBlob(change.doc.id);
        } else if (change.type === 'added' || change.type === 'modified') {
          deletedVideoIdsRef.current.delete(change.doc.id);
        }
      });

      if (snapshot.empty) {
        if (removedVideoIds.length > 0 && !snapshot.metadata.fromCache) {
          const delSet = new Set(removedVideoIds);
          setVideos((prev) => prev.filter((v) => !delSet.has(v.id)));
        }
      } else {
        const cloudVideos = snapshot.docs
          .map((docSnap) => {
            const data = docSnap.data();
            if (docSnap.id.startsWith('private-local-') || data.isPrivatePhoneVideo) {
              deleteDoc(doc(db, 'videos', docSnap.id)).catch(() => {});
            }
            return normalizeVideoItem(data, docSnap.id);
          })
          .filter((v) => isAuthenticUserVideo(v) && !deletedVideoIdsRef.current.has(v.id));

        setVideos((prev) => {
          const map = new Map<string, VideoItem>();
          cloudVideos.forEach((v) => map.set(v.id, v));
          if (snapshot.metadata.fromCache) {
            prev.forEach((v) => {
              if (!map.has(v.id) && !deletedVideoIdsRef.current.has(v.id)) map.set(v.id, v);
            });
          } else {
            const removedSet = new Set(removedVideoIds);
            prev.forEach((v) => {
              if (
                !map.has(v.id) &&
                !removedSet.has(v.id) &&
                !deletedVideoIdsRef.current.has(v.id) &&
                snapshot.metadata.hasPendingWrites
              ) {
                map.set(v.id, v);
              }
            });
          }
          const merged = Array.from(map.values()).filter(isAuthenticUserVideo);
          merged.sort(sortMediaNewestFirst);
          return merged;
        });
      }
    }, (err) => console.warn(err));

    const bannerRef = doc(db, 'settings', 'bannerConfig');
    const unsubBanner = onSnapshot(bannerRef, (docSnap) => {
      if (!active) return;
      const fromServer = !docSnap.metadata.fromCache;
      if (fromServer) {
        markServerAlive();
      }
      if (docSnap.exists()) {
        const raw = docSnap.data() as Partial<AppBannerConfig>;
        setBannerConfig((prev) => normalizeBannerConfig(raw, prev, fromServer));
      }
    }, (err) => console.warn(err));

    const unsubFeaturedLink = onSnapshot(
      featuredAppLinkDoc,
      (docSnap) => {
        if (!active) return;
        const fromServer = !docSnap.metadata.fromCache;
        if (fromServer) {
          markServerAlive();
        }
        if (docSnap.exists()) {
          const raw = docSnap.data() as Partial<FeaturedAppLinkConfig>;
          setFeaturedAppLink((prev) => normalizeFeaturedAppLinkConfig(raw, prev, fromServer));
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'settings/featuredAppLink');
      }
    );

    const syncMetaRef = doc(db, 'settings', 'syncMeta');
    let syncMetaInitialized = false;
    let lastMediaUpdatedAtMs = 0;
    const unsubSyncMeta = onSnapshot(syncMetaRef, (docSnap) => {
      if (!active || !docSnap.exists()) return;
      const data = docSnap.data();
      purgeDeletedFromLocalState(
        Array.isArray(data?.deletedPhotoIds) ? data.deletedPhotoIds : [],
        Array.isArray(data?.deletedVideoIds) ? data.deletedVideoIds : []
      );
      const incomingMediaTs = Number(data?.mediaUpdatedAtMs) || 0;
      if (!syncMetaInitialized) {
        syncMetaInitialized = true;
        lastMediaUpdatedAtMs = incomingMediaTs;
      } else if (incomingMediaTs > lastMediaUpdatedAtMs && !docSnap.metadata.fromCache) {
        lastMediaUpdatedAtMs = incomingMediaTs;
        try {
          localStorage.removeItem('zuzika_photos_archive_synced_v1');
          localStorage.removeItem('zuzika_pv_archive_synced_v1');
        } catch {}
        forceLiveRefresh(false);
      }
    }, (err) => console.warn(err));

    // Bounded live photos listener (newest 35 by slotNumber so Watch stream resolves in <1s instead of 35MB stall;
    // older photos load smoothly via chunked REST pagination & persistent cache, deletions sync via settings/syncMeta)
    const photosLiveQ = query(photosCol, orderBy('slotNumber', 'desc'), limit(35));
    const unsubPhotos = onSnapshot(photosLiveQ, async (snapshot) => {
      if (!active) return;
      if (!snapshot.metadata.fromCache) {
        photosSnapshotFromServer = true;
        markServerAlive();
      }

      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added' || change.type === 'modified') {
          deletedPhotoIdsRef.current.delete(change.doc.id);
        }
      });

      if (!snapshot.empty) {
        const cloudPhotos = snapshot.docs
          .map((docSnap) => normalizePhotoItem(docSnap.data(), docSnap.id))
          .filter((p) => isAuthenticUserPhoto(p) && !deletedPhotoIdsRef.current.has(p.id));

        setPhotos((prev) => {
          const map = new Map<string, PhotoItem>();
          prev.forEach((p) => {
            if (!deletedPhotoIdsRef.current.has(p.id)) {
              map.set(p.id, p);
            }
          });
          cloudPhotos.forEach((p) => {
            const existing = map.get(p.id);
            map.set(
              p.id,
              existing && !p.imageUrl && existing.imageUrl ? { ...p, imageUrl: existing.imageUrl } : p
            );
          });
          const merged = Array.from(map.values()).filter(isAuthenticUserPhoto);
          merged.sort(sortMediaNewestFirst);
          return merged;
        });
      }
      setFirebaseConnected(true);
    }, (error) => {
      console.warn('Firestore photos snapshot fallback to cache', error);
      setFirebaseConnected(false);
    });

    // Secondary listeners (bounded newest privateVideos, comments & inbox messages) run shortly after initial Watch sync
    let unsubPrivateVideos: (() => void) | null = null;
    let unsubComments: (() => void) | null = null;
    let unsubMessages: (() => void) | null = null;

    const secondarySyncTimer = window.setTimeout(() => {
      if (!active) return;

      const privateVideosLiveQ = query(
        privateVideosCol,
        orderBy('slotNumber', 'desc'),
        limit(25)
      );
      unsubPrivateVideos = onSnapshot(
        privateVideosLiveQ,
        (snapshot) => {
          if (!active) return;
          if (!snapshot.metadata.fromCache) {
            privateVideosSnapshotFromServer = true;
            markServerAlive();
          }
          const removedPvIds: string[] = [];
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'removed') {
              removedPvIds.push(change.doc.id);
              deletedVideoIdsRef.current.add(change.doc.id);
              deleteLocalVideoBlob(change.doc.id);
              deletePersistentPrivateVideo(change.doc.id).catch(() => {});
            } else if (change.type === 'added' || change.type === 'modified') {
              deletedVideoIdsRef.current.delete(change.doc.id);
            }
          });
          if (snapshot.empty && snapshot.metadata.fromCache) return;

          const cloudPv = snapshot.docs
            .map((docSnap) => normalizePrivateVideoItem(docSnap.data(), docSnap.id))
            .filter((pv) => pv && pv.id && !deletedVideoIdsRef.current.has(pv.id));

          const removedSet = new Set(removedPvIds);
          setPrivateVideos((prev) => {
            const map = new Map<string, PrivateVideoItem>();
            prev.forEach((pv) => {
              if (!deletedVideoIdsRef.current.has(pv.id) && !removedSet.has(pv.id)) {
                map.set(pv.id, pv);
              }
            });
            cloudPv.forEach((pv) => {
              const existing = map.get(pv.id);
              map.set(
                pv.id,
                existing && !pv.thumbnailUrl && existing.thumbnailUrl
                  ? { ...pv, thumbnailUrl: existing.thumbnailUrl }
                  : pv
              );
            });
            const merged = Array.from(map.values());
            merged.sort(sortMediaNewestFirst);
            if (!snapshot.metadata.fromCache && cloudPv.length > 0) {
              saveMultiplePersistentPrivateVideos(cloudPv).catch(() => {});
            }
            return merged;
          });
        },
        (err) => console.warn(err)
      );

      const commentsCol = collection(db, 'comments');
      unsubComments = onSnapshot(query(commentsCol, limit(100)), async (snapshot) => {
        if (!active) return;
        if (snapshot.empty) {
          if (!snapshot.metadata.fromCache) {
            setComments(INITIAL_COMMENTS);
          }
        } else {
          setComments(snapshot.docs.map((docSnap) => docSnap.data() as CommunityComment));
        }
      }, (err) => console.warn(err));

      const messagesCol = collection(db, 'adminMessages');
      unsubMessages = onSnapshot(query(messagesCol, limit(100)), (snapshot) => {
        if (!active) return;
        if (!snapshot.empty || !snapshot.metadata.fromCache) {
          setAdminMessages(snapshot.docs.map((docSnap) => docSnap.data() as AdminMessage));
        }
      }, (err) => console.warn(err));
    }, 450);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilityLiveRefresh);
      window.removeEventListener('online', handleOnlineLiveRefresh);
      window.removeEventListener('suzika-force-live-sync', handleForceLiveSyncEvent);
      window.clearTimeout(paginatedPhotosTimer);
      window.clearTimeout(paginatedPrivateVideosTimer);
      window.clearTimeout(secondarySyncTimer);
      if (feedSyncTimer !== null) window.clearTimeout(feedSyncTimer);
      if (eventSource) {
        try {
          eventSource.close();
        } catch {}
      }
      unsubVideos();
      unsubBanner();
      unsubFeaturedLink();
      unsubSyncMeta();
      unsubPhotos();
      unsubPrivateVideos?.();
      unsubComments?.();
      unsubMessages?.();
    };
  }, []);

  // Keep open Photo / Video / PrivateVideo modals live-synced when Firestore pushes admin edits (e.g. blurMode)
  useEffect(() => {
    if (!selectedPhoto) return;
    const latest = photos.find((p) => p.id === selectedPhoto.id);
    if (
      latest &&
      (latest.blurMode !== selectedPhoto.blurMode ||
        latest.isLocked !== selectedPhoto.isLocked ||
        latest.coinPrice !== selectedPhoto.coinPrice ||
        latest.title !== selectedPhoto.title ||
        latest.updatedAtMs !== selectedPhoto.updatedAtMs)
    ) {
      setSelectedPhoto(latest);
    }
  }, [photos, selectedPhoto]);

  useEffect(() => {
    if (!selectedVideo) return;
    const latest = videos.find((v) => v.id === selectedVideo.id);
    if (
      latest &&
      (latest.blurMode !== selectedVideo.blurMode ||
        latest.isLocked !== selectedVideo.isLocked ||
        latest.coinPrice !== selectedVideo.coinPrice ||
        latest.title !== selectedVideo.title ||
        latest.updatedAtMs !== selectedVideo.updatedAtMs)
    ) {
      setSelectedVideo(latest);
    }
  }, [videos, selectedVideo]);

  useEffect(() => {
    if (!selectedPrivateVideo) return;
    const latest = privateVideos.find((pv) => pv.id === selectedPrivateVideo.id);
    if (
      latest &&
      (latest.coinPrice !== selectedPrivateVideo.coinPrice ||
        latest.title !== selectedPrivateVideo.title ||
        latest.videoUrl !== selectedPrivateVideo.videoUrl ||
        latest.freePreviewSeconds !== selectedPrivateVideo.freePreviewSeconds ||
        latest.updatedAtMs !== selectedPrivateVideo.updatedAtMs)
    ) {
      setSelectedPrivateVideo(latest);
    }
  }, [privateVideos, selectedPrivateVideo]);

  // Real Smart Chat & Request participant ID
  const myChatParticipantId = React.useMemo(() => {
    if (isAdminLoggedIn) return 'admin-suzika';
    if (userProfile.isLoggedIn && userProfile.phone) {
      const digits = normalizePhoneDigits(userProfile.phone);
      return `user-${digits || userProfile.phone}`;
    }
    try {
      const existing = localStorage.getItem('suzika_guest_visitor_id_v1');
      if (existing) return existing;
      const created = `guest-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      localStorage.setItem('suzika_guest_visitor_id_v1', created);
      return created;
    } catch {
      return 'guest-visitor';
    }
  }, [isAdminLoggedIn, userProfile.isLoggedIn, userProfile.phone]);

  // Scoped real-time Smart Chat & online presence listeners:
  // Guests/users only sync their own DM room + community (~2-15 KB instead of 3.2 MB global history).
  useEffect(() => {
    let active = true;
    let unsubSmartChatMsgs: (() => void) | null = null;
    let unsubSmartChatStatuses: (() => void) | null = null;
    let unsubAdminStatus: (() => void) | null = null;

    const timer = window.setTimeout(() => {
      if (!active) return;

      const smartChatMsgsQ = isAdminLoggedIn
        ? query(
            collection(db, 'smartChatMessages'),
            orderBy('createdAtMs', 'desc'),
            limit(50)
          )
        : query(
            collection(db, 'smartChatMessages'),
            where('roomId', 'in', [`dm-${myChatParticipantId}`, 'community']),
            limit(120)
          );

      unsubSmartChatMsgs = onSnapshot(
        smartChatMsgsQ,
        (snapshot) => {
          if (!active) return;
          const list = snapshot.docs.map((d) => d.data() as SmartChatMessage);
          list.sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
          setSmartChatMessages(list);
          setAiReplyingRoomId((currentRoom) => {
            if (!currentRoom) return null;
            const latestAdmin = [...list]
              .reverse()
              .find((m) => m.roomId === currentRoom && m.senderRole === 'admin');
            const latestUser = [...list]
              .reverse()
              .find((m) => m.roomId === currentRoom && m.senderRole === 'user');
            if (
              latestAdmin &&
              (!latestUser || (latestAdmin.createdAtMs || 0) >= (latestUser.createdAtMs || 0))
            ) {
              setAiReplyError(null);
              return null;
            }
            return currentRoom;
          });
        },
        (err) => console.warn(err)
      );

      const smartStatusQ = query(
        collection(db, 'smartChatStatus'),
        orderBy('lastSeenAtMs', 'desc'),
        limit(25)
      );

      unsubSmartChatStatuses = onSnapshot(
        smartStatusQ,
        (snapshot) => {
          if (!active) return;
          const recentList = snapshot.docs.map(
            (d) => ({ ...d.data(), id: d.id } as SmartChatParticipantStatus)
          );
          setSmartChatStatuses((prev) => {
            const adminDoc = prev.find((p) => p.id === 'admin-suzika');
            const map = new Map<string, SmartChatParticipantStatus>();
            recentList.forEach((s) => map.set(s.id, s));
            if (adminDoc && !map.has('admin-suzika')) {
              map.set('admin-suzika', adminDoc);
            }
            return Array.from(map.values());
          });
        },
        (err) => console.warn(err)
      );

      unsubAdminStatus = onSnapshot(
        doc(db, 'smartChatStatus', 'admin-suzika'),
        (docSnap) => {
          if (!active || !docSnap.exists()) return;
          const adminStatus = {
            ...docSnap.data(),
            id: docSnap.id,
          } as SmartChatParticipantStatus;
          setSmartChatStatuses((prev) => [
            adminStatus,
            ...prev.filter((s) => s.id !== 'admin-suzika'),
          ]);
        },
        (err) => console.warn(err)
      );
    }, 650);

    return () => {
      active = false;
      window.clearTimeout(timer);
      unsubSmartChatMsgs?.();
      unsubSmartChatStatuses?.();
      unsubAdminStatus?.();
    };
  }, [isAdminLoggedIn, myChatParticipantId]);

  // Scoped Registered Users & Coin Recharge Listeners (Admin sees all; logged-in user sees only own doc/requests; guests fetch 0)
  useEffect(() => {
    let active = true;
    const unsubs: Array<() => void> = [];

    if (isAdminLoggedIn) {
      let regFlushTimer: number | null = null;
      let pendingRegList: UserAccount[] | null = null;
      unsubs.push(
        onSnapshot(
          query(collection(db, 'registeredUsers'), orderBy('createdAtMs', 'desc'), limit(300)),
          (snapshot) => {
            if (!active) return;
            if (!snapshot.empty || !snapshot.metadata.fromCache) {
              const list = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as UserAccount));
              list.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
              if (!pendingRegList) {
                pendingRegList = list;
                setRegisteredUsers(list);
              } else {
                pendingRegList = list;
                if (regFlushTimer !== null) window.clearTimeout(regFlushTimer);
                regFlushTimer = window.setTimeout(() => {
                  regFlushTimer = null;
                  if (active && pendingRegList) {
                    setRegisteredUsers(pendingRegList);
                  }
                }, 350);
              }
            }
          },
          (err) => console.warn(err)
        )
      );

      let guestFlushTimer: number | null = null;
      let pendingGuestList: GuestVisitor[] | null = null;
      let guestInitialApplied = false;
      unsubs.push(
        onSnapshot(
          query(collection(db, 'guestVisitors'), orderBy('lastActiveAtMs', 'desc'), limit(200)),
          (snapshot) => {
            if (!active) return;
            const list = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as GuestVisitor));
            list.sort((a, b) => (b.lastActiveAtMs || 0) - (a.lastActiveAtMs || 0));
            if (!guestInitialApplied) {
              guestInitialApplied = true;
              setGuestVisitors(list);
              return;
            }
            pendingGuestList = list;
            if (guestFlushTimer === null) {
              guestFlushTimer = window.setTimeout(() => {
                guestFlushTimer = null;
                if (active && pendingGuestList) {
                  setGuestVisitors(pendingGuestList);
                }
              }, 700);
            }
          },
          (err) => console.warn(err)
        )
      );

      unsubs.push(() => {
        if (regFlushTimer !== null) window.clearTimeout(regFlushTimer);
        if (guestFlushTimer !== null) window.clearTimeout(guestFlushTimer);
      });

      unsubs.push(
        onSnapshot(
          query(collection(db, 'coinRechargeRequests'), orderBy('createdAtMs', 'desc'), limit(100)),
          (snapshot) => {
            if (!active) return;
            const cloudReqs = snapshot.docs.map((d) => d.data() as CoinRechargeRequest);
            cloudReqs.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
            setCoinRechargeRequests(cloudReqs);
          },
          (err) => console.warn(err)
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'paymentNumberRequests'), limit(100)),
          (snapshot) => {
            if (!active) return;
            const list = snapshot.docs.map((d) => d.data() as PaymentNumberRequest);
            list.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
            setPaymentNumberRequests(list);
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'paymentNumberRequests');
          }
        )
      );
    } else if (userProfile.isLoggedIn && userProfile.phone) {
      const digits = normalizePhoneDigits(userProfile.phone);
      const userId = `user-${digits || userProfile.phone}`;
      unsubs.push(
        onSnapshot(doc(db, 'registeredUsers', userId), (docSnap) => {
          if (!active || !docSnap.exists()) return;
          const ownAcc = docSnap.data() as UserAccount;
          setRegisteredUsers((prev) => {
            const others = prev.filter((u) => u.id !== ownAcc.id && u.phone !== ownAcc.phone);
            return [ownAcc, ...others];
          });
        }, (err) => console.warn(err))
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'coinRechargeRequests'), where('userId', '==', userId)),
          (snapshot) => {
            if (!active) return;
            const ownReqs = snapshot.docs.map((d) => d.data() as CoinRechargeRequest);
            ownReqs.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
            setCoinRechargeRequests(ownReqs);
          },
          (err) => console.warn(err)
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'paymentNumberRequests'), where('requesterId', '==', userId), limit(50)),
          (snapshot) => {
            if (!active) return;
            const ownNumReqs = snapshot.docs.map((d) => d.data() as PaymentNumberRequest);
            ownNumReqs.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
            setPaymentNumberRequests(ownNumReqs);
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'paymentNumberRequests');
          }
        )
      );
    } else if (myChatParticipantId) {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'paymentNumberRequests'),
            where('requesterId', '==', myChatParticipantId),
            limit(30)
          ),
          (snapshot) => {
            if (!active) return;
            const guestNumReqs = snapshot.docs.map((d) => d.data() as PaymentNumberRequest);
            guestNumReqs.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
            setPaymentNumberRequests(guestNumReqs);
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'paymentNumberRequests');
          }
        )
      );
    }

    return () => {
      active = false;
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [isAdminLoggedIn, userProfile.isLoggedIn, userProfile.phone, myChatParticipantId]);

  // Real-time sync of per-device quota & 1-account-per-device binding from Firestore
  useEffect(() => {
    if (!deviceId) return;
    const unsub = onSnapshot(
      doc(db, 'deviceChatQuotas', deviceId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as DeviceChatQuotaDoc;
        setCloudDeviceQuota(data);
        if (typeof data.guestSmsUsed === 'number') {
          setGuestSmsUsed((prev) => {
            const next = Math.max(prev, data.guestSmsUsed || 0);
            saveStoredGuestSmsUsed(next);
            return next;
          });
        }
        if (typeof data.accountFreeSmsUsed === 'number') {
          setAccountFreeSmsUsed((prev) => {
            const next = Math.max(prev, data.accountFreeSmsUsed || 0);
            saveStoredAccountFreeSmsUsed(next, data.boundUserId);
            return next;
          });
        }
        if (data.boundUserId && data.boundPhone) {
          saveStoredDeviceBoundAccount({
            userId: data.boundUserId,
            phone: data.boundPhone,
            phoneDigits: data.boundPhoneDigits || normalizePhoneDigits(data.boundPhone),
            name: data.boundName || '',
          });
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `deviceChatQuotas/${deviceId}`);
      }
    );
    return () => {
      try {
        unsub();
      } catch {}
    };
  }, [deviceId]);

  // Immediate IndexedDB hydration for Photos, Videos & Private Videos (async, non-blocking ~10ms)
  useEffect(() => {
    let mounted = true;
    Promise.all([
      getAllPersistentPhotos(),
      getAllPersistentVideos(),
      getAllPersistentPrivateVideos(),
    ])
      .then(([storedPhotos, storedVideos, storedPrivateVideos]) => {
        if (!mounted) return;

        const cleanPhotos = (storedPhotos || []).filter(
          (p) => isAuthenticUserPhoto(p) && typeof p.imageUrl === 'string' && p.imageUrl.trim() !== '' && !deletedPhotoIdsRef.current.has(p.id)
        );
        const cleanVideos = (storedVideos || []).filter(
          (v) => isAuthenticUserVideo(v) && !deletedVideoIdsRef.current.has(v.id)
        );
        const cleanPrivateVideos = (storedPrivateVideos || []).filter(
          (pv) => pv && pv.id && !deletedVideoIdsRef.current.has(pv.id)
        );

        if (cleanPhotos.length > 0) {
          setPhotos((prev) => {
            const map = new Map<string, PhotoItem>();
            prev.filter(isAuthenticUserPhoto).forEach((p) => map.set(p.id, p));
            cleanPhotos.forEach((p) => {
              const existing = map.get(p.id);
              if (!existing) {
                map.set(p.id, p);
              } else if (!existing.imageUrl && p.imageUrl) {
                map.set(p.id, { ...existing, imageUrl: p.imageUrl });
              }
            });
            const merged = Array.from(map.values());
            merged.sort(sortMediaNewestFirst);
            return merged;
          });
        }

        if (cleanVideos.length > 0) {
          setVideos((prev) => {
            const map = new Map<string, VideoItem>();
            prev.filter(isAuthenticUserVideo).forEach((v) => map.set(v.id, v));
            cleanVideos.forEach((v) => {
              const existing = map.get(v.id);
              if (!existing) {
                map.set(v.id, v);
              } else if (!existing.thumbnailUrl && v.thumbnailUrl) {
                map.set(v.id, { ...existing, thumbnailUrl: v.thumbnailUrl });
              }
            });
            const merged = Array.from(map.values());
            merged.sort(sortMediaNewestFirst);
            return merged;
          });
        }

        if (cleanPrivateVideos.length > 0) {
          setPrivateVideos((prev) => {
            const map = new Map<string, PrivateVideoItem>();
            prev.forEach((pv) => map.set(pv.id, pv));
            cleanPrivateVideos.forEach((pv) => {
              const existing = map.get(pv.id);
              if (!existing) {
                map.set(pv.id, pv);
              } else if (!existing.thumbnailUrl && pv.thumbnailUrl) {
                map.set(pv.id, { ...existing, thumbnailUrl: pv.thumbnailUrl });
              }
            });
            const merged = Array.from(map.values());
            merged.sort(sortMediaNewestFirst);
            return merged;
          });
        }
      })
      .catch(() => {});

    const preloadTimer = window.setTimeout(() => {
      if (!mounted) return;
      import('./views/GalleryView').catch(() => {});
      import('./views/VideoView').catch(() => {});
      import('./views/PrivateGalleryView').catch(() => {});
      import('./components/PhotoLightbox').catch(() => {});
      import('./components/VideoPlayerModal').catch(() => {});
    }, 150);

    return () => {
      mounted = false;
      window.clearTimeout(preloadTimer);
    };
  }, []);

  // Fast localStorage cache (only real photos with images; keeps full video/private lists)
  useEffect(() => {
    const t = window.setTimeout(() => {
      safeCachePhotosLight('zuzika_photos_v4', photos.filter(isAuthenticUserPhoto));
    }, 350);
    return () => window.clearTimeout(t);
  }, [photos]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const authVideos = videos.filter(isAuthenticUserVideo);
      safeCacheMediaLight('zuzika_videos_v4', authVideos, 60);
      if (authVideos.length > 0) {
        saveMultiplePersistentVideos(authVideos.map((video) => ({ video }))).catch(() => {});
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [videos]);

  useEffect(() => {
    try {
      localStorage.setItem('zuzika_comments_v1', JSON.stringify(comments));
    } catch (e) {
      console.warn('Storage quota', e);
    }
  }, [comments]);

  useEffect(() => {
    try {
      localStorage.setItem('zuzika_messages_v1', JSON.stringify(adminMessages));
    } catch (e) {
      console.warn('Storage quota', e);
    }
  }, [adminMessages]);

  useEffect(() => {
    try {
      localStorage.setItem('zuzika_profile_v1', JSON.stringify(userProfile));
    } catch (e) {
      console.warn('Storage quota', e);
    }
  }, [userProfile]);

  useEffect(() => {
    try {
      localStorage.setItem('zuzika_featured_app_link_v1', JSON.stringify(featuredAppLink));
    } catch {}
  }, [featuredAppLink]);

  useEffect(() => {
    try {
      localStorage.setItem('zuzika_banner_config_v1', JSON.stringify(bannerConfig));
    } catch (e) {
      console.warn('Storage quota', e);
    }
    syncAdMobConfig(bannerConfig);
    preloadShareLogoFile(bannerConfig.linkPreviewImageUrl).catch(() => {});
    if (typeof document !== 'undefined') {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://suzikacallpic-live.web.app';
      const isImoPath = typeof window !== 'undefined' && window.location.pathname.startsWith('/imo');
      const rawImg = (bannerConfig.linkPreviewImageUrl || '').trim();
      const ver = bannerConfig.linkPreviewUpdatedAt ? `?v=${bannerConfig.linkPreviewUpdatedAt}` : '';
      const resolvedOgImage = isImoPath
        ? `${origin}/link-preview-imo.jpg`
        : rawImg
        ? rawImg.startsWith('data:')
          ? `${origin}/api/og-preview.jpg${ver}`
          : rawImg
        : `${origin}/link-preview-v5.jpg${ver}`;
      const ogTitle = (bannerConfig.linkPreviewTitle || '').trim() || 'SUZIKA Call Pic – HD Photo Gallery & Video Reels';
      const ogDesc = (bannerConfig.linkPreviewDescription || '').trim() || 'SUZIKA Call Pic — Explore our HD photo gallery, full-screen video reels, and vibrant creator community right on your mobile or desktop.';

      const setMeta = (selector: string, attr: string, value: string) => {
        const el = document.querySelector(selector);
        if (el) el.setAttribute(attr, value);
      };
      setMeta('meta[property="og:image"]', 'content', resolvedOgImage);
      setMeta('meta[property="og:image:secure_url"]', 'content', resolvedOgImage);
      setMeta('meta[name="twitter:image"]', 'content', resolvedOgImage);
      setMeta('link[rel="image_src"]', 'href', resolvedOgImage);
      setMeta('meta[property="og:title"]', 'content', ogTitle);
      setMeta('meta[name="twitter:title"]', 'content', ogTitle);
      setMeta('meta[property="og:description"]', 'content', ogDesc);
      setMeta('meta[name="twitter:description"]', 'content', ogDesc);
    }
  }, [bannerConfig]);

  // Trigger App Open Ad on foreground resume inside Android APK when enabled
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        showAppOpenAdIfEnabled(bannerConfig);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [bannerConfig]);

  // Dismiss HTML startup splash immediately once React mounts
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      if (typeof window !== 'undefined' && typeof (window as any).__dismissSuzikaSplash === 'function') {
        (window as any).__dismissSuzikaSplash();
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (currentTab === 'admin' && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('suzika-force-live-sync'));
    }
  }, [currentTab]);

  // Keep Browser Tab & OpenGraph title consistent across Home, Gallery, Videos, Comments, and Profile
  useEffect(() => {
    const tabTitleMap: Record<TabType, string> = {
      home: 'SUZIKA Call Pic',
      gallery: 'SUZIKA Call Pic — Photo Gallery',
      videos: 'SUZIKA Call Pic — Video Reels',
      private: 'SUZIKA Call Pic — Private VIP 18+',
      comments: 'SUZIKA Call Pic — Community',
      profile: 'SUZIKA Call Pic — Profile',
      admin: 'SUZIKA Call Pic — Admin Control',
    };
    const nextTitle = tabTitleMap[currentTab] || 'SUZIKA Call Pic';
    if (typeof document !== 'undefined') {
      document.title = nextTitle;
    }
  }, [currentTab]);

  // Auto-show Web App / Android APK Download Popup 4 seconds after entering website
  useEffect(() => {
    if (currentTab === 'admin') return;
    if (!shouldShowAndroidApkPopup(bannerConfig)) return;

    const timer = setTimeout(() => {
      if (shouldShowAndroidApkPopup(bannerConfig)) {
        setIsInstallModalOpen(true);
        try {
          sessionStorage.setItem('zuzika_apk_popup_session_dismissed', 'true');
        } catch {}
      }
    }, 4000);

    return () => clearTimeout(timer);
  }, [currentTab, bannerConfig?.showInstallPopup, bannerConfig?.mobileAppInstallUrl, bannerConfig?.apkPopupCooldownDays]);

  // Listen to branded/sponsor banner slot actions (APK install or tab navigation)
  useEffect(() => {
    const handleOpenInstall = () => setIsInstallModalOpen(true);
    const handleNavTab = (e: Event) => {
      const detail = (e as CustomEvent<TabType>).detail;
      if (detail) setCurrentTab(detail);
    };
    window.addEventListener('suzika-open-install-modal', handleOpenInstall);
    window.addEventListener('suzika-navigate-tab', handleNavTab);
    return () => {
      window.removeEventListener('suzika-open-install-modal', handleOpenInstall);
      window.removeEventListener('suzika-navigate-tab', handleNavTab);
    };
  }, []);

  // 5-Minute Active App Usage Full-Screen Video / Interstitial Ad Timer
  useEffect(() => {
    const isTimedEnabled = bannerConfig.enableTimedFullscreenAd !== false && bannerConfig.enableAds !== false;
    if (!isTimedEnabled || currentTab === 'admin') return;

    const intervalSeconds = Math.max(60, Number(bannerConfig.timedAdIntervalMinutes ?? 5) * 60);

    const tick = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (isTimedAdOpen || rewardedAdTarget || pendingInterstitialAd || pendingDownloadAd) return;

      activeUsageSecondsRef.current += 1;

      if (activeUsageSecondsRef.current >= intervalSeconds) {
        // Never interrupt while actively playing a video, viewing lightbox, or uploading
        if (selectedVideo || selectedPhoto || isUploadOpen || isInstallModalOpen || pendingInterstitialAd || pendingDownloadAd) {
          return;
        }

        activeUsageSecondsRef.current = 0;
        triggerTimedNativeInterstitial(bannerConfig).then((handledByNative) => {
          if (!handledByNative) {
            setIsTimedAdOpen(true);
          }
        });
      }
    }, 1000);

    return () => window.clearInterval(tick);
  }, [
    currentTab,
    bannerConfig,
    isTimedAdOpen,
    rewardedAdTarget,
    pendingInterstitialAd,
    pendingDownloadAd,
    selectedVideo,
    selectedPhoto,
    isUploadOpen,
    isInstallModalOpen,
  ]);

  const handleOneTapInstallOrModal = async () => {
    if (isInstallable) {
      const accepted = await handleTriggerPwaInstall();
      if (accepted) return;
    }
    setIsInstallModalOpen(true);
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem('zuzika_registered_users_v1', JSON.stringify(registeredUsers.slice(0, 100)));
      } catch {}
    }, 900);
    return () => window.clearTimeout(t);
  }, [registeredUsers]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      safeCacheMediaLight('zuzika_private_videos_v1', privateVideos, 150);
    }, 350);
    return () => window.clearTimeout(t);
  }, [privateVideos]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem('zuzika_coin_requests_v1', JSON.stringify(coinRechargeRequests.slice(0, 100)));
      } catch {}
    }, 900);
    return () => window.clearTimeout(t);
  }, [coinRechargeRequests]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem('zuzika_payment_num_requests_v1', JSON.stringify(paymentNumberRequests.slice(0, 100)));
      } catch {}
    }, 900);
    return () => window.clearTimeout(t);
  }, [paymentNumberRequests]);

  // Live sync logged-in user's coin balance and unlocked private videos from registeredUsers (Cloud Firestore)
  useEffect(() => {
    if (!userProfile.isLoggedIn || !userProfile.phone) return;
    const cleanPhoneDigits = userProfile.phone.replace(/[^0-9]/g, '');
    const matched = registeredUsers.find(
      (u) => u.phone === userProfile.phone || (cleanPhoneDigits && u.id === `user-${cleanPhoneDigits}`)
    );
    if (!matched) return;

    const cloudCoins = typeof matched.coins === 'number' ? matched.coins : 0;
    const cloudFreeSmsUsed = typeof matched.freeSmsUsed === 'number' ? matched.freeSmsUsed : 0;
    const cloudUnlocked = Array.isArray(matched.unlockedPrivateVideoIds) ? matched.unlockedPrivateVideoIds : [];
    const currentUnlocked = Array.isArray(userProfile.unlockedPrivateVideoIds) ? userProfile.unlockedPrivateVideoIds : [];
    const sameUnlocked =
      cloudUnlocked.length === currentUnlocked.length &&
      cloudUnlocked.every((id) => currentUnlocked.includes(id));

    if (
      cloudCoins !== (userProfile.coins || 0) ||
      cloudFreeSmsUsed > (userProfile.freeSmsUsed || 0) ||
      !sameUnlocked
    ) {
      const mergedFree = Math.max(userProfile.freeSmsUsed || 0, cloudFreeSmsUsed);
      setAccountFreeSmsUsed((prev) => Math.max(prev, mergedFree));
      saveStoredAccountFreeSmsUsed(mergedFree, matched.id);
      setUserProfile((prev) => ({
        ...prev,
        coins: cloudCoins,
        freeSmsUsed: mergedFree,
        unlockedPrivateVideoIds: Array.from(new Set([...(prev.unlockedPrivateVideoIds || []), ...cloudUnlocked])),
      }));
    }
  }, [registeredUsers, userProfile.isLoggedIn, userProfile.phone]);

  // User Login & Registration Handler (Enforces 1 Account Per Device + preserves Coins, Free SMS & Unlocked Videos)
  const handleUserLogin = (name: string, phone: string, avatarUrl?: string): UserLoginResult => {
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    const digits = normalizePhoneDigits(cleanPhone);
    const avatarInitial = cleanName.charAt(0).toUpperCase() || 'U';
    const userId = `user-${digits || Date.now()}`;

    // Enforce 1-Account-Per-Device: reject creating/switching to a different account on the same device
    const currentBound = resolveDeviceBoundAccount(deviceId, cloudDeviceQuota, registeredUsers);
    if (
      currentBound &&
      currentBound.userId !== userId &&
      (!digits || currentBound.phoneDigits !== digits)
    ) {
      return {
        ok: false,
        error: `এই ডিভাইসে ইতিমধ্যেই একটি অ্যাকাউন্ট খোলা আছে (${currentBound.phone})। এক ডিভাইসে একটির বেশি অ্যাকাউন্ট খোলা যাবে না!`,
        boundAccount: currentBound,
      };
    }

    const existingAccount = registeredUsers.find(
      (u) => u.id === userId || u.phone === cleanPhone || (digits && normalizePhoneDigits(u.phone) === digits)
    );
    const preservedCoins = typeof existingAccount?.coins === 'number' ? existingAccount.coins : (userProfile.coins || 0);
    const preservedFreeSmsUsed = Math.max(
      typeof existingAccount?.freeSmsUsed === 'number' ? existingAccount.freeSmsUsed : 0,
      getStoredAccountFreeSmsUsed(userId),
      cloudDeviceQuota?.accountFreeSmsUsed || 0,
      userProfile.isLoggedIn && userProfile.phone === cleanPhone ? (userProfile.freeSmsUsed || 0) : 0
    );
    const preservedUnlocked = Array.isArray(existingAccount?.unlockedPrivateVideoIds)
      ? existingAccount.unlockedPrivateVideoIds
      : (userProfile.unlockedPrivateVideoIds || []);

    const now = Date.now();
    const createdAtMs = existingAccount?.createdAtMs && existingAccount.createdAtMs > 0
      ? existingAccount.createdAtMs
      : now;
    const formattedJoinedDate = formatExactDateTime(createdAtMs);

    const updatedProfile: UserProfile = {
      ...userProfile,
      name: cleanName,
      phone: cleanPhone,
      avatarUrl: avatarUrl || existingAccount?.avatarUrl || '',
      avatarText: avatarInitial,
      joinedDate: formattedJoinedDate,
      isLoggedIn: true,
      likedPhotoIds: Array.isArray(userProfile.likedPhotoIds) ? userProfile.likedPhotoIds : [],
      likedVideoIds: Array.isArray(userProfile.likedVideoIds) ? userProfile.likedVideoIds : [],
      coins: preservedCoins,
      freeSmsUsed: preservedFreeSmsUsed,
      deviceId,
      unlockedPrivateVideoIds: preservedUnlocked,
    };
    setUserProfile(updatedProfile);
    setAccountFreeSmsUsed(preservedFreeSmsUsed);
    saveStoredAccountFreeSmsUsed(preservedFreeSmsUsed, userId);

    const lockedGuestUsed = Math.max(guestSmsUsed, GUEST_FREE_SMS_LIMIT);
    setGuestSmsUsed(lockedGuestUsed);
    saveStoredGuestSmsUsed(lockedGuestUsed);

    const boundPayload: StoredDeviceBoundAccount = {
      userId,
      phone: cleanPhone,
      phoneDigits: digits,
      name: cleanName,
    };
    saveStoredDeviceBoundAccount(boundPayload);

    const quotaDoc: DeviceChatQuotaDoc = {
      deviceId,
      boundUserId: userId,
      boundPhone: cleanPhone,
      boundPhoneDigits: digits,
      boundName: cleanName,
      guestSmsUsed: lockedGuestUsed,
      accountFreeSmsUsed: preservedFreeSmsUsed,
      updatedAtMs: now,
    };
    setCloudDeviceQuota(quotaDoc);
    setDoc(doc(db, 'deviceChatQuotas', deviceId), cleanFirestoreDoc(quotaDoc), { merge: true }).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, `deviceChatQuotas/${deviceId}`);
    });

    const userAcc: UserAccount = {
      id: userId,
      name: cleanName,
      phone: cleanPhone,
      avatarUrl: avatarUrl || existingAccount?.avatarUrl || '',
      avatarText: avatarInitial,
      joinedDate: formattedJoinedDate,
      createdAtMs,
      isActive: true,
      lastActiveAtMs: now,
      likedPhotoIds: updatedProfile.likedPhotoIds,
      likedVideoIds: updatedProfile.likedVideoIds,
      coins: preservedCoins,
      freeSmsUsed: preservedFreeSmsUsed,
      deviceId,
      unlockedPrivateVideoIds: preservedUnlocked,
    };

    setRegisteredUsers((prev) => {
      const filtered = prev.filter((u) => u.phone !== cleanPhone && u.id !== userId);
      const next = [userAcc, ...filtered];
      next.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      return next;
    });

    // Reliable dual write (Firestore SDK + REST fallback) so new accounts ALWAYS sync to Admin
    saveDocToFirestoreReliable('registeredUsers', userId, cleanFirestoreDoc(userAcc)).catch((err) => console.warn(err));

    // Remove anonymous guest entry if this browser just registered/logged in
    try {
      const guestId = localStorage.getItem('suzika_guest_visitor_id_v1');
      if (guestId) {
        setGuestVisitors((prev) => prev.filter((g) => g.id !== guestId));
        deleteDoc(doc(db, 'guestVisitors', guestId)).catch(() => {});
      }
      localStorage.setItem(`zuzika_presence_${userId}`, String(now));
    } catch {}

    setNotifications((prev) => [
      {
        id: `notif-${now}`,
        type: 'comment',
        title: 'লগইন সফল হয়েছে!',
        message: `স্বাগতম ${cleanName}! আপনার একাউন্ট সক্রিয় হয়েছে। (ব্যালেন্স: ${preservedCoins} Coins)`,
        time: formatExactDateTime(now),
      },
      ...prev,
    ]);

    if (currentTab === 'profile') {
      setCurrentTab('home');
    }

    return { ok: true, boundAccount: boundPayload };
  };

  // Live presence tracking for Logged-in Users: Active ONLY while actively using the app; marks Offline on hide/close
  useEffect(() => {
    if (!userProfile.isLoggedIn || !userProfile.phone) return;
    const digits = normalizePhoneDigits(userProfile.phone);
    const userId = `user-${digits || userProfile.phone}`;
    const restUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/registeredUsers/${encodeURIComponent(userId)}?updateMask.fieldPaths=isActive&updateMask.fieldPaths=lastActiveAtMs`;

    let markedActive: boolean | null = null;
    let lastPingAt = 0;

    const markOnline = (force = false) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && markedActive === true && now - lastPingAt < 30_000) return;
      markedActive = true;
      lastPingAt = now;

      setRegisteredUsers((prev) =>
        prev.map((u) =>
          u.id === userId || u.phone === userProfile.phone
            ? { ...u, isActive: true, lastActiveAtMs: now }
            : u
        )
      );
      setDoc(
        doc(db, 'registeredUsers', userId),
        cleanFirestoreDoc({
          id: userId,
          name: userProfile.name || 'SUZIKA User',
          phone: userProfile.phone,
          avatarUrl: userProfile.avatarUrl || '',
          avatarText: userProfile.avatarText || (userProfile.name?.charAt(0).toUpperCase() || 'U'),
          isActive: true,
          lastActiveAtMs: now,
        }),
        { merge: true }
      ).catch(() => {});
    };

    const markOffline = () => {
      const now = Date.now();
      if (markedActive === false && now - lastPingAt < 2000) return;
      markedActive = false;
      lastPingAt = now;

      setRegisteredUsers((prev) =>
        prev.map((u) =>
          u.id === userId || u.phone === userProfile.phone
            ? { ...u, isActive: false, lastActiveAtMs: now }
            : u
        )
      );
      setDoc(
        doc(db, 'registeredUsers', userId),
        { isActive: false, lastActiveAtMs: now },
        { merge: true }
      ).catch(() => {});

      if (typeof fetch === 'function') {
        fetch(restUrl, {
          method: 'PATCH',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: {
              isActive: { booleanValue: false },
              lastActiveAtMs: { integerValue: String(now) },
            },
          }),
        }).catch(() => {});
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        markOnline(true);
      } else {
        markOffline();
      }
    };

    const handlePageShow = () => markOnline(true);
    const handleFocus = () => markOnline(false);
    const handleActivity = () => markOnline(false);

    markOnline(true);

    const heartbeatTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        markOnline(false);
      }
    }, 35_000);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pointerdown', handleActivity, { passive: true });
    window.addEventListener('pagehide', markOffline);
    window.addEventListener('beforeunload', markOffline);

    return () => {
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pointerdown', handleActivity);
      window.removeEventListener('pagehide', markOffline);
      window.removeEventListener('beforeunload', markOffline);
      if (markedActive === true) {
        markOffline();
      }
    };
  }, [userProfile.isLoggedIn, userProfile.phone]);

  // Live presence tracking for Guest / Anonymous Visitors (users without an account)
  useEffect(() => {
    if (userProfile.isLoggedIn || isAdminLoggedIn || currentTab === 'admin') return;

    let guestId = '';
    let firstSeenAtMs = Date.now();
    let visitCount = 1;
    try {
      const existingId = localStorage.getItem('suzika_guest_visitor_id_v1');
      if (existingId) {
        guestId = existingId;
      } else {
        guestId = `guest-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        localStorage.setItem('suzika_guest_visitor_id_v1', guestId);
      }
      const savedFirst = Number(localStorage.getItem('suzika_guest_first_seen_v1') || '0');
      if (savedFirst > 0) {
        firstSeenAtMs = savedFirst;
      } else {
        localStorage.setItem('suzika_guest_first_seen_v1', String(firstSeenAtMs));
      }
      const prevVisits = Number(localStorage.getItem('suzika_guest_visits_v1') || '0');
      if (sessionStorage.getItem('suzika_guest_session_counted') !== '1') {
        visitCount = prevVisits + 1;
        localStorage.setItem('suzika_guest_visits_v1', String(visitCount));
        sessionStorage.setItem('suzika_guest_session_counted', '1');
      } else {
        visitCount = Math.max(1, prevVisits);
      }
    } catch {
      guestId = `guest-${Date.now()}`;
    }

    const { device, platform } = detectVisitorDevice();
    const restUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/guestVisitors/${encodeURIComponent(guestId)}?updateMask.fieldPaths=isActive&updateMask.fieldPaths=lastActiveAtMs`;

    let markedActive: boolean | null = null;
    let lastPingAt = 0;

    const markGuestOnline = (force = false) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && markedActive === true && now - lastPingAt < 30_000) return;
      markedActive = true;
      lastPingAt = now;

      const docPayload: GuestVisitor = {
        id: guestId,
        device,
        platform,
        currentTab,
        isActive: true,
        firstSeenAtMs,
        lastActiveAtMs: now,
        visitCount,
      };
      setDoc(doc(db, 'guestVisitors', guestId), cleanFirestoreDoc(docPayload), { merge: true }).catch(() => {});
    };

    const markGuestOffline = () => {
      const now = Date.now();
      if (markedActive === false && now - lastPingAt < 2000) return;
      markedActive = false;
      lastPingAt = now;

      setDoc(
        doc(db, 'guestVisitors', guestId),
        { isActive: false, lastActiveAtMs: now },
        { merge: true }
      ).catch(() => {});

      if (typeof fetch === 'function') {
        fetch(restUrl, {
          method: 'PATCH',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: {
              isActive: { booleanValue: false },
              lastActiveAtMs: { integerValue: String(now) },
            },
          }),
        }).catch(() => {});
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') markGuestOnline(true);
      else markGuestOffline();
    };
    const handleFocus = () => markGuestOnline(false);
    const handleActivity = () => markGuestOnline(false);

    markGuestOnline(true);

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') markGuestOnline(false);
    }, 35_000);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pageshow', handleFocus);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pointerdown', handleActivity, { passive: true });
    window.addEventListener('pagehide', markGuestOffline);
    window.addEventListener('beforeunload', markGuestOffline);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pageshow', handleFocus);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pointerdown', handleActivity);
      window.removeEventListener('pagehide', markGuestOffline);
      window.removeEventListener('beforeunload', markGuestOffline);
      if (markedActive === true) {
        markGuestOffline();
      }
    };
  }, [userProfile.isLoggedIn, isAdminLoggedIn, currentTab]);

  const suzikaOfficialName = (bannerConfig.suzikaOfficialName || '').trim() || 'SUZIKA Official';
  const suzikaOfficialAvatarUrl =
    (bannerConfig.suzikaOfficialAvatarUrl || '').trim() ||
    (bannerConfig.linkPreviewImageUrl || '').trim() ||
    (photos[0]?.imageUrl || '').trim() ||
    '/pwa-192x192.png';

  useEffect(() => {
    const shouldTrackStatus = isAdminLoggedIn || userProfile.isLoggedIn || isSmartChatOpen;
    if (!shouldTrackStatus) return;

    const myName = isAdminLoggedIn
      ? suzikaOfficialName
      : userProfile.isLoggedIn && userProfile.name?.trim()
      ? userProfile.name.trim()
      : 'Guest Visitor';
    const myRole: 'admin' | 'user' = isAdminLoggedIn ? 'admin' : 'user';

    const syncChatOnline = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      setDoc(
        doc(db, 'smartChatStatus', myChatParticipantId),
        cleanFirestoreDoc({
          id: myChatParticipantId,
          name: myName,
          avatarUrl: isAdminLoggedIn ? suzikaOfficialAvatarUrl : userProfile.avatarUrl || '',
          avatarText: isAdminLoggedIn
            ? suzikaOfficialName.charAt(0).toUpperCase() || 'S'
            : userProfile.avatarText || myName.charAt(0).toUpperCase() || 'U',
          role: myRole,
          isOnline: true,
          lastSeenAtMs: now,
        }),
        { merge: true }
      ).catch(() => {});
    };

    const syncChatOffline = () => {
      const now = Date.now();
      setDoc(
        doc(db, 'smartChatStatus', myChatParticipantId),
        {
          isOnline: false,
          lastSeenAtMs: now,
          typingInRoom: '',
          typingUpdatedAtMs: 0,
        },
        { merge: true }
      ).catch(() => {});
    };

    syncChatOnline();
    const timer = window.setInterval(syncChatOnline, 45_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncChatOnline();
      else syncChatOffline();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', syncChatOffline);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', syncChatOffline);
      syncChatOffline();
    };
  }, [
    myChatParticipantId,
    isAdminLoggedIn,
    suzikaOfficialName,
    suzikaOfficialAvatarUrl,
    userProfile.isLoggedIn,
    userProfile.name,
    userProfile.avatarUrl,
    userProfile.avatarText,
    isSmartChatOpen,
  ]);

  const smartChatUnreadCount = React.useMemo(() => {
    if (isAdminLoggedIn) {
      return smartChatMessages.filter(
        (m) => m.senderRole !== 'admin' && m.readByAdmin !== true
      ).length;
    }
    const dmRoomId = `dm-${myChatParticipantId}`;
    return smartChatMessages.filter(
      (m) =>
        m.roomId === dmRoomId &&
        m.senderRole === 'admin' &&
        m.readByUser !== true
    ).length;
  }, [isAdminLoggedIn, smartChatMessages, myChatParticipantId]);

  const chatQuotaStatus = React.useMemo<ChatQuotaStatus>(() => {
    if (isAdminLoggedIn) {
      return { tier: 'admin' };
    }

    if (!userProfile.isLoggedIn || !userProfile.phone) {
      const effectiveGuestUsed = Math.max(
        guestSmsUsed,
        cloudDeviceQuota?.guestSmsUsed || 0,
        deviceBoundAccount ? GUEST_FREE_SMS_LIMIT : 0
      );
      if (effectiveGuestUsed >= GUEST_FREE_SMS_LIMIT) {
        return {
          tier: 'guest_limit_reached',
          used: GUEST_FREE_SMS_LIMIT,
          limit: GUEST_FREE_SMS_LIMIT,
          remaining: 0,
          hasBoundAccount: Boolean(deviceBoundAccount),
          boundPhone: deviceBoundAccount?.phone,
        };
      }
      return {
        tier: 'guest_free',
        used: effectiveGuestUsed,
        limit: GUEST_FREE_SMS_LIMIT,
        remaining: Math.max(0, GUEST_FREE_SMS_LIMIT - effectiveGuestUsed),
      };
    }

    const digits = normalizePhoneDigits(userProfile.phone);
    const userId = `user-${digits || userProfile.phone}`;
    const matchedUser = registeredUsers.find(
      (u) => u.id === userId || u.phone === userProfile.phone
    );
    const effectiveFreeUsed = Math.max(
      userProfile.freeSmsUsed || 0,
      matchedUser?.freeSmsUsed || 0,
      accountFreeSmsUsed,
      cloudDeviceQuota?.accountFreeSmsUsed || 0
    );
    const currentCoins = Math.max(0, Number(userProfile.coins ?? matchedUser?.coins ?? 0) || 0);

    if (effectiveFreeUsed < ACCOUNT_FREE_SMS_LIMIT) {
      return {
        tier: 'account_free',
        used: effectiveFreeUsed,
        limit: ACCOUNT_FREE_SMS_LIMIT,
        remaining: Math.max(0, ACCOUNT_FREE_SMS_LIMIT - effectiveFreeUsed),
        coins: currentCoins,
        costPerSms: COIN_COST_PER_SMS,
      };
    }

    if (currentCoins < COIN_COST_PER_SMS) {
      return {
        tier: 'account_no_coins',
        used: effectiveFreeUsed,
        limit: ACCOUNT_FREE_SMS_LIMIT,
        coins: currentCoins,
        costPerSms: COIN_COST_PER_SMS,
      };
    }

    return {
      tier: 'account_paid',
      used: effectiveFreeUsed,
      limit: ACCOUNT_FREE_SMS_LIMIT,
      coins: currentCoins,
      costPerSms: COIN_COST_PER_SMS,
    };
  }, [
    isAdminLoggedIn,
    userProfile.isLoggedIn,
    userProfile.phone,
    userProfile.coins,
    userProfile.freeSmsUsed,
    guestSmsUsed,
    accountFreeSmsUsed,
    cloudDeviceQuota,
    deviceBoundAccount,
    registeredUsers,
  ]);

  const chatBillingRef = React.useRef({
    guestSmsUsed,
    accountFreeSmsUsed,
    cloudDeviceQuota,
    deviceBoundAccount,
    userProfile,
    registeredUsers,
  });
  chatBillingRef.current = {
    guestSmsUsed,
    accountFreeSmsUsed,
    cloudDeviceQuota,
    deviceBoundAccount,
    userProfile,
    registeredUsers,
  };

  const handleSendSmartChatMessage = React.useCallback(
    async ({
      roomId,
      text,
      imageUrl,
    }: {
      roomId: string;
      text: string;
      imageUrl?: string;
    }): Promise<boolean> => {
      const now = Date.now();
      const dedupSig = `${roomId}::${text.trim()}::${imageUrl ? imageUrl.slice(0, 48) : ''}`;
      if (
        recentChatSendSigRef.current.sig === dedupSig &&
        now - recentChatSendSigRef.current.ts < 1500
      ) {
        return true;
      }

      // Enforce 5-guest SMS -> Account Required (20 free SMS) -> 1 Coin/SMS billing
      const billing = chatBillingRef.current;
      let pendingQuotaRollback: (() => void) | null = null;
      if (!isAdminLoggedIn) {
        if (!billing.userProfile.isLoggedIn || !billing.userProfile.phone) {
          const effectiveGuestUsed = Math.max(
            billing.guestSmsUsed,
            billing.cloudDeviceQuota?.guestSmsUsed || 0,
            billing.deviceBoundAccount ? GUEST_FREE_SMS_LIMIT : 0
          );
          if (effectiveGuestUsed >= GUEST_FREE_SMS_LIMIT) {
            setLoginPromptReason(
              billing.deviceBoundAccount
                ? `এই ডিভাইসে অ্যাকাউন্ট খোলা আছে (${billing.deviceBoundAccount.phone})। চ্যাট করতে আপনার অ্যাকাউন্টে লগইন করুন।`
                : '৫টি ফ্রি গেস্ট SMS শেষ হয়েছে! আরও ২০টি ফ্রি SMS পেতে এখনই আপনার অ্যাকাউন্ট খুলুন।'
            );
            setIsGlobalLoginModalOpen(true);
            return false;
          }
          const nextGuestUsed = effectiveGuestUsed + 1;
          chatBillingRef.current.guestSmsUsed = nextGuestUsed;
          setGuestSmsUsed(nextGuestUsed);
          saveStoredGuestSmsUsed(nextGuestUsed);
          setDoc(
            doc(db, 'deviceChatQuotas', deviceId),
            cleanFirestoreDoc({
              deviceId,
              guestSmsUsed: nextGuestUsed,
              accountFreeSmsUsed: Math.max(
                billing.accountFreeSmsUsed,
                billing.cloudDeviceQuota?.accountFreeSmsUsed || 0
              ),
              ...(billing.deviceBoundAccount
                ? {
                    boundUserId: billing.deviceBoundAccount.userId,
                    boundPhone: billing.deviceBoundAccount.phone,
                    boundPhoneDigits: billing.deviceBoundAccount.phoneDigits,
                    boundName: billing.deviceBoundAccount.name,
                  }
                : {}),
              updatedAtMs: now,
            }),
            { merge: true }
          ).catch(() => {});
          pendingQuotaRollback = () => {
            chatBillingRef.current.guestSmsUsed = effectiveGuestUsed;
            setGuestSmsUsed(effectiveGuestUsed);
            saveStoredGuestSmsUsed(effectiveGuestUsed);
          };
        } else {
          const digits = normalizePhoneDigits(billing.userProfile.phone);
          const userId = `user-${digits || billing.userProfile.phone}`;
          const matchedUser = billing.registeredUsers.find(
            (u) => u.id === userId || u.phone === billing.userProfile.phone
          );
          const effectiveFreeUsed = Math.max(
            billing.userProfile.freeSmsUsed || 0,
            matchedUser?.freeSmsUsed || 0,
            billing.accountFreeSmsUsed,
            billing.cloudDeviceQuota?.accountFreeSmsUsed || 0
          );
          const currentCoins = Math.max(
            0,
            Number(billing.userProfile.coins ?? matchedUser?.coins ?? 0) || 0
          );

          if (effectiveFreeUsed < ACCOUNT_FREE_SMS_LIMIT) {
            const nextFreeUsed = effectiveFreeUsed + 1;
            chatBillingRef.current.accountFreeSmsUsed = nextFreeUsed;
            chatBillingRef.current.userProfile = {
              ...billing.userProfile,
              freeSmsUsed: nextFreeUsed,
            };
            setAccountFreeSmsUsed(nextFreeUsed);
            saveStoredAccountFreeSmsUsed(nextFreeUsed, userId);
            setUserProfile((p) => ({ ...p, freeSmsUsed: nextFreeUsed }));
            setRegisteredUsers((prev) =>
              prev.map((u) =>
                u.id === userId || u.phone === billing.userProfile.phone
                  ? { ...u, freeSmsUsed: nextFreeUsed }
                  : u
              )
            );
            setDoc(
              doc(db, 'registeredUsers', userId),
              cleanFirestoreDoc({ freeSmsUsed: nextFreeUsed, deviceId, lastActiveAtMs: now }),
              { merge: true }
            ).catch(() => {});
            setDoc(
              doc(db, 'deviceChatQuotas', deviceId),
              cleanFirestoreDoc({
                deviceId,
                boundUserId: userId,
                boundPhone: billing.userProfile.phone,
                boundPhoneDigits: digits,
                boundName: billing.userProfile.name || '',
                guestSmsUsed: Math.max(billing.guestSmsUsed, GUEST_FREE_SMS_LIMIT),
                accountFreeSmsUsed: nextFreeUsed,
                updatedAtMs: now,
              }),
              { merge: true }
            ).catch(() => {});
            pendingQuotaRollback = () => {
              chatBillingRef.current.accountFreeSmsUsed = effectiveFreeUsed;
              setAccountFreeSmsUsed(effectiveFreeUsed);
              saveStoredAccountFreeSmsUsed(effectiveFreeUsed, userId);
              setUserProfile((p) => ({ ...p, freeSmsUsed: effectiveFreeUsed }));
            };
          } else if (currentCoins < COIN_COST_PER_SMS) {
            setIsCoinRechargeOpen(true);
            return false;
          } else {
            const nextCoins = Math.max(0, currentCoins - COIN_COST_PER_SMS);
            chatBillingRef.current.userProfile = {
              ...billing.userProfile,
              coins: nextCoins,
              freeSmsUsed: effectiveFreeUsed,
            };
            setUserProfile((p) => ({
              ...p,
              coins: nextCoins,
              freeSmsUsed: effectiveFreeUsed,
            }));
            setRegisteredUsers((prev) =>
              prev.map((u) =>
                u.id === userId || u.phone === billing.userProfile.phone
                  ? { ...u, coins: nextCoins, freeSmsUsed: effectiveFreeUsed }
                  : u
              )
            );
            setDoc(
              doc(db, 'registeredUsers', userId),
              cleanFirestoreDoc({ coins: nextCoins, freeSmsUsed: effectiveFreeUsed, lastActiveAtMs: now }),
              { merge: true }
            ).catch(() => {});
            pendingQuotaRollback = () => {
              setUserProfile((p) => ({ ...p, coins: currentCoins }));
              setRegisteredUsers((prev) =>
                prev.map((u) =>
                  u.id === userId || u.phone === billing.userProfile.phone
                    ? { ...u, coins: currentCoins }
                    : u
                )
              );
              setDoc(
                doc(db, 'registeredUsers', userId),
                cleanFirestoreDoc({ coins: currentCoins }),
                { merge: true }
              ).catch(() => {});
            };
          }
        }
      }

      recentChatSendSigRef.current = { sig: dedupSig, ts: now };

      const msgId = `schat-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const senderRole: 'admin' | 'user' = isAdminLoggedIn ? 'admin' : 'user';
      const senderName = isAdminLoggedIn
        ? suzikaOfficialName
        : userProfile.name?.trim() || 'Guest';

      const isStaticFirebaseHost =
        typeof window !== 'undefined' &&
        (window.location.hostname.endsWith('.web.app') ||
          window.location.hostname.endsWith('.firebaseapp.com'));

      const resolveDirectAiBackendOrigin = (): string | null => {
        if (!isStaticFirebaseHost) return '';
        const candidates = [
          String((import.meta as any).env?.VITE_BACKEND_API_URL || '').trim(),
          String(bannerConfig.backendApiOrigin || '').trim(),
          String(bannerConfig.customShareUrl || '').trim(),
        ];
        for (const raw of candidates) {
          if (!raw) continue;
          try {
            const u = new URL(raw);
            if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
            const h = u.hostname.toLowerCase();
            if (
              h.endsWith('.web.app') ||
              h.endsWith('.firebaseapp.com') ||
              h.startsWith('ais-pre-') ||
              h.startsWith('ais-dev-')
            ) {
              continue;
            }
            return u.origin;
          } catch {}
        }
        return null;
      };

      const directBackendOrigin = resolveDirectAiBackendOrigin();
      const shouldExpectAiReply =
        !isAdminLoggedIn &&
        roomId.startsWith('dm-') &&
        bannerConfig.suzikaAiAutoReplyEnabled !== false;

      const newMsg: SmartChatMessage = {
        id: msgId,
        roomId,
        senderId: myChatParticipantId,
        senderName,
        senderAvatarUrl: isAdminLoggedIn ? suzikaOfficialAvatarUrl : userProfile.avatarUrl || '',
        senderAvatarText: isAdminLoggedIn
          ? suzikaOfficialName.charAt(0).toUpperCase() || 'S'
          : userProfile.avatarText || senderName.charAt(0).toUpperCase() || 'U',
        senderRole,
        text,
        ...(imageUrl ? { imageUrl } : {}),
        createdAtMs: now,
        readByAdmin: senderRole === 'admin',
        readByUser: senderRole === 'user',
        ...(shouldExpectAiReply && directBackendOrigin === null ? { needsServerAiReply: true } : {}),
      };

      const priorHistory = smartChatMessagesRef.current
        .filter((m) => m.roomId === roomId && m.id !== msgId && Boolean((m.text || '').trim()))
        .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0))
        .slice(-14)
        .map((m) => ({
          role: m.senderRole === 'admin' ? ('model' as const) : ('user' as const),
          text: m.text,
        }));

      setSmartChatMessages((prev) => (prev.some((m) => m.id === msgId) ? prev : [...prev, newMsg]));

      // Immediately show "Typing..." after a short natural read pause once user sends SMS
      let immediateTypingTimer: number | null = null;
      if (shouldExpectAiReply) {
        immediateTypingTimer = window.setTimeout(() => {
          setAiReplyingRoomId(roomId);
          setAiReplyError(null);
        }, 280);
      }

      const res = await saveDocToFirestoreReliable(
        'smartChatMessages',
        msgId,
        cleanFirestoreDoc(newMsg)
      );
      if (!res.ok) {
        if (immediateTypingTimer !== null) window.clearTimeout(immediateTypingTimer);
        if (shouldExpectAiReply && !inFlightAiByRoomRef.current.has(roomId)) {
          setAiReplyingRoomId((prev) => (prev === roomId ? null : prev));
        }
        if (pendingQuotaRollback) {
          pendingQuotaRollback();
        }
      }

      // Server-side Gemini AI auto-reply for SUZIKA Official direct chat (deduplicated per msgId)
      if (res.ok && shouldExpectAiReply && !inFlightAiMsgIdsRef.current.has(msgId)) {
        if (immediateTypingTimer !== null) window.clearTimeout(immediateTypingTimer);
        inFlightAiMsgIdsRef.current.add(msgId);
        let roomSet = inFlightAiByRoomRef.current.get(roomId);
        if (!roomSet) {
          roomSet = new Set<string>();
          inFlightAiByRoomRef.current.set(roomId, roomSet);
        }
        roomSet.add(msgId);

        const prevRoomTask = aiRoomQueueRef.current.get(roomId) || Promise.resolve();
        const runAiTask = async () => {
          setAiReplyingRoomId(roomId);
          setAiReplyError(null);

          const hasReplyArrived = (): boolean =>
            smartChatMessagesRef.current.some(
              (m) =>
                m.roomId === roomId &&
                m.senderRole === 'admin' &&
                (m.id === `schat-ai-for-${msgId}` ||
                  m.replyToMsgId === msgId ||
                  (!String(m.id || '').startsWith('schat-ai-for-') && (m.createdAtMs || 0) >= now))
            );

          const waitForFirestoreRelayReply = async (timeoutMs = 18000): Promise<boolean> => {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
              if (hasReplyArrived()) return true;
              await new Promise((r) => setTimeout(r, 250));
            }
            return hasReplyArrived();
          };

          const controller = new AbortController();
          const fetchTimer = window.setTimeout(() => controller.abort(), 32000);
          try {
            let directJsonReply: string | null = null;
            let directErrorMessage: string | null = null;
            let directFailed = false;

            if (directBackendOrigin !== null) {
              const endpointUrl = `${directBackendOrigin}/api/smart-chat/ai-reply`;
              try {
                const aiResponse = await fetch(endpointUrl, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  signal: controller.signal,
                  body: JSON.stringify({
                    msgId,
                    message: text,
                    userName: senderName,
                    imageDataUrl: imageUrl || '',
                    officialName: suzikaOfficialName,
                    personaPrompt: bannerConfig.suzikaAiPersonaPrompt || '',
                    history: priorHistory,
                    appContext: {
                      defaultPrivateVideoCoins: Number(bannerConfig.defaultPrivateVideoCoins) || 50,
                      coinPackagesText: COIN_PACKAGES.map((p) => `${p.coins} কয়েন = ${p.priceBdt} টাকা`).join(', '),
                      photosCount: photos.length,
                      videosCount: videos.length,
                      privateVideosCount: privateVideos.length,
                    },
                  }),
                });

                const contentType = (aiResponse.headers.get('content-type') || '').toLowerCase();
                const rawText = await aiResponse.text().catch(() => '');
                let aiPayload: any = {};
                if (contentType.includes('application/json') || rawText.trim().startsWith('{')) {
                  try {
                    aiPayload = rawText ? JSON.parse(rawText) : {};
                  } catch {
                    aiPayload = {};
                  }
                }

                if (aiResponse.ok && typeof aiPayload?.reply === 'string' && aiPayload.reply.trim()) {
                  directJsonReply = aiPayload.reply.trim();
                } else {
                  directFailed = true;
                  if (aiPayload?.error) {
                    directErrorMessage = String(aiPayload.error);
                  }
                }
              } catch (fetchErr: any) {
                if (fetchErr?.name === 'AbortError') throw fetchErr;
                directFailed = true;
              }
            }

            if (directJsonReply) {
              const targetDelayMs = computeHumanReplyDelayMs(text, directJsonReply);
              const elapsedMs = Date.now() - now;
              // Always ensure "Typing..." stays visible for at least 1200ms before the reply lands
              const remainingWaitMs = Math.max(1200, targetDelayMs - elapsedMs);
              if (remainingWaitMs > 0) {
                await new Promise((r) => setTimeout(r, remainingWaitMs));
              }

              // If a human admin or relay already answered this exact message during the delay, skip duplicate reply
              if (hasReplyArrived()) {
                setAiReplyError(null);
                return;
              }

              const aiNow = Math.max(Date.now(), now + 1);
              const aiMsgId = `schat-ai-for-${msgId}`;
              const aiMsg: SmartChatMessage = {
                id: aiMsgId,
                roomId,
                senderId: 'admin-suzika',
                senderName: suzikaOfficialName,
                senderAvatarUrl: suzikaOfficialAvatarUrl,
                senderAvatarText: suzikaOfficialName.charAt(0).toUpperCase() || 'S',
                senderRole: 'admin',
                text: directJsonReply,
                replyToMsgId: msgId,
                createdAtMs: aiNow,
                readByAdmin: true,
                readByUser: isSmartChatOpenRef.current,
              };

              setAiReplyError(null);
              setSmartChatMessages((prev) =>
                prev.some((m) => m.id === aiMsgId) ? prev : [...prev, aiMsg]
              );
              await saveDocToFirestoreReliable(
                'smartChatMessages',
                aiMsgId,
                cleanFirestoreDoc(aiMsg)
              );
              return;
            }

            // If direct backend endpoint already answered with a real error, surface it right away instead of hanging on "Typing..."
            if (directFailed && directErrorMessage) {
              if (!hasReplyArrived()) {
                setAiReplyError(directErrorMessage);
              }
              return;
            }

            // Wait for Firestore AI Relay reply when direct backend wasn't used (e.g. static hosting)
            const gotRelayReply = await waitForFirestoreRelayReply(isStaticFirebaseHost ? 20000 : 6000);
            if (!gotRelayReply && !hasReplyArrived()) {
              setAiReplyError(
                directErrorMessage ||
                  'সার্ভার এই মুহূর্তে কিছুটা ব্যস্ত আছে, অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
              );
            }
          } catch (err: any) {
            const gotRelayReply = await waitForFirestoreRelayReply(5000);
            if (!gotRelayReply && !hasReplyArrived()) {
              setAiReplyError(
                err?.name === 'AbortError' || !err?.message
                  ? 'সার্ভার এই মুহূর্তে কিছুটা ব্যস্ত আছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
                  : String(err.message)
              );
            }
          } finally {
            window.clearTimeout(fetchTimer);
            inFlightAiMsgIdsRef.current.delete(msgId);
            const activeRoomSet = inFlightAiByRoomRef.current.get(roomId);
            if (activeRoomSet) {
              activeRoomSet.delete(msgId);
              if (activeRoomSet.size === 0) {
                inFlightAiByRoomRef.current.delete(roomId);
              }
            }
            if (!inFlightAiByRoomRef.current.has(roomId)) {
              setAiReplyingRoomId((prev) => (prev === roomId ? null : prev));
            }
          }
        };

        const queuedTask = prevRoomTask
          .catch(() => {})
          .then(runAiTask)
          .finally(() => {
            if (aiRoomQueueRef.current.get(roomId) === queuedTask) {
              aiRoomQueueRef.current.delete(roomId);
            }
          });
        aiRoomQueueRef.current.set(roomId, queuedTask);
      }

      return res.ok;
    },
    [
      isAdminLoggedIn,
      myChatParticipantId,
      suzikaOfficialName,
      suzikaOfficialAvatarUrl,
      bannerConfig.suzikaAiAutoReplyEnabled,
      bannerConfig.suzikaAiPersonaPrompt,
      bannerConfig.backendApiOrigin,
      bannerConfig.customShareUrl,
      bannerConfig.bkashNumber,
      bannerConfig.nagadNumber,
      bannerConfig.rocketNumber,
      bannerConfig.defaultPrivateVideoCoins,
      bannerConfig.photoWatermarkText,
      photos.length,
      videos.length,
      privateVideos.length,
      userProfile.name,
      userProfile.avatarUrl,
      userProfile.avatarText,
    ]
  );

  useEffect(() => {
    if (isAdminLoggedIn) return;
    const myDmRoom = `dm-${myChatParticipantId}`;
    const roomMsgs = smartChatMessages
      .filter((m) => m.roomId === myDmRoom)
      .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
    const lastRoomMsg = roomMsgs[roomMsgs.length - 1];
    if (lastRoomMsg && lastRoomMsg.senderRole === 'admin') {
      setAiReplyError(null);
      if (!inFlightAiByRoomRef.current.has(myDmRoom)) {
        setAiReplyingRoomId((prev) => (prev === myDmRoom ? null : prev));
      }
    }
  }, [smartChatMessages, myChatParticipantId, isAdminLoggedIn]);

  const handleMarkSmartChatRoomRead = React.useCallback(
    (roomId: string) => {
      const unreadToMark = smartChatMessages.filter((m) => {
        if (m.roomId !== roomId) return false;
        return isAdminLoggedIn
          ? m.senderRole !== 'admin' && m.readByAdmin !== true
          : m.senderRole === 'admin' && m.readByUser !== true;
      });
      if (unreadToMark.length === 0) return;

      const fieldPatch = isAdminLoggedIn ? { readByAdmin: true } : { readByUser: true };
      const idSet = new Set(unreadToMark.map((m) => m.id));

      setSmartChatMessages((prev) =>
        prev.map((m) => (idSet.has(m.id) ? { ...m, ...fieldPatch } : m))
      );

      unreadToMark.slice(0, 25).forEach((m) => {
        updateDoc(doc(db, 'smartChatMessages', m.id), fieldPatch).catch(() => {});
      });
    },
    [smartChatMessages, isAdminLoggedIn]
  );

  const handleSmartChatTypingChange = React.useCallback(
    (typingRoomId: string | null) => {
      const myName = isAdminLoggedIn
        ? suzikaOfficialName
        : userProfile.name?.trim() || 'Guest';
      setDoc(
        doc(db, 'smartChatStatus', myChatParticipantId),
        cleanFirestoreDoc({
          id: myChatParticipantId,
          name: myName,
          avatarUrl: isAdminLoggedIn ? suzikaOfficialAvatarUrl : userProfile.avatarUrl || '',
          avatarText: isAdminLoggedIn
            ? suzikaOfficialName.charAt(0).toUpperCase() || 'S'
            : userProfile.avatarText || myName.charAt(0).toUpperCase() || 'U',
          role: isAdminLoggedIn ? 'admin' : 'user',
          isOnline: true,
          lastSeenAtMs: Date.now(),
          typingInRoom: typingRoomId || '',
          typingUpdatedAtMs: typingRoomId ? Date.now() : 0,
        }),
        { merge: true }
      ).catch(() => {});
    },
    [
      isAdminLoggedIn,
      myChatParticipantId,
      suzikaOfficialName,
      suzikaOfficialAvatarUrl,
      userProfile.name,
      userProfile.avatarUrl,
      userProfile.avatarText,
      deviceId,
    ]
  );

  const handleUserLogout = () => {
    if (userProfile.phone) {
      const digits = normalizePhoneDigits(userProfile.phone);
      const userId = `user-${digits || userProfile.phone}`;
      const now = Date.now();
      setRegisteredUsers((prev) =>
        prev.map((u) =>
          u.id === userId || u.phone === userProfile.phone
            ? { ...u, isActive: false, lastActiveAtMs: now }
            : u
        )
      );
      setDoc(
        doc(db, 'registeredUsers', userId),
        { isActive: false, lastActiveAtMs: now },
        { merge: true }
      ).catch(() => {});
    }
    setUserProfile((prev) => ({
      ...prev,
      isLoggedIn: false,
      name: '',
      phone: '',
      avatarUrl: '',
      coins: 0,
      unlockedPrivateVideoIds: [],
    }));
    setCurrentTab('profile');
  };

  const handleDeleteRegisteredUser = (userId: string) => {
    setRegisteredUsers((prev) => prev.filter((u) => u.id !== userId));
    deleteDoc(doc(db, 'registeredUsers', userId)).catch(() => {});
  };

  const handleDeleteGuestVisitor = (visitorId: string) => {
    setGuestVisitors((prev) => prev.filter((g) => g.id !== visitorId));
    deleteDoc(doc(db, 'guestVisitors', visitorId)).catch(() => {});
  };

  // Handlers with Firestore writes
  const handleTogglePhotoLike = (photoId: string) => {
    setPhotos((prev) =>
      prev.map((photo) => {
        if (photo.id === photoId) {
          const isLiked = !photo.isLiked;
          const currentBase = formatLikes(photo.likes, photo.slotNumber, photo.id);
          const newLikes = isLiked ? Math.min(600, currentBase + 1) : Math.max(100, currentBase - 1);

          setUserProfile((p) => {
            const likedSet = new Set(p.likedPhotoIds || []);
            if (isLiked) likedSet.add(photoId);
            else likedSet.delete(photoId);
            return { ...p, likedPhotoIds: Array.from(likedSet) };
          });

          if (selectedPhoto && selectedPhoto.id === photoId) {
            setSelectedPhoto({ ...photo, isLiked, likes: newLikes });
          }

          // Update Firestore doc
          updateDoc(doc(db, 'photos', photoId), { likes: newLikes }).catch(() => {});

          return { ...photo, isLiked, likes: newLikes };
        }
        return photo;
      })
    );
  };

  const handleToggleVideoLike = (videoId: string) => {
    setVideos((prev) =>
      prev.map((video) => {
        if (video.id === videoId) {
          const isLiked = !video.isLiked;
          const currentBase = formatLikes(video.likes, video.slotNumber, video.id);
          const newLikes = isLiked ? Math.min(600, currentBase + 1) : Math.max(100, currentBase - 1);

          setUserProfile((p) => {
            const likedSet = new Set(p.likedVideoIds || []);
            if (isLiked) likedSet.add(videoId);
            else likedSet.delete(videoId);
            return { ...p, likedVideoIds: Array.from(likedSet) };
          });

          if (selectedVideo && selectedVideo.id === videoId) {
            setSelectedVideo({ ...video, isLiked, likes: newLikes });
          }

          updateDoc(doc(db, 'videos', videoId), { likes: newLikes }).catch(() => {});

          return { ...video, isLiked, likes: newLikes };
        }
        return video;
      })
    );
  };

  const isUserAuthenticated = true;

  const requireLoginForAction = (_reasonBn: string, onAfterLogin?: () => void): boolean => {
    if (onAfterLogin) onAfterLogin();
    return true;
  };

  const handleSelectPhoto = (photo: PhotoItem) => {

    const isGallerySource = currentTab === 'gallery';
    const isAdsGloballyOn = bannerConfig.enableAds !== false;
    const isGalleryAdEnabled = bannerConfig.enableGalleryInterstitialAd !== false;

    if (isGallerySource && isAdsGloballyOn && isGalleryAdEnabled) {
      galleryPhotoOpenCountRef.current += 1;
      const freq = Math.max(2, Number(bannerConfig.galleryInterstitialFrequency ?? 3));
      const cooldownMs = Math.max(15, Number(bannerConfig.galleryInterstitialCooldownSeconds ?? 45)) * 1000;
      const now = Date.now();
      const cooldownElapsed =
        lastGalleryAdShownAtRef.current === 0 || now - lastGalleryAdShownAtRef.current >= cooldownMs;

      if (galleryPhotoOpenCountRef.current >= freq && cooldownElapsed) {
        const parsedGalleryTag = parseAdsterraTag(
          bannerConfig.galleryInterstitialTagUrl,
          bannerConfig.webAdScriptUrl
        );
        const hasRealWebAd = parsedGalleryTag.kind !== 'none' && parsedGalleryTag.kind !== 'conflict';
        const hasNativeAd =
          isNativeAndroidAdMobAvailable() && bannerConfig.enableAndroidInterstitial !== false;

        if (hasRealWebAd) {
          galleryPhotoOpenCountRef.current = 0;
          lastGalleryAdShownAtRef.current = now;
          setPendingInterstitialAd({
            placement: 'gallery_image',
            mediaTitle: photo.title,
            onProceed: () => setSelectedPhoto(photo),
          });
          return;
        }

        if (hasNativeAd) {
          galleryPhotoOpenCountRef.current = 0;
          lastGalleryAdShownAtRef.current = now;
          showImmediateNativeInterstitial(bannerConfig).finally(() => {
            setSelectedPhoto(photo);
          });
          return;
        }
      }
    }

    setSelectedPhoto(photo);
    trackMediaViewAndMaybeShowInterstitial(bannerConfig);
  };

  const handleSelectVideo = (video: VideoItem, skipPlayAd = false) => {

    soundFX.playPop();
    if (isCoinLockedVideo(video, userProfile)) {
      setSelectedVideo(video);
      return;
    }
    const isLocked = video.isPrivatePhoneVideo ? false : isVideoLocked(video, bannerConfig, userProfile);
    if (isLocked) {
      // Directly launch Google AdMob Rewarded Ad
      setRewardedAdTarget({
        mediaId: video.id,
        mediaTitle: video.title,
        mediaType: 'video',
        purpose: 'unlock',
        onSuccess: () => {
          // Play immediately once reward is earned (no double ad right after rewarded unlock)
          setSelectedVideo(video);
        },
      });
      return;
    }

    const isAdsGloballyOn = bannerConfig.enableAds !== false;
    const isVideoPlayAdEnabled = bannerConfig.enableVideoPlayAd !== false;

    if (!skipPlayAd && !video.isPrivatePhoneVideo && isAdsGloballyOn && isVideoPlayAdEnabled) {
      const cooldownMs = Math.max(0, Number(bannerConfig.videoPlayAdCooldownSeconds ?? 0)) * 1000;
      const now = Date.now();
      const cooldownElapsed =
        lastVideoPlayAdShownAtRef.current === 0 || now - lastVideoPlayAdShownAtRef.current >= cooldownMs;

      if (cooldownElapsed) {
        const primaryVideoTag = (bannerConfig.videoPlayAdTagUrl || '').trim();
        const fallbackVast = (bannerConfig.webVideoAdUrl || '').trim();
        const candidateTag = primaryVideoTag || (isLikelyVastUrl(fallbackVast) ? fallbackVast : '');
        const parsedVideoTag = parseAdsterraTag(candidateTag, bannerConfig.webAdScriptUrl);
        const hasRealWebVideoAd =
          parsedVideoTag.kind !== 'none' && parsedVideoTag.kind !== 'conflict';
        const hasNativeAd =
          isNativeAndroidAdMobAvailable() && bannerConfig.enableAndroidInterstitial !== false;

        if (hasRealWebVideoAd) {
          lastVideoPlayAdShownAtRef.current = now;
          setPendingInterstitialAd({
            placement: 'video_play',
            mediaTitle: video.title,
            onProceed: () => setSelectedVideo(video),
          });
          return;
        }

        if (hasNativeAd) {
          lastVideoPlayAdShownAtRef.current = now;
          showImmediateNativeInterstitial(bannerConfig).finally(() => {
            setSelectedVideo(video);
          });
          return;
        }
      }
    }

    setSelectedVideo(video);
    trackMediaViewAndMaybeShowInterstitial(bannerConfig);
  };

  const handleAddPhotoComment = (photoId: string, text: string) => {
    const now = Date.now();
    const newComment = {
      id: `pc-${now}`,
      authorName: userProfile?.name?.trim() || 'Guest',
      content: text,
      timestamp: formatExactDateTime(now),
    };

    setPhotos((prev) =>
      prev.map((photo) => {
        if (photo.id === photoId) {
          const updated = {
            ...photo,
            comments: [newComment, ...(photo.comments || [])],
          };
          if (selectedPhoto && selectedPhoto.id === photoId) {
            setSelectedPhoto(updated);
          }
          setDoc(doc(db, 'photos', photoId), cleanFirestoreDoc(updated)).catch(() => {});
          return updated;
        }
        return photo;
      })
    );
  };

  const handleAddCommunityComment = (content: string, category: 'General' | 'Photo' | 'Video' | 'VIP') => {
    const now = Date.now();
    const displayName = userProfile?.name?.trim() || 'Guest';
    const newComment: CommunityComment = {
      id: `comm-${now}`,
      authorName: displayName,
      authorAvatarText: userProfile?.avatarText || displayName.charAt(0).toUpperCase() || 'G',
      avatarColor: 'from-[#ff35bb] to-[#8b4dff]',
      content,
      timestamp: formatExactDateTime(now),
      likes: 1,
      isLiked: true,
      category,
      replies: [],
    };
    setComments((prev) => [newComment, ...prev]);
    setDoc(doc(db, 'comments', newComment.id), cleanFirestoreDoc(newComment)).catch(() => {});
  };

  const handleToggleCommentLike = (commentId: string) => {
    setComments((prev) =>
      prev.map((c) => {
        if (c.id === commentId) {
          const isLiked = !c.isLiked;
          const likes = isLiked ? c.likes + 1 : Math.max(0, c.likes - 1);
          updateDoc(doc(db, 'comments', commentId), { likes, isLiked }).catch(() => {});
          return {
            ...c,
            isLiked,
            likes,
          };
        }
        return c;
      })
    );
  };

  const handleAddReply = (commentId: string, replyText: string) => {
    const displayName = userProfile?.name?.trim() || 'Guest';
    setComments((prev) =>
      prev.map((c) => {
        if (c.id === commentId) {
          const updatedReplies = [
            ...(c.replies || []),
            {
              id: `rep-${Date.now()}`,
              authorName: displayName,
              content: replyText,
              timestamp: 'Just now',
            },
          ];
          updateDoc(doc(db, 'comments', commentId), { replies: updatedReplies }).catch(() => {});
          return {
            ...c,
            replies: updatedReplies,
          };
        }
        return c;
      })
    );
  };

  const handleSendMessageToAdmin = (
    text: string,
    category: 'General' | 'Photo Request' | 'Video Upload' | 'Sponsorship' | 'Bug Report'
  ) => {
    const cleanText = text.trim();
    if (!cleanText) return;

    const targetRoomId = isAdminLoggedIn ? 'community' : `dm-${myChatParticipantId}`;
    const prefixedText = category && category !== 'General' ? `[${category}] ${cleanText}` : cleanText;

    void handleSendSmartChatMessage({
      roomId: targetRoomId,
      text: prefixedText,
    });
    setIsSmartChatOpen(true);
  };

  const handleAddPhoto = async (photo: PhotoItem): Promise<boolean> => {
    try {
      // 1. Save to persistent storage (IndexedDB) first - Guaranteed persistent
      await savePersistentPhoto(photo);

      // 2. Save to local disk server DB ONLY when Express backend exists
      isBackendStreamAvailable()
        .then((hasBackend) => {
          if (!hasBackend) return;
          return fetch('/api/save-photo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(photo),
          });
        })
        .catch((err) => console.warn('Server save photo notice:', err));

      // 3. Reliable Cloud Firestore save (SDK + REST fallback)
      const saveResult = await saveDocToFirestoreReliable('photos', photo.id, cleanFirestoreDoc(photo));
      const cloudSynced = saveResult.ok;
      if (!cloudSynced) {
        console.warn('Firestore cloud sync notice:', saveResult.error);
      }

      // 4. Update state only AFTER successful persistent save
      setPhotos((prev) => {
        const filtered = prev.filter((p) => p.id !== photo.id);
        const updated = [photo, ...filtered].sort(sortMediaNewestFirst);
        try {
          localStorage.setItem('zuzika_photos_v4', JSON.stringify(updated));
        } catch {}
        return updated;
      });

      // 5. Navigate to gallery only when uploading from user view (stay in Admin Panel if in admin)
      if (currentTab !== 'admin') {
        setCurrentTab('gallery');
        setSelectedCategory('All');
      }

      bumpMediaSyncMeta();

      // 6. User notification
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          type: 'comment',
          title: 'ফটো সফলভাবে পাবলিশ হয়েছে! (Photo Published)',
          message: cloudSynced
            ? `Slot #${photo.slotNumber} "${photo.title}" Cloud Firestore ও পারসিস্টেন্ট মেমোরিতে সেভ হয়েছে।`
            : `Slot #${photo.slotNumber} "${photo.title}" ডিভাইসের পারসিস্টেন্ট মেমোরিতে (IndexedDB) সফলভাবে সেভ হয়েছে।`,
          time: 'Just now',
        },
        ...prev,
      ]);
      return true;
    } catch (err: any) {
      console.error('Failed to save photo persistently:', err);
      throw new Error(err?.message || 'ছবিটি পারসিস্টেন্ট স্টোরেজে সেভ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    }
  };

  const handleAddVideo = async (video: VideoItem, fileBlob?: Blob): Promise<boolean> => {
    try {
      // 1. Save to persistent storage (IndexedDB) first
      await savePersistentVideo(video, fileBlob);
      if (fileBlob) {
        await saveLocalVideoBlob(video.id, fileBlob).catch(() => {});
      }

      const rawUrl = (video.videoUrl || '').trim();
      const hasPublicUrl = Boolean(rawUrl && (rawUrl.startsWith('/') || rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('data:')));
      const finalVideo: VideoItem = {
        ...video,
        isLocalIndexedDB: hasPublicUrl ? false : Boolean(fileBlob || video.isLocalIndexedDB),
      };

      // 2. Save to local disk server DB ONLY when Express backend exists
      isBackendStreamAvailable()
        .then((hasBackend) => {
          if (!hasBackend) return;
          return fetch('/api/save-video', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(finalVideo),
          });
        })
        .catch((err) => console.warn('Server save video notice:', err));

      // 3. Reliable Cloud Firestore metadata save (SDK + REST fallback)
      const firestoreMeta = { ...finalVideo };
      if (firestoreMeta.videoUrl === 'local-blob') {
        firestoreMeta.videoUrl = 'local-indexeddb';
      }
      const saveResult = await saveDocToFirestoreReliable('videos', finalVideo.id, cleanFirestoreDoc(firestoreMeta));
      const cloudSynced = saveResult.ok;
      if (!cloudSynced) {
        console.warn('Firestore video cloud sync notice:', saveResult.error);
      }

      // 4. Update state only AFTER successful persistent save
      setVideos((prev) => {
        const filtered = prev.filter((v) => v.id !== finalVideo.id);
        const updated = [finalVideo, ...filtered].sort(sortMediaNewestFirst);
        try {
          localStorage.setItem('zuzika_videos_v4', JSON.stringify(updated));
        } catch {}
        return updated;
      });

      // 5. Navigate to videos tab only when uploading from user view (stay in Admin Panel if in admin)
      if (currentTab !== 'admin') {
        setCurrentTab('videos');
      }

      bumpMediaSyncMeta();

      // 6. User notification
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          type: 'comment',
          title: 'ভিডিও রিল পাবলিশ হয়েছে! (Video Reel Published)',
          message: cloudSynced
            ? `Slot #${finalVideo.slotNumber} "${finalVideo.title}" ক্লাউড ডাটাবেজ ও পারসিস্টেন্ট স্টোরেজে যুক্ত হয়েছে।`
            : `Slot #${finalVideo.slotNumber} "${finalVideo.title}" ডিভাইসের পারসিস্টেন্ট স্টোরেজে (IndexedDB) সফলভাবে সেভ হয়েছে।`,
          time: 'Just now',
        },
        ...prev,
      ]);
      return true;
    } catch (err: any) {
      console.error('Failed to save video persistently:', err);
      throw new Error(err?.message || 'ভিডিওটি পারসিস্টেন্ট স্টোরেজে সেভ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    }
  };

  const handleAddBatchMedia = async (
    items: Array<{
      type: 'photo' | 'video';
      photo?: PhotoItem;
      video?: VideoItem;
      blob?: Blob;
    }>,
    onProgress?: (completed: number, total: number, message: string) => void
  ): Promise<{ succeeded: number; failed: number }> => {
    let succeeded = 0;
    let failed = 0;
    const newPhotosToAdd: PhotoItem[] = [];
    const newVideosToAdd: Array<{ video: VideoItem; blob?: Blob }> = [];

    const firestoreSyncQueue: Array<() => Promise<void>> = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const slotNum = item.type === 'photo' ? item.photo?.slotNumber : item.video?.slotNumber;
      const title = item.type === 'photo' ? item.photo?.title : item.video?.title;
      const stepMsg = item.type === 'photo'
        ? `ফটো স্লট #${slotNum} ("${title}") সংরক্ষণ হচ্ছে...`
        : `ভিডিও স্লট #${slotNum} ("${title}") সংরক্ষণ হচ্ছে...`;
      
      onProgress?.(i, items.length, stepMsg);

      try {
        if (item.type === 'photo' && item.photo) {
          const p = item.photo;
          await savePersistentPhoto(p);
          isBackendStreamAvailable()
            .then((ok) => {
              if (!ok) return;
              return fetch('/api/save-photo', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(p),
              });
            })
            .catch(() => {});
          firestoreSyncQueue.push(() =>
            saveDocToFirestoreReliable('photos', p.id, cleanFirestoreDoc(p)).then(() => {})
          );
          newPhotosToAdd.push(p);
          succeeded++;
        } else if (item.type === 'video' && item.video) {
          const videoBlob = item.blob || (item as any).file;
          await savePersistentVideo(item.video, videoBlob);
          if (videoBlob) {
            await saveLocalVideoBlob(item.video.id, videoBlob).catch(() => {});
          }
          const rawUrl = (item.video.videoUrl || '').trim();
          const hasPublicUrl = Boolean(rawUrl && (rawUrl.startsWith('/') || rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('data:')));
          const finalBatchVideo: VideoItem = {
            ...item.video,
            isLocalIndexedDB: hasPublicUrl ? false : Boolean(videoBlob || item.video.isLocalIndexedDB),
          };
          const firestoreMeta = { ...finalBatchVideo };
          if (firestoreMeta.videoUrl === 'local-blob') {
            firestoreMeta.videoUrl = 'local-indexeddb';
          }
          isBackendStreamAvailable()
            .then((ok) => {
              if (!ok) return;
              return fetch('/api/save-video', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(finalBatchVideo),
              });
            })
            .catch(() => {});
          const vidId = finalBatchVideo.id;
          firestoreSyncQueue.push(() =>
            saveDocToFirestoreReliable('videos', vidId, cleanFirestoreDoc(firestoreMeta)).then(() => {})
          );
          newVideosToAdd.push({ video: finalBatchVideo, blob: videoBlob });
          succeeded++;
        }
      } catch (err) {
        console.error('Error saving batch item:', err);
        failed++;
      }
    }

    onProgress?.(items.length, items.length, 'ক্লাউড ডাটাবেজে সিঙ্ক সম্পন্ন হচ্ছে...');

    // Sync to Firestore in controlled chunks of 5 so large batch uploads don't drop items
    for (let i = 0; i < firestoreSyncQueue.length; i += 5) {
      const chunk = firestoreSyncQueue.slice(i, i + 5);
      await Promise.allSettled(chunk.map((fn) => fn()));
    }

    if (newPhotosToAdd.length > 0) {
      setPhotos((prev) => {
        const incomingIds = new Set(newPhotosToAdd.map((p) => p.id));
        const filtered = prev.filter((p) => !incomingIds.has(p.id));
        const updated = [...newPhotosToAdd, ...filtered];
        updated.sort(sortMediaNewestFirst);
        return updated;
      });
    }

    if (newVideosToAdd.length > 0) {
      setVideos((prev) => {
        const incomingIds = new Set(newVideosToAdd.map((v) => v.video.id));
        const filtered = prev.filter((v) => !incomingIds.has(v.id));
        const updated = [...newVideosToAdd.map((v) => v.video), ...filtered];
        updated.sort(sortMediaNewestFirst);
        return updated;
      });
    }

    if (currentTab !== 'admin') {
      if (newPhotosToAdd.length > 0) {
        setCurrentTab('gallery');
        setSelectedCategory('All');
      } else if (newVideosToAdd.length > 0) {
        setCurrentTab('videos');
      }
    }

    setNotifications((prev) => [
      {
        id: `notif-${Date.now()}`,
        type: 'comment',
        title: 'বাল্ক আপলোড সম্পন্ন! (All Slots Updated)',
        message: `একসাথে ${succeeded}টি স্লটে মিডিয়া সফলভাবে ডিভাইসের পারসিস্টেন্ট স্টোরেজে (IndexedDB) সংরক্ষণ ও পাবলিশ হয়েছে।${failed > 0 ? ` (${failed}টি ব্যর্থ হয়েছে)` : ''}`,
        time: 'Just now',
      },
      ...prev,
    ]);

    if (succeeded > 0) {
      bumpMediaSyncMeta();
    }

    return { succeeded, failed };
  };

  const syncDeletedMetaToFirestore = () => {
    const now = Date.now();
    setDoc(
      doc(db, 'settings', 'syncMeta'),
      cleanFirestoreDoc({
        deletedPhotoIds: Array.from(deletedPhotoIdsRef.current).slice(-500),
        deletedVideoIds: Array.from(deletedVideoIdsRef.current).slice(-500),
        updatedAt: now,
        mediaUpdatedAtMs: now,
      }),
      { merge: true }
    ).catch((err) => console.warn('syncMeta write notice:', err));
  };

  const mediaSyncBumpTimerRef = React.useRef<number | null>(null);
  const bumpMediaSyncMeta = React.useCallback(() => {
    if (mediaSyncBumpTimerRef.current !== null) {
      window.clearTimeout(mediaSyncBumpTimerRef.current);
    }
    mediaSyncBumpTimerRef.current = window.setTimeout(() => {
      mediaSyncBumpTimerRef.current = null;
      const now = Date.now();
      setDoc(
        doc(db, 'settings', 'syncMeta'),
        { mediaUpdatedAtMs: now, updatedAt: now },
        { merge: true }
      ).catch(() => {});
    }, 350);
  }, []);

  const handleDeletePhoto = (photoId: string) => {
    deletedPhotoIdsRef.current.add(photoId);
    setPhotos((prev) => {
      const next = prev.filter((p) => p.id !== photoId);
      try {
        localStorage.setItem('zuzika_photos_v4', JSON.stringify(next));
      } catch {}
      return next;
    });
    deletePersistentPhoto(photoId).catch(() => {});
    deleteDoc(doc(db, 'photos', photoId)).catch(() => {});
    deleteOriginalPhotoChunksFromFirestore(photoId).catch(() => {});
    isBackendStreamAvailable()
      .then((ok) => (ok ? fetch(`/api/photo/${encodeURIComponent(photoId)}`, { method: 'DELETE' }) : undefined))
      .catch(() => {});
    syncDeletedMetaToFirestore();
  };

  const handleDeleteMultiplePhotos = async (photoIds: string[]) => {
    if (!photoIds || photoIds.length === 0) return;
    const idSet = new Set(photoIds);
    photoIds.forEach((id) => deletedPhotoIdsRef.current.add(id));
    setPhotos((prev) => {
      const next = prev.filter((p) => !idSet.has(p.id));
      try {
        localStorage.setItem('zuzika_photos_v4', JSON.stringify(next));
      } catch {}
      return next;
    });
    const hasBackend = await isBackendStreamAvailable().catch(() => false);
    for (let i = 0; i < photoIds.length; i += 10) {
      const chunk = photoIds.slice(i, i + 10);
      await Promise.allSettled(
        chunk.flatMap((id) => [
          deletePersistentPhoto(id),
          deleteDoc(doc(db, 'photos', id)),
          deleteOriginalPhotoChunksFromFirestore(id),
          ...(hasBackend ? [fetch(`/api/photo/${encodeURIComponent(id)}`, { method: 'DELETE' })] : []),
        ])
      );
    }
    syncDeletedMetaToFirestore();
  };

  const handleEditPhoto = (updatedPhoto: PhotoItem) => {
    const stampedPhoto: PhotoItem = {
      ...updatedPhoto,
      updatedAtMs: Date.now(),
    };
    setPhotos((prev) => {
      const next = prev.map((p) => (p.id === stampedPhoto.id ? stampedPhoto : p));
      safeCachePhotosLight('zuzika_photos_v4', next.filter(isAuthenticUserPhoto));
      return next;
    });
    savePersistentPhoto(stampedPhoto).catch(() => {});
    isBackendStreamAvailable()
      .then((hasBackend) => {
        if (!hasBackend) return;
        return fetch('/api/save-photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(stampedPhoto),
        });
      })
      .catch(() => {});
    saveDocToFirestoreReliable('photos', stampedPhoto.id, cleanFirestoreDoc(stampedPhoto)).then((res) => {
      if (!res.ok) {
        console.warn('Firestore edit photo failed:', res.error);
        if (res.quotaExceeded) {
          setNotifications((prev) => [
            {
              id: `notif-quota-${Date.now()}`,
              type: 'admin',
              title: 'ক্লাউড ডাটাবেজ ডেইলি কোটা পূর্ণ!',
              message: 'Firebase Firestore আজকের ফ্রি ডেইলি কোটা পূর্ণ হয়েছে — তাই লাইভ ক্লাউডে সেভ হয়নি। কোটা রিসেট বা Blaze প্ল্যানে সাথে সাথে সিঙ্ক হবে।',
              time: 'Just now',
            },
            ...prev,
          ]);
        }
      }
    });
    setUnlockRevision((r) => r + 1);
    bumpMediaSyncMeta();
    if (selectedPhoto && selectedPhoto.id === stampedPhoto.id) {
      setSelectedPhoto(stampedPhoto);
    }
  };

  const handleDeleteVideo = (videoId: string) => {
    deletedVideoIdsRef.current.add(videoId);
    setVideos((prev) => {
      const next = prev.filter((v) => v.id !== videoId);
      try {
        localStorage.setItem('zuzika_videos_v4', JSON.stringify(next));
      } catch {}
      return next;
    });
    deletePersistentVideo(videoId).catch(() => {});
    deleteDoc(doc(db, 'videos', videoId)).catch(() => {});
    deleteVideoChunksFromFirestore(videoId).catch(() => {});
    deleteLocalVideoBlob(videoId);
    isBackendStreamAvailable()
      .then((ok) => (ok ? fetch(`/api/video/${encodeURIComponent(videoId)}`, { method: 'DELETE' }) : undefined))
      .catch(() => {});
    syncDeletedMetaToFirestore();
  };

  const handleDeleteMultipleVideos = async (videoIds: string[]) => {
    if (!videoIds || videoIds.length === 0) return;
    const idSet = new Set(videoIds);
    videoIds.forEach((id) => deletedVideoIdsRef.current.add(id));
    setVideos((prev) => {
      const next = prev.filter((v) => !idSet.has(v.id));
      try {
        localStorage.setItem('zuzika_videos_v4', JSON.stringify(next));
      } catch {}
      return next;
    });
    const hasBackend = await isBackendStreamAvailable().catch(() => false);
    for (let i = 0; i < videoIds.length; i += 10) {
      const chunk = videoIds.slice(i, i + 10);
      await Promise.allSettled(
        chunk.flatMap((id) => [
          deletePersistentVideo(id),
          deleteDoc(doc(db, 'videos', id)),
          deleteVideoChunksFromFirestore(id),
          Promise.resolve(deleteLocalVideoBlob(id)),
          ...(hasBackend ? [fetch(`/api/video/${encodeURIComponent(id)}`, { method: 'DELETE' })] : []),
        ])
      );
    }
    syncDeletedMetaToFirestore();
  };

  const handleEditVideo = (updatedVideo: VideoItem) => {
    const stampedVideo: VideoItem = {
      ...updatedVideo,
      updatedAtMs: Date.now(),
    };
    setVideos((prev) => {
      const next = prev.map((v) => (v.id === stampedVideo.id ? stampedVideo : v));
      try {
        localStorage.setItem('zuzika_videos_v4', JSON.stringify(next));
      } catch {}
      return next;
    });
    savePersistentVideo(stampedVideo).catch(() => {});
    isBackendStreamAvailable()
      .then((hasBackend) => {
        if (!hasBackend) return;
        return fetch('/api/save-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(stampedVideo),
        });
      })
      .catch(() => {});
    saveDocToFirestoreReliable('videos', stampedVideo.id, cleanFirestoreDoc(stampedVideo)).then((res) => {
      if (!res.ok) {
        console.warn('Firestore edit video failed:', res.error);
        if (res.quotaExceeded) {
          setNotifications((prev) => [
            {
              id: `notif-quota-v-${Date.now()}`,
              type: 'admin',
              title: 'ক্লাউড ডাটাবেজ ডেইলি কোটা পূর্ণ!',
              message: 'Firebase Firestore আজকের ফ্রি ডেইলি কোটা পূর্ণ হয়েছে — তাই লাইভ ক্লাউডে সেভ হয়নি। কোটা রিসেট বা Blaze প্ল্যানে সাথে সাথে সিঙ্ক হবে।',
              time: 'Just now',
            },
            ...prev,
          ]);
        }
      }
    });
    setUnlockRevision((r) => r + 1);
    bumpMediaSyncMeta();
    if (selectedVideo && selectedVideo.id === stampedVideo.id) {
      setSelectedVideo(stampedVideo);
    }
  };

  const handleDeleteComment = (commentId: string) => {
    setComments((prev) => prev.filter((c) => c.id !== commentId));
    deleteDoc(doc(db, 'comments', commentId)).catch(() => {});
  };

  const handleAdminReplyComment = (commentId: string, replyText: string) => {
    const now = Date.now();
    const adminReply = {
      id: `rep-${now}`,
      authorName: 'SUZIKA Admin',
      content: replyText,
      timestamp: formatExactDateTime(now),
    };
    setComments((prev) =>
      prev.map((c) => {
        if (c.id === commentId) {
          const updatedReplies = [...(c.replies || []), adminReply];
          updateDoc(doc(db, 'comments', commentId), { replies: updatedReplies }).catch(() => {});
          return { ...c, replies: updatedReplies };
        }
        return c;
      })
    );
  };

  const handleAdminReplyUserMessage = (messageId: string, replyText: string) => {
    const now = Date.now();
    const replyData = {
      adminName: 'SUZIKA Admin Desk',
      text: replyText,
      timestamp: formatExactDateTime(now),
    };
    setAdminMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, status: 'replied', reply: replyData } : m))
    );
    updateDoc(doc(db, 'adminMessages', messageId), {
      status: 'replied',
      reply: replyData,
    }).catch(() => {});

    setNotifications((prev) => [
      {
        id: `notif-${now}`,
        type: 'admin',
        title: 'New Admin Reply Dispatched',
        message: replyText,
        time: formatExactDateTime(now),
      },
      ...prev,
    ]);
  };

  const handleUpdateBannerConfig = (newConfig: AppBannerConfig) => {
    const stampedConfig = {
      ...newConfig,
      updatedAtMs: Date.now(),
    };
    const cleanedConfig = cleanFirestoreDoc(stampedConfig);
    setBannerConfig(stampedConfig);
    saveDocToFirestoreReliable('settings', 'bannerConfig', cleanedConfig).then((res) => {
      if (!res.ok) {
        console.warn('Firestore bannerConfig save notice:', res.error);
      }
    });
    bumpMediaSyncMeta();
    isBackendStreamAvailable()
      .then((hasBackend) => {
        if (!hasBackend) return;
        return fetch('/api/save-banner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cleanedConfig),
        });
      })
      .catch((err) => console.warn('Server save-banner notice:', err));
  };

  const handleUpdateFeaturedAppLink = async (
    nextConfig: FeaturedAppLinkConfig
  ): Promise<{ ok: boolean; error?: string }> => {
    const safeUrl = normalizeSafeHttpUrl(nextConfig.url);
    if (!safeUrl) {
      return { ok: false, error: 'Only valid HTTP or HTTPS website URLs are allowed.' };
    }
    if (nextConfig.imageUrl && !isSafeImageSource(nextConfig.imageUrl)) {
      return { ok: false, error: 'Thumbnail image URL is not safe or valid.' };
    }

    const stamped = normalizeFeaturedAppLinkConfig(
      {
        ...nextConfig,
        url: safeUrl,
        updatedAtMs: Date.now(),
      },
      featuredAppLink,
      true
    );
    const cleaned = cleanFirestoreDoc(stamped);

    try {
      const res = await saveDocToFirestoreReliable('settings', 'featuredAppLink', cleaned);
      if (!res.ok) {
        handleFirestoreError(
          new Error(res.error || 'Firestore write rejected'),
          OperationType.WRITE,
          'settings/featuredAppLink'
        );
        return { ok: false, error: res.error || 'Firestore write rejected' };
      }
      setFeaturedAppLink(stamped);
      return { ok: true };
    } catch (err: any) {
      const info = handleFirestoreError(err, OperationType.WRITE, 'settings/featuredAppLink');
      return { ok: false, error: info.error };
    }
  };

  // Private VIP Gallery & Coin Recharge Handlers
  const handleAddPrivateVideo = async (video: PrivateVideoItem) => {
    setPrivateVideos((prev) => {
      const filtered = prev.filter((v) => v.id !== video.id);
      const updated = [video, ...filtered];
      updated.sort(sortMediaNewestFirst);
      return updated;
    });
    await saveDocToFirestoreReliable('privateVideos', video.id, cleanFirestoreDoc(video)).catch((err) => {
      console.warn('Private video Firestore write error:', err);
    });
    bumpMediaSyncMeta();
  };

  const handleDeletePrivateVideo = (videoId: string) => {
    deletedVideoIdsRef.current.add(videoId);
    setPrivateVideos((prev) => prev.filter((v) => v.id !== videoId));
    deletePersistentPrivateVideo(videoId).catch(() => {});
    deleteDoc(doc(db, 'privateVideos', videoId)).catch(() => {});
    deleteVideoChunksFromFirestore(videoId).catch(() => {});
    deleteLocalVideoBlob(videoId);
    syncDeletedMetaToFirestore();
    if (selectedPrivateVideo?.id === videoId) {
      setSelectedPrivateVideo(null);
    }
  };

  const handleUpdatePrivateVideo = async (updatedVideo: PrivateVideoItem) => {
    const stamped: PrivateVideoItem = {
      ...updatedVideo,
      updatedAtMs: Date.now(),
    };
    setPrivateVideos((prev) => {
      const next = prev.map((v) => (v.id === stamped.id ? stamped : v));
      next.sort(sortMediaNewestFirst);
      return next;
    });
    if (selectedPrivateVideo?.id === stamped.id) {
      setSelectedPrivateVideo(stamped);
    }
    const cleaned = cleanFirestoreDoc(stamped);
    await saveDocToFirestoreReliable('privateVideos', stamped.id, cleaned).catch((err) => {
      console.warn('Private video Firestore update error:', err);
    });
    bumpMediaSyncMeta();
  };

  const handleApplyGlobalFreePreviewToAll = async (seconds: number) => {
    const cleanSeconds = Math.max(0, Math.floor(seconds));
    const now = Date.now();
    const updatedConfig: AppBannerConfig = {
      ...bannerConfig,
      privateFreePreviewEnabled: cleanSeconds > 0,
      privateFreePreviewSeconds: cleanSeconds,
    };
    handleUpdateBannerConfig(updatedConfig);

    const targets = [...privateVideos];
    setPrivateVideos((prev) =>
      prev.map((v) => ({
        ...v,
        freePreviewSeconds: cleanSeconds,
        updatedAtMs: now,
      }))
    );

    const CONCURRENCY = 6;
    let idx = 0;
    const runWorker = async () => {
      while (idx < targets.length) {
        const cur = targets[idx++];
        const updatedItem: PrivateVideoItem = {
          ...cur,
          freePreviewSeconds: cleanSeconds,
          updatedAtMs: now,
        };
        await saveDocToFirestoreReliable('privateVideos', cur.id, cleanFirestoreDoc(updatedItem)).catch(() => {});
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length || 1) }, () => runWorker()));
    bumpMediaSyncMeta();
  };

  const handleBatchUpdatePrivateVideosPreviewSeconds = async (
    videoIds: string[],
    seconds: number | undefined,
    coinPriceOverride?: number
  ) => {
    const idSet = new Set(videoIds);
    if (idSet.size === 0) return;
    const now = Date.now();
    const cleanSeconds =
      typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
        ? Math.floor(seconds)
        : undefined;
    const cleanCoins =
      typeof coinPriceOverride === 'number' && Number.isFinite(coinPriceOverride) && coinPriceOverride >= 1
        ? Math.floor(coinPriceOverride)
        : undefined;

    const targets = privateVideos.filter((v) => idSet.has(v.id));
    setPrivateVideos((prev) =>
      prev.map((v) => {
        if (!idSet.has(v.id)) return v;
        const next: PrivateVideoItem = {
          ...v,
          ...(cleanCoins !== undefined ? { coinPrice: cleanCoins } : {}),
          updatedAtMs: now,
        };
        if (cleanSeconds === undefined) {
          delete next.freePreviewSeconds;
        } else {
          next.freePreviewSeconds = cleanSeconds;
        }
        return next;
      })
    );

    if (selectedPrivateVideo && idSet.has(selectedPrivateVideo.id)) {
      const nextSelected: PrivateVideoItem = {
        ...selectedPrivateVideo,
        ...(cleanCoins !== undefined ? { coinPrice: cleanCoins } : {}),
        updatedAtMs: now,
      };
      if (cleanSeconds === undefined) {
        delete nextSelected.freePreviewSeconds;
      } else {
        nextSelected.freePreviewSeconds = cleanSeconds;
      }
      setSelectedPrivateVideo(nextSelected);
    }

    const CONCURRENCY = 6;
    let idx = 0;
    const runWorker = async () => {
      while (idx < targets.length) {
        const cur = targets[idx++];
        const updatedItem: PrivateVideoItem = {
          ...cur,
          ...(cleanCoins !== undefined ? { coinPrice: cleanCoins } : {}),
          updatedAtMs: now,
        };
        if (cleanSeconds === undefined) {
          delete updatedItem.freePreviewSeconds;
        } else {
          updatedItem.freePreviewSeconds = cleanSeconds;
        }
        await saveDocToFirestoreReliable('privateVideos', cur.id, cleanFirestoreDoc(updatedItem)).catch(() => {});
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length || 1) }, () => runWorker()));
    bumpMediaSyncMeta();
  };

  const handleSubmitRechargeRequest = async (payload: {
    name: string;
    phone: string;
    method: 'bkash' | 'nagad' | 'rocket';
    pkg: CoinPackage;
    trxId: string;
    screenshotUrl?: string;
    targetNumber: string;
  }) => {
    const cleanPhone = payload.phone.trim();
    const userId = `user-${cleanPhone.replace(/[^0-9]/g, '') || Date.now()}`;

    if (!userProfile.isLoggedIn || !userProfile.phone) {
      const loginRes = handleUserLogin(payload.name, cleanPhone);
      if (!loginRes.ok) {
        throw new Error(loginRes.error || 'এই ডিভাইসে একটির বেশি অ্যাকাউন্ট খোলা যাবে না।');
      }
    }

    const reqDoc: CoinRechargeRequest = {
      id: `req-${Date.now()}`,
      userId,
      userName: payload.name,
      userPhone: cleanPhone,
      method: payload.method,
      packageId: payload.pkg.id,
      coins: payload.pkg.coins,
      amountBdt: payload.pkg.priceBdt,
      trxId: payload.trxId,
      ...(payload.screenshotUrl ? { screenshotUrl: payload.screenshotUrl } : {}),
      targetNumber: payload.targetNumber,
      status: 'pending',
      createdAt: new Date().toLocaleString(),
      createdAtMs: Date.now(),
    };

    setCoinRechargeRequests((prev) => [reqDoc, ...prev]);
    await setDoc(doc(db, 'coinRechargeRequests', reqDoc.id), cleanFirestoreDoc(reqDoc));

    setNotifications((prev) => [
      {
        id: `notif-req-${Date.now()}`,
        type: 'admin',
        title: 'কয়েন রিচার্জ রিকোয়েস্ট জমা হয়েছে',
        message: `${payload.pkg.coins} Coins (৳${payload.pkg.priceBdt} - ${payload.method.toUpperCase()}) রিচার্জ রিকোয়েস্ট অ্যাডমিনের কাছে পাঠানো হয়েছে।`,
        time: 'Just now',
      },
      ...prev,
    ]);
  };

  const handleApproveRechargeRequest = async (req: CoinRechargeRequest) => {
    if (req.status !== 'pending') return;
    const processedAtMs = Date.now();

    setCoinRechargeRequests((prev) =>
      prev.map((r) => (r.id === req.id ? { ...r, status: 'approved', processedAtMs } : r))
    );
    await setDoc(
      doc(db, 'coinRechargeRequests', req.id),
      cleanFirestoreDoc({ ...req, status: 'approved', processedAtMs }),
      { merge: true }
    ).catch(() => {});

    const existingUser = registeredUsers.find((u) => u.id === req.userId || u.phone === req.userPhone);
    const targetUserId = existingUser?.id || req.userId;
    const nextCoins = (existingUser?.coins || 0) + req.coins;
    const createdAtMs = existingUser?.createdAtMs && existingUser.createdAtMs > 0 ? existingUser.createdAtMs : processedAtMs;

    const updatedUserAcc: UserAccount = {
      id: targetUserId,
      name: existingUser?.name || req.userName,
      phone: existingUser?.phone || req.userPhone,
      avatarUrl: existingUser?.avatarUrl || '',
      avatarText: existingUser?.avatarText || (req.userName?.charAt(0).toUpperCase() || 'U'),
      joinedDate: formatExactDateTime(createdAtMs),
      createdAtMs,
      isActive: existingUser?.isActive ?? true,
      lastActiveAtMs: existingUser?.lastActiveAtMs || processedAtMs,
      likedPhotoIds: existingUser?.likedPhotoIds || [],
      likedVideoIds: existingUser?.likedVideoIds || [],
      coins: nextCoins,
      ...(typeof existingUser?.freeSmsUsed === 'number' ? { freeSmsUsed: existingUser.freeSmsUsed } : {}),
      ...(existingUser?.deviceId ? { deviceId: existingUser.deviceId } : {}),
      unlockedPrivateVideoIds: existingUser?.unlockedPrivateVideoIds || [],
    };

    setRegisteredUsers((prev) => {
      const others = prev.filter((u) => u.id !== targetUserId && u.phone !== req.userPhone);
      const next = [updatedUserAcc, ...others];
      next.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      return next;
    });

    await setDoc(doc(db, 'registeredUsers', targetUserId), cleanFirestoreDoc(updatedUserAcc), { merge: true }).catch(() => {});

    if (userProfile.phone && (userProfile.phone === req.userPhone || targetUserId === `user-${userProfile.phone.replace(/[^0-9]/g, '')}`)) {
      setUserProfile((p) => ({ ...p, coins: nextCoins }));
    }
  };

  const handleRejectRechargeRequest = async (req: CoinRechargeRequest) => {
    if (req.status !== 'pending') return;
    const processedAtMs = Date.now();
    setCoinRechargeRequests((prev) =>
      prev.map((r) => (r.id === req.id ? { ...r, status: 'rejected', processedAtMs } : r))
    );
    await setDoc(
      doc(db, 'coinRechargeRequests', req.id),
      cleanFirestoreDoc({ ...req, status: 'rejected', processedAtMs }),
      { merge: true }
    ).catch(() => {});
  };

  const handleRequestPaymentNumber = async (payload: {
    name?: string;
    phone: string;
    method: 'bkash' | 'nagad' | 'rocket';
    pkg: CoinPackage;
  }): Promise<PaymentNumberRequest> => {
    const cleanPhone = payload.phone.trim();
    const digits = normalizePhoneDigits(cleanPhone);
    const requesterId = digits ? `user-${digits}` : myChatParticipantId;
    const finalName = (payload.name || userProfile.name || `User ${cleanPhone.slice(-4) || 'VIP'}`).trim();

    if ((!userProfile.isLoggedIn || !userProfile.phone) && cleanPhone.length >= 6) {
      const loginRes = handleUserLogin(finalName, cleanPhone);
      if (!loginRes.ok) {
        throw new Error(loginRes.error || 'এই ডিভাইসে একটির বেশি অ্যাকাউন্ট খোলা যাবে না।');
      }
    }

    const reqDoc: PaymentNumberRequest = {
      id: `numreq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      requesterId,
      userName: finalName,
      userPhone: cleanPhone,
      method: payload.method,
      packageId: payload.pkg.id,
      coins: payload.pkg.coins,
      amountBdt: payload.pkg.priceBdt,
      status: 'pending',
      createdAt: new Date().toLocaleString(),
      createdAtMs: Date.now(),
    };

    setPaymentNumberRequests((prev) => [reqDoc, ...prev]);

    try {
      await setDoc(doc(db, 'paymentNumberRequests', reqDoc.id), cleanFirestoreDoc(reqDoc));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'paymentNumberRequests', { rethrow: true });
    }

    return reqDoc;
  };

  const handleApprovePaymentNumberRequest = async (
    req: PaymentNumberRequest,
    customNumber?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const fallbackNum =
      req.method === 'bkash'
        ? bannerConfig.bkashNumber
        : req.method === 'nagad'
        ? bannerConfig.nagadNumber
        : bannerConfig.rocketNumber;
    const numberToSend = String(customNumber ?? fallbackNum ?? '').trim();
    if (!numberToSend) {
      return { ok: false, error: `Please enter a ${req.method.toUpperCase()} number before approving.` };
    }

    const processedAtMs = Date.now();
    const updated: PaymentNumberRequest = {
      ...req,
      status: 'approved',
      approvedNumber: numberToSend,
      processedAtMs,
    };

    setPaymentNumberRequests((prev) => prev.map((r) => (r.id === req.id ? updated : r)));

    try {
      await setDoc(doc(db, 'paymentNumberRequests', req.id), cleanFirestoreDoc(updated), { merge: true });
      return { ok: true };
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, 'paymentNumberRequests');
      return { ok: false, error: err?.message || 'Failed to approve payment number request.' };
    }
  };

  const handleRejectPaymentNumberRequest = async (req: PaymentNumberRequest) => {
    if (req.status !== 'pending') return;
    const processedAtMs = Date.now();
    const updated: PaymentNumberRequest = {
      ...req,
      status: 'rejected',
      processedAtMs,
    };
    setPaymentNumberRequests((prev) => prev.map((r) => (r.id === req.id ? updated : r)));
    try {
      await setDoc(doc(db, 'paymentNumberRequests', req.id), cleanFirestoreDoc(updated), { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'paymentNumberRequests');
    }
  };

  const handleGiftUserCoins = (userId: string, coinsDelta: number) => {
    const targetUser = registeredUsers.find((u) => u.id === userId);
    if (!targetUser) return;
    const nextCoins = Math.max(0, (targetUser.coins || 0) + coinsDelta);

    setRegisteredUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, coins: nextCoins } : u))
    );
    setDoc(
      doc(db, 'registeredUsers', userId),
      cleanFirestoreDoc({ ...targetUser, coins: nextCoins }),
      { merge: true }
    ).catch(() => {});

    if (userProfile.phone && targetUser.phone === userProfile.phone) {
      setUserProfile((p) => ({ ...p, coins: nextCoins }));
    }
  };

  const handleUnlockPrivateVideoWithCoins = async (video: PrivateVideoItem): Promise<boolean> => {
    const currentCoins = userProfile.coins || 0;
    const alreadyUnlocked = (userProfile.unlockedPrivateVideoIds || []).includes(video.id);
    if (alreadyUnlocked) return true;

    if (currentCoins < video.coinPrice) {
      return false;
    }

    const nextCoins = currentCoins - video.coinPrice;
    const nextUnlocked = Array.from(new Set([...(userProfile.unlockedPrivateVideoIds || []), video.id]));

    setUserProfile((prev) => ({
      ...prev,
      coins: nextCoins,
      unlockedPrivateVideoIds: nextUnlocked,
    }));

    if (userProfile.phone) {
      const now = Date.now();
      const cleanPhoneDigits = userProfile.phone.replace(/[^0-9]/g, '');
      const userId = `user-${cleanPhoneDigits || now}`;
      const existingUser = registeredUsers.find((u) => u.id === userId || u.phone === userProfile.phone);
      const createdAtMs = existingUser?.createdAtMs && existingUser.createdAtMs > 0 ? existingUser.createdAtMs : now;

      setRegisteredUsers((prev) =>
        prev.map((u) =>
          u.id === userId || u.phone === userProfile.phone
            ? { ...u, coins: nextCoins, unlockedPrivateVideoIds: nextUnlocked, isActive: true, lastActiveAtMs: now }
            : u
        )
      );

      await setDoc(
        doc(db, 'registeredUsers', existingUser?.id || userId),
        cleanFirestoreDoc({
          ...(existingUser || {
            id: userId,
            name: userProfile.name || 'Guest',
            phone: userProfile.phone,
            avatarUrl: userProfile.avatarUrl || '',
            avatarText: userProfile.avatarText || 'U',
            joinedDate: formatExactDateTime(createdAtMs),
            createdAtMs,
          }),
          coins: nextCoins,
          unlockedPrivateVideoIds: nextUnlocked,
          isActive: true,
          lastActiveAtMs: now,
        }),
        { merge: true }
      ).catch(() => {});
    }

    const notifNow = Date.now();
    setNotifications((prev) => [
      {
        id: `notif-unlock-${notifNow}`,
        type: 'like',
        title: 'প্রাইভেট ভিডিও আনলক হয়েছে! 🔓',
        message: `"${video.title}" আনলক করতে ${video.coinPrice} Coins ব্যবহার হয়েছে। বাকি ব্যালেন্স: ${nextCoins} Coins।`,
        time: formatExactDateTime(notifNow),
      },
      ...prev,
    ]);

    return true;
  };

  const handleUnlockMediaItemWithCoins = async (
    itemId: string,
    itemTitle: string,
    coinCost: number,
    mediaType: 'photo' | 'video'
  ): Promise<boolean> => {
    const cost = Math.max(1, Number(coinCost) || 50);
    const currentCoins = userProfile.coins || 0;
    const alreadyUnlocked = (userProfile.unlockedPrivateVideoIds || []).includes(itemId);
    if (alreadyUnlocked) return true;
    if (currentCoins < cost) return false;

    const nextCoins = currentCoins - cost;
    const nextUnlocked = Array.from(new Set([...(userProfile.unlockedPrivateVideoIds || []), itemId]));

    setUserProfile((prev) => ({
      ...prev,
      coins: nextCoins,
      unlockedPrivateVideoIds: nextUnlocked,
    }));

    if (userProfile.phone) {
      const now = Date.now();
      const cleanPhoneDigits = userProfile.phone.replace(/[^0-9]/g, '');
      const userId = `user-${cleanPhoneDigits || now}`;
      const existingUser = registeredUsers.find((u) => u.id === userId || u.phone === userProfile.phone);
      const createdAtMs = existingUser?.createdAtMs && existingUser.createdAtMs > 0 ? existingUser.createdAtMs : now;

      setRegisteredUsers((prev) =>
        prev.map((u) =>
          u.id === userId || u.phone === userProfile.phone
            ? { ...u, coins: nextCoins, unlockedPrivateVideoIds: nextUnlocked, isActive: true, lastActiveAtMs: now }
            : u
        )
      );

      await setDoc(
        doc(db, 'registeredUsers', existingUser?.id || userId),
        cleanFirestoreDoc({
          ...(existingUser || {
            id: userId,
            name: userProfile.name || 'Guest',
            phone: userProfile.phone,
            avatarUrl: userProfile.avatarUrl || '',
            avatarText: userProfile.avatarText || 'U',
            joinedDate: formatExactDateTime(createdAtMs),
            createdAtMs,
          }),
          coins: nextCoins,
          unlockedPrivateVideoIds: nextUnlocked,
          isActive: true,
          lastActiveAtMs: now,
        }),
        { merge: true }
      ).catch(() => {});
    }

    setUnlockRevision((r) => r + 1);
    const notifNow = Date.now();
    setNotifications((prev) => [
      {
        id: `notif-coin-unlock-${notifNow}`,
        type: 'like',
        title: mediaType === 'photo' ? 'ফটো আনলক হয়েছে! 🔓' : 'ভিডিও আনলক হয়েছে! 🔓',
        message: `"${itemTitle}" আনলক করতে ${cost} Coins ব্যবহার হয়েছে। বাকি ব্যালেন্স: ${nextCoins} Coins।`,
        time: formatExactDateTime(notifNow),
      },
      ...prev,
    ]);

    return true;
  };

  const handleExportData = () => {
    const backupData = {
      photos,
      videos,
      comments,
      adminMessages,
      bannerConfig,
      userProfile,
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zuzika_call_pic_backup_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportData = (jsonString: string) => {
    const data = JSON.parse(jsonString);
    if (data.photos && Array.isArray(data.photos)) {
      setPhotos(data.photos);
      data.photos.forEach((p: PhotoItem) => setDoc(doc(db, 'photos', p.id), cleanFirestoreDoc(p)).catch(() => {}));
    }
    if (data.videos && Array.isArray(data.videos)) {
      setVideos(data.videos);
      data.videos.forEach((v: VideoItem) => setDoc(doc(db, 'videos', v.id), cleanFirestoreDoc(v)).catch(() => {}));
    }
    if (data.comments && Array.isArray(data.comments)) {
      setComments(data.comments);
      data.comments.forEach((c: CommunityComment) => setDoc(doc(db, 'comments', c.id), cleanFirestoreDoc(c)).catch(() => {}));
    }
    if (data.adminMessages && Array.isArray(data.adminMessages)) {
      setAdminMessages(data.adminMessages);
      data.adminMessages.forEach((m: AdminMessage) => setDoc(doc(db, 'adminMessages', m.id), cleanFirestoreDoc(m)).catch(() => {}));
    }
    if (data.bannerConfig) {
      handleUpdateBannerConfig(data.bannerConfig);
    }
    if (data.userProfile) setUserProfile(data.userProfile);
  };

  const handleResetData = () => {
    purgeAllLegacyMediaCaches();
    localStorage.removeItem('zuzika_photos_v4');
    localStorage.removeItem('zuzika_videos_v4');
    localStorage.removeItem('zuzika_comments_v1');
    localStorage.removeItem('zuzika_messages_v1');
    localStorage.removeItem('zuzika_profile_v1');
    localStorage.removeItem('zuzika_banner_config_v1');
    localStorage.removeItem('zuzika_registered_users_v1');
    setPhotos(INITIAL_PHOTOS);
    setVideos(INITIAL_VIDEOS);
    setComments(INITIAL_COMMENTS);
    setAdminMessages(INITIAL_MESSAGES);
    setUserProfile(INITIAL_PROFILE);
    setRegisteredUsers([]);
    setBannerConfig(DEFAULT_BANNER_CONFIG);
  };

  // Upload permission check
  const [restrictedNotice, setRestrictedNotice] = useState<string | null>(null);

  const handleOpenUpload = () => {
    const isPublicAllowed = bannerConfig.allowPublicUploads !== false;
    const isAdminAuth = typeof window !== 'undefined' && sessionStorage.getItem('zuzika_admin_auth') === 'true';

    if (!isPublicAllowed && !isAdminAuth) {
      setRestrictedNotice('পাবলিক আপলোড বর্তমানে বন্ধ রাখা হয়েছে। শুধুমাত্র অ্যাডমিন ছবি/ভিডিও আপলোড করতে পারবেন।');
      setTimeout(() => setRestrictedNotice(null), 6000);
      return;
    }
    setIsUploadOpen(true);
  };

  const getThemeWrapperClass = () => {
    if (!isAdminLoggedIn || currentTab !== 'admin') {
      return 'bg-[#080a12] text-[#f7f7fb] selection:bg-[#ff35bb]/30';
    }
    switch (adminThemeColor) {
      case 'gold':
        return 'bg-gradient-to-b from-[#180e02] via-[#0d0914] to-[#1a0808] text-[#fff9eb] selection:bg-[#ffd700]/40';
      case 'ruby':
        return 'bg-gradient-to-b from-[#24030d] via-[#100714] to-[#1c0512] text-[#ffebee] selection:bg-[#e63946]/40';
      case 'emerald':
        return 'bg-gradient-to-b from-[#031c12] via-[#071318] to-[#04121a] text-[#e8f5e9] selection:bg-[#2a9d8f]/40';
      case 'cyber':
        return 'bg-gradient-to-b from-[#16062b] via-[#0d0f24] to-[#051c24] text-[#f7f7fb] selection:bg-[#8338ec]/40';
    }
  };

  const getShellClass = () => {
    if (!isAdminLoggedIn || currentTab !== 'admin') {
      return viewMode === 'mobile'
        ? 'w-full sm:max-w-[480px] bg-[#090c16] sm:my-3 sm:rounded-[28px] sm:border sm:border-[#252a3d] sm:shadow-[0_0_50px_rgba(0,0,0,0.8)]'
        : 'w-full max-w-6xl sm:px-6';
    }
    const borderGlow =
      adminThemeColor === 'gold'
        ? 'sm:border-[#ffd700]/60 sm:shadow-[0_0_50px_rgba(255,215,0,0.25)]'
        : adminThemeColor === 'ruby'
        ? 'sm:border-[#e63946]/60 sm:shadow-[0_0_50px_rgba(230,57,70,0.25)]'
        : adminThemeColor === 'emerald'
        ? 'sm:border-[#2a9d8f]/60 sm:shadow-[0_0_50px_rgba(42,157,143,0.25)]'
        : 'sm:border-[#8338ec]/60 sm:shadow-[0_0_50px_rgba(131,56,236,0.25)]';

    return viewMode === 'mobile'
      ? `w-full sm:max-w-[480px] bg-[#0c0803] sm:my-3 sm:rounded-[28px] sm:border ${borderGlow}`
      : 'w-full max-w-6xl sm:px-6';
  };

  return (
    <div className={`min-h-screen w-full max-w-full overflow-x-clip flex flex-col justify-between transition-colors duration-500 ${getThemeWrapperClass()}`}>
      {/* Outer Shell Wrapper (Mobile App Frame or Wide Multi-Column) */}
      <div className={`mx-auto w-full max-w-full min-w-0 transition-all duration-300 min-h-screen flex flex-col ${getShellClass()}`}>
        {/* Sticky Royal Admin Active Bar - ONLY shown when viewing Admin Tab */}
        {isAdminLoggedIn && currentTab === 'admin' && (
          <div className="sticky top-0 z-50 w-full max-w-full bg-gradient-to-r from-[#ffd700] via-[#ff9800] to-[#ff35bb] text-black px-3 py-1.5 text-xs font-black flex flex-wrap items-center justify-between gap-2 shadow-xl shadow-amber-500/25 select-none animate-in slide-in-from-top duration-200">
            <div className="flex items-center gap-2">
              <span className="flex h-2.5 w-2.5 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-black opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-black"></span>
              </span>
              <span className="tracking-wide uppercase text-[11px] font-black flex items-center gap-1">
                <Crown className="w-3.5 h-3.5 fill-black" />
                <span>Suzika Admin Active ({adminThemeColor.toUpperCase()} Theme)</span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* Color Theme Selector for Admin */}
              <div className="flex items-center gap-1 bg-black/25 px-2 py-0.5 rounded-lg border border-black/20">
                <span className="text-[10px] text-black font-bold hidden xs:inline">Theme:</span>
                <button
                  type="button"
                  onClick={() => handleSelectAdminTheme('gold')}
                  title="Royal Gold Theme"
                  className={`w-3.5 h-3.5 rounded-full bg-[#ffd700] border transition-transform ${adminThemeColor === 'gold' ? 'border-black scale-125 shadow-sm' : 'border-transparent opacity-60 hover:opacity-100'}`}
                />
                <button
                  type="button"
                  onClick={() => handleSelectAdminTheme('ruby')}
                  title="Ruby Crimson Theme"
                  className={`w-3.5 h-3.5 rounded-full bg-[#e63946] border transition-transform ${adminThemeColor === 'ruby' ? 'border-black scale-125 shadow-sm' : 'border-transparent opacity-60 hover:opacity-100'}`}
                />
                <button
                  type="button"
                  onClick={() => handleSelectAdminTheme('emerald')}
                  title="Emerald VIP Theme"
                  className={`w-3.5 h-3.5 rounded-full bg-[#2a9d8f] border transition-transform ${adminThemeColor === 'emerald' ? 'border-black scale-125 shadow-sm' : 'border-transparent opacity-60 hover:opacity-100'}`}
                />
                <button
                  type="button"
                  onClick={() => handleSelectAdminTheme('cyber')}
                  title="Cyber Neon Theme"
                  className={`w-3.5 h-3.5 rounded-full bg-[#8338ec] border transition-transform ${adminThemeColor === 'cyber' ? 'border-black scale-125 shadow-sm' : 'border-transparent opacity-60 hover:opacity-100'}`}
                />
              </div>

              {currentTab !== 'admin' && (
                <button
                  onClick={() => {
                    soundFX.playPop();
                    setCurrentTab('admin');
                  }}
                  className="px-2.5 py-0.5 rounded-md bg-black/20 hover:bg-black/35 text-black text-[11px] font-bold"
                >
                  Dashboard
                </button>
              )}

              {/* Prominent Exit Button */}
              <button
                onClick={handleExitAdminMode}
                className="px-3 py-1 rounded-lg bg-black text-[#ffd700] hover:bg-black/85 font-black text-xs flex items-center gap-1 shadow-md active:scale-95 transition-all"
                title="Exit Admin control and return to standard mode"
              >
                <LogOut className="w-3.5 h-3.5 text-amber-400" />
                <span>Exit Admin</span>
              </button>
            </div>
          </div>
        )}



        {/* Public Upload Restriction Notice */}
        {restrictedNotice && (
          <div className="mx-3 mt-2 p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-between gap-3 text-xs text-amber-200 animate-in fade-in">
            <span>{restrictedNotice}</span>
            <button
              onClick={() => setRestrictedNotice(null)}
              className="px-2.5 py-1 rounded-xl bg-amber-500 text-black font-bold shrink-0 hover:bg-amber-400 text-xs"
            >
              ঠিক আছে
            </button>
          </div>
        )}

        {/* Sticky App Header */}
        <Header
          currentTab={currentTab}
          onSelectTab={(tab) => {
            if (tab !== 'admin') {
              setIsAdminLoggedIn(false);
            }
            setCurrentTab(tab);
          }}
          userProfile={userProfile}
          unreadCount={notifications.length}
          onOpenNotifications={() => setIsNotificationsOpen(true)}
          onOpenUpload={handleOpenUpload}
          viewMode={viewMode}
          onToggleViewMode={() => setViewMode(viewMode === 'mobile' ? 'wide' : 'mobile')}
          searchQuery={searchQuery}
          onSearchChange={(q) => {
            setSearchQuery(q);
            if (q && currentTab === 'home') {
              setCurrentTab('gallery');
            }
          }}
          showUpload={isAdminLoggedIn || bannerConfig.allowPublicUploads === true}
          bannerConfig={bannerConfig}
          onOpenLogin={() => setIsGlobalLoginModalOpen(true)}
          onOpenInstallModal={() => handleOneTapInstallOrModal()}
          onOpenAdminPin={() => setIsAdminPinModalOpen(true)}
          isPwaInstalled={isPwaInstalled}
          isPwaPromptReady={isInstallable}
        />

        {/* Main Content View Switcher */}
        <main className="flex-1 min-w-0 w-full max-w-full px-1.5 py-2 sm:p-5 overflow-x-clip">
          {/* 1. Slim Top Banner Ad aligned to tab grid width underneath Header */}
          {currentTab !== 'admin' && (
            <div className={`w-full ${currentTab === 'private' ? 'max-w-3xl' : 'max-w-2xl'} mx-auto mb-2.5 overflow-hidden`}>
              <BannerAd320x50 placement={`header-${currentTab}`} config={bannerConfig} className="!my-0" />
            </div>
          )}

          {currentTab === 'home' && (
            <HomeView
              key={`home-${unlockRevision}`}
              photos={photos}
              videos={videos}
              onSelectPhoto={handleSelectPhoto}
              onSelectVideo={handleSelectVideo}
              onNavigateTab={setCurrentTab}
              onOpenUpload={handleOpenUpload}
              onSelectCategory={(cat) => {
                setSelectedCategory(cat);
                setCurrentTab('gallery');
              }}
              bannerConfig={bannerConfig}
              userProfile={userProfile}
              isPwaInstalled={isPwaInstalled}
              isInstallable={isInstallable}
              onInstallAppClick={() => handleOneTapInstallOrModal()}
              onOpenChat={() => setIsSmartChatOpen(true)}
              unreadChatCount={smartChatUnreadCount}
            />
          )}

          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center">
                <div className="w-7 h-7 rounded-full border-2 border-[#ff35bb] border-t-transparent animate-spin" />
              </div>
            }
          >
            {currentTab === 'gallery' && (
              <GalleryView
                key={`gallery-${unlockRevision}`}
                photos={photos}
                onSelectPhoto={handleSelectPhoto}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                onOpenUpload={handleOpenUpload}
                searchQuery={searchQuery}
                showUpload={isAdminLoggedIn || bannerConfig.allowPublicUploads === true}
                bannerConfig={bannerConfig}
                userProfile={userProfile}
                onToggleLike={handleTogglePhotoLike}
                onRequireLogin={() => requireLoginForAction('লাইক দিতে ও ছবি আনলক করতে লগইন করুন')}
                onRequestUnlockPhoto={(photo) => {
                  setRewardedAdTarget({
                    mediaId: photo.id,
                    mediaTitle: photo.title,
                    mediaType: 'photo',
                    purpose: 'unlock',
                    onSuccess: () => {
                      setSelectedPhoto(photo);
                    },
                  });
                }}
              />
            )}

            {currentTab === 'videos' && (
              <VideoView
                key={`videos-${unlockRevision}`}
                videos={videos}
                onSelectVideo={handleSelectVideo}
                onOpenUpload={handleOpenUpload}
                searchQuery={searchQuery}
                showUpload={isAdminLoggedIn || bannerConfig.allowPublicUploads === true}
                bannerConfig={bannerConfig}
                userProfile={userProfile}
                isAdmin={false}
                isUserAuthenticated={isUserAuthenticated}
                onRequireLogin={requireLoginForAction}
                onDeleteVideo={handleDeleteVideo}
                onRequestUnlockVideo={(video) => {
                  setRewardedAdTarget({
                    mediaId: video.id,
                    mediaTitle: video.title,
                    mediaType: 'video',
                    purpose: 'unlock',
                    onSuccess: () => {
                      setSelectedVideo(video);
                    },
                  });
                }}
                onRequestDownloadVideo={(video, onRewardEarnedCallback) => {
                  setPendingDownloadAd({
                    mediaTitle: video.title,
                    mediaType: 'video',
                    onDownload: onRewardEarnedCallback,
                  });
                }}
              />
            )}

            {currentTab === 'private' && (
              <PrivateGalleryView
                privateVideos={privateVideos}
                selectedGallery={selectedPrivateGallery}
                onSelectGallery={setSelectedPrivateGallery}
                userProfile={userProfile}
                userRequests={coinRechargeRequests.filter(
                  (r) => !userProfile.phone || r.userPhone === userProfile.phone
                )}
                onSelectVideo={(pv) => {
                  setSelectedPrivateVideo(pv);
                }}
                onOpenRecharge={() => {
                  setIsCoinRechargeOpen(true);
                }}
                isAdmin={isAdminLoggedIn}
                onOpenAdminPrivate={() => {
                  setAdminRequestedSection('private');
                  setCurrentTab('admin');
                }}
                bannerConfig={bannerConfig}
              />
            )}

            {currentTab === 'comments' && (
              <CommentsView
                comments={comments}
                userProfile={userProfile}
                onAddComment={handleAddCommunityComment}
                onToggleCommentLike={handleToggleCommentLike}
                onAddReply={handleAddReply}
                bannerConfig={bannerConfig}
                onRequireLogin={() => requireLoginForAction('কমেন্ট ও লাইক দিতে লগইন করুন')}
              />
            )}

            {currentTab === 'profile' && (
              <ProfileView
                userProfile={userProfile}
                onUpdateProfile={(updated) => {
                  setUserProfile((p) => {
                    const next = { ...p, ...updated };
                    if (next.isLoggedIn && next.phone) {
                      const digits = normalizePhoneDigits(next.phone);
                      const userId = `user-${digits || next.phone}`;
                      saveDocToFirestoreReliable(
                        'registeredUsers',
                        userId,
                        cleanFirestoreDoc({
                          id: userId,
                          name: next.name || 'SUZIKA User',
                          phone: next.phone,
                          avatarUrl: next.avatarUrl || '',
                          avatarText: next.avatarText || (next.name?.charAt(0).toUpperCase() || 'U'),
                          isActive: true,
                          lastActiveAtMs: Date.now(),
                        })
                      ).catch(() => {});
                    }
                    return next;
                  });
                }}
                onUserLogin={handleUserLogin}
                onUserLogout={handleUserLogout}
                boundAccountHint={deviceBoundAccount}
                adminMessages={adminMessages}
                onSendMessageToAdmin={handleSendMessageToAdmin}
                viewMode={viewMode}
                onToggleViewMode={() => setViewMode(viewMode === 'mobile' ? 'wide' : 'mobile')}
                soundEnabled={soundEnabled}
                onToggleSound={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  soundFX.enabled = next;
                }}
                onResetData={handleResetData}
                photoLikesCount={(userProfile?.likedPhotoIds || []).length}
                videoLikesCount={(userProfile?.likedVideoIds || []).length}
                onNavigateToAdmin={() => setIsAdminPinModalOpen(true)}
                bannerConfig={bannerConfig}
                featuredAppLink={featuredAppLink}
                isAdmin={isAdminLoggedIn}
                isPwaInstalled={isPwaInstalled}
                onOpenInstallModal={() => handleOneTapInstallOrModal()}
                onRequireLogin={requireLoginForAction}
                onManageTelegramLinks={() => {
                  setAdminRequestedSection('telegram');
                  setCurrentTab('admin');
                }}
                onManageFeaturedAppLink={() => {
                  setAdminRequestedSection('featured_link');
                  setCurrentTab('admin');
                }}
              />
            )}

            {currentTab === 'admin' && (
              <AdminDashboardView
                photos={photos}
                videos={videos}
                comments={comments}
                adminMessages={adminMessages}
                registeredUsers={registeredUsers}
                onDeleteRegisteredUser={handleDeleteRegisteredUser}
                guestVisitors={guestVisitors}
                onDeleteGuestVisitor={handleDeleteGuestVisitor}
                bannerConfig={bannerConfig}
                onUpdateBannerConfig={handleUpdateBannerConfig}
                featuredAppLink={featuredAppLink}
                onUpdateFeaturedAppLink={handleUpdateFeaturedAppLink}
                onDeletePhoto={handleDeletePhoto}
                onDeleteMultiplePhotos={handleDeleteMultiplePhotos}
                onEditPhoto={handleEditPhoto}
                onPreviewPhoto={(photo) => setSelectedPhoto(photo)}
                onDeleteVideo={handleDeleteVideo}
                onDeleteMultipleVideos={handleDeleteMultipleVideos}
                onEditVideo={handleEditVideo}
                onPlayVideo={(video) => setSelectedVideo(video)}
                onDeleteComment={handleDeleteComment}
                onAdminReplyComment={handleAdminReplyComment}
                onAdminReplyUserMessage={handleAdminReplyUserMessage}
                onOpenUpload={() => setIsUploadOpen(true)}
                onExportData={handleExportData}
                onImportData={handleImportData}
                onResetData={handleResetData}
                onNavigateTab={(tab) => {
                  if (tab !== 'admin') {
                    setIsAdminLoggedIn(false);
                    setAdminRequestedSection(undefined);
                  }
                  setCurrentTab(tab);
                }}
                onAdminAuthChange={setIsAdminLoggedIn}
                isAdminAuthenticated={isAdminLoggedIn}
                onPreviewApkPopup={() => setIsInstallModalOpen(true)}
                onPreviewTimedAd={() => setIsTimedAdOpen(true)}
                privateVideos={privateVideos}
                coinRechargeRequests={coinRechargeRequests}
                paymentNumberRequests={paymentNumberRequests}
                onAddPrivateVideo={handleAddPrivateVideo}
                onUpdatePrivateVideo={handleUpdatePrivateVideo}
                onPlayPrivateVideo={(pv) => setSelectedPrivateVideo(pv)}
                onApplyGlobalFreePreviewToAll={handleApplyGlobalFreePreviewToAll}
                onBatchUpdatePrivateVideosPreviewSeconds={handleBatchUpdatePrivateVideosPreviewSeconds}
                onDeletePrivateVideo={handleDeletePrivateVideo}
                onApproveRechargeRequest={handleApproveRechargeRequest}
                onRejectRechargeRequest={handleRejectRechargeRequest}
                onApprovePaymentNumberRequest={handleApprovePaymentNumberRequest}
                onRejectPaymentNumberRequest={handleRejectPaymentNumberRequest}
                onGiftUserCoins={handleGiftUserCoins}
                onOpenSmartChat={() => setIsSmartChatOpen(true)}
                smartChatUnreadCount={smartChatUnreadCount}
                smartChatMessages={smartChatMessages}
                onOpenChatWithUser={(target) => {
                  setRequestedSmartChatTarget({ ...target, seq: Date.now() });
                  setIsSmartChatOpen(true);
                }}
                initialSection={adminRequestedSection}
              />
            )}
          </Suspense>
        </main>

        {/* Bottom Tab Navigation Bar */}
        <Navigation
          currentTab={currentTab}
          onSelectTab={(tab) => {
            if (tab !== 'admin') {
              setIsAdminLoggedIn(false);
              setAdminRequestedSection(undefined);
            }
            setCurrentTab(tab);
          }}
          photoCount={photos.length}
          videoCount={videos.length}
          privateVideoCount={privateVideos.length}
          commentsCount={comments.length}
          viewMode={viewMode}
          isAdmin={isAdminLoggedIn && currentTab === 'admin'}
        />
      </div>

      {/* Modals & Overlays (Lazy Loaded Only When Opened) */}
      <Suspense fallback={null}>
        {selectedPhoto && (
          <PhotoLightbox
            key={`lightbox-${unlockRevision}-${selectedPhoto.id}`}
            photo={selectedPhoto}
            allPhotos={photos}
            onClose={() => {
              setSelectedPhoto(null);
              trackMediaViewAndMaybeShowInterstitial(bannerConfig);
            }}
            onToggleLike={handleTogglePhotoLike}
            onAddComment={handleAddPhotoComment}
            onSelectPhoto={setSelectedPhoto}
            userProfile={userProfile}
            isAdmin={isAdminLoggedIn && currentTab === 'admin'}
            onUpdatePhoto={handleEditPhoto}
            onDeletePhoto={handleDeletePhoto}
            bannerConfig={bannerConfig}
            onRequireLogin={() => setIsGlobalLoginModalOpen(true)}
            onUnlockWithCoins={async (targetPhoto) =>
              handleUnlockMediaItemWithCoins(
                targetPhoto.id,
                targetPhoto.title,
                getMediaCoinPrice(targetPhoto, bannerConfig),
                'photo'
              )
            }
            onOpenCoinRecharge={() => setIsCoinRechargeOpen(true)}
            onRequestUnlockPhoto={(photo) => {
              setRewardedAdTarget({
                mediaId: photo.id,
                mediaTitle: photo.title,
                mediaType: 'photo',
                purpose: 'unlock',
              });
            }}
            onRequestDownloadPhoto={(photo, onRewardEarnedCallback) => {
              setPendingDownloadAd({
                mediaTitle: photo.title,
                mediaType: 'photo',
                onDownload: onRewardEarnedCallback,
              });
            }}
          />
        )}

        {selectedVideo && (
          <VideoPlayerModal
            key={`videoplayer-${unlockRevision}-${selectedVideo.id}`}
            video={selectedVideo}
            onClose={() => {
              setSelectedVideo(null);
              trackMediaViewAndMaybeShowInterstitial(bannerConfig);
            }}
            onToggleLike={handleToggleVideoLike}
            bannerConfig={bannerConfig}
            onUpdateVideo={handleEditVideo}
            isAdmin={isAdminLoggedIn && currentTab === 'admin'}
            onDeleteVideo={handleDeleteVideo}
            userProfile={userProfile}
            onRequireLogin={() => setIsGlobalLoginModalOpen(true)}
            onUnlockWithCoins={async (targetVideo) =>
              handleUnlockMediaItemWithCoins(
                targetVideo.id,
                targetVideo.title,
                getMediaCoinPrice(targetVideo, bannerConfig),
                'video'
              )
            }
            onOpenCoinRecharge={() => setIsCoinRechargeOpen(true)}
            onRequestUnlockVideo={(video) => {
              setRewardedAdTarget({
                mediaId: video.id,
                mediaTitle: video.title,
                mediaType: 'video',
                purpose: 'unlock',
                onSuccess: () => {
                  setSelectedVideo(video);
                },
              });
            }}
            onRequestDownloadVideo={(video, onRewardEarnedCallback) => {
              setPendingDownloadAd({
                mediaTitle: video.title,
                mediaType: 'video',
                onDownload: onRewardEarnedCallback,
              });
            }}
            onUploadThisVideo={handleAddVideo}
            onOpenUpload={handleOpenUpload}
            totalVideosCount={videos.length}
            nextVideoSlotNumber={videos.reduce((max, v) => Math.max(max, Number(v.slotNumber) || 0), 0) + 1}
          />
        )}

        {rewardedAdTarget && (
          <RewardedAdModal
            isOpen={true}
            onClose={() => setRewardedAdTarget(null)}
            mediaId={rewardedAdTarget.mediaId || ''}
            mediaTitle={rewardedAdTarget.mediaTitle || ''}
            mediaType={rewardedAdTarget.mediaType || 'photo'}
            purpose={rewardedAdTarget.purpose || 'unlock'}
            bannerConfig={bannerConfig}
            onRewardEarned={() => {
              if (rewardedAdTarget?.purpose === 'download') {
                rewardedAdTarget.onSuccess?.();
                setNotifications((prev) => [
                  {
                    id: `notif-download-${Date.now()}`,
                    type: 'like',
                    title: rewardedAdTarget?.mediaType === 'video' ? 'ভিডিও ডাউনলোড শুরু হয়েছে! 📥' : 'ছবি ডাউনলোড শুরু হয়েছে! 📥',
                    message: `"${rewardedAdTarget?.mediaTitle || 'Media'}" সফলভাবে ফুল কোয়ালিটিতে আপনার ডিভাইসে সেভ করা হয়েছে।`,
                    time: 'Just now',
                  },
                  ...prev,
                ]);
              } else {
                setUnlockRevision((r) => r + 1);
                if (rewardedAdTarget?.onSuccess) {
                  rewardedAdTarget.onSuccess();
                }
                setNotifications((prev) => [
                  {
                    id: `notif-reward-${Date.now()}`,
                    type: 'like',
                    title: 'কন্টেন্ট সফলভাবে আনলক হয়েছে! 🎉',
                    message: `"${rewardedAdTarget?.mediaTitle || 'কন্টেন্ট'}" আনলক করা হয়েছে। এখন আপনি সম্পূর্ণ কন্টেন্ট দেখতে পারেন।`,
                    time: 'Just now',
                  },
                  ...prev,
                ]);
              }
            }}
          />
        )}

        {isUploadOpen && (
          <UploadModal
            isOpen={true}
            onClose={() => setIsUploadOpen(false)}
            onAddPhoto={handleAddPhoto}
            onAddVideo={handleAddVideo}
            onAddPrivateVideo={isAdminLoggedIn ? handleAddPrivateVideo : undefined}
            onAddBatchMedia={handleAddBatchMedia}
            stayInAdmin={currentTab === 'admin'}
            onNavigateTab={(tab) => {
              setCurrentTab(tab);
              setIsUploadOpen(false);
            }}
            currentPhotoCount={photos.length}
            currentVideoCount={videos.length}
            nextPhotoSlotNumber={photos.reduce((max, p) => Math.max(max, Number(p.slotNumber) || 0), 0) + 1}
            nextVideoSlotNumber={videos.reduce((max, v) => Math.max(max, Number(v.slotNumber) || 0), 0) + 1}
            nextPrivateSlotNumber={privateVideos.reduce((max, v) => Math.max(max, Number(v.slotNumber) || 0), 0) + 1}
            defaultPrivateCoinPrice={bannerConfig.defaultPrivateVideoCoins || 50}
            defaultPrivateFreePreviewSeconds={
              bannerConfig.privateFreePreviewEnabled === false
                ? 0
                : typeof bannerConfig.privateFreePreviewSeconds === 'number'
                ? bannerConfig.privateFreePreviewSeconds
                : 2
            }
            userProfile={userProfile}
          />
        )}

        {isNotificationsOpen && (
          <NotificationDrawer
            isOpen={true}
            onClose={() => setIsNotificationsOpen(false)}
            notifications={notifications}
            onClear={() => setNotifications([])}
          />
        )}

        {isGlobalLoginModalOpen && (
          <LoginModal
            isOpen={true}
            onClose={() => {
              setIsGlobalLoginModalOpen(false);
              setLoginPromptReason(null);
              pendingLoginActionRef.current = null;
            }}
            onLogin={(name, phone, avatarUrl) => {
              const res = handleUserLogin(name, phone, avatarUrl);
              if (!res.ok) {
                return res;
              }
              setIsGlobalLoginModalOpen(false);
              setLoginPromptReason(null);
              const pendingAction = pendingLoginActionRef.current;
              pendingLoginActionRef.current = null;
              if (pendingAction) {
                window.setTimeout(() => pendingAction(), 60);
              }
              return res;
            }}
            initialName={userProfile?.name}
            initialPhone={userProfile?.phone}
            initialAvatarUrl={userProfile?.avatarUrl}
            reasonText={loginPromptReason}
            boundAccountHint={deviceBoundAccount}
          />
        )}

        {isInstallModalOpen && (
          <MobileInstallModal
            isOpen={true}
            onClose={() => {
              if (currentTab !== 'admin') {
                dismissAndroidApkPopup();
              }
              setIsInstallModalOpen(false);
            }}
            onLater={() => {
              if (currentTab !== 'admin') {
                dismissAndroidApkPopup();
              }
              setIsInstallModalOpen(false);
            }}
            bannerConfig={bannerConfig}
            deferredPrompt={deferredPrompt}
            isPwaInstalled={isPwaInstalled}
            onTriggerPwaInstall={handleTriggerPwaInstall}
          />
        )}

        {isTimedAdOpen && (
          <TimedFullscreenAdModal
            isOpen={true}
            onClose={() => {
              activeUsageSecondsRef.current = 0;
              setIsTimedAdOpen(false);
            }}
            bannerConfig={bannerConfig}
          />
        )}

        {pendingInterstitialAd && (
          <AdsterraInterstitialModal
            isOpen={true}
            placement={pendingInterstitialAd.placement || 'gallery_image'}
            bannerConfig={bannerConfig}
            mediaTitle={pendingInterstitialAd.mediaTitle}
            onCloseAndProceed={() => {
              const proceed = pendingInterstitialAd?.onProceed;
              setPendingInterstitialAd(null);
              if (proceed) proceed();
            }}
          />
        )}

        {pendingDownloadAd && (
          <DownloadFullscreenAdModal
            isOpen={true}
            mediaTitle={pendingDownloadAd.mediaTitle || ''}
            mediaType={pendingDownloadAd.mediaType || 'photo'}
            bannerConfig={bannerConfig}
            onCompleteDownload={() => {
              const currentTarget = pendingDownloadAd;
              setPendingDownloadAd(null);
              if (currentTarget) {
                currentTarget.onDownload();
                setNotifications((prev) => [
                  {
                    id: `notif-download-${Date.now()}`,
                    type: 'like',
                    title: currentTarget.mediaType === 'video' ? 'ভিডিও ডাউনলোড শুরু হয়েছে! 📥' : 'ছবি ডাউনলোড শুরু হয়েছে! 📥',
                    message: `"${currentTarget.mediaTitle || 'Media'}" সফলভাবে ফুল কোয়ালিটিতে আপনার ডিভাইসে সেভ করা হয়েছে।`,
                    time: 'Just now',
                  },
                  ...prev,
                ]);
              }
            }}
            onCancel={() => setPendingDownloadAd(null)}
          />
        )}

        {selectedPrivateVideo && (
          <PrivateVideoModal
            video={selectedPrivateVideo}
            onClose={() => setSelectedPrivateVideo(null)}
            userCoins={userProfile.coins || 0}
            isUnlocked={Boolean(
              selectedPrivateVideo && (userProfile.unlockedPrivateVideoIds || []).includes(selectedPrivateVideo.id)
            )}
            isAdmin={isAdminLoggedIn}
            bannerConfig={bannerConfig}
            onUnlockWithCoins={handleUnlockPrivateVideoWithCoins}
            onOpenRecharge={() => setIsCoinRechargeOpen(true)}
            onAdminUpdateVideo={handleUpdatePrivateVideo}
            onAdminDeleteVideo={handleDeletePrivateVideo}
          />
        )}

        {isCoinRechargeOpen && (
          <CoinRechargeModal
            isOpen={true}
            onClose={() => setIsCoinRechargeOpen(false)}
            bannerConfig={bannerConfig}
            userProfile={userProfile}
            userRequests={coinRechargeRequests.filter(
              (r) => !userProfile.phone || r.userPhone === userProfile.phone
            )}
            userNumberRequests={paymentNumberRequests.filter((r) => {
              const userId = userProfile.phone
                ? `user-${normalizePhoneDigits(userProfile.phone) || userProfile.phone}`
                : myChatParticipantId;
              return (
                r.requesterId === userId ||
                r.requesterId === myChatParticipantId ||
                (Boolean(userProfile.phone) && r.userPhone === userProfile.phone)
              );
            })}
            onRequestPaymentNumber={handleRequestPaymentNumber}
            onSubmitRechargeRequest={handleSubmitRechargeRequest}
          />
        )}

        {isAdminPinModalOpen && (
          <AdminPinModal
            isOpen={true}
            onClose={() => setIsAdminPinModalOpen(false)}
            onSuccess={() => {
              setIsAdminPinModalOpen(false);
              setIsAdminLoggedIn(true);
              setCurrentTab('admin');
            }}
            correctPin={bannerConfig.adminPin || '125687'}
          />
        )}
      </Suspense>

      {/* Premium Smart Chat Floating Button & Real-Time Messaging Window */}
      <SmartChatWidget
        isOpen={isSmartChatOpen}
        onOpenChange={setIsSmartChatOpen}
        requestedTarget={requestedSmartChatTarget}
        messages={smartChatMessages}
        participantStatuses={smartChatStatuses}
        registeredUsers={registeredUsers}
        userProfile={userProfile}
        isAdmin={isAdminLoggedIn}
        myParticipantId={myChatParticipantId}
        onSendMessage={handleSendSmartChatMessage}
        onMarkRoomRead={handleMarkSmartChatRoomRead}
        onTypingChange={handleSmartChatTypingChange}
        onOpenLogin={() => {
          setIsSmartChatOpen(false);
          setLoginPromptReason(
            deviceBoundAccount
              ? `এই ডিভাইসের নিবন্ধিত অ্যাকাউন্ট (${deviceBoundAccount.phone}) দিয়ে লগইন করুন।`
              : '২০টি ফ্রি SMS ও চ্যাট সুবিধা পেতে আপনার অ্যাকাউন্ট খুলুন।'
          );
          setIsGlobalLoginModalOpen(true);
        }}
        chatQuota={chatQuotaStatus}
        onOpenCoinRecharge={() => setIsCoinRechargeOpen(true)}
        officialName={suzikaOfficialName}
        officialAvatarUrl={suzikaOfficialAvatarUrl}
        aiAutoReplyEnabled={bannerConfig.suzikaAiAutoReplyEnabled !== false}
        onToggleAiAutoReply={(enabled) =>
          handleUpdateBannerConfig({
            ...bannerConfig,
            suzikaAiAutoReplyEnabled: enabled,
          })
        }
        aiReplyingRoomId={aiReplyingRoomId}
        aiReplyError={aiReplyError}
        onClearAiReplyError={() => setAiReplyError(null)}
        hideFloatingButton={Boolean(
          selectedPhoto ||
            selectedVideo ||
            selectedPrivateVideo ||
            isUploadOpen ||
            isAdminPinModalOpen ||
            isGlobalLoginModalOpen
        )}
      />

      {/* Non-intrusive offline mode banner for installed phone PWA */}
      <OfflineIndicator />
    </div>
  );
}
