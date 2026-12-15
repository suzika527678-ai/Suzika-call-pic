import React, { useDeferredValue, useMemo, useState, useTransition } from 'react';
import { 
  ShieldCheck, 
  LayoutGrid, 
  Film, 
  MessageSquare, 
  Mail, 
  Sliders, 
  Trash2, 
  Edit3, 
  Plus, 
  Save, 
  X, 
  Check, 
  Download, 
  Upload, 
  Sparkles, 
  Eye, 
  Heart,
  CornerDownRight,
  RefreshCw,
  Lock,
  Unlock,
  LogOut,
  HardDrive,
  Database,
  Globe,
  Share2,
  HelpCircle,
  Users,
  Phone,
  EyeOff,
  Monitor,
  Smartphone,
  Copy,
  AlertTriangle,
  Flame,
  Coins,
  CheckCircle2,
  XCircle,
  Clock,
  Link2,
  ExternalLink,
  Play,
  Bot,
  Camera,
  Send
} from 'lucide-react';
import {
  PhotoItem,
  VideoItem,
  CommunityComment,
  AdminMessage,
  AppBannerConfig,
  CategoryType,
  UserAccount,
  GuestVisitor,
  PrivateVideoItem,
  PrivateGalleryName,
  CoinRechargeRequest,
  PaymentNumberRequest,
  LinkPreviewVariant,
  SmartChatMessage,
  FeaturedAppLinkConfig,
} from '../types';
import { REAL_ADMOB_CONFIG, TEST_ADMOB_CONFIG, PRIVATE_GALLERIES } from '../data/initialData';
import { soundFX } from '../utils/audio';
import { compressImageFile, fitImageForLinkPreview, preparePhotoForUpload } from '../utils/imageCompressor';
import { copyToClipboard } from '../utils/clipboard';
import { buildPreviewVariantUrl, buildPublicShareUrl, buildImoShareUrl, shareAppWithLogo } from '../utils/share';
import { formatLikes, formatExactDateTime, formatActiveTime } from '../utils/formatters';
import { extractVideoMeta, getLocalVideoBlob, saveLocalVideoBlob } from '../utils/videoStorage';
import { parseAdsterraTag } from '../utils/adsterraTagParser';
import { getPhotoFallbackUrl, getVideoThumbnailFallbackUrl, handleImageFallback } from '../utils/mediaFallback';
import { MAX_INLINE_VIDEO_BYTES, blobToDataUrl } from '../utils/mediaUploader';
import {
  uploadVideoToFirestoreChunks,
  uploadApkToFirestoreChunks,
  MAX_CLOUD_APK_BYTES,
  hasVideoManifestInFirestore,
  extractStreamVideoId,
  isPermanentVideoSource,
  saveDocToFirestoreReliable,
  isBackendStreamAvailable,
} from '../utils/cloudMediaStore';
import { db, collection, getDocs, doc, deleteDoc } from '../firebase';
import { cleanFirestoreDoc } from '../utils/cleanFirestoreDoc';
import { isSameOriginLocalApkUrl, isValidRealApkUrl, resolveDirectApkDownloadUrl } from '../utils/deviceDetection';
import { AutoScrollSentinel } from '../components/AutoScrollSentinel';
import {
  getAdminPhotoBlurMode,
  getAdminVideoBlurMode,
  getMediaCoinPrice,
  revokeMediaUnlock,
} from '../utils/unlockStore';
import {
  FREE_PREVIEW_PRESETS,
  getGlobalFreePreviewSeconds,
} from '../utils/privatePreview';
import { AdminPrivateVideoCard } from '../components/AdminPrivateVideoCard';
import { AdminHeroBannerManager } from '../components/AdminHeroBannerManager';
import { AdminTelegramLinksManager } from '../components/AdminTelegramLinksManager';
import { AdminFeaturedAppLinkManager } from '../components/AdminFeaturedAppLinkManager';
import { DEFAULT_FEATURED_APP_LINK } from '../utils/safeUrl';

interface AdminDashboardViewProps {
  photos: PhotoItem[];
  videos: VideoItem[];
  comments: CommunityComment[];
  adminMessages: AdminMessage[];
  registeredUsers?: UserAccount[];
  onDeleteRegisteredUser?: (userId: string) => void;
  guestVisitors?: GuestVisitor[];
  onDeleteGuestVisitor?: (visitorId: string) => void;
  bannerConfig: AppBannerConfig;
  onUpdateBannerConfig: (config: AppBannerConfig) => void;
  featuredAppLink?: FeaturedAppLinkConfig;
  onUpdateFeaturedAppLink?: (config: FeaturedAppLinkConfig) => Promise<{ ok: boolean; error?: string }>;
  onDeletePhoto: (photoId: string) => void;
  onDeleteMultiplePhotos?: (photoIds: string[]) => void;
  onEditPhoto: (photo: PhotoItem) => void;
  onPreviewPhoto?: (photo: PhotoItem) => void;
  onDeleteVideo: (videoId: string) => void;
  onDeleteMultipleVideos?: (videoIds: string[]) => void;
  onEditVideo: (video: VideoItem) => void;
  onPlayVideo?: (video: VideoItem) => void;
  onDeleteComment: (commentId: string) => void;
  onAdminReplyComment: (commentId: string, replyText: string) => void;
  onAdminReplyUserMessage: (messageId: string, replyText: string) => void;
  onOpenUpload: () => void;
  onExportData: () => void;
  onImportData: (jsonString: string) => void;
  onResetData: () => void;
  onNavigateTab?: (tab: any) => void;
  onAdminAuthChange?: (isAuth: boolean) => void;
  isAdminAuthenticated?: boolean;
  onPreviewApkPopup?: () => void;
  onPreviewTimedAd?: () => void;
  privateVideos?: PrivateVideoItem[];
  coinRechargeRequests?: CoinRechargeRequest[];
  paymentNumberRequests?: PaymentNumberRequest[];
  onAddPrivateVideo?: (video: PrivateVideoItem) => Promise<void> | void;
  onUpdatePrivateVideo?: (video: PrivateVideoItem) => Promise<void> | void;
  onPlayPrivateVideo?: (video: PrivateVideoItem) => void;
  onApplyGlobalFreePreviewToAll?: (seconds: number) => Promise<void> | void;
  onBatchUpdatePrivateVideosPreviewSeconds?: (
    videoIds: string[],
    seconds: number | undefined,
    coinPriceOverride?: number
  ) => Promise<void> | void;
  onDeletePrivateVideo?: (videoId: string) => void;
  onApproveRechargeRequest?: (req: CoinRechargeRequest) => Promise<void> | void;
  onRejectRechargeRequest?: (req: CoinRechargeRequest) => Promise<void> | void;
  onApprovePaymentNumberRequest?: (
    req: PaymentNumberRequest,
    customNumber?: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onRejectPaymentNumberRequest?: (req: PaymentNumberRequest) => Promise<void> | void;
  onGiftUserCoins?: (userId: string, coinsDelta: number) => void;
  onOpenSmartChat?: () => void;
  smartChatUnreadCount?: number;
  smartChatMessages?: SmartChatMessage[];
  onOpenChatWithUser?: (target: {
    roomId: string;
    displayName?: string;
    avatarUrl?: string;
    avatarText?: string;
    phone?: string;
  }) => void;
  initialSection?: 'overview' | 'users' | 'photos' | 'videos' | 'private' | 'comments' | 'inbox' | 'ads' | 'banners' | 'telegram' | 'featured_link' | 'backup';
}

const CATEGORIES: CategoryType[] = [
  'Glamour',
  'Portraits',
  'Nature',
  'Aesthetic',
  'Cinematic',
  'Night',
  'Urban',
  'Style'
];

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  photos,
  videos,
  comments,
  adminMessages,
  registeredUsers = [],
  onDeleteRegisteredUser,
  guestVisitors = [],
  onDeleteGuestVisitor,
  bannerConfig,
  onUpdateBannerConfig,
  featuredAppLink,
  onUpdateFeaturedAppLink,
  onDeletePhoto,
  onDeleteMultiplePhotos,
  onEditPhoto,
  onPreviewPhoto,
  onDeleteVideo,
  onDeleteMultipleVideos,
  onEditVideo,
  onPlayVideo,
  onDeleteComment,
  onAdminReplyComment,
  onAdminReplyUserMessage,
  onOpenUpload,
  onExportData,
  onImportData,
  onResetData,
  onNavigateTab,
  onAdminAuthChange,
  isAdminAuthenticated = false,
  onPreviewApkPopup,
  onPreviewTimedAd,
  privateVideos = [],
  coinRechargeRequests = [],
  paymentNumberRequests = [],
  onAddPrivateVideo,
  onUpdatePrivateVideo,
  onPlayPrivateVideo,
  onApplyGlobalFreePreviewToAll,
  onBatchUpdatePrivateVideosPreviewSeconds,
  onDeletePrivateVideo,
  onApproveRechargeRequest,
  onRejectRechargeRequest,
  onApprovePaymentNumberRequest,
  onRejectPaymentNumberRequest,
  onGiftUserCoins,
  onOpenSmartChat,
  smartChatUnreadCount = 0,
  smartChatMessages = [],
  onOpenChatWithUser,
  initialSection,
}) => {
  // Admin lock authentication - Always requires password
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(() => Boolean(isAdminAuthenticated));
  const [enteredPin, setEnteredPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [copiedPcLink, setCopiedPcLink] = useState(false);
  const [showAdminSettingPin, setShowAdminSettingPin] = useState(false);

  const normalizeInputPin = (raw: string): string => {
    const bengaliMap: Record<string, string> = {
      '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
      '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
    };
    return (raw || '').replace(/[০-৯]/g, (match) => bengaliMap[match] || match).trim();
  };

  const handleUnlockAdmin = (e?: React.FormEvent, directPin?: string) => {
    if (e) e.preventDefault();
    const pinToTest = normalizeInputPin(directPin !== undefined ? directPin : enteredPin);
    const expectedPin = normalizeInputPin(bannerConfig.adminPin || '125687');

    if (pinToTest !== '' && pinToTest === expectedPin) {
      soundFX.playSuccess();
      setIsAdminUnlocked(true);
      sessionStorage.setItem('zuzika_admin_auth', 'true');
      onAdminAuthChange?.(true);
      setPinError(null);
    } else {
      soundFX.playPop();
      setPinError('Incorrect passcode! Please enter your secret Admin PIN.');
    }
  };

  const handleLockAdmin = () => {
    soundFX.playPop();
    setIsAdminUnlocked(false);
    sessionStorage.removeItem('zuzika_admin_auth');
    onAdminAuthChange?.(false);
    setEnteredPin('');
  };

  const handleFullExitAdmin = () => {
    soundFX.playPop();
    setIsAdminUnlocked(false);
    sessionStorage.removeItem('zuzika_admin_auth');
    onAdminAuthChange?.(false);
    setEnteredPin('');
    onNavigateTab?.('home');
  };

  const [activeSection, setActiveSection] = useState<'overview' | 'users' | 'photos' | 'videos' | 'private' | 'comments' | 'inbox' | 'ads' | 'banners' | 'telegram' | 'featured_link' | 'backup'>(initialSection || 'overview');
  const [, startSectionTransition] = useTransition();

  React.useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
    }
  }, [initialSection]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const deferredUserSearch = useDeferredValue(userSearchQuery);
  const [userListFilter, setUserListFilter] = useState<'registered' | 'active' | 'guests'>('registered');
  const [userSortBy, setUserSortBy] = useState<'active_first' | 'most_sms' | 'newest' | 'coins_desc'>('active_first');
  const [userViewMode, setUserViewMode] = useState<'compact' | 'cards'>('compact');
  const [visibleAdminUsers, setVisibleAdminUsers] = useState(50);
  const [visibleAdminGuests, setVisibleAdminGuests] = useState(50);
  const [visibleActiveLimit, setVisibleActiveLimit] = useState(60);
  const [visibleAdminPhotos, setVisibleAdminPhotos] = useState(25);
  const [visibleAdminVideos, setVisibleAdminVideos] = useState(25);
  const [visibleAdminPrivate, setVisibleAdminPrivate] = useState(24);
  const [presenceNow, setPresenceNow] = useState<number>(() => Date.now());

  React.useEffect(() => {
    if (!isAdminUnlocked || (activeSection !== 'users' && activeSection !== 'overview')) return;
    setPresenceNow(Date.now());
    const timer = window.setInterval(() => {
      setPresenceNow(Date.now());
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [isAdminUnlocked, activeSection]);

  const isUserCurrentlyActive = (u: UserAccount): boolean => {
    if (u.isActive !== true) return false;
    if (typeof u.lastActiveAtMs !== 'number' || u.lastActiveAtMs <= 0) return false;
    return presenceNow - u.lastActiveAtMs <= 3.5 * 60 * 1000;
  };

  const isGuestCurrentlyActive = (g: GuestVisitor): boolean => {
    if (g.isActive !== true) return false;
    if (typeof g.lastActiveAtMs !== 'number' || g.lastActiveAtMs <= 0) return false;
    return presenceNow - g.lastActiveAtMs <= 3.5 * 60 * 1000;
  };

  const activeRegisteredUsers = useMemo(
    () => registeredUsers.filter((u) => u.isActive === true && typeof u.lastActiveAtMs === 'number' && u.lastActiveAtMs > 0 && presenceNow - u.lastActiveAtMs <= 3.5 * 60 * 1000),
    [registeredUsers, presenceNow]
  );
  const activeGuestVisitors = useMemo(
    () => guestVisitors.filter((g) => g.isActive === true && typeof g.lastActiveAtMs === 'number' && g.lastActiveAtMs > 0 && presenceNow - g.lastActiveAtMs <= 3.5 * 60 * 1000),
    [guestVisitors, presenceNow]
  );
  const totalActiveOnline = activeRegisteredUsers.length + activeGuestVisitors.length;

  // Per-user real SMS/chat counts computed from live Smart Chat messages (computed only when Users tab is active)
  const { userSmsStatsMap, totalUserSmsCount } = useMemo(() => {
    const map = new Map<
      string,
      { sentByUser: number; unread: number; total: number; lastAtMs: number; lastText: string }
    >();
    if (activeSection !== 'users') {
      return { userSmsStatsMap: map, totalUserSmsCount: 0 };
    }
    let totalUserSms = 0;

    for (const m of smartChatMessages) {
      if (!m.roomId || !m.roomId.startsWith('dm-')) continue;
      const uid = m.roomId.replace(/^dm-/, '');
      const prev = map.get(uid) || { sentByUser: 0, unread: 0, total: 0, lastAtMs: 0, lastText: '' };
      prev.total += 1;
      if (m.senderRole !== 'admin') {
        prev.sentByUser += 1;
        totalUserSms += 1;
        if (m.readByAdmin !== true) {
          prev.unread += 1;
        }
      }
      if ((m.createdAtMs || 0) >= prev.lastAtMs) {
        prev.lastAtMs = m.createdAtMs || 0;
        prev.lastText = m.text || (m.imageUrl ? '📷 Photo' : '');
      }
      map.set(uid, prev);
    }

    return { userSmsStatsMap: map, totalUserSmsCount: totalUserSms };
  }, [smartChatMessages, activeSection]);

  const openChatForUser = (user: UserAccount) => {
    soundFX.playPop();
    const target = {
      roomId: `dm-${user.id}`,
      displayName: user.name || 'SUZIKA User',
      avatarUrl: user.avatarUrl || '',
      avatarText: user.avatarText || user.name?.charAt(0).toUpperCase() || 'U',
      phone: user.phone || '',
    };
    if (onOpenChatWithUser) {
      onOpenChatWithUser(target);
    } else {
      onOpenSmartChat?.();
    }
  };

  const openChatForGuest = (guest: GuestVisitor, label: string) => {
    soundFX.playPop();
    const target = {
      roomId: `dm-${guest.id}`,
      displayName: label,
      avatarText: 'G',
    };
    if (onOpenChatWithUser) {
      onOpenChatWithUser(target);
    } else {
      onOpenSmartChat?.();
    }
  };

  const sortedFilteredUsers = useMemo(() => {
    if (activeSection !== 'users' || userListFilter !== 'registered') return [];
    const q = deferredUserSearch.trim().toLowerCase();
    const list = q
      ? registeredUsers.filter(
          (u) =>
            (u.name || '').toLowerCase().includes(q) ||
            (u.phone || '').toLowerCase().includes(q) ||
            (u.id || '').toLowerCase().includes(q)
        )
      : [...registeredUsers];

    list.sort((a, b) => {
      if (userSortBy === 'most_sms') {
        const aUnread = userSmsStatsMap.get(a.id)?.unread || 0;
        const bUnread = userSmsStatsMap.get(b.id)?.unread || 0;
        if (aUnread !== bUnread) return bUnread - aUnread;
        const aSms = userSmsStatsMap.get(a.id)?.sentByUser || 0;
        const bSms = userSmsStatsMap.get(b.id)?.sentByUser || 0;
        if (aSms !== bSms) return bSms - aSms;
      }
      if (userSortBy === 'coins_desc') {
        const diff = (Number(b.coins) || 0) - (Number(a.coins) || 0);
        if (diff !== 0) return diff;
      }
      if (userSortBy === 'active_first') {
        const aAct = isUserCurrentlyActive(a) ? 1 : 0;
        const bAct = isUserCurrentlyActive(b) ? 1 : 0;
        if (aAct !== bAct) return bAct - aAct;
      }
      return (b.createdAtMs || 0) - (a.createdAtMs || 0);
    });
    return list;
  }, [activeSection, userListFilter, registeredUsers, deferredUserSearch, userSortBy, presenceNow, userSmsStatsMap]);

  const sortedFilteredGuests = useMemo(() => {
    if (activeSection !== 'users' || userListFilter !== 'guests') return [];
    const q = deferredUserSearch.trim().toLowerCase();
    const list = q
      ? guestVisitors.filter(
          (g) =>
            (g.device || '').toLowerCase().includes(q) ||
            (g.currentTab || '').toLowerCase().includes(q) ||
            (g.id || '').toLowerCase().includes(q)
        )
      : [...guestVisitors];

    list.sort((a, b) => {
      const aAct = isGuestCurrentlyActive(a) ? 1 : 0;
      const bAct = isGuestCurrentlyActive(b) ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      return (b.lastActiveAtMs || 0) - (a.lastActiveAtMs || 0);
    });
    return list;
  }, [activeSection, userListFilter, guestVisitors, deferredUserSearch, presenceNow]);

  // Private VIP Video & Coin Management States
  const [privateTitle, setPrivateTitle] = useState('');
  const [selectedPrivateGalleries, setSelectedPrivateGalleries] = useState<PrivateGalleryName[]>(['Global Adult']);
  const [privateCoinPrice, setPrivateCoinPrice] = useState<string>(String(bannerConfig.defaultPrivateVideoCoins || 50));
  const [privateUrlInput, setPrivateUrlInput] = useState('');
  const [privateSelectedFiles, setPrivateSelectedFiles] = useState<File[]>([]);
  const [isUploadingPrivateVideo, setIsUploadingPrivateVideo] = useState(false);
  const [privateUploadStatus, setPrivateUploadStatus] = useState<string | null>(null);
  const [paymentNumbersSaved, setPaymentNumbersSaved] = useState(false);
  const [selectedPromoteVideoIds, setSelectedPromoteVideoIds] = useState<string[]>([]);
  const [rechargeScreenshotPreview, setRechargeScreenshotPreview] = useState<string | null>(null);
  const [privateFreePreviewDraft, setPrivateFreePreviewDraft] = useState<string>('default');
  const [freePreviewSavedNotice, setFreePreviewSavedNotice] = useState<string | null>(null);
  const [isApplyingAllPreview, setIsApplyingAllPreview] = useState(false);
  const [selectedPrivateVideoIds, setSelectedPrivateVideoIds] = useState<string[]>([]);
  const [serialFromInput, setSerialFromInput] = useState<string>('1');
  const [serialToInput, setSerialToInput] = useState<string>('10');
  const [serialBatchSeconds, setSerialBatchSeconds] = useState<string>('0');
  const [serialBatchCoins, setSerialBatchCoins] = useState<string>('');
  const [isApplyingSerialBatch, setIsApplyingSerialBatch] = useState(false);
  const [serialBatchNotice, setSerialBatchNotice] = useState<string | null>(null);
  const [showPrivatePaymentSettings, setShowPrivatePaymentSettings] = useState(false);
  const [customNumDrafts, setCustomNumDrafts] = useState<Record<string, string>>({});
  const [numReqFeedback, setNumReqFeedback] = useState<{ id: string; text: string; isError?: boolean } | null>(null);
  const [showPrivateUploadForm, setShowPrivateUploadForm] = useState<boolean>(() => privateVideos.length === 0);
  const [showPromotePublicForm, setShowPromotePublicForm] = useState(false);

  const isAllGalleriesSelected = selectedPrivateGalleries.length === PRIVATE_GALLERIES.length;
  const toggleAllPrivateGalleries = () => {
    soundFX.playPop();
    if (isAllGalleriesSelected) {
      setSelectedPrivateGalleries(['Global Adult']);
    } else {
      setSelectedPrivateGalleries(PRIVATE_GALLERIES.map((g) => g.id));
    }
  };
  const toggleOnePrivateGallery = (galId: PrivateGalleryName) => {
    soundFX.playPop();
    setSelectedPrivateGalleries((prev) => {
      if (prev.includes(galId)) {
        return prev.length > 1 ? prev.filter((id) => id !== galId) : prev;
      }
      return [...prev, galId];
    });
  };

  React.useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
    }
  }, [initialSection]);

  const pendingRechargeCount = coinRechargeRequests.filter((r) => r.status === 'pending').length;
  const pendingNumberRequestCount = paymentNumberRequests.filter((r) => r.status === 'pending').length;
  const totalPrivatePendingCount = pendingRechargeCount + pendingNumberRequestCount;

  // Editing photo modal state
  const [editingPhoto, setEditingPhoto] = useState<PhotoItem | null>(null);

  // Editing video modal state
  const [editingVideo, setEditingVideo] = useState<VideoItem | null>(null);
  const [editingPrivateVideo, setEditingPrivateVideo] = useState<PrivateVideoItem | null>(null);
  const [isReplacingPrivateVideoFile, setIsReplacingPrivateVideoFile] = useState(false);

  // Comment reply state
  const [replyingCommentId, setReplyingCommentId] = useState<string | null>(null);
  const [adminCommentReplyText, setAdminCommentReplyText] = useState('');

  // Inbox reply state
  const [replyingMessageId, setReplyingMessageId] = useState<string | null>(null);
  const [adminMessageReplyText, setAdminMessageReplyText] = useState('');

  // Banner settings state
  const [tempBanner, setTempBanner] = useState<AppBannerConfig>(bannerConfig);
  const [bannerSaveNotice, setBannerSaveNotice] = useState(false);
  const [isUploadingApk, setIsUploadingApk] = useState(false);
  const [apkUploadNotice, setApkUploadNotice] = useState<string | null>(null);
  const [apkHealthStatus, setApkHealthStatus] = useState<{
    checked: boolean;
    exists: boolean;
    sizeBytes: number;
  }>({ checked: false, exists: false, sizeBytes: 0 });
  const [copiedApkLink, setCopiedApkLink] = useState(false);
  const apkFileInputRef = React.useRef<HTMLInputElement>(null);
  const linkPreviewFileInputRef = React.useRef<HTMLInputElement>(null);
  const officialChatAvatarInputRef = React.useRef<HTMLInputElement>(null);
  const [isProcessingChatAvatar, setIsProcessingChatAvatar] = useState(false);
  const [chatAiSavedNotice, setChatAiSavedNotice] = useState(false);
  const [isFittingLinkPreview, setIsFittingLinkPreview] = useState(false);
  const [linkPreviewNotice, setLinkPreviewNotice] = useState<string | null>(null);
  const PREVIEW_LINKS_STORAGE_KEY = 'zuzika_preview_links_v1';
  const [previewLinks, setPreviewLinks] = useState<LinkPreviewVariant[]>(() => {
    try {
      const raw = localStorage.getItem(PREVIEW_LINKS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed
            .filter((item) => item && typeof item.id === 'string' && typeof item.imageUrl === 'string')
            .sort((a, b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0))
        : [];
    } catch {
      return [];
    }
  });
  const [latestGeneratedLinkId, setLatestGeneratedLinkId] = useState<string | null>(null);
  const [copiedVariantLinkId, setCopiedVariantLinkId] = useState<string | null>(null);

  const persistPreviewLinksLocal = React.useCallback((list: LinkPreviewVariant[]) => {
    const sorted = [...list].sort((a, b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0));
    for (const maxItems of [25, 12, 6, 3]) {
      try {
        localStorage.setItem(PREVIEW_LINKS_STORAGE_KEY, JSON.stringify(sorted.slice(0, maxItems)));
        return;
      } catch {
        // Trim further if localStorage quota is tight due to base64 data URLs
      }
    }
  }, []);

  // Load saved per-picture preview links from Express API & Firestore when opening Banners section
  React.useEffect(() => {
    if (!isAdminUnlocked || activeSection !== 'banners') return;
    let cancelled = false;

    const loadVariants = async () => {
      const merged = new Map<string, LinkPreviewVariant>();
      setPreviewLinks((current) => {
        for (const item of current) {
          if (item?.id) merged.set(item.id, item);
        }
        return current;
      });

      // 1. Local Express server DB (available in dev / fullstack runtime)
      try {
        const hasBackend = await isBackendStreamAvailable();
        if (hasBackend && !cancelled) {
          const res = await fetch('/api/preview-links', { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            const rawLinks = Array.isArray(data?.previewLinks)
              ? data.previewLinks
              : Array.isArray(data?.links)
                ? data.links
                : [];
            for (const item of rawLinks) {
              if (item && typeof item.id === 'string' && typeof item.imageUrl === 'string') {
                merged.set(item.id, item);
              }
            }
          }
        }
      } catch {}

      // 2. Cloud Firestore `linkPreviews` collection (cross-device / static build persistence)
      try {
        const snap = await getDocs(collection(db, 'linkPreviews'));
        if (!cancelled) {
          snap.forEach((docSnap) => {
            const d = docSnap.data() as any;
            const id = String(d?.id || docSnap.id || '').trim();
            const imageUrl = String(d?.imageUrl || '').trim();
            if (id && imageUrl) {
              merged.set(id, {
                id,
                imageUrl,
                title: d?.title ? String(d.title) : 'SUZIKA Call Pic – HD Photo Gallery & Video Reels',
                description: d?.description
                  ? String(d.description)
                  : 'SUZIKA Call Pic — Explore our HD photo gallery, full-screen video reels, and vibrant creator community right on your mobile or desktop.',
                createdAtMs: Number(d?.createdAtMs) || Date.now(),
              });
            }
          });
        }
      } catch {}

      if (cancelled || merged.size === 0) return;
      const sorted = Array.from(merged.values()).sort(
        (a, b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0)
      );
      setPreviewLinks(sorted);
      persistPreviewLinksLocal(sorted);
    };

    loadVariants();
    return () => {
      cancelled = true;
    };
  }, [isAdminUnlocked, activeSection, persistPreviewLinksLocal]);

  // Sync tempBanner ONLY when bannerConfig actually advances from Firestore/server (prevents wiping unsaved typing)
  const lastBannerUpdatedAtRef = React.useRef<number>(Number(bannerConfig?.updatedAtMs || 0));
  React.useEffect(() => {
    const incomingTs = Number(bannerConfig?.updatedAtMs || 0);
    if (incomingTs > lastBannerUpdatedAtRef.current || lastBannerUpdatedAtRef.current === 0) {
      lastBannerUpdatedAtRef.current = incomingTs;
      setTempBanner(bannerConfig);
    }
  }, [bannerConfig]);

  // Live check whether configured local APK file exists on server disk
  React.useEffect(() => {
    const apkUrl = tempBanner.mobileAppInstallUrl?.trim() || '';
    if (!apkUrl || !isSameOriginLocalApkUrl(apkUrl)) {
      setApkHealthStatus({ checked: false, exists: false, sizeBytes: 0 });
      return;
    }
    let cancelled = false;
    fetch(`/api/apk-status?url=${encodeURIComponent(apkUrl)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setApkHealthStatus({
          checked: true,
          exists: Boolean(data.exists),
          sizeBytes: Number(data.sizeBytes) || 0,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tempBanner.mobileAppInstallUrl]);

  const handleApkFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.apk')) {
      setApkUploadNotice('Please select a valid .apk file only.');
      return;
    }

    try {
      setIsUploadingApk(true);
      setApkUploadNotice('Uploading APK file permanently to cloud server... Please wait.');

      let finalApkUrl = '';

      if (file.size <= MAX_CLOUD_APK_BYTES) {
        const apkId = `apk_${Date.now()}`;
        const cloudResult = await uploadApkToFirestoreChunks(apkId, file, (pct, msg) => {
          setApkUploadNotice(`${msg} (${pct}%)`);
        });
        finalApkUrl = cloudResult.downloadUrl;
      } else {
        const safeFilename = `suzika_call_pic_${Date.now()}.apk`;
        const res = await fetch('/api/upload-raw', {
          method: 'POST',
          headers: {
            'x-filename': safeFilename,
            'Content-Type': 'application/vnd.android.package-archive',
          },
          body: file,
        });

        if (!res.ok) {
          throw new Error('APK upload failed');
        }

        const data = await res.json();
        if (!data?.url) {
          throw new Error('No download URL returned');
        }
        finalApkUrl = data.url;
      }

      const updatedConfig: AppBannerConfig = {
        ...tempBanner,
        mobileAppInstallUrl: finalApkUrl,
        showInstallPopup: true,
      };
      setTempBanner(updatedConfig);
      onUpdateBannerConfig(updatedConfig);
      soundFX.playSuccess();
      setApkUploadNotice(`✓ APK file permanently saved! (${(file.size / (1024 * 1024)).toFixed(2)} MB)`);
    } catch (err: any) {
      console.error('APK upload error:', err);
      setApkUploadNotice(
        err?.message ||
          'Failed to upload APK file. You can paste a direct Google Drive / GitHub APK link below instead.'
      );
    } finally {
      setIsUploadingApk(false);
      if (apkFileInputRef.current) apkFileInputRef.current.value = '';
    }
  };

  // Search in photos/videos
  const [searchAdmin, setSearchAdmin] = useState('');
  const deferredAdminSearch = useDeferredValue(searchAdmin);

  const filteredAdminPhotos = React.useMemo(() => {
    if (activeSection !== 'photos') return [];
    const search = (deferredAdminSearch || '').toLowerCase().trim();
    if (!search) return photos;
    return photos.filter((p) => {
      if (!p) return false;
      const titleMatch = (p.title || '').toLowerCase().includes(search);
      const catMatch = (p.category || '').toLowerCase().includes(search);
      const authorMatch = (p.author || '').toLowerCase().includes(search);
      return titleMatch || catMatch || authorMatch;
    });
  }, [activeSection, photos, deferredAdminSearch]);

  // Track photos whose image URL failed to load (e.g. wiped /uploads/ files from old server restarts)
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Set<string>>(() => new Set());
  const allBrokenPhotoIds = React.useMemo(() => {
    if (activeSection !== 'photos') return [];
    const photoIdSet = new Set(photos.map((p) => p.id));
    const set = new Set<string>();
    brokenPhotoIds.forEach((id) => {
      if (photoIdSet.has(id)) set.add(id);
    });
    for (const p of photos) {
      if (!p.imageUrl || p.imageUrl.trim() === '' || p.imageUrl.startsWith('blob:')) {
        set.add(p.id);
      }
    }
    return Array.from(set);
  }, [activeSection, brokenPhotoIds, photos]);

  const [isReplacingVideoFile, setIsReplacingVideoFile] = useState(false);

  // Track videos whose file/stream is missing (/uploads/ missing on disk or local-only missing on this browser)
  const [brokenVideoIds, setBrokenVideoIds] = useState<Set<string>>(() => new Set());
  React.useEffect(() => {
    if (activeSection !== 'videos') return;
    let cancelled = false;
    const verifyVideos = async () => {
      const nextBroken = new Set<string>();
      const BATCH_SIZE = 5;
      const checkOneVideo = async (vid: VideoItem) => {
        const url = (vid.videoUrl || '').trim();
        if (!url || url.startsWith('blob:')) {
          nextBroken.add(vid.id);
          return;
        }
        const streamId = extractStreamVideoId(url);
        if (streamId || vid.isCloudChunked) {
          const targetId = streamId || vid.id;
          let existsInCloud = await hasVideoManifestInFirestore(targetId);
          if (!existsInCloud) {
            try {
              const res = await fetch(streamId ? url : `/api/video-stream/${vid.id}.mp4`, { method: 'HEAD' });
              const contentType = (res.headers.get('content-type') || '').toLowerCase();
              existsInCloud = res.ok && !contentType.includes('text/html');
            } catch {}
          }
          if (!existsInCloud) {
            nextBroken.add(vid.id);
          }
          return;
        }
        if (url === 'local-blob' || url === 'local-indexeddb' || url.startsWith('indexeddb:')) {
          try {
            const localBlob = await getLocalVideoBlob(vid.id);
            if (!localBlob || localBlob.size === 0) {
              nextBroken.add(vid.id);
            }
          } catch {
            nextBroken.add(vid.id);
          }
          return;
        }
        if (url.startsWith('/uploads/')) {
          try {
            const res = await fetch(url, { method: 'HEAD' });
            const contentType = (res.headers.get('content-type') || '').toLowerCase();
            if (!res.ok || contentType.includes('text/html')) {
              nextBroken.add(vid.id);
            }
          } catch {
            nextBroken.add(vid.id);
          }
        }
      };

      for (let i = 0; i < videos.length; i += BATCH_SIZE) {
        if (cancelled) return;
        await Promise.allSettled(videos.slice(i, i + BATCH_SIZE).map(checkOneVideo));
      }
      if (!cancelled) {
        setBrokenVideoIds(nextBroken);
      }
    };
    verifyVideos();
    return () => {
      cancelled = true;
    };
  }, [activeSection, videos.length]);

  const allBrokenVideoIds = React.useMemo(() => {
    if (activeSection !== 'videos') return [];
    const videoIdSet = new Set(videos.map((v) => v.id));
    return Array.from(brokenVideoIds).filter((id) => videoIdSet.has(id));
  }, [activeSection, brokenVideoIds, videos]);

  // File import ref
  const importFileRef = React.useRef<HTMLInputElement>(null);

  const handleSaveBanner = (e: React.FormEvent) => {
    e.preventDefault();
    soundFX.playSuccess();
    onUpdateBannerConfig(tempBanner);
    setBannerSaveNotice(true);
    setTimeout(() => setBannerSaveNotice(false), 3500);
  };

  const createPreviewLinkVariant = async (
    imageUrl: string,
    titleStr?: string,
    descStr?: string
  ): Promise<LinkPreviewVariant> => {
    const now = Date.now();
    const id = `p-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const resolvedImageUrl = (imageUrl || '').trim() || '/link-preview-v5.jpg';
    const resolvedTitle =
      (titleStr || '').trim() || 'SUZIKA Call Pic – HD Photo Gallery & Video Reels';
    const resolvedDesc =
      (descStr || '').trim() ||
      'SUZIKA Call Pic — Explore our HD photo gallery, full-screen video reels, and vibrant creator community right on your mobile or desktop.';

    const variant: LinkPreviewVariant = {
      id,
      imageUrl: resolvedImageUrl,
      title: resolvedTitle,
      description: resolvedDesc,
      createdAtMs: now,
    };

    setPreviewLinks((prev) => {
      const next = [variant, ...prev.filter((item) => item.id !== variant.id)];
      persistPreviewLinksLocal(next);
      return next;
    });
    setLatestGeneratedLinkId(variant.id);

    // Sync to local Express backend (if running) & Firestore in background
    void (async () => {
      try {
        if (await isBackendStreamAvailable()) {
          await fetch('/api/save-preview-link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ link: variant }),
          });
        }
      } catch {}
      try {
        await saveDocToFirestoreReliable(
          'linkPreviews',
          variant.id,
          cleanFirestoreDoc(variant)
        );
      } catch {}
    })();

    return variant;
  };

  const handleDeletePreviewLink = async (linkId: string) => {
    soundFX.playPop();
    setPreviewLinks((prev) => {
      const next = prev.filter((item) => item.id !== linkId);
      persistPreviewLinksLocal(next);
      return next;
    });
    if (latestGeneratedLinkId === linkId) {
      setLatestGeneratedLinkId(null);
    }
    try {
      await deleteDoc(doc(db, 'linkPreviews', linkId));
    } catch {}
    try {
      if (await isBackendStreamAvailable()) {
        await fetch(`/api/preview-link/${encodeURIComponent(linkId)}`, {
          method: 'DELETE',
        });
      }
    } catch {}
  };

  const handleCopyVariantUrl = async (variant: LinkPreviewVariant) => {
    soundFX.playPop();
    const url = buildPreviewVariantUrl(variant.id, tempBanner.customShareUrl);
    await copyToClipboard(url);
    setCopiedVariantLinkId(variant.id);
    setLinkPreviewNotice(`✓ New link copied: ${url}`);
    window.setTimeout(() => {
      setCopiedVariantLinkId((cur) => (cur === variant.id ? null : cur));
    }, 2200);
  };

  const handleLinkPreviewFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsFittingLinkPreview(true);
      setLinkPreviewNotice('Fitting image to 1200×630 preview size and creating a new link...');
      const fittedDataUrl = await fitImageForLinkPreview(file);
      const updatedConfig: AppBannerConfig = {
        ...tempBanner,
        linkPreviewImageUrl: fittedDataUrl,
        linkPreviewUpdatedAt: Date.now(),
      };
      setTempBanner(updatedConfig);
      onUpdateBannerConfig(updatedConfig);
      const created = await createPreviewLinkVariant(
        fittedDataUrl,
        updatedConfig.linkPreviewTitle,
        updatedConfig.linkPreviewDescription
      );
      const uniqueUrl = buildPreviewVariantUrl(created.id, updatedConfig.customShareUrl);
      await copyToClipboard(uniqueUrl).catch(() => {});
      soundFX.playSuccess();
      setLinkPreviewNotice(`✓ Unique link created with new image & copied: ${uniqueUrl}`);
    } catch (err: any) {
      setLinkPreviewNotice(err?.message || 'Could not process image. Please try another photo.');
    } finally {
      setIsFittingLinkPreview(false);
      if (linkPreviewFileInputRef.current) linkPreviewFileInputRef.current.value = '';
    }
  };

  const handlePickGalleryPhotoForPreview = async (photoUrl: string) => {
    if (!photoUrl) return;
    try {
      setIsFittingLinkPreview(true);
      setLinkPreviewNotice('Fitting gallery photo to 1200×630 preview and generating new link...');
      let resolvedUrl = photoUrl;
      try {
        resolvedUrl = await fitImageForLinkPreview(photoUrl);
      } catch {
        resolvedUrl = photoUrl;
      }
      const updatedConfig: AppBannerConfig = {
        ...tempBanner,
        linkPreviewImageUrl: resolvedUrl,
        linkPreviewUpdatedAt: Date.now(),
      };
      setTempBanner(updatedConfig);
      onUpdateBannerConfig(updatedConfig);
      const created = await createPreviewLinkVariant(
        resolvedUrl,
        updatedConfig.linkPreviewTitle,
        updatedConfig.linkPreviewDescription
      );
      const uniqueUrl = buildPreviewVariantUrl(created.id, updatedConfig.customShareUrl);
      await copyToClipboard(uniqueUrl).catch(() => {});
      soundFX.playSuccess();
      setLinkPreviewNotice(`✓ Unique link created from gallery photo & copied: ${uniqueUrl}`);
    } finally {
      setIsFittingLinkPreview(false);
    }
  };

  const handleResetLinkPreview = () => {
    soundFX.playPop();
    const updatedConfig: AppBannerConfig = {
      ...tempBanner,
      linkPreviewImageUrl: '',
      linkPreviewTitle: 'SUZIKA Call Pic – HD Photo Gallery & Video Reels',
      linkPreviewDescription:
        'SUZIKA Call Pic — Explore our HD photo gallery, full-screen video reels, and vibrant creator community right on your mobile or desktop.',
      linkPreviewUpdatedAt: Date.now(),
    };
    setTempBanner(updatedConfig);
    onUpdateBannerConfig(updatedConfig);
    setLinkPreviewNotice('✓ Reset to default fit preview image (Photo #04).');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        try {
          onImportData(reader.result);
          soundFX.playSuccess();
          setImportNotice('App data successfully restored!');
          setTimeout(() => setImportNotice(null), 3000);
        } catch {
          setImportNotice('Invalid backup JSON file.');
          setTimeout(() => setImportNotice(null), 3000);
        }
      }
    };
    reader.readAsText(file);
  };

  // If locked, render the passcode lock gate
  if (!isAdminUnlocked) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4 animate-in fade-in">
        <div className="w-full max-w-sm bg-[#111522] border border-[#252a3d] rounded-3xl p-6 sm:p-7 shadow-2xl text-center relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff]" />
          
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-[#ff35bb]/20 to-[#8b4dff]/20 border border-[#ff35bb]/40 flex items-center justify-center mx-auto mb-4 text-[#ff35bb] shadow-lg shadow-[#ff35bb]/10">
            <Lock className="w-8 h-8" />
          </div>

          <h2 className="font-display font-black text-xl text-white">
            Admin Access Required
          </h2>
          <p className="text-xs text-[#9da4b8] mt-1 mb-5">
            This area is protected for administrators only. Enter your passcode to manage photos, videos, and app settings.
          </p>

          <form onSubmit={(e) => handleUnlockAdmin(e)} className="space-y-4">
            <div className="relative">
              <input
                type={showPin ? 'text' : 'password'}
                maxLength={10}
                autoFocus
                placeholder="••••••"
                value={enteredPin}
                onChange={(e) => {
                  setEnteredPin(e.target.value);
                  if (pinError) setPinError(null);
                }}
                className="w-full text-center text-2xl tracking-[0.3em] font-mono font-bold bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-2xl py-3 px-10 text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPin(!showPin)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#9da4b8] hover:text-white transition-colors p-1"
                title={showPin ? 'Hide PIN' : 'Show PIN'}
              >
                {showPin ? <EyeOff className="w-5 h-5 text-[#ff35bb]" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>

            {pinError && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium text-center">
                {pinError}
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] text-white font-bold text-sm shadow-lg shadow-[#ff35bb]/20 hover:opacity-95 active:scale-95 transition-all"
            >
              Unlock Dashboard
            </button>

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  onNavigateTab('home');
                }}
                className="w-full py-2 text-xs font-semibold text-[#9da4b8] hover:text-white transition-colors"
              >
                ← Back to Public Gallery
              </button>
            )}
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-24 animate-in fade-in duration-300">
      {/* Top Banner with Crown/Admin identity */}
      <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-[#2a0e44] via-[#151930] to-[#122240] border border-[#ff35bb]/40 shadow-xl flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] flex items-center justify-center text-white shadow-lg shadow-[#ff35bb]/20">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display font-black text-lg sm:text-xl text-white">
                Admin Control Center
              </h1>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-mono-numbers text-[10px] font-bold border border-emerald-500/30">
                Unlocked
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#00d2ff]/15 text-[#00d2ff] text-[10px] font-bold border border-[#00d2ff]/30 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#00d2ff] animate-pulse" />
                Live Sync Active (Auto-updates all users)
              </span>
            </div>
            <p className="text-xs text-[#d5cce7]">
              Everything you update, delete, or save here syncs immediately to all users&apos; apps.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {typeof window !== 'undefined' && window.location.hostname.includes('ais-pre-') && (
            <a
              href="https://ais-dev-xxnlcelsjsskkuifh3xj2g-772740332293.asia-northeast1.run.app/?tab=admin"
              title="Open the latest live-updated Admin Panel"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/50 text-xs font-extrabold transition-all active:scale-95"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Go to Live Admin</span>
            </a>
          )}

          <button
            type="button"
            onClick={async () => {
              soundFX.playPop();
              const liveOrigin = window.location.hostname.includes('ais-pre-')
                ? 'https://ais-dev-xxnlcelsjsskkuifh3xj2g-772740332293.asia-northeast1.run.app'
                : window.location.origin;
              const pcUrl = `${liveOrigin}/?tab=admin`;
              await copyToClipboard(pcUrl);
              setCopiedPcLink(true);
              setTimeout(() => setCopiedPcLink(false), 2200);
            }}
            title="Copy live Admin Panel link for PC"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#151a2d] hover:bg-[#1e2642] text-[#00d2ff] border border-[#00d2ff]/35 text-xs font-bold transition-all active:scale-95"
          >
            {copiedPcLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Monitor className="w-3.5 h-3.5" />}
            <span>{copiedPcLink ? 'PC Link Copied' : 'PC Admin Link'}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              soundFX.playPop();
              try {
                [
                  'zuzika_banner_config_v1',
                  'zuzika_photos_v4',
                  'zuzika_videos_v4',
                  'zuzika_private_videos_v1',
                  'zuzika_photos_archive_synced_v1',
                  'zuzika_pv_archive_synced_v1',
                ].forEach((k) => {
                  try {
                    localStorage.removeItem(k);
                  } catch {}
                });
                if ('serviceWorker' in navigator) {
                  const regs = await navigator.serviceWorker.getRegistrations();
                  await Promise.all(regs.map((r) => r.unregister()));
                }
                if ('caches' in window) {
                  const keys = await caches.keys();
                  await Promise.all(keys.map((k) => caches.delete(k)));
                }
              } catch {}
              const url = new URL(window.location.href);
              url.searchParams.set('tab', 'admin');
              url.searchParams.set('_u', String(Date.now()));
              window.location.replace(url.toString());
            }}
            title="Clear old cache and reload latest Admin updates"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-xs font-bold transition-all active:scale-95"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reload Updates</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              const nextEnabled = tempBanner.suzikaAiAutoReplyEnabled === false;
              const updated = { ...tempBanner, suzikaAiAutoReplyEnabled: nextEnabled };
              setTempBanner(updated);
              onUpdateBannerConfig(updated);
            }}
            title="Enable or disable AI auto-reply in chat"
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-all shadow-md active:scale-95 ${
              tempBanner.suzikaAiAutoReplyEnabled !== false
                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border-emerald-400/50'
                : 'bg-[#151a2d] hover:bg-[#1f2642] text-[#9da4b8] border-[#2d3554]'
            }`}
          >
            <Bot className={`w-4 h-4 ${tempBanner.suzikaAiAutoReplyEnabled !== false ? 'text-emerald-400' : 'text-slate-400'}`} />
            <span>{tempBanner.suzikaAiAutoReplyEnabled !== false ? 'AI Mode: ON' : 'AI Mode: OFF'}</span>
          </button>

          <button
            onClick={handleFullExitAdmin}
            title="Exit Admin Control Center and return to regular visitor mode"
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/40 text-xs font-bold transition-all shadow-md active:scale-95"
          >
            <LogOut className="w-3.5 h-3.5 text-red-400" />
            <span>Logout / Exit</span>
          </button>

          <button
            onClick={() => {
              soundFX.playPop();
              startSectionTransition(() => {
                setActiveSection('private');
              });
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ff35bb]/20 hover:bg-[#ff35bb]/35 text-[#ff8ce4] border border-[#ff35bb]/40 text-xs font-bold shadow-md active:scale-95 transition-all"
          >
            <Flame className="w-4 h-4 text-[#ff35bb]" />
            <span>+ Private VIP Upload</span>
          </button>

          <button
            onClick={() => {
              soundFX.playPop();
              onOpenUpload();
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold shadow-md hover:opacity-95 active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Upload Slot</span>
          </button>
        </div>
      </div>

      {/* Control Navigation Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {[
          { id: 'overview', label: 'Overview', icon: <Sliders className="w-3.5 h-3.5" /> },
          {
            id: 'users',
            label: `Users & Visitors (${registeredUsers.length + guestVisitors.length})${totalActiveOnline > 0 ? ` · ${totalActiveOnline} Active` : ''}`,
            icon: <Users className="w-3.5 h-3.5 text-emerald-400" />,
          },
          { id: 'photos', label: `Photos (${photos.length})`, icon: <LayoutGrid className="w-3.5 h-3.5" /> },
          { id: 'videos', label: `Videos (${videos.length})`, icon: <Film className="w-3.5 h-3.5" /> },
          {
            id: 'private',
            label: `Private VIP (${privateVideos.length})${totalPrivatePendingCount > 0 ? ` · ${totalPrivatePendingCount} Pending` : ''}`,
            icon: <Flame className="w-3.5 h-3.5 text-[#ff35bb]" />,
          },
          { id: 'comments', label: `Comments (${comments.length})`, icon: <MessageSquare className="w-3.5 h-3.5" /> },
          { id: 'inbox', label: `Inbox (${adminMessages.length})`, icon: <Mail className="w-3.5 h-3.5" /> },
          { id: 'ads', label: 'AdMob & Real Ads', icon: <Sparkles className="w-3.5 h-3.5 text-amber-300" /> },
          { id: 'telegram', label: `Telegram Links (${(tempBanner.telegramLinks || []).length})`, icon: <Send className="w-3.5 h-3.5 text-[#00d2ff]" /> },
          { id: 'featured_link', label: 'Featured App Link', icon: <ExternalLink className="w-3.5 h-3.5 text-[#ff35bb]" /> },
          { id: 'banners', label: 'Banners & Text', icon: <Sparkles className="w-3.5 h-3.5" /> },
          { id: 'backup', label: 'Backup & Restore', icon: <Download className="w-3.5 h-3.5" /> },
        ].map((item) => {
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                soundFX.playPop();
                startSectionTransition(() => {
                  setActiveSection(item.id as any);
                });
              }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white shadow-md'
                  : 'bg-[#111522] text-[#9da4b8] hover:text-white border border-[#252a3d]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: OVERVIEW & METRICS */}
      {activeSection === 'overview' && (
        <div className="space-y-4 animate-in fade-in">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-[#111522] border border-[#252a3d]">
              <span className="text-[11px] text-[#9da4b8]">Photo Slots Active</span>
              <div className="font-display font-black text-2xl text-white mt-1 font-mono-numbers">
                {photos.length} <span className="text-xs text-[#9da4b8] font-normal">/ 500</span>
              </div>
              <div className="w-full bg-[#1b2138] h-1.5 rounded-full mt-2 overflow-hidden">
                <div
                  className="bg-[#ff35bb] h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, (photos.length / 500) * 100)}%` }}
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#111522] border border-[#252a3d]">
              <span className="text-[11px] text-[#9da4b8]">Video Slots Active</span>
              <div className="font-display font-black text-2xl text-white mt-1 font-mono-numbers">
                {videos.length} <span className="text-xs text-[#9da4b8] font-normal">/ 500</span>
              </div>
              <div className="w-full bg-[#1b2138] h-1.5 rounded-full mt-2 overflow-hidden">
                <div
                  className="bg-[#8b4dff] h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, (videos.length / 500) * 100)}%` }}
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#111522] border border-[#252a3d]">
              <span className="text-[11px] text-[#9da4b8]">User Comments</span>
              <div className="font-display font-black text-2xl text-white mt-1 font-mono-numbers">
                {comments.length}
              </div>
              <span className="text-[10px] text-emerald-400">Live community feed</span>
            </div>

            <div className="p-4 rounded-2xl bg-[#111522] border border-[#252a3d]">
              <span className="text-[11px] text-[#9da4b8]">Admin Inbox</span>
              <div className="font-display font-black text-2xl text-white mt-1 font-mono-numbers">
                {adminMessages.length}
              </div>
              <span className="text-[10px] text-[#00d2ff]">Direct user queries</span>
            </div>
          </div>

          {/* STORAGE & CAPACITY MONITOR (অ্যাপে কত জিবি জায়গা পাবেন) */}
          <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-[#12162a] via-[#161a33] to-[#0d1020] border border-[#00d2ff]/30 shadow-xl space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#252a3d]">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#00d2ff]/20 text-[#00d2ff] border border-[#00d2ff]/30 flex items-center justify-center">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white flex items-center gap-1.5">
                    <span>App Storage & Quota</span>
                    <span className="px-2 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">100% Free Plan</span>
                  </h3>
                  <p className="text-[11px] text-[#9da4b8]">
                    Detailed breakdown of your app&apos;s cloud and browser storage capacity
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono font-bold text-[#00d2ff] px-2.5 py-1 rounded-xl bg-[#00d2ff]/10 border border-[#00d2ff]/20 self-start sm:self-auto">
                Total 500 Photos + 500 Videos
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Firestore Cloud DB */}
              <div className="p-3 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span className="flex items-center gap-1.5 text-amber-300">
                    <Database className="w-3.5 h-3.5 text-amber-400" />
                    <span>Cloud Firestore</span>
                  </span>
                  <span className="font-mono text-emerald-400">1 GB (1,024 MB)</span>
                </div>
                <p className="text-[10px] text-[#9da4b8] leading-tight">
                  Live database capable of storing up to ~50,000 photo records and comments. Includes 50,000 free daily reads.
                </p>
              </div>

              {/* Local Device Storage */}
              <div className="p-3 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span className="flex items-center gap-1.5 text-[#ff35bb]">
                    <HardDrive className="w-3.5 h-3.5 text-[#ff35bb]" />
                    <span>Device Cache (IndexedDB)</span>
                  </span>
                  <span className="font-mono text-emerald-400">10 GB - 50 GB+</span>
                </div>
                <p className="text-[10px] text-[#9da4b8] leading-tight">
                  High-capacity browser storage on mobile and desktop for offline video and media caching.
                </p>
              </div>

              {/* Streaming Video */}
              <div className="p-3 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span className="flex items-center gap-1.5 text-[#8b4dff]">
                    <Globe className="w-3.5 h-3.5 text-[#8b4dff]" />
                    <span>Stream URLs / YouTube</span>
                  </span>
                  <span className="font-mono text-emerald-400">Unlimited (0 MB)</span>
                </div>
                <p className="text-[10px] text-[#9da4b8] leading-tight">
                  Linking YouTube or external cloud MP4 URLs consumes zero database storage quota.
                </p>
              </div>
            </div>
          </div>

          {/* Quick Action Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              onClick={() => {
                soundFX.playPop();
                setActiveSection('private');
              }}
              className="p-4 rounded-2xl bg-gradient-to-br from-[#2a0e3f] to-[#151a2d] border border-[#ff35bb]/50 hover:border-[#ff35bb] text-left transition-all shadow-lg"
            >
              <Flame className="w-5 h-5 text-[#ff35bb] mb-2" />
              <h3 className="font-bold text-sm text-white">Private VIP (18+) &amp; Coins</h3>
              <p className="text-xs text-[#d5cce7] mt-1">
                Batch upload videos to Private Galleries and manage bKash/Nagad/Rocket coin payments.
              </p>
            </button>

            <button
              onClick={() => {
                soundFX.playPop();
                setActiveSection('photos');
              }}
              className="p-4 rounded-2xl bg-[#151a2d] border border-[#252a3d] hover:border-[#ff35bb]/40 text-left transition-all"
            >
              <LayoutGrid className="w-5 h-5 text-[#ff35bb] mb-2" />
              <h3 className="font-bold text-sm text-white">Manage Photo Slots</h3>
              <p className="text-xs text-[#9da4b8] mt-1">
                Edit titles, swap image links, or delete slots across all 500 positions.
              </p>
            </button>

            <button
              onClick={() => {
                soundFX.playPop();
                setActiveSection('inbox');
              }}
              className="p-4 rounded-2xl bg-[#151a2d] border border-[#252a3d] hover:border-[#00d2ff]/40 text-left transition-all"
            >
              <Mail className="w-5 h-5 text-[#00d2ff] mb-2" />
              <h3 className="font-bold text-sm text-white">Reply to Users</h3>
              <p className="text-xs text-[#9da4b8] mt-1">
                Read user requests and send direct replies with notifications.
              </p>
            </button>

            <button
              onClick={() => {
                soundFX.playPop();
                setActiveSection('banners');
              }}
              className="p-4 rounded-2xl bg-[#151a2d] border border-[#252a3d] hover:border-[#8b4dff]/40 text-left transition-all"
            >
              <Sparkles className="w-5 h-5 text-[#8b4dff] mb-2" />
              <h3 className="font-bold text-sm text-white">Customize Banners</h3>
              <p className="text-xs text-[#9da4b8] mt-1">
                Update the headline, description, and AdMob sponsorship copy.
              </p>
            </button>
          </div>
        </div>
      )}

      {/* SECTION: REGISTERED USERS & GUEST VISITORS MANAGER (2k-5k+ Scale Console) */}
      {activeSection === 'users' && (
        <div className="space-y-4 animate-in fade-in">
          {/* 4-Card Live KPI Summary Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#161b2f] to-[#0f1323] border border-[#2a3352] shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#9da4b8]">Registered Users</span>
                <Users className="w-4 h-4 text-[#ff35bb]" />
              </div>
              <div className="font-display font-black text-2xl text-white mt-1 font-mono-numbers">
                {registeredUsers.length.toLocaleString()}
              </div>
              <div className="text-[10px] text-[#9da4b8] mt-0.5">2K–5K+ Users Supported</div>
            </div>

            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#0f2421] to-[#0d161b] border border-emerald-500/35 shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-emerald-300">Active Online Now</span>
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              </div>
              <div className="font-display font-black text-2xl text-emerald-300 mt-1 font-mono-numbers">
                {totalActiveOnline.toLocaleString()}
              </div>
              <div className="text-[10px] text-emerald-200/80 mt-0.5">
                Users {activeRegisteredUsers.length} · Visitors {activeGuestVisitors.length}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#101e33] to-[#0d1323] border border-[#00d2ff]/35 shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#00d2ff]">Guest Visitors (No Account)</span>
                <Globe className="w-4 h-4 text-[#00d2ff]" />
              </div>
              <div className="font-display font-black text-2xl text-white mt-1 font-mono-numbers">
                {guestVisitors.length.toLocaleString()}
              </div>
              <div className="text-[10px] text-[#9da4b8] mt-0.5">Live Device Tracking</div>
            </div>

            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                onOpenSmartChat?.();
              }}
              className="p-3.5 rounded-2xl bg-gradient-to-br from-[#23102b] to-[#111527] border border-[#ff35bb]/40 hover:border-[#ff35bb]/75 shadow-md text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#ff8ce4]">User SMS & Chat</span>
                <MessageSquare className="w-4 h-4 text-[#ff35bb]" />
              </div>
              <div className="font-display font-black text-2xl text-white mt-1 font-mono-numbers flex items-center gap-2">
                <span>{totalUserSmsCount.toLocaleString()}</span>
                {smartChatUnreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#ff2a5f] text-white text-[10px] font-bold">
                    {smartChatUnreadCount} New
                  </span>
                )}
              </div>
              <div className="text-[10px] text-[#9da4b8] mt-0.5">
                Click any user to open direct live chat
              </div>
            </button>
          </div>

          {/* Search, Sort & View Controls Bar */}
          <div className="p-3.5 rounded-2xl bg-[#111522] border border-[#252a3d] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Sub-Tabs: Registered / Active Now / Guest Visitors */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  startSectionTransition(() => setUserListFilter('registered'));
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                  userListFilter === 'registered'
                    ? 'bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white border-transparent shadow-md'
                    : 'bg-[#0b0e18] text-[#9da4b8] hover:text-white border-[#252a3d]'
                }`}
              >
                Registered ({registeredUsers.length.toLocaleString()})
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  startSectionTransition(() => setUserListFilter('active'));
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${
                  userListFilter === 'active'
                    ? 'bg-emerald-500 text-black border-emerald-400 shadow-md'
                    : 'bg-[#0b0e18] text-emerald-300 hover:bg-emerald-500/15 border-emerald-500/35'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${userListFilter === 'active' ? 'bg-black' : 'bg-emerald-400 animate-pulse'}`} />
                <span>All Active ({totalActiveOnline})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  startSectionTransition(() => setUserListFilter('guests'));
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${
                  userListFilter === 'guests'
                    ? 'bg-gradient-to-r from-[#00d2ff] to-[#8b4dff] text-white border-transparent shadow-md'
                    : 'bg-[#0b0e18] text-[#00d2ff] hover:bg-[#00d2ff]/10 border-[#00d2ff]/35'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Visitors ({guestVisitors.length.toLocaleString()})</span>
              </button>
            </div>

            {/* Right Controls: Search + Sort + Compact/Card View Toggle */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={userSearchQuery}
                onChange={(e) => {
                  setUserSearchQuery(e.target.value);
                  setVisibleAdminUsers(50);
                  setVisibleAdminGuests(50);
                  setVisibleActiveLimit(60);
                }}
                placeholder="Search name, phone or device..."
                className="bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-1.5 text-xs text-white placeholder-[#9da4b8]/50 focus:outline-none w-48 sm:w-60"
              />

              {userListFilter === 'registered' && (
                <>
                  <select
                    value={userSortBy}
                    onChange={(e) => setUserSortBy(e.target.value as any)}
                    className="bg-[#0b0e18] border border-[#252a3d] rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#00d2ff]"
                  >
                    <option value="active_first">Active First</option>
                    <option value="most_sms">Most SMS First</option>
                    <option value="newest">Newest Joined First</option>
                    <option value="coins_desc">Highest Coins First</option>
                  </select>

                  <div className="flex items-center rounded-xl bg-[#0b0e18] border border-[#252a3d] p-0.5">
                    <button
                      type="button"
                      onClick={() => setUserViewMode('compact')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        userViewMode === 'compact'
                          ? 'bg-[#1d2542] text-[#00d2ff]'
                          : 'text-[#9da4b8] hover:text-white'
                      }`}
                    >
                      List (Table)
                    </button>
                    <button
                      type="button"
                      onClick={() => setUserViewMode('cards')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        userViewMode === 'cards'
                          ? 'bg-[#1d2542] text-[#ff35bb]'
                          : 'text-[#9da4b8] hover:text-white'
                      }`}
                    >
                      Cards
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* VIEW 1: REGISTERED USERS (Compact Table or Grid Cards — optimized for 2k-5k users) */}
          {userListFilter === 'registered' && (
            sortedFilteredUsers.length === 0 ? (
              <div className="p-8 rounded-3xl bg-[#111522] border border-[#252a3d] text-center space-y-2">
                <Users className="w-10 h-10 text-[#9da4b8] mx-auto opacity-40" />
                <h3 className="font-bold text-sm text-white">
                  {userSearchQuery ? 'No matching users found' : 'No registered users yet'}
                </h3>
                <p className="text-xs text-[#9da4b8] max-w-sm mx-auto">
                  When users create an account with their name and phone number on the Profile page, their details will appear here immediately.
                </p>
              </div>
            ) : (() => {
              const displayedUsers = sortedFilteredUsers.slice(0, visibleAdminUsers);
              return (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px] text-[#9da4b8] px-1">
                  <span>
                    Showing <strong className="text-white">{displayedUsers.length.toLocaleString()}</strong> / {sortedFilteredUsers.length.toLocaleString()} users
                  </span>
                  {visibleAdminUsers > 50 && (
                    <button
                      type="button"
                      onClick={() => setVisibleAdminUsers(50)}
                      className="text-[#00d2ff] hover:underline font-semibold"
                    >
                      Show Less (50)
                    </button>
                  )}
                </div>

                {userViewMode === 'compact' ? (
                  <div className="rounded-2xl bg-[#111522] border border-[#252a3d] overflow-hidden shadow-xl">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[#0b0e18] border-b border-[#252a3d] text-[11px] font-bold text-[#9da4b8] uppercase tracking-wider">
                            <th className="py-2.5 px-3.5">#</th>
                            <th className="py-2.5 px-3.5">User &amp; Phone</th>
                            <th className="py-2.5 px-3.5">Status</th>
                            <th className="py-2.5 px-3.5">SMS &amp; Chat</th>
                            <th className="py-2.5 px-3.5 hidden lg:table-cell">Joined</th>
                            <th className="py-2.5 px-3.5">Coins &amp; Gifts</th>
                            <th className="py-2.5 px-3.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1d2336] text-xs">
                          {displayedUsers.map((u, idx) => {
                            const isUserActive = isUserCurrentlyActive(u);
                            const exactJoined = u.createdAtMs && u.createdAtMs > 0
                              ? formatExactDateTime(u.createdAtMs)
                              : (u.joinedDate && !/just now|recent/i.test(u.joinedDate) ? u.joinedDate : 'Unknown');
                            const activeText = formatActiveTime(u.lastActiveAtMs || u.createdAtMs);
                            const smsStats = userSmsStatsMap.get(u.id);
                            const smsCount = smsStats?.sentByUser || 0;
                            const unreadSms = smsStats?.unread || 0;
                            return (
                              <tr
                                key={u.id}
                                onClick={() => openChatForUser(u)}
                                className={`transition-colors hover:bg-[#1a2138] cursor-pointer ${
                                  unreadSms > 0
                                    ? 'bg-[#ff35bb]/[0.06]'
                                    : isUserActive
                                    ? 'bg-emerald-500/[0.04]'
                                    : ''
                                }`}
                              >
                                <td className="py-2.5 px-3.5 font-mono-numbers text-[11px] text-[#9da4b8]">
                                  {idx + 1}
                                </td>
                                <td className="py-2.5 px-3.5">
                                  <div className="flex items-center gap-2.5 min-w-[160px]">
                                    <div className="relative shrink-0">
                                      {u.avatarUrl ? (
                                        <img
                                          src={u.avatarUrl}
                                          alt={u.name}
                                          loading="lazy"
                                          decoding="async"
                                          onError={(e) => {
                                            (e.currentTarget as HTMLImageElement).src = '/pwa-192x192.png';
                                          }}
                                          className="w-8 h-8 rounded-full object-cover border border-[#ff35bb]/70"
                                        />
                                      ) : (
                                        <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] flex items-center justify-center text-white font-bold text-xs">
                                          {u.avatarText || u.name?.charAt(0).toUpperCase() || 'U'}
                                        </div>
                                      )}
                                      {isUserActive && (
                                        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#111522] bg-emerald-400" />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-bold text-white truncate max-w-[160px] flex items-center gap-1.5">
                                        <span>{u.name}</span>
                                        {unreadSms > 0 && (
                                          <span className="w-2 h-2 rounded-full bg-[#ff35bb] animate-ping shrink-0" />
                                        )}
                                      </div>
                                      <div className="text-[11px] text-emerald-300 font-mono">{u.phone}</div>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3.5 whitespace-nowrap">
                                  {isUserActive ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                      <span>Active</span>
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-[#9da4b8]">
                                      {activeText || 'Offline'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3.5 whitespace-nowrap">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono-numbers font-bold border ${
                                        unreadSms > 0
                                          ? 'bg-[#ff35bb]/20 text-[#ff9ce0] border-[#ff35bb]/50'
                                          : smsCount > 0
                                          ? 'bg-[#00d2ff]/15 text-[#7ce8ff] border-[#00d2ff]/35'
                                          : 'bg-[#171d31] text-[#9da4b8] border-[#252a3d]'
                                      }`}
                                    >
                                      <MessageSquare className="w-3 h-3" />
                                      <span>{smsCount} SMS</span>
                                      {unreadSms > 0 && (
                                        <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#ff2a5f] text-white text-[9px]">
                                          +{unreadSms} New
                                        </span>
                                      )}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openChatForUser(u);
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] hover:brightness-110 text-white text-[10px] font-bold flex items-center gap-1 shadow-sm"
                                      title="Open direct SMS / Chat"
                                    >
                                      <MessageSquare className="w-3 h-3" />
                                      <span>Chat Now</span>
                                    </button>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3.5 hidden lg:table-cell text-[11px] text-[#c7d2fe] whitespace-nowrap">
                                  {exactJoined}
                                </td>
                                <td
                                  className="py-2.5 px-3.5 whitespace-nowrap"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span className="inline-flex items-center gap-1 font-bold text-amber-300 font-mono-numbers">
                                      <Coins className="w-3.5 h-3.5 text-amber-400" />
                                      <span>{u.coins || 0}</span>
                                    </span>
                                    {onGiftUserCoins && (
                                      <div className="flex items-center gap-1 ml-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            soundFX.playSuccess();
                                            onGiftUserCoins(u.id, 50);
                                          }}
                                          className="px-1.5 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 text-[10px] font-bold border border-amber-500/30"
                                        >
                                          +50
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            soundFX.playSuccess();
                                            onGiftUserCoins(u.id, 100);
                                          }}
                                          className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 text-[10px] font-bold border border-emerald-500/30"
                                        >
                                          +100
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                                <td
                                  className="py-2.5 px-3.5 text-right whitespace-nowrap"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {onDeleteRegisteredUser && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        soundFX.playPop();
                                        onDeleteRegisteredUser(u.id);
                                      }}
                                      className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/20 transition-colors"
                                      title="Delete user"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {displayedUsers.map((u) => {
                      const isUserActive = isUserCurrentlyActive(u);
                      const exactJoined = u.createdAtMs && u.createdAtMs > 0
                        ? formatExactDateTime(u.createdAtMs)
                        : (u.joinedDate && !/just now|recent/i.test(u.joinedDate) ? u.joinedDate : 'Date Unknown');
                      const activeText = formatActiveTime(u.lastActiveAtMs || u.createdAtMs);
                      const smsStats = userSmsStatsMap.get(u.id);
                      const smsCount = smsStats?.sentByUser || 0;
                      const unreadSms = smsStats?.unread || 0;
                      return (
                      <div
                        key={u.id}
                        onClick={() => openChatForUser(u)}
                        className={`p-4 rounded-2xl bg-[#111522] border transition-all space-y-3 relative overflow-hidden cursor-pointer ${
                          unreadSms > 0
                            ? 'border-[#ff35bb]/60 hover:border-[#ff35bb] shadow-lg shadow-[#ff35bb]/10'
                            : isUserActive
                            ? 'border-emerald-500/50 hover:border-emerald-400/75 shadow-lg shadow-emerald-500/5'
                            : 'border-[#252a3d] hover:border-[#ff35bb]/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="relative shrink-0">
                              {u.avatarUrl ? (
                                <img
                                  src={u.avatarUrl}
                                  alt={u.name}
                                  loading="lazy"
                                  decoding="async"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).src = '/pwa-192x192.png';
                                  }}
                                  className="w-11 h-11 rounded-full object-cover border border-[#ff35bb]"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] flex items-center justify-center text-white font-bold text-sm shadow-md">
                                  {u.avatarText || u.name?.charAt(0).toUpperCase() || 'U'}
                                </div>
                              )}
                              {isUserActive && (
                                <span
                                  title="Currently active in app"
                                  className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#111522] bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h4 className="font-bold text-sm text-white truncate">{u.name}</h4>
                                {isUserActive ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border bg-emerald-500/15 text-emerald-300 border-emerald-500/35">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                    <span>Active</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold border bg-slate-800/70 text-slate-400 border-slate-700/60">
                                    Offline
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 text-xs text-emerald-300 font-mono mt-0.5">
                                <Phone className="w-3 h-3 text-emerald-400 shrink-0" />
                                <span>{u.phone}</span>
                              </div>
                            </div>
                          </div>

                          {onDeleteRegisteredUser && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                soundFX.playPop();
                                onDeleteRegisteredUser(u.id);
                              }}
                              className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/20 transition-colors"
                              title="Delete user"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <div className="pt-2 border-t border-[#252a3d] flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold font-mono-numbers border ${
                              unreadSms > 0
                                ? 'bg-[#ff35bb]/20 text-[#ff9ce0] border-[#ff35bb]/50'
                                : smsCount > 0
                                ? 'bg-[#00d2ff]/15 text-[#7ce8ff] border-[#00d2ff]/35'
                                : 'bg-[#0c101d] text-[#9da4b8] border-[#252a3d]'
                            }`}
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>{smsCount} SMS Sent</span>
                            {unreadSms > 0 && (
                              <span className="px-1.5 rounded-full bg-[#ff2a5f] text-white text-[9px]">
                                +{unreadSms} New
                              </span>
                            )}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openChatForUser(u);
                            }}
                            className="px-3 py-1 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] hover:brightness-110 text-white text-[11px] font-bold flex items-center gap-1 shadow-sm"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>SMS / Chat</span>
                          </button>
                        </div>

                        <div className="pt-2 border-t border-[#252a3d] flex flex-col gap-1 text-[11px] text-[#9da4b8]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#c7d2fe]">Joined: <strong className="text-white font-semibold">{exactJoined}</strong></span>
                            <span className="text-[#ff35bb] font-bold shrink-0">
                              ♥ {(u.likedPhotoIds || []).length} Likes
                            </span>
                          </div>
                          {(isUserActive || activeText) && (
                            <div className={`text-[10px] flex items-center gap-1 ${isUserActive ? 'text-emerald-300' : 'text-[#9da4b8]'}`}>
                              <Clock className={`w-3 h-3 shrink-0 ${isUserActive ? 'text-emerald-400' : 'text-slate-400'}`} />
                              <span>
                                {isUserActive
                                  ? 'Active in app right now'
                                  : `Last active: ${activeText}`}
                              </span>
                            </div>
                          )}
                        </div>

                        <div
                          className="pt-2 border-t border-[#252a3d] flex items-center justify-between gap-2 text-[11px]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                            <Coins className="w-3.5 h-3.5 text-amber-400" />
                            <span>{u.coins || 0} Coins</span>
                          </span>
                          {onGiftUserCoins && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  soundFX.playSuccess();
                                  onGiftUserCoins(u.id, 50);
                                }}
                                className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 font-bold border border-amber-500/30 transition-colors"
                              >
                                +50
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  soundFX.playSuccess();
                                  onGiftUserCoins(u.id, 100);
                                }}
                                className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 font-bold border border-emerald-500/30 transition-colors"
                              >
                                +100
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}

                <AutoScrollSentinel
                  hasMore={sortedFilteredUsers.length > visibleAdminUsers}
                  onLoadMore={() => setVisibleAdminUsers((c) => Math.min(sortedFilteredUsers.length, c + 50))}
                  label="Loading more users..."
                  remainingCount={Math.max(0, sortedFilteredUsers.length - visibleAdminUsers)}
                />
              </div>
              );
            })()
          )}

          {/* VIEW 2: ALL ACTIVE NOW (Registered + Guest Visitors combined, paginated for 2k-5k scale) */}
          {userListFilter === 'active' && (
            totalActiveOnline === 0 ? (
              <div className="p-8 rounded-3xl bg-[#111522] border border-[#252a3d] text-center space-y-2">
                <Users className="w-10 h-10 text-emerald-400 mx-auto opacity-40" />
                <h3 className="font-bold text-sm text-white">No users active right now</h3>
                <p className="text-xs text-[#9da4b8] max-w-sm mx-auto">
                  As soon as any registered user or guest visitor opens the app, they will appear live here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {activeRegisteredUsers.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                      Active Registered Users ({activeRegisteredUsers.length.toLocaleString()})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {activeRegisteredUsers.slice(0, visibleActiveLimit).map((u) => {
                        const smsStats = userSmsStatsMap.get(u.id);
                        const smsCount = smsStats?.sentByUser || 0;
                        const unreadSms = smsStats?.unread || 0;
                        return (
                          <div
                            key={u.id}
                            onClick={() => openChatForUser(u)}
                            className={`p-4 rounded-2xl bg-[#111522] border space-y-2.5 cursor-pointer transition-all ${
                              unreadSms > 0
                                ? 'border-[#ff35bb]/70 hover:border-[#ff35bb]'
                                : 'border-emerald-500/50 hover:border-emerald-400'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#ff35bb] to-[#00d2ff] flex items-center justify-center text-white font-bold text-sm shrink-0">
                                  {u.avatarText || u.name?.charAt(0).toUpperCase() || 'U'}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <h4 className="font-bold text-sm text-white truncate">{u.name}</h4>
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                      <span>Active</span>
                                    </span>
                                  </div>
                                  <p className="text-xs text-emerald-300 font-mono">{u.phone}</p>
                                </div>
                              </div>
                              <span className="text-[11px] font-bold text-amber-300 shrink-0">{u.coins || 0} Coins</span>
                            </div>

                            <div className="pt-2 border-t border-[#252a3d] flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold font-mono-numbers border ${
                                  unreadSms > 0
                                    ? 'bg-[#ff35bb]/20 text-[#ff9ce0] border-[#ff35bb]/50'
                                    : smsCount > 0
                                    ? 'bg-[#00d2ff]/15 text-[#7ce8ff] border-[#00d2ff]/35'
                                    : 'bg-[#0c101d] text-[#9da4b8] border-[#252a3d]'
                                }`}
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>{smsCount} SMS</span>
                                {unreadSms > 0 && (
                                  <span className="px-1.5 rounded-full bg-[#ff2a5f] text-white text-[9px]">
                                    +{unreadSms} New
                                  </span>
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openChatForUser(u);
                                }}
                                className="px-3 py-1 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] hover:brightness-110 text-white text-[11px] font-bold flex items-center gap-1 shadow-sm"
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>SMS / Chat</span>
                              </button>
                            </div>

                            <div className="text-[10px] text-emerald-300 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>Active in app right now · {formatActiveTime(u.lastActiveAtMs)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeGuestVisitors.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-[#00d2ff] uppercase tracking-wider">
                      Active Guest Visitors ({activeGuestVisitors.length.toLocaleString()})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {activeGuestVisitors.slice(0, visibleActiveLimit).map((g, gIdx) => {
                        const guestLabel = `Guest #${gIdx + 1} (${g.device})`;
                        const smsStats = userSmsStatsMap.get(g.id);
                        const smsCount = smsStats?.sentByUser || 0;
                        const unreadSms = smsStats?.unread || 0;
                        return (
                          <div
                            key={g.id}
                            onClick={() => openChatForGuest(g, guestLabel)}
                            className={`p-4 rounded-2xl bg-[#111522] border space-y-2.5 cursor-pointer transition-all ${
                              unreadSms > 0
                                ? 'border-[#ff35bb]/70 hover:border-[#ff35bb]'
                                : 'border-[#00d2ff]/50 hover:border-[#00d2ff]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-10 h-10 rounded-full bg-[#00d2ff]/20 border border-[#00d2ff]/40 flex items-center justify-center text-[#00d2ff] shrink-0">
                                  {g.device.includes('PC') || g.device.includes('Desktop') || g.device.includes('Mac') ? (
                                    <Monitor className="w-4 h-4" />
                                  ) : (
                                    <Smartphone className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <h4 className="font-bold text-sm text-white truncate">Guest ({g.device})</h4>
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                      <span>Active</span>
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[#00d2ff] font-semibold">
                                    Viewing: {(g.currentTab || 'home').toUpperCase()} · {g.visitCount || 1} visits
                                  </p>
                                </div>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-[#252a3d] flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold font-mono-numbers border ${
                                  unreadSms > 0
                                    ? 'bg-[#ff35bb]/20 text-[#ff9ce0] border-[#ff35bb]/50'
                                    : smsCount > 0
                                    ? 'bg-[#00d2ff]/15 text-[#7ce8ff] border-[#00d2ff]/35'
                                    : 'bg-[#0c101d] text-[#9da4b8] border-[#252a3d]'
                                }`}
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>{smsCount} SMS</span>
                                {unreadSms > 0 && (
                                  <span className="px-1.5 rounded-full bg-[#ff2a5f] text-white text-[9px]">
                                    +{unreadSms} New
                                  </span>
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openChatForGuest(g, guestLabel);
                                }}
                                className="px-3 py-1 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] hover:brightness-110 text-white text-[11px] font-bold flex items-center gap-1 shadow-sm"
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>SMS / Chat</span>
                              </button>
                            </div>

                            <div className="text-[10px] text-emerald-300 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>Active in app right now · {formatActiveTime(g.lastActiveAtMs)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <AutoScrollSentinel
                  hasMore={activeRegisteredUsers.length > visibleActiveLimit || activeGuestVisitors.length > visibleActiveLimit}
                  onLoadMore={() => setVisibleActiveLimit((c) => c + 60)}
                  label="Loading more active users & visitors..."
                />
              </div>
            )
          )}

          {/* VIEW 3: GUEST / ANONYMOUS VISITORS (Users without account, paginated for 2k-5k scale) */}
          {userListFilter === 'guests' && (
            sortedFilteredGuests.length === 0 ? (
              <div className="p-8 rounded-3xl bg-[#111522] border border-[#252a3d] text-center space-y-2">
                <Globe className="w-10 h-10 text-[#00d2ff] mx-auto opacity-40" />
                <h3 className="font-bold text-sm text-white">
                  {userSearchQuery ? 'No matching visitors found' : 'No guest visitors recorded yet'}
                </h3>
                <p className="text-xs text-[#9da4b8] max-w-sm mx-auto">
                  When visitors open the app without logging in, their device info and live activity appear here automatically.
                </p>
              </div>
            ) : (() => {
              const displayedGuests = sortedFilteredGuests.slice(0, visibleAdminGuests);
              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {displayedGuests.map((g, idx) => {
                      const isGuestActive = isGuestCurrentlyActive(g);
                      const guestLabel = `Visitor #${idx + 1} · ${g.device}`;
                      const smsStats = userSmsStatsMap.get(g.id);
                      const smsCount = smsStats?.sentByUser || 0;
                      const unreadSms = smsStats?.unread || 0;
                      return (
                        <div
                          key={g.id}
                          onClick={() => openChatForGuest(g, guestLabel)}
                          className={`p-4 rounded-2xl bg-[#111522] border space-y-2.5 transition-all cursor-pointer ${
                            unreadSms > 0
                              ? 'border-[#ff35bb]/65 hover:border-[#ff35bb] shadow-lg shadow-[#ff35bb]/10'
                              : isGuestActive
                              ? 'border-[#00d2ff]/55 hover:border-[#00d2ff] shadow-lg shadow-[#00d2ff]/5'
                              : 'border-[#252a3d] hover:border-[#00d2ff]/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/40 flex items-center justify-center text-[#00d2ff] shrink-0">
                                {g.device.includes('PC') || g.device.includes('Desktop') || g.device.includes('Mac') ? (
                                  <Monitor className="w-4 h-4" />
                                ) : (
                                  <Smartphone className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h4 className="font-bold text-sm text-white truncate">
                                    {guestLabel}
                                  </h4>
                                  {isGuestActive ? (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                      <span>Active</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-slate-800/70 text-slate-400 border border-slate-700/60">
                                      Offline
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-[#00d2ff] font-semibold mt-0.5">
                                  Tab: {(g.currentTab || 'home').toUpperCase()} · {g.visitCount || 1} visits
                                </p>
                              </div>
                            </div>

                            {onDeleteGuestVisitor && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  soundFX.playPop();
                                  onDeleteGuestVisitor(g.id);
                                }}
                                className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/20 transition-colors"
                                title="Delete visitor record"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>

                          <div className="pt-2 border-t border-[#252a3d] flex items-center justify-between gap-2 text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold font-mono-numbers border ${
                                unreadSms > 0
                                  ? 'bg-[#ff35bb]/20 text-[#ff9ce0] border-[#ff35bb]/50'
                                  : smsCount > 0
                                  ? 'bg-[#00d2ff]/15 text-[#7ce8ff] border-[#00d2ff]/35'
                                  : 'bg-[#0c101d] text-[#9da4b8] border-[#252a3d]'
                              }`}
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>{smsCount} SMS</span>
                              {unreadSms > 0 && (
                                <span className="px-1.5 rounded-full bg-[#ff2a5f] text-white text-[9px]">
                                  +{unreadSms} New
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openChatForGuest(g, guestLabel);
                              }}
                              className="px-3 py-1 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] hover:brightness-110 text-white text-[11px] font-bold flex items-center gap-1 shadow-sm"
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>SMS / Chat</span>
                            </button>
                          </div>

                          <div className="pt-2 border-t border-[#252a3d] flex flex-col gap-1 text-[10px] text-[#9da4b8]">
                            <div>First visit: <strong className="text-white">{formatExactDateTime(g.firstSeenAtMs)}</strong></div>
                            <div className={`flex items-center gap-1 ${isGuestActive ? 'text-emerald-300' : 'text-[#9da4b8]'}`}>
                              <Clock className={`w-3 h-3 shrink-0 ${isGuestActive ? 'text-emerald-400' : 'text-slate-400'}`} />
                              <span>
                                {isGuestActive
                                  ? 'Currently using app'
                                  : `Last active: ${formatActiveTime(g.lastActiveAtMs)}`}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <AutoScrollSentinel
                    hasMore={sortedFilteredGuests.length > visibleAdminGuests}
                    onLoadMore={() => setVisibleAdminGuests((c) => Math.min(sortedFilteredGuests.length, c + 50))}
                    label="Loading more visitors..."
                    remainingCount={Math.max(0, sortedFilteredGuests.length - visibleAdminGuests)}
                  />
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* SECTION 2: PHOTOS MANAGER */}
      {activeSection === 'photos' && (
        <div className="space-y-3 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-base text-white">Manage Photos (500 Slots)</h2>
              <p className="text-xs text-[#9da4b8]">Click Edit to change picture URL or Title, or Delete to remove slot.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {allBrokenPhotoIds.length > 0 && onDeleteMultiplePhotos && (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    onDeleteMultiplePhotos(allBrokenPhotoIds);
                    setBrokenPhotoIds(new Set());
                  }}
                  className="px-3 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/35 text-red-300 border border-red-500/40 text-xs font-bold flex items-center gap-1.5 transition-all"
                  title="Clean up photo slots whose files were lost due to past server restarts"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Broken/Missing Photos ({allBrokenPhotoIds.length})</span>
                </button>
              )}
              <button
                onClick={() => {
                  soundFX.playPop();
                  onOpenUpload();
                }}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-[#ff35bb]/20"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Photo Slot</span>
              </button>
              <input
                type="text"
                value={searchAdmin}
                onChange={(e) => setSearchAdmin(e.target.value)}
                placeholder="Search photo slot..."
                className="bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-1.5 text-xs text-white placeholder-[#9da4b8]/50 focus:outline-none"
              />
            </div>
          </div>

          {allBrokenPhotoIds.length > 0 && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-amber-300">
                  {allBrokenPhotoIds.length} photo files missing (previous /uploads/ files were lost after a server restart)
                </p>
                <p className="text-[11px] text-amber-200/80">
                  All newly uploaded photos are saved permanently in the database. Click &ldquo;Delete Broken/Missing Photos&rdquo; above to remove broken slots, or upload a new photo via Edit.
                </p>
              </div>
            </div>
          )}

          {(() => {
            const displayedAdminPhotos = filteredAdminPhotos.slice(0, visibleAdminPhotos);
            return (
          <div className="space-y-2">
            {displayedAdminPhotos.map((photo, pIdx) => {
                const isBroken = brokenPhotoIds.has(photo.id) || !photo.imageUrl || photo.imageUrl.trim() === '' || photo.imageUrl.startsWith('blob:');
                const blurMode = getAdminPhotoBlurMode(photo, bannerConfig);
                const isBlurred = blurMode !== 'none';
                const coinPrice = getMediaCoinPrice(photo, bannerConfig);
                return (
                <div
                  key={photo.id ? `admin-p-${photo.id}` : `admin-p-slot-${photo.slotNumber}-${pIdx}`}
                  className={`p-2.5 sm:p-3 rounded-2xl bg-[#111522] border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all ${
                    isBroken
                      ? 'border-amber-500/35 hover:border-amber-400/60'
                      : blurMode === 'coin'
                      ? 'border-amber-500/40 hover:border-amber-400/70'
                      : blurMode === 'blur'
                      ? 'border-[#ff35bb]/35 hover:border-[#ff35bb]/60'
                      : 'border-[#252a3d] hover:border-[#ff35bb]/30'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {photo.imageUrl && photo.imageUrl.trim() !== '' && !photo.imageUrl.startsWith('blob:') ? (
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          onPreviewPhoto?.(photo);
                        }}
                        title="Preview full photo"
                        className="relative w-12 h-12 rounded-xl overflow-hidden border border-[#252a3d] hover:border-[#ff35bb]/60 shrink-0 bg-[#0b0e18] cursor-pointer transition-all"
                      >
                        <img
                          src={photo.imageUrl}
                          alt={photo.title || 'Photo'}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            setBrokenPhotoIds((prev) => {
                              if (prev.has(photo.id)) return prev;
                              const next = new Set(prev);
                              next.add(photo.id);
                              return next;
                            });
                            handleImageFallback(e, getPhotoFallbackUrl(photo.slotNumber || pIdx + 1));
                          }}
                          className={`w-full h-full object-cover transition-all ${
                            isBlurred ? 'blur-[3px] scale-110 opacity-65' : ''
                          }`}
                        />
                        {isBlurred && (
                          <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                            {blurMode === 'coin' ? (
                              <Coins className="w-4 h-4 text-amber-300 drop-shadow" />
                            ) : (
                              <EyeOff className="w-4 h-4 text-[#ff80d5] drop-shadow" />
                            )}
                          </div>
                        )}
                      </button>
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-[#1b2138] border border-amber-500/40 shrink-0 flex items-center justify-center text-[10px] text-amber-400 font-bold">
                        #{photo.slotNumber || pIdx + 1}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono-numbers text-[10px] font-bold text-[#ff35bb] px-1.5 py-0.2 rounded bg-[#ff35bb]/15">
                          Slot #{String(photo.slotNumber || pIdx + 1).padStart(3, '0')}
                        </span>
                        <h4 className="font-bold text-xs text-white truncate">{photo.title || `Slot #${photo.slotNumber}`}</h4>
                        {blurMode === 'coin' && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                            🪙 {coinPrice} Coin Lock
                          </span>
                        )}
                        {blurMode === 'blur' && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#ff35bb]/15 text-[#ff80d5] border border-[#ff35bb]/35">
                            Blur Only
                          </span>
                        )}
                        {isBroken && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            File Missing — Re-upload
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#9da4b8] mt-0.5 truncate">
                        {photo.category || 'Glamour'} · {formatLikes(photo.likes, photo.slotNumber, photo.id)} likes · {(photo.comments || []).length} comments · by {photo.author || 'Creator'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        const nextMode = blurMode === 'coin' ? 'none' : 'coin';
                        if (nextMode === 'coin') {
                          revokeMediaUnlock(photo.id);
                        }
                        const updated: PhotoItem = {
                          ...photo,
                          blurMode: nextMode,
                          isLocked: nextMode === 'coin',
                          ...(nextMode === 'coin' ? { coinPrice } : {}),
                        };
                        onEditPhoto(updated);
                      }}
                      className={`px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95 ${
                        blurMode === 'coin'
                          ? 'bg-amber-500/25 text-amber-300 border-amber-400/60 shadow-sm shadow-amber-500/20'
                          : 'bg-[#151a2d] text-[#d5cce7] hover:text-amber-300 hover:border-amber-500/45 border-[#252a3d]'
                      }`}
                      title={blurMode === 'coin' ? 'Disable Coin Lock' : `Enable Coin Lock Blur (${coinPrice} Coins)`}
                    >
                      <Coins className={`w-3.5 h-3.5 ${blurMode === 'coin' ? 'text-amber-300' : 'text-amber-400/80'}`} />
                      <span>{blurMode === 'coin' ? `Coin Lock (${coinPrice})` : 'Coin Lock'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        const nextMode = blurMode === 'blur' ? 'none' : 'blur';
                        if (nextMode === 'blur') {
                          revokeMediaUnlock(photo.id);
                        }
                        const updated: PhotoItem = {
                          ...photo,
                          blurMode: nextMode,
                          isLocked: false,
                        };
                        onEditPhoto(updated);
                      }}
                      className={`px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95 ${
                        blurMode === 'blur'
                          ? 'bg-[#ff35bb]/25 text-[#ff9ce0] border-[#ff35bb]/60 shadow-sm shadow-[#ff35bb]/20'
                          : 'bg-[#151a2d] text-[#d5cce7] hover:text-[#ff9ce0] hover:border-[#ff35bb]/45 border-[#252a3d]'
                      }`}
                      title={blurMode === 'blur' ? 'Disable Blur Only' : 'Enable Blur Only (no Coin Lock)'}
                    >
                      <EyeOff className={`w-3.5 h-3.5 ${blurMode === 'blur' ? 'text-[#ff80d5]' : 'text-[#9da4b8]'}`} />
                      <span>Blur Only</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        setEditingPhoto({ ...photo });
                      }}
                      className="px-2 py-1.5 rounded-xl bg-[#151a2d] hover:bg-[#202742] text-[#00d2ff] border border-[#252a3d] text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        onDeletePhoto(photo.id);
                      }}
                      className="px-2 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/25 text-red-400 border border-red-500/30 text-[11px] font-semibold flex items-center gap-1 transition-all active:scale-95"
                      title="Delete photo slot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
                );
              })}

            <AutoScrollSentinel
              hasMore={filteredAdminPhotos.length > visibleAdminPhotos}
              onLoadMore={() => setVisibleAdminPhotos((c) => Math.min(filteredAdminPhotos.length, c + 30))}
              label="Loading more photos..."
              remainingCount={Math.max(0, filteredAdminPhotos.length - visibleAdminPhotos)}
            />
          </div>
            );
          })()}
        </div>
      )}

      {/* SECTION 3: VIDEOS MANAGER */}
      {activeSection === 'videos' && (
        <div className="space-y-3 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-base text-white">Manage Videos (500 Slots)</h2>
              <p className="text-xs text-[#9da4b8]">Edit MP4 stream links, YouTube URLs, thumbnails, duration, or clean broken slots.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {allBrokenVideoIds.length > 0 && onDeleteMultipleVideos && (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    onDeleteMultipleVideos(allBrokenVideoIds);
                    setBrokenVideoIds(new Set());
                  }}
                  className="px-3 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/35 text-red-300 border border-red-500/40 text-xs font-bold flex items-center gap-1.5 transition-all"
                  title="Clean up video slots whose files are missing on server or browser"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Broken/Missing Videos ({allBrokenVideoIds.length})</span>
                </button>
              )}
              <button
                onClick={() => {
                  soundFX.playPop();
                  onOpenUpload();
                }}
                className="self-start px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8b4dff] to-[#00d2ff] text-white text-xs font-bold"
              >
                Add Video Slot
              </button>
            </div>
          </div>

          {allBrokenVideoIds.length > 0 && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-amber-300">
                  {allBrokenVideoIds.length} video files unavailable (from older local-only or expired server storage)
                </p>
                <p className="text-[11px] text-amber-200/80">
                  Click &ldquo;Delete Broken/Missing Videos&rdquo; above to remove broken slots, or add a new MP4 / YouTube link via Edit.
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {videos.slice(0, visibleAdminVideos).map((video, vIdx) => {
              const isVideoBroken = brokenVideoIds.has(video.id);
              const blurMode = getAdminVideoBlurMode(video, bannerConfig);
              const isBlurred = blurMode !== 'none';
              const coinPrice = getMediaCoinPrice(video, bannerConfig);
              return (
              <div
                key={video.id ? `admin-v-${video.id}` : `admin-v-slot-${video.slotNumber}-${vIdx}`}
                className={`p-2.5 sm:p-3 rounded-2xl bg-[#111522] border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all ${
                  isVideoBroken
                    ? 'border-amber-500/40 hover:border-amber-400/60'
                    : blurMode === 'coin'
                    ? 'border-amber-500/40 hover:border-amber-400/70'
                    : blurMode === 'blur'
                    ? 'border-[#ff35bb]/35 hover:border-[#ff35bb]/60'
                    : 'border-[#252a3d] hover:border-[#8b4dff]/30'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {video.thumbnailUrl && video.thumbnailUrl.trim() !== '' && !video.thumbnailUrl.startsWith('blob:') ? (
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        onPlayVideo?.(video);
                      }}
                      title="Play video"
                      className="relative w-16 h-11 rounded-xl overflow-hidden border border-[#252a3d] hover:border-[#00d2ff]/60 shrink-0 bg-[#0b0e18] group cursor-pointer transition-all"
                    >
                      <img
                        src={video.thumbnailUrl}
                        alt={video.title || 'Video'}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={(e) => handleImageFallback(e, getVideoThumbnailFallbackUrl(video.slotNumber || vIdx + 1))}
                        className={`w-full h-full object-cover transition-all ${
                          isBlurred ? 'blur-[2px] scale-110 opacity-75' : ''
                        }`}
                      />
                      <div className="absolute inset-0 bg-black/35 group-hover:bg-black/20 flex items-center justify-center transition-colors">
                        {isBlurred ? (
                          blurMode === 'coin' ? (
                            <Coins className="w-4 h-4 text-amber-300 drop-shadow" />
                          ) : (
                            <EyeOff className="w-4 h-4 text-[#ff80d5] drop-shadow" />
                          )
                        ) : (
                          <Play className="w-4 h-4 text-white fill-white drop-shadow" />
                        )}
                      </div>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        onPlayVideo?.(video);
                      }}
                      title="Play video"
                      className="w-16 h-11 rounded-xl bg-[#1b2138] border border-[#252a3d] hover:border-[#00d2ff]/60 shrink-0 flex items-center justify-center gap-1 text-[10px] text-[#8b4dff] font-bold relative overflow-hidden cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 text-white fill-white" />
                      <span>#{video.slotNumber || vIdx + 1}</span>
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono-numbers text-[10px] font-bold text-[#8b4dff] px-1.5 py-0.2 rounded bg-[#8b4dff]/15">
                        Slot #{String(video.slotNumber || vIdx + 1).padStart(2, '0')}
                      </span>
                      <h4 className="font-bold text-xs text-white truncate">{video.title || `Video #${video.slotNumber}`}</h4>
                      {blurMode === 'coin' && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                          🪙 {coinPrice} Coin Lock
                        </span>
                      )}
                      {blurMode === 'blur' && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#ff35bb]/15 text-[#ff80d5] border border-[#ff35bb]/35">
                          Blur Only
                        </span>
                      )}
                      {isVideoBroken ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          File Missing — Re-upload
                        </span>
                      ) : isPermanentVideoSource(video) ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          ✓ Cloud Permanent
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-[#9da4b8] mt-0.5 truncate">
                      {video.category || 'Cinematic'} · Duration: {video.duration || '0:30'} · {video.views || 0} views
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      const nextMode = blurMode === 'coin' ? 'none' : 'coin';
                      if (nextMode === 'coin') {
                        revokeMediaUnlock(video.id);
                      }
                      const updated: VideoItem = {
                        ...video,
                        blurMode: nextMode,
                        isLocked: nextMode === 'coin',
                        ...(nextMode === 'coin' ? { coinPrice } : {}),
                      };
                      onEditVideo(updated);
                    }}
                    className={`px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95 ${
                      blurMode === 'coin'
                        ? 'bg-amber-500/25 text-amber-300 border-amber-400/60 shadow-sm shadow-amber-500/20'
                        : 'bg-[#151a2d] text-[#d5cce7] hover:text-amber-300 hover:border-amber-500/45 border-[#252a3d]'
                    }`}
                    title={blurMode === 'coin' ? 'Disable Coin Lock' : `Enable Coin Lock Blur (${coinPrice} Coins)`}
                  >
                    <Coins className={`w-3.5 h-3.5 ${blurMode === 'coin' ? 'text-amber-300' : 'text-amber-400/80'}`} />
                    <span>{blurMode === 'coin' ? `Coin Lock (${coinPrice})` : 'Coin Lock'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      const nextMode = blurMode === 'blur' ? 'none' : 'blur';
                      if (nextMode === 'blur') {
                        revokeMediaUnlock(video.id);
                      }
                      const updated: VideoItem = {
                        ...video,
                        blurMode: nextMode,
                        isLocked: false,
                      };
                      onEditVideo(updated);
                    }}
                    className={`px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95 ${
                      blurMode === 'blur'
                        ? 'bg-[#ff35bb]/25 text-[#ff9ce0] border-[#ff35bb]/60 shadow-sm shadow-[#ff35bb]/20'
                        : 'bg-[#151a2d] text-[#d5cce7] hover:text-[#ff9ce0] hover:border-[#ff35bb]/45 border-[#252a3d]'
                    }`}
                    title={blurMode === 'blur' ? 'Disable Blur Only' : 'Enable Blur Only (no Coin Lock)'}
                  >
                    <EyeOff className={`w-3.5 h-3.5 ${blurMode === 'blur' ? 'text-[#ff80d5]' : 'text-[#9da4b8]'}`} />
                    <span>Blur Only</span>
                  </button>

                  {onPlayVideo && (
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        onPlayVideo(video);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[#ff35bb]/25 to-[#00d2ff]/25 hover:from-[#ff35bb]/40 hover:to-[#00d2ff]/40 text-white border border-[#00d2ff]/40 text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95"
                      title="Play video from Admin Panel"
                    >
                      <Play className="w-3.5 h-3.5 text-[#00d2ff] fill-[#00d2ff]" />
                      <span>Play</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setEditingVideo({ ...video });
                    }}
                    className="px-2 py-1.5 rounded-xl bg-[#151a2d] hover:bg-[#202742] text-[#00d2ff] border border-[#252a3d] text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      onDeleteVideo(video.id);
                    }}
                    className="px-2 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/25 text-red-400 border border-red-500/30 text-[11px] font-semibold flex items-center gap-1 transition-all active:scale-95"
                    title="Delete video slot"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
              );
            })}

            <AutoScrollSentinel
              hasMore={videos.length > visibleAdminVideos}
              onLoadMore={() => setVisibleAdminVideos((c) => Math.min(videos.length, c + 30))}
              label="Loading more videos..."
              remainingCount={Math.max(0, videos.length - visibleAdminVideos)}
            />
          </div>
        </div>
      )}

      {/* SECTION 4: COMMENTS MODERATION */}
      {activeSection === 'comments' && (
        <div className="space-y-3 animate-in fade-in">
          <div>
            <h2 className="font-display font-bold text-base text-white">Moderate Community Comments</h2>
            <p className="text-xs text-[#9da4b8]">Delete spam comments or reply officially with an Admin badge.</p>
          </div>

          <div className="space-y-3">
            {comments.map((comment) => (
              <div key={comment.id} className="p-4 rounded-2xl bg-[#111522] border border-[#252a3d]">
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-white">{comment.authorName}</span>
                    <span className="text-[10px] text-[#9da4b8]">{comment.timestamp}</span>
                    {comment.category && (
                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-[#1e243b] text-[#ff35bb]">
                        {comment.category}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      onDeleteComment(comment.id);
                    }}
                    className="text-red-400 hover:text-red-300 text-xs flex items-center gap-1 transition-colors active:scale-95"
                    title="Delete comment"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>

                <p className="text-xs text-[#e1dbed] leading-relaxed mb-3">{comment.content}</p>

                {/* Existing Replies */}
                {comment.replies && comment.replies.length > 0 && (
                  <div className="ml-4 space-y-2 mb-3 border-l-2 border-[#252a3d] pl-3">
                    {comment.replies.map((rep) => (
                      <div key={rep.id} className="text-xs bg-[#151a2d] p-2 rounded-xl">
                        <span className="font-bold text-white text-[11px]">{rep.authorName}: </span>
                        <span className="text-[#d5cce7]">{rep.content}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Reply Form */}
                {replyingCommentId === comment.id ? (
                  <div className="mt-2 pt-2 border-t border-[#252a3d] flex gap-2">
                    <input
                      type="text"
                      value={adminCommentReplyText}
                      onChange={(e) => setAdminCommentReplyText(e.target.value)}
                      placeholder="Type official admin reply..."
                      autoFocus
                      className="flex-1 bg-[#0b0e18] border border-[#ff35bb] rounded-xl px-3 py-1.5 text-xs text-white placeholder-[#9da4b8]/50 focus:outline-none"
                    />
                    <button
                      onClick={() => {
                        if (adminCommentReplyText.trim()) {
                          soundFX.playSuccess();
                          onAdminReplyComment(comment.id, adminCommentReplyText.trim());
                          setAdminCommentReplyText('');
                          setReplyingCommentId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold"
                    >
                      Post Reply
                    </button>
                    <button
                      onClick={() => setReplyingCommentId(null)}
                      className="px-2 text-xs text-[#9da4b8] hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      soundFX.playPop();
                      setReplyingCommentId(comment.id);
                    }}
                    className="text-xs font-semibold text-[#00d2ff] hover:underline flex items-center gap-1"
                  >
                    <CornerDownRight className="w-3.5 h-3.5" />
                    <span>Reply as SUZIKA Admin</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 5: INBOX (USER MESSAGES) */}
      {activeSection === 'inbox' && (
        <div className="space-y-3 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-4 rounded-2xl bg-[#111522] border border-[#252a3d]">
            <div>
              <h2 className="font-display font-bold text-base text-white">Admin Inbox (User Inquiries)</h2>
              <p className="text-xs text-[#9da4b8]">Direct communication channel for photo requests, sponsorships, and user feedback.</p>
            </div>
            {onOpenSmartChat && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  onOpenSmartChat();
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] text-white text-xs font-bold flex items-center gap-2 shrink-0 shadow-lg hover:brightness-110 active:scale-95 transition-all"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Open Real-Time Smart Chat</span>
                {smartChatUnreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-black/50 text-white text-[10px] font-mono-numbers">
                    {smartChatUnreadCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {/* SUZIKA Official Chat Profile Pic & Gemini AI Auto-Reply Settings */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#111522] border border-[#00d2ff]/35 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-[#00d2ff]/70 bg-[#0b0e18] shrink-0">
                  <img
                    src={
                      (tempBanner.suzikaOfficialAvatarUrl || '').trim() ||
                      (tempBanner.linkPreviewImageUrl || '').trim() ||
                      (photos[0]?.imageUrl || '').trim() ||
                      '/pwa-192x192.png'
                    }
                    alt="SUZIKA Official Avatar"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = '/pwa-192x192.png';
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display font-bold text-sm text-white truncate">
                      {(tempBanner.suzikaOfficialName || '').trim() || 'SUZIKA Official'} — Chat DP &amp; AI Auto-Reply
                    </h3>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                        tempBanner.suzikaAiAutoReplyEnabled !== false
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          : 'bg-white/5 text-[#9da4b8] border-white/15'
                      }`}
                    >
                      {tempBanner.suzikaAiAutoReplyEnabled !== false ? 'AI Auto-Reply On' : 'AI Off'}
                    </span>
                  </div>
                  <p className="text-xs text-[#9da4b8] mt-0.5">
                    Displays your profile image instead of an initial letter in user chats and sends automatic AI replies.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  const nextEnabled = tempBanner.suzikaAiAutoReplyEnabled === false;
                  const updated = { ...tempBanner, suzikaAiAutoReplyEnabled: nextEnabled };
                  setTempBanner(updated);
                  onUpdateBannerConfig(updated);
                }}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border shrink-0 transition-colors ${
                  tempBanner.suzikaAiAutoReplyEnabled !== false
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                    : 'bg-[#1a2035] text-[#9da4b8] border-[#2b3454] hover:text-white'
                }`}
              >
                <Bot className="w-4 h-4" />
                <span>{tempBanner.suzikaAiAutoReplyEnabled !== false ? 'AI Active' : 'Enable AI'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-[#9da4b8]">
                  Chat Profile Display Name (Official Name)
                </label>
                <input
                  type="text"
                  value={tempBanner.suzikaOfficialName ?? 'SUZIKA Official'}
                  onChange={(e) =>
                    setTempBanner({ ...tempBanner, suzikaOfficialName: e.target.value })
                  }
                  placeholder="SUZIKA Official"
                  className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-[#9da4b8]">
                  Upload Profile Photo or Enter URL
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={officialChatAvatarInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setIsProcessingChatAvatar(true);
                      try {
                        const dataUrl = await compressImageFile(file, 360, 0.8);
                        const updated = { ...tempBanner, suzikaOfficialAvatarUrl: dataUrl };
                        setTempBanner(updated);
                        onUpdateBannerConfig(updated);
                        soundFX.playSuccess();
                        setChatAiSavedNotice(true);
                        setTimeout(() => setChatAiSavedNotice(false), 3000);
                      } catch {
                        // ignore invalid file
                      } finally {
                        setIsProcessingChatAvatar(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={isProcessingChatAvatar}
                    onClick={() => officialChatAvatarInputRef.current?.click()}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#1a223d] hover:bg-[#232d52] border border-[#2e3a66] text-xs font-bold text-[#00d2ff] flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{isProcessingChatAvatar ? 'Processing...' : 'Upload Photo'}</span>
                  </button>
                  <input
                    type="url"
                    value={tempBanner.suzikaOfficialAvatarUrl || ''}
                    onChange={(e) =>
                      setTempBanner({ ...tempBanner, suzikaOfficialAvatarUrl: e.target.value })
                    }
                    placeholder="https://... or select below"
                    className="flex-1 min-w-0 bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {photos.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#9da4b8]">
                  Or pick from your uploaded gallery photos:
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      const updated = { ...tempBanner, suzikaOfficialAvatarUrl: '/pwa-192x192.png' };
                      setTempBanner(updated);
                      onUpdateBannerConfig(updated);
                    }}
                    className={`w-11 h-11 rounded-full overflow-hidden border-2 shrink-0 transition-transform hover:scale-105 ${
                      tempBanner.suzikaOfficialAvatarUrl === '/pwa-192x192.png'
                        ? 'border-[#00d2ff]'
                        : 'border-[#252a3d]'
                    }`}
                    title="SUZIKA Logo"
                  >
                    <img src="/pwa-192x192.png" alt="SUZIKA Logo" className="w-full h-full object-cover" />
                  </button>
                  {photos.slice(0, 10).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        const updated = { ...tempBanner, suzikaOfficialAvatarUrl: p.imageUrl };
                        setTempBanner(updated);
                        onUpdateBannerConfig(updated);
                      }}
                      className={`w-11 h-11 rounded-full overflow-hidden border-2 shrink-0 transition-transform hover:scale-105 ${
                        tempBanner.suzikaOfficialAvatarUrl === p.imageUrl
                          ? 'border-[#ff35bb]'
                          : 'border-[#252a3d]'
                      }`}
                      title={p.title}
                    >
                      <img
                        src={p.imageUrl}
                        alt={p.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#9da4b8]">
                AI Auto-Reply Instructions / Persona (Optional)
              </label>
              <textarea
                rows={2}
                value={tempBanner.suzikaAiPersonaPrompt || ''}
                onChange={(e) =>
                  setTempBanner({ ...tempBanner, suzikaAiPersonaPrompt: e.target.value })
                }
                placeholder="e.g., Reply warmly in Bengali or English and recommend checking out the latest photos and videos..."
                className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl p-2.5 text-xs text-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#9da4b8]">
                Live AI Backend Server URL (For Firebase Hosting `.web.app`, Optional)
              </label>
              <input
                type="url"
                value={tempBanner.backendApiOrigin || ''}
                onChange={(e) =>
                  setTempBanner({ ...tempBanner, backendApiOrigin: e.target.value })
                }
                placeholder="e.g., https://your-cloud-run-service.a.run.app"
                className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
              />
              <p className="text-[10px] text-[#9da4b8]">
                Paste your Cloud Run URL here after deploying so AI replies also work seamlessly from Firebase Hosting (`suzikacallpic-live.web.app`).
              </p>
            </div>

            <div className="flex items-center justify-between gap-3">
              {chatAiSavedNotice ? (
                <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                  <Check className="w-4 h-4" /> Chat Profile &amp; AI settings saved!
                </span>
              ) : (
                <span className="text-[11px] text-[#9da4b8]">
                  Saving changes updates all user chats in real time.
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  soundFX.playSuccess();
                  onUpdateBannerConfig(tempBanner);
                  setChatAiSavedNotice(true);
                  setTimeout(() => setChatAiSavedNotice(false), 3000);
                }}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#00d2ff] to-[#8b4dff] hover:brightness-110 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Settings</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {adminMessages.map((msg) => (
              <div key={msg.id} className="p-4 rounded-2xl bg-[#111522] border border-[#252a3d]">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-white">{msg.senderName}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#1e243b] text-[#00d2ff] font-semibold">
                      {msg.category}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#9da4b8]">{msg.timestamp}</span>
                </div>

                <div className="p-3 rounded-xl bg-[#0b0e18] border border-[#252a3d] text-xs text-white mb-3">
                  {msg.message}
                </div>

                {msg.reply ? (
                  <div className="p-3 rounded-xl bg-[#151c33] border border-[#00d2ff]/30 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-[#00d2ff] mb-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{msg.reply.adminName}</span>
                      <span className="text-[10px] text-[#9da4b8] font-normal ml-auto">{msg.reply.timestamp}</span>
                    </div>
                    <p className="text-[#d5cce7]">{msg.reply.text}</p>
                  </div>
                ) : (
                  <div>
                    {replyingMessageId === msg.id ? (
                      <div className="space-y-2">
                        <textarea
                          value={adminMessageReplyText}
                          onChange={(e) => setAdminMessageReplyText(e.target.value)}
                          placeholder="Type official reply that the user will receive in their notifications..."
                          rows={2}
                          autoFocus
                          className="w-full bg-[#0b0e18] border border-[#00d2ff] rounded-xl p-2.5 text-xs text-white focus:outline-none"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => {
                              if (adminMessageReplyText.trim()) {
                                soundFX.playSuccess();
                                onAdminReplyUserMessage(msg.id, adminMessageReplyText.trim());
                                setAdminMessageReplyText('');
                                setReplyingMessageId(null);
                              }
                            }}
                            className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#00d2ff] to-[#8b4dff] text-white text-xs font-bold"
                          >
                            Send Admin Reply
                          </button>
                          <button
                            onClick={() => setReplyingMessageId(null)}
                            className="px-3 text-xs text-[#9da4b8]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          soundFX.playPop();
                          setReplyingMessageId(msg.id);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#151a2d] hover:bg-[#202742] text-[#00d2ff] text-xs font-bold border border-[#252a3d] flex items-center gap-1.5"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Send Official Reply</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: REAL ADVERTISING & GOOGLE ADMOB CONTROLS */}
      {activeSection === 'ads' && (
        <form onSubmit={handleSaveBanner} className="space-y-5 animate-in fade-in p-5 sm:p-6 rounded-3xl bg-[#111522] border border-amber-400/40 shadow-2xl">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#252a3d]">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 via-orange-500 to-[#ff35bb] flex items-center justify-center text-black font-black shadow-lg">
                <Sparkles className="w-6 h-6 text-black" />
              </div>
              <div>
                <h2 className="font-display font-black text-lg text-white">
                  Google AdMob (Android) & AdSense (Web) Settings
                </h2>
                <p className="text-xs text-[#9da4b8]">
                  Configure real advertising IDs for native Android APK and Web. No fake ads or simulated metrics.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className={`px-3 py-1 rounded-full text-xs font-bold border ${tempBanner.isTestMode !== false ? 'bg-amber-500/20 text-amber-300 border-amber-400/40' : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'}`}>
                {tempBanner.isTestMode !== false ? '● Test Ads Mode (Official Test IDs)' : '● Production Mode (Real AdMob)'}
              </span>
            </div>
          </div>

          {/* Quick Live Toggle Bar for the 2 New Web Placements (Gallery Image Ad & Video Play Ad) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[#0b0f1d] border border-[#ff35bb]/35">
            <div className="p-3 rounded-xl bg-[#111524] border border-[#252a3d] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-bold text-white block truncate">
                  🖼️ Gallery Full-Screen Image Ad
                </span>
                <span className="text-[11px] text-[#9da4b8] block">
                  {tempBanner.galleryInterstitialTagUrl?.trim() ? 'Tag Configured' : 'Empty Tag (Paste below ↓)'} · Every {tempBanner.galleryInterstitialFrequency ?? 3} photos
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  const next = {
                    ...tempBanner,
                    enableGalleryInterstitialAd: tempBanner.enableGalleryInterstitialAd === false ? true : false,
                  };
                  setTempBanner(next);
                  onUpdateBannerConfig(next);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                  tempBanner.enableGalleryInterstitialAd !== false
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-red-500/20 text-red-400 border border-red-500/40'
                }`}
              >
                {tempBanner.enableGalleryInterstitialAd !== false ? '✓ Enabled' : '✕ Disabled'}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#111524] border border-[#252a3d] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-bold text-white block truncate">
                  🎬 Video Play Ad (VAST / Interstitial)
                </span>
                <span className="text-[11px] text-[#9da4b8] block">
                  {tempBanner.videoPlayAdTagUrl?.trim() ? 'Tag Configured' : 'Empty Tag (Paste below ↓)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  const next = {
                    ...tempBanner,
                    enableVideoPlayAd: tempBanner.enableVideoPlayAd === false ? true : false,
                  };
                  setTempBanner(next);
                  onUpdateBannerConfig(next);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                  tempBanner.enableVideoPlayAd !== false
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-red-500/20 text-red-400 border border-red-500/40'
                }`}
              >
                {tempBanner.enableVideoPlayAd !== false ? '✓ Enabled' : '✕ Disabled'}
              </button>
            </div>
          </div>

          {/* Mode Switcher Buttons: Test Mode vs Real AdMob Mode */}
          <div className="p-4 rounded-2xl bg-[#0b0f1d] border border-amber-400/40 text-xs text-amber-100 space-y-3 shadow-lg">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-amber-300 font-bold">
                <span className={`w-2.5 h-2.5 rounded-full ${tempBanner.isTestMode !== false ? 'bg-amber-400 animate-ping' : 'bg-emerald-400'}`} />
                <span className="text-sm">Ad Mode Selection:</span>
              </div>
              
              <div className="flex items-center gap-2 p-1 bg-[#141829] rounded-2xl border border-[#252a3d]">
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    setTempBanner({
                      ...tempBanner,
                      isTestMode: true,
                      admobAppId: TEST_ADMOB_CONFIG.appId,
                      admobBannerUnitId: TEST_ADMOB_CONFIG.bannerUnitId,
                      admobInterstitialUnitId: TEST_ADMOB_CONFIG.interstitialUnitId,
                      admobRewardedUnitId: TEST_ADMOB_CONFIG.rewardedUnitId,
                    });
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    tempBanner.isTestMode !== false
                      ? 'bg-amber-400 text-black font-black shadow-md'
                      : 'text-[#9da4b8] hover:text-white'
                  }`}
                >
                  🧪 Test Mode (Official Test Ads)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playSuccess();
                    setTempBanner({
                      ...tempBanner,
                      isTestMode: false,
                      admobAppId: REAL_ADMOB_CONFIG.appId,
                      admobBannerUnitId: REAL_ADMOB_CONFIG.bannerUnitId,
                      admobInterstitialUnitId: REAL_ADMOB_CONFIG.interstitialUnitId,
                      admobRewardedUnitId: REAL_ADMOB_CONFIG.rewardedUnitId,
                      admobAppOpenUnitId: REAL_ADMOB_CONFIG.bannerUnitId,
                      admobNativeUnitId: REAL_ADMOB_CONFIG.bannerUnitId,
                      enableAndroidBanner: true,
                      enableAndroidInterstitial: true,
                      enableAndroidRewarded: true,
                      enableWebAdSense: true,
                      enableAds: true,
                      adsenseClientId: tempBanner.adsenseClientId || 'ca-pub-8091473961803972',
                      adsenseBannerSlot: tempBanner.adsenseBannerSlot || '3707200236',
                      adsenseInfeedSlot: tempBanner.adsenseInfeedSlot || '5711593220',
                    });
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    tempBanner.isTestMode === false
                      ? 'bg-emerald-500 text-white font-black shadow-md shadow-emerald-500/20'
                      : 'text-[#9da4b8] hover:text-white'
                  }`}
                >
                  💰 Production Mode (Real AdMob)
                </button>
              </div>
            </div>

            {tempBanner.isTestMode === false ? (
              <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-1">
                <p className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span>Real AdMob Production Mode Active</span>
                </p>
                <p className="text-[11px] text-emerald-200/90 leading-relaxed">
                  Your real Google AdMob App ID and Ad Unit IDs are configured below. Click &quot;Save Real Advertising Settings&quot; to apply changes.
                </p>
              </div>
            ) : (
              <p className="text-[12px] text-amber-200/90 leading-relaxed">
                Use Google Official Test Ad IDs during development and testing. Switch to &quot;Production Mode&quot; above once your AdMob account is verified.
              </p>
            )}

            {/* Quick 4-Step Setup Guide */}
            <div className="p-3 bg-[#111524] rounded-xl border border-[#252a3d] space-y-1.5 text-[11px] text-[#9da4b8]">
              <strong className="text-white block font-display">📌 Your Production AdMob IDs:</strong>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="p-2 rounded-lg bg-[#0b0e18] border border-[#252a3d]">
                  <b className="text-amber-300">1. App ID:</b> <code className="text-emerald-400 text-[10px] break-all">{REAL_ADMOB_CONFIG.appId}</code>
                </div>
                <div className="p-2 rounded-lg bg-[#0b0e18] border border-[#252a3d]">
                  <b className="text-amber-300">2. Banner Ad:</b> <code className="text-emerald-400 text-[10px] break-all">{REAL_ADMOB_CONFIG.bannerUnitId}</code>
                </div>
                <div className="p-2 rounded-lg bg-[#0b0e18] border border-[#252a3d]">
                  <b className="text-amber-300">3. Interstitial Ad:</b> <code className="text-emerald-400 text-[10px] break-all">{REAL_ADMOB_CONFIG.interstitialUnitId}</code>
                </div>
                <div className="p-2 rounded-lg bg-[#0b0e18] border border-[#252a3d]">
                  <b className="text-amber-300">4. Rewarded Ad:</b> <code className="text-emerald-400 text-[10px] break-all">{REAL_ADMOB_CONFIG.rewardedUnitId}</code>
                </div>
              </div>
            </div>
          </div>

          {/* Configuration Status Card */}
          <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-3">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Real AdMob Configuration Status</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[#111524] border border-[#252a3d]">
                <span className="text-[#9da4b8] block text-[11px]">AdMob App ID:</span>
                <span className={`font-mono font-bold text-xs ${tempBanner.admobAppId && !tempBanner.admobAppId.includes('3940256099942544') ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {tempBanner.admobAppId && !tempBanner.admobAppId.includes('3940256099942544') ? '✓ Real ID Active' : 'Test ID Active'}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#111524] border border-[#252a3d]">
                <span className="text-[#9da4b8] block text-[11px]">Adaptive Banner Unit:</span>
                <span className={`font-mono font-bold text-xs ${tempBanner.admobBannerUnitId && !tempBanner.admobBannerUnitId.includes('3940256099942544') ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {tempBanner.admobBannerUnitId && !tempBanner.admobBannerUnitId.includes('3940256099942544') ? '✓ Real ID Active' : 'Test ID Active'}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#111524] border border-[#252a3d]">
                <span className="text-[#9da4b8] block text-[11px]">Interstitial Unit:</span>
                <span className={`font-mono font-bold text-xs ${tempBanner.admobInterstitialUnitId && !tempBanner.admobInterstitialUnitId.includes('3940256099942544') ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {tempBanner.admobInterstitialUnitId && !tempBanner.admobInterstitialUnitId.includes('3940256099942544') ? '✓ Real ID Active' : 'Test ID Active'}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#111524] border border-[#252a3d]">
                <span className="text-[#9da4b8] block text-[11px]">Rewarded Ad Unit:</span>
                <span className={`font-mono font-bold text-xs ${tempBanner.admobRewardedUnitId && !tempBanner.admobRewardedUnitId.includes('3940256099942544') ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {tempBanner.admobRewardedUnitId && !tempBanner.admobRewardedUnitId.includes('3940256099942544') ? '✓ Real ID Active' : 'Test ID Active'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-[#78829d]">
              * Note: Real advertising revenue is only generated when your actual AdMob account is connected, verified with payment details, and approved by Google.
            </p>
          </div>

          {/* Quick Jump to Home Hero Dynamic Ad & App Promotion Manager */}
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-[#27103d]/80 via-[#14182b] to-[#20153f]/80 border border-[#ff35bb]/40 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-white block">
                Home Page Hero Banner Ad &amp; App Promotion
              </span>
              <span className="text-[11px] text-[#d5cce7] block">
                Configure Ads, Play Store Apps, or Website Promotion carousels in the Home Hero Banner.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                setActiveSection('banners');
              }}
              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold shadow hover:opacity-95 transition-opacity shrink-0"
            >
              Manage Hero Banner →
            </button>
          </div>

          {/* Quick Fill Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-[#151a2d] border border-[#2b3553]">
            <div>
              <span className="text-xs font-bold text-white block">One-Click Production ID Setup</span>
              <span className="text-[11px] text-[#9da4b8]">Automatically populate your real AdMob and AdSense IDs into the fields below.</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  soundFX.playSuccess();
                  setTempBanner({
                    ...tempBanner,
                    admobAppId: REAL_ADMOB_CONFIG.appId,
                    admobBannerUnitId: REAL_ADMOB_CONFIG.bannerUnitId,
                    admobInterstitialUnitId: REAL_ADMOB_CONFIG.interstitialUnitId,
                    admobRewardedUnitId: REAL_ADMOB_CONFIG.rewardedUnitId,
                    admobAppOpenUnitId: REAL_ADMOB_CONFIG.bannerUnitId,
                    admobNativeUnitId: REAL_ADMOB_CONFIG.bannerUnitId,
                    enableAndroidBanner: true,
                    enableAndroidInterstitial: true,
                    enableAndroidRewarded: true,
                    enableWebAdSense: true,
                    enableAds: true,
                    adsenseClientId: 'ca-pub-8091473961803972',
                    adsenseBannerSlot: '3707200236',
                    adsenseInfeedSlot: '5711593220',
                    googleAdClient: 'ca-pub-8091473961803972',
                    googleAdSlotBanner: '3707200236',
                    googleAdSlotInterstitial: '5711593220',
                    googleAdSlotRewarded: '6716506951',
                    isTestMode: false,
                  });
                }}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-black shadow-lg shadow-emerald-500/20 hover:brightness-110 active:scale-95 transition-all flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Fill Real IDs</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTempBanner({
                    ...tempBanner,
                    admobAppId: TEST_ADMOB_CONFIG.appId,
                    admobBannerUnitId: TEST_ADMOB_CONFIG.bannerUnitId,
                    admobInterstitialUnitId: TEST_ADMOB_CONFIG.interstitialUnitId,
                    admobRewardedUnitId: TEST_ADMOB_CONFIG.rewardedUnitId,
                    admobAppOpenUnitId: TEST_ADMOB_CONFIG.appOpenUnitId,
                    admobNativeUnitId: TEST_ADMOB_CONFIG.nativeUnitId,
                    isTestMode: true,
                  });
                }}
                className="px-3 py-1.5 rounded-xl bg-amber-400 text-black text-xs font-black shadow hover:brightness-110 active:scale-95 transition-all"
              >
                Test IDs
              </button>
            </div>
          </div>

          {/* Android AdMob Fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* AdMob App ID */}
            <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-white block">
                  Google AdMob App ID (Android APK)
                </label>
                {tempBanner.admobAppId === REAL_ADMOB_CONFIG.appId && (
                  <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/30">
                    ✓ Real ID
                  </span>
                )}
              </div>
              <input
                type="text"
                value={tempBanner.admobAppId || ''}
                onChange={(e) => setTempBanner({ ...tempBanner, admobAppId: e.target.value })}
                placeholder="ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX"
                className="w-full bg-[#111522] border border-[#252a3d] focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
              <div className="flex items-center justify-between text-[11px] text-[#9da4b8]">
                <span>Production: <code className="text-emerald-400">{REAL_ADMOB_CONFIG.appId}</code></span>
                {tempBanner.admobAppId !== REAL_ADMOB_CONFIG.appId && (
                  <button
                    type="button"
                    onClick={() => setTempBanner({ ...tempBanner, admobAppId: REAL_ADMOB_CONFIG.appId, isTestMode: false })}
                    className="text-[10px] text-[#00d2ff] hover:underline"
                  >
                    Use Real ID
                  </button>
                )}
              </div>
            </div>

            {/* Banner Ad Unit ID */}
            <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-white block">
                  Adaptive Banner Ad Unit ID (Home Screen Bottom)
                </label>
                {tempBanner.admobBannerUnitId === REAL_ADMOB_CONFIG.bannerUnitId && (
                  <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/30">
                    ✓ Real ID
                  </span>
                )}
              </div>
              <input
                type="text"
                value={tempBanner.admobBannerUnitId || ''}
                onChange={(e) => setTempBanner({ ...tempBanner, admobBannerUnitId: e.target.value })}
                placeholder="ca-app-pub-XXXXXXXXXXXXXXXX/XXXXXXXXXX"
                className="w-full bg-[#111522] border border-[#252a3d] focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
              <div className="flex items-center justify-between text-[11px] text-[#9da4b8]">
                <span>Production: <code className="text-emerald-400">{REAL_ADMOB_CONFIG.bannerUnitId}</code></span>
                {tempBanner.admobBannerUnitId !== REAL_ADMOB_CONFIG.bannerUnitId && (
                  <button
                    type="button"
                    onClick={() => setTempBanner({ ...tempBanner, admobBannerUnitId: REAL_ADMOB_CONFIG.bannerUnitId, isTestMode: false })}
                    className="text-[10px] text-[#00d2ff] hover:underline"
                  >
                    Use Real ID
                  </button>
                )}
              </div>
            </div>

            {/* Interstitial Ad Unit ID */}
            <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-white block">
                  Interstitial Video Ad Unit ID (Natural Breaks)
                </label>
                {tempBanner.admobInterstitialUnitId === REAL_ADMOB_CONFIG.interstitialUnitId && (
                  <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/30">
                    ✓ Real ID
                  </span>
                )}
              </div>
              <input
                type="text"
                value={tempBanner.admobInterstitialUnitId || ''}
                onChange={(e) => setTempBanner({ ...tempBanner, admobInterstitialUnitId: e.target.value })}
                placeholder="ca-app-pub-XXXXXXXXXXXXXXXX/XXXXXXXXXX"
                className="w-full bg-[#111522] border border-[#252a3d] focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
              <div className="flex items-center justify-between text-[11px] text-[#9da4b8]">
                <span>Production: <code className="text-emerald-400">{REAL_ADMOB_CONFIG.interstitialUnitId}</code></span>
                {tempBanner.admobInterstitialUnitId !== REAL_ADMOB_CONFIG.interstitialUnitId && (
                  <button
                    type="button"
                    onClick={() => setTempBanner({ ...tempBanner, admobInterstitialUnitId: REAL_ADMOB_CONFIG.interstitialUnitId, isTestMode: false })}
                    className="text-[10px] text-[#00d2ff] hover:underline"
                  >
                    Use Real ID
                  </button>
                )}
              </div>
            </div>

            {/* Rewarded / Native Unit ID */}
            <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-white block">
                  Rewarded Ad Unit ID (Content Unlock)
                </label>
                {tempBanner.admobRewardedUnitId === REAL_ADMOB_CONFIG.rewardedUnitId && (
                  <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/30">
                    ✓ Real ID
                  </span>
                )}
              </div>
              <input
                type="text"
                value={tempBanner.admobRewardedUnitId || ''}
                onChange={(e) => setTempBanner({ ...tempBanner, admobRewardedUnitId: e.target.value })}
                placeholder="ca-app-pub-XXXXXXXXXXXXXXXX/XXXXXXXXXX"
                className="w-full bg-[#111522] border border-[#252a3d] focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
              <div className="flex items-center justify-between text-[11px] text-[#9da4b8]">
                <span>Production: <code className="text-emerald-400">{REAL_ADMOB_CONFIG.rewardedUnitId}</code></span>
                {tempBanner.admobRewardedUnitId !== REAL_ADMOB_CONFIG.rewardedUnitId && (
                  <button
                    type="button"
                    onClick={() => setTempBanner({ ...tempBanner, admobRewardedUnitId: REAL_ADMOB_CONFIG.rewardedUnitId, isTestMode: false })}
                    className="text-[10px] text-[#00d2ff] hover:underline"
                  >
                    Use Real ID
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Supported Ad Placements Toggles */}
          <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-3">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">
              Supported Ad Placements (Android APK)
            </h3>

            {/* Placement 1: Adaptive Banner at Home bottom */}
            <div className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-white block">
                  Adaptive Banner Ad (Bottom of Home Screen)
                </span>
                <span className="text-[11px] text-[#9da4b8] block mt-0.5">
                  Displays anchored at the bottom of the native Android app without covering any controls or content.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTempBanner({
                    ...tempBanner,
                    enableAndroidBanner: tempBanner.enableAndroidBanner === false ? true : false,
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 ${
                  tempBanner.enableAndroidBanner !== false
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-red-500/20 text-red-400 border border-red-500/40'
                }`}
              >
                {tempBanner.enableAndroidBanner !== false ? '✓ Enabled' : '✕ Disabled'}
              </button>
            </div>

            {/* Placement 2: Natural Break Interstitial */}
            <div className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-white block">
                  Interstitial Ad at Natural Breaks
                </span>
                <span className="text-[11px] text-[#9da4b8] block mt-0.5">
                  Shows at transition moments between tabs or after finishing a browsing session, never interrupting active video playback.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTempBanner({
                    ...tempBanner,
                    enableAndroidInterstitial: tempBanner.enableAndroidInterstitial === false ? true : false,
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 ${
                  tempBanner.enableAndroidInterstitial !== false
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-red-500/20 text-red-400 border border-red-500/40'
                }`}
              >
                {tempBanner.enableAndroidInterstitial !== false ? '✓ Enabled' : '✕ Disabled'}
              </button>
            </div>

            {/* Placement 3: Rewarded Ads for Content Unlock (Rules 2, 3, 4, 5, 6) */}
            <div className="p-3.5 rounded-xl bg-[#111522] border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-white">
                    Rewarded Ads (Watch Ad to Unlock Blurred Content)
                  </span>
                  <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                    User Requested
                  </span>
                </div>
                <span className="text-[11px] text-[#9da4b8] block mt-0.5">
                  Unblurs and unlocks online videos and selected premium photos only when the user finishes the rewarded video ad.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTempBanner({
                    ...tempBanner,
                    enableAndroidRewarded: tempBanner.enableAndroidRewarded === false ? true : false,
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 ${
                  tempBanner.enableAndroidRewarded !== false
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-red-500/20 text-red-400 border border-red-500/40'
                }`}
              >
                {tempBanner.enableAndroidRewarded !== false ? '✓ Enabled' : '✕ Disabled'}
              </button>
            </div>

            {/* Placement 4: Native In-Feed Ads */}
            <div className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-white block">
                  Native Advanced Ads (Between Content Cards)
                </span>
                <span className="text-[11px] text-[#9da4b8] block mt-0.5">
                  Blends natively with the 2-column feed without interfering with photo browsing.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTempBanner({
                    ...tempBanner,
                    enableAndroidNative: tempBanner.enableAndroidNative === false ? true : false,
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 ${
                  tempBanner.enableAndroidNative !== false
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-red-500/20 text-red-400 border border-red-500/40'
                }`}
              >
                {tempBanner.enableAndroidNative !== false ? '✓ Enabled' : '✕ Disabled'}
              </button>
            </div>

            {/* Placement 5: Optional App Open Ads */}
            <div className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-white block">
                  App Open Ads (When Home Screen is Ready)
                </span>
                <span className="text-[11px] text-[#9da4b8] block mt-0.5">
                  Optional full-screen ad shown when returning to the app from the background.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTempBanner({
                    ...tempBanner,
                    enableAndroidAppOpen: tempBanner.enableAndroidAppOpen ? false : true,
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 ${
                  tempBanner.enableAndroidAppOpen
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-[#181d30] text-[#9da4b8] border border-[#252a3d]'
                }`}
              >
                {tempBanner.enableAndroidAppOpen ? '✓ Enabled' : '✕ Disabled'}
              </button>
            </div>
          </div>

          {/* Content Lock Rules Configuration */}
          <div className="p-4 rounded-2xl bg-[#0b0e18] border border-amber-500/30 space-y-3">
            <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>Content Lock & Unlock Rules (Admin Control)</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex items-center justify-between gap-2 cursor-pointer">
                <div>
                  <span className="font-bold text-white block">Lock Online Videos by Default</span>
                  <span className="text-[11px] text-[#9da4b8] block">Uploaded online reels appear blurred with &ldquo;Watch Ad to Unlock&rdquo;</span>
                </div>
                <input
                  type="checkbox"
                  checked={tempBanner.lockOnlineVideosByDefault !== false}
                  onChange={(e) => setTempBanner({ ...tempBanner, lockOnlineVideosByDefault: e.target.checked })}
                  className="w-4 h-4 rounded text-amber-400 focus:ring-amber-400"
                />
              </label>

              <label className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex items-center justify-between gap-2 cursor-pointer">
                <div>
                  <span className="font-bold text-white block">Lock Premium Categories (Sexy, Call, Hot)</span>
                  <span className="text-[11px] text-[#9da4b8] block">Photos in selected categories require rewarded ad to unlock</span>
                </div>
                <input
                  type="checkbox"
                  checked={tempBanner.requireAdForPremiumPhotos !== false}
                  onChange={(e) => setTempBanner({ ...tempBanner, requireAdForPremiumPhotos: e.target.checked })}
                  className="w-4 h-4 rounded text-amber-400 focus:ring-amber-400"
                />
              </label>

              <label className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex items-center justify-between gap-2 cursor-pointer">
                <div>
                  <span className="font-bold text-white block">Rewarded Ad on HD Downloads</span>
                  <span className="text-[11px] text-[#9da4b8] block">Require short Rewarded Ad before saving HD photo or video files</span>
                </div>
                <input
                  type="checkbox"
                  checked={tempBanner.requireAdForDownloads !== false}
                  onChange={(e) => setTempBanner({ ...tempBanner, requireAdForDownloads: e.target.checked })}
                  className="w-4 h-4 rounded text-amber-400 focus:ring-amber-400"
                />
              </label>
            </div>

            <div className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-white block">Unlock Duration per Ad</span>
                <span className="text-[11px] text-[#9da4b8] block">How long the content stays unblurred after user finishes watching the ad</span>
              </div>
              <select
                value={tempBanner.unlockDurationHours ?? 12}
                onChange={(e) => setTempBanner({ ...tempBanner, unlockDurationHours: Number(e.target.value) })}
                className="bg-[#181d30] border border-[#252a3d] rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none"
              >
                <option value={1}>1 Hour</option>
                <option value={6}>6 Hours</option>
                <option value={12}>12 Hours (Recommended)</option>
                <option value={24}>24 Hours</option>
                <option value={72}>72 Hours (3 Days)</option>
                <option value={0}>Permanent Unlock</option>
              </select>
            </div>

            <div className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-white block">Interstitial Ad Frequency</span>
                <span className="text-[11px] text-[#9da4b8] block">Interval between interstitial ads shown during natural transitions when opening or closing photos/videos</span>
              </div>
              <select
                value={tempBanner.interstitialFrequency ?? 5}
                onChange={(e) => setTempBanner({ ...tempBanner, interstitialFrequency: Number(e.target.value) })}
                className="bg-[#181d30] border border-[#252a3d] rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none"
              >
                <option value={3}>Every 3 views (High Fill)</option>
                <option value={5}>Every 5 views (Balanced)</option>
                <option value={7}>Every 7 views</option>
                <option value={10}>Every 10 views</option>
              </select>
            </div>
          </div>

          {/* Web Version (Google AdSense + Backup Web Ad Network) Section */}
          <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#252a3d] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  Web Version: Google AdSense &amp; Backup Ad Network
                </h3>
                <span className="text-[11px] text-[#9da4b8] block mt-0.5">
                  Configure Google AdSense along with Adsterra / Monetag / Direct Banner ads for web visitors.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTempBanner({
                    ...tempBanner,
                    enableWebAdSense: tempBanner.enableWebAdSense ? false : true,
                    enableAds: tempBanner.enableWebAdSense ? false : true,
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 ${
                  tempBanner.enableWebAdSense
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-[#181d30] text-[#9da4b8] border border-[#252a3d]'
                }`}
              >
                {tempBanner.enableWebAdSense ? '✓ Web Ads On' : 'Web Ads Off'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="text-xs text-[#9da4b8] block mb-1">AdSense Client ID (Web)</label>
                <input
                  type="text"
                  value={tempBanner.adsenseClientId || ''}
                  onChange={(e) => setTempBanner({ ...tempBanner, adsenseClientId: e.target.value, googleAdClient: e.target.value })}
                  placeholder="ca-pub-XXXXXXXXXXXXXXXX"
                  className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="text-xs text-[#9da4b8] block mb-1">AdSense Banner Slot ID</label>
                <input
                  type="text"
                  value={tempBanner.adsenseBannerSlot || ''}
                  onChange={(e) => setTempBanner({ ...tempBanner, adsenseBannerSlot: e.target.value, googleAdSlotBanner: e.target.value })}
                  placeholder="3707200236"
                  className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="text-xs text-[#9da4b8] block mb-1">AdSense In-Feed Slot ID</label>
                <input
                  type="text"
                  value={tempBanner.adsenseInfeedSlot || ''}
                  onChange={(e) => setTempBanner({ ...tempBanner, adsenseInfeedSlot: e.target.value })}
                  placeholder="5711593220"
                  className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>
            </div>

            {/* Adsterra & 5-Minute Full-Screen Video Ad Network */}
            <div className="pt-3 border-t border-[#252a3d]/70 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold text-[#00d2ff]">
                    🌐 Adsterra (Direct Link / Banner / Video VAST) &amp; 5-Minute Full-Screen Ad
                  </div>
                  <p className="text-[11px] text-[#9da4b8] mt-0.5">
                    Add your Adsterra Direct Link, Banner Key (320x50 / 300x250), Social Bar, or VAST/MP4 video URL to serve live banner ads and 5-minute full-screen ads.
                  </p>
                </div>

                {onPreviewTimedAd && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      onPreviewTimedAd();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#ff35bb]/20 hover:bg-[#ff35bb]/30 border border-[#ff35bb]/40 text-[#ff8ce4] text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
                  >
                    ▶ Test 5-Minute Fullscreen Ad
                  </button>
                )}
              </div>

              {/* 5-Minute Fullscreen Ad Toggle & Interval */}
              <div className="p-3 rounded-xl bg-[#111522] border border-[#252a3d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold text-white block">
                    Timed Full-Screen Video / Interstitial Ad (Every 5 Minutes)
                  </span>
                  <span className="text-[11px] text-[#9da4b8] block">
                    Automatically shows a full-screen video or sponsored ad at the configured interval while browsing (never interrupts active video playback).
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={tempBanner.timedAdIntervalMinutes ?? 5}
                    onChange={(e) => setTempBanner({ ...tempBanner, timedAdIntervalMinutes: Number(e.target.value) })}
                    className="bg-[#181d30] border border-[#252a3d] rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none"
                  >
                    <option value={2}>Every 2 min</option>
                    <option value={3}>Every 3 min</option>
                    <option value={5}>Every 5 min (Recommended)</option>
                    <option value={10}>Every 10 min</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setTempBanner({
                        ...tempBanner,
                        enableTimedFullscreenAd: tempBanner.enableTimedFullscreenAd === false ? true : false,
                      });
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      tempBanner.enableTimedFullscreenAd !== false
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                        : 'bg-red-500/20 text-red-400 border border-red-500/40'
                    }`}
                  >
                    {tempBanner.enableTimedFullscreenAd !== false ? '✓ Active' : '✕ Off'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#111522] border border-[#00d2ff]/30">
                  <div>
                    <label className="text-xs font-bold text-[#00d2ff] block mb-1">
                      Adsterra Top 320x50 Slim Banner (Code / Script URL / Key)
                    </label>
                    <textarea
                      rows={2}
                      value={tempBanner.adsterraBanner320Tag || ''}
                      onChange={(e) => setTempBanner({ ...tempBanner, adsterraBanner320Tag: e.target.value })}
                      placeholder='Paste Adsterra 320x50 <script>...</script> code, Script URL, or Key'
                      className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-[#ff8ce4] block mb-1">
                      Adsterra In-Feed &amp; Bottom 300x250 / Native (Code / URL / Key)
                    </label>
                    <textarea
                      rows={2}
                      value={tempBanner.adsterraBanner300Tag || ''}
                      onChange={(e) => setTempBanner({ ...tempBanner, adsterraBanner300Tag: e.target.value })}
                      placeholder='Paste Adsterra 300x250 or Native <script>...</script> code or Key'
                      className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-[#9da4b8] block mb-1">Adsterra Direct Link / SmartLink URL</label>
                  <input
                    type="url"
                    value={tempBanner.webSmartLinkUrl || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, webSmartLinkUrl: e.target.value })}
                    placeholder="https://www.effectivegatecpm.com/..."
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#9da4b8] block mb-1">Adsterra Video VAST / Direct MP4 Ad URL</label>
                  <input
                    type="url"
                    value={tempBanner.webVideoAdUrl || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, webVideoAdUrl: e.target.value })}
                    placeholder="https://.../vast.xml or https://.../video-ad.mp4"
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#9da4b8] block mb-1">Adsterra Legacy Banner Zone Key (Optional 32-char Key)</label>
                  <input
                    type="text"
                    value={tempBanner.adsterraBannerKey || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, adsterraBannerKey: e.target.value })}
                    placeholder="e.g., 7582598bfa55ed10e25bb7bba1896fab"
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#9da4b8] block mb-1">Adsterra Social Bar / Popunder Script URL</label>
                  <input
                    type="url"
                    value={tempBanner.webAdScriptUrl || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, webAdScriptUrl: e.target.value })}
                    placeholder="https://pl...effectivegatecpm.com/.../invoke.js"
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#9da4b8] block mb-1">Direct Web Banner Image URL (.jpg/.png image link only)</label>
                  <input
                    type="url"
                    value={tempBanner.webBannerImageUrl || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, webBannerImageUrl: e.target.value })}
                    placeholder="https://.../banner.jpg"
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#9da4b8] block mb-1">Direct Web Banner Click Link (Optional)</label>
                  <input
                    type="url"
                    value={tempBanner.webBannerClickUrl || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, webBannerClickUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
              </div>

              {/* 2 New Placements: Full-Screen Gallery Image Ad & Video Play Ad */}
              <div className="pt-3 border-t border-[#252a3d]/70 space-y-3">
                <div>
                  <div className="text-[11px] font-bold text-[#ff8ce4]">
                    🎯 Two Ad Placements (Gallery Image Interstitial &amp; Video Play Ad)
                  </div>
                  <p className="text-[11px] text-[#9da4b8] mt-0.5">
                    Displays approved Adsterra Interstitial or VAST Video Ads when opening gallery photos or playing videos (no Social Bar script or fake ads). If an ad fails to load, the photo or video plays normally.
                  </p>
                </div>

                {/* Placement 1: Full-Screen Image Advertisement (Gallery) */}
                <div className="p-3.5 rounded-2xl bg-[#111522] border border-[#ff35bb]/30 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-white block">
                        1. Full-Screen Image Advertisement (Gallery Photo Open)
                      </span>
                      <span className="text-[11px] text-[#9da4b8] block">
                        Shows an interstitial ad at the configured interval when opening photos from the Gallery; closing opens the photo.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        const next = {
                          ...tempBanner,
                          enableGalleryInterstitialAd:
                            tempBanner.enableGalleryInterstitialAd === false ? true : false,
                        };
                        setTempBanner(next);
                        onUpdateBannerConfig(next);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                        tempBanner.enableGalleryInterstitialAd !== false
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                          : 'bg-red-500/20 text-red-400 border border-red-500/40'
                      }`}
                    >
                      {tempBanner.enableGalleryInterstitialAd !== false ? '✓ Image Ad Enabled' : '✕ Image Ad Disabled'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-[#9da4b8] block mb-1">
                        Show Frequency (Photos Opened)
                      </label>
                      <select
                        value={tempBanner.galleryInterstitialFrequency ?? 3}
                        onChange={(e) =>
                          setTempBanner({
                            ...tempBanner,
                            galleryInterstitialFrequency: Number(e.target.value),
                          })
                        }
                        className="w-full bg-[#181d30] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                      >
                        <option value={2}>Every 2 photos opened</option>
                        <option value={3}>Every 3 photos opened (Recommended)</option>
                        <option value={4}>Every 4 photos opened</option>
                        <option value={5}>Every 5 photos opened</option>
                        <option value={6}>Every 6 photos opened</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs text-[#9da4b8] block mb-1">
                        Minimum Cooldown Gap
                      </label>
                      <select
                        value={tempBanner.galleryInterstitialCooldownSeconds ?? 45}
                        onChange={(e) =>
                          setTempBanner({
                            ...tempBanner,
                            galleryInterstitialCooldownSeconds: Number(e.target.value),
                          })
                        }
                        className="w-full bg-[#181d30] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                      >
                        <option value={30}>Minimum 30 seconds</option>
                        <option value={45}>Minimum 45 seconds (Recommended)</option>
                        <option value={60}>Minimum 60 seconds</option>
                        <option value={90}>Minimum 90 seconds</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-[#9da4b8] block mb-1">
                      Adsterra Interstitial Tag / Script URL or Snippet (Gallery Image Ad)
                    </label>
                    <textarea
                      rows={2}
                      value={tempBanner.galleryInterstitialTagUrl || ''}
                      onChange={(e) =>
                        setTempBanner({ ...tempBanner, galleryInterstitialTagUrl: e.target.value })
                      }
                      placeholder='https://.../invoke.js or Adsterra <script>...</script> code (do not paste Social Bar)'
                      className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white font-mono"
                    />
                    {parseAdsterraTag(tempBanner.galleryInterstitialTagUrl, tempBanner.webAdScriptUrl)
                      .isSocialBarConflict && (
                      <p className="text-[11px] text-red-400 mt-1 font-semibold">
                        ⚠ Warning: This matches your Social Bar URL! Please use a separate Adsterra Interstitial / Display Tag.
                      </p>
                    )}
                  </div>
                </div>

                {/* Placement 2: Video Play Advertisement */}
                <div className="p-3.5 rounded-2xl bg-[#111522] border border-[#8b4dff]/35 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-white block">
                        2. Video Play Advertisement (Before Video Plays)
                      </span>
                      <span className="text-[11px] text-[#9da4b8] block">
                        Shows an Adsterra VAST or Interstitial ad before video playback; closing or skipping plays the video right away.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        const next = {
                          ...tempBanner,
                          enableVideoPlayAd: tempBanner.enableVideoPlayAd === false ? true : false,
                        };
                        setTempBanner(next);
                        onUpdateBannerConfig(next);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                        tempBanner.enableVideoPlayAd !== false
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                          : 'bg-red-500/20 text-red-400 border border-red-500/40'
                      }`}
                    >
                      {tempBanner.enableVideoPlayAd !== false ? '✓ Video Ad Enabled' : '✕ Video Ad Disabled'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-[#9da4b8] block mb-1">
                        Video Ad Cooldown
                      </label>
                      <select
                        value={tempBanner.videoPlayAdCooldownSeconds ?? 0}
                        onChange={(e) =>
                          setTempBanner({
                            ...tempBanner,
                            videoPlayAdCooldownSeconds: Number(e.target.value),
                          })
                        }
                        className="w-full bg-[#181d30] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                      >
                        <option value={0}>Show before every video play (Recommended)</option>
                        <option value={30}>30 seconds cooldown</option>
                        <option value={60}>60 seconds cooldown</option>
                        <option value={120}>2 minutes cooldown</option>
                      </select>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[#0b0e18] border border-[#252a3d] text-[11px] text-[#9da4b8] flex items-center">
                      <span>Social Bar scripts are never used as Video Ads and will not conflict with Banner placements.</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-[#9da4b8] block mb-1">
                      Adsterra VAST Video Tag URL or Interstitial &lt;script&gt; Tag
                    </label>
                    <textarea
                      rows={2}
                      value={tempBanner.videoPlayAdTagUrl || ''}
                      onChange={(e) =>
                        setTempBanner({ ...tempBanner, videoPlayAdTagUrl: e.target.value })
                      }
                      placeholder='https://.../vast?... (VAST XML URL) or Adsterra Interstitial <script> code'
                      className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#8b4dff] rounded-xl px-3 py-2 text-xs text-white font-mono"
                    />
                    {parseAdsterraTag(tempBanner.videoPlayAdTagUrl, tempBanner.webAdScriptUrl)
                      .isSocialBarConflict && (
                      <p className="text-[11px] text-red-400 mt-1 font-semibold">
                        ⚠ Warning: Social Bar URL cannot be used for Video Ads! Please enter an Adsterra VAST Video Tag or Interstitial Tag.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Separate Responsive Advertisement Box Settings (Home Page Independent Ad Slot) */}
          <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#00d2ff]/40 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  Separate Responsive Advertisement Box (Desktop 728×90 / Mobile 320×100)
                </h3>
                <p className="text-[11px] text-[#9da4b8] mt-0.5">
                  Independent ad section outside the hero photo cards. Displays a clean empty placeholder when no valid Ad Unit or Script is configured.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTempBanner({
                    ...tempBanner,
                    separateAdEnabled: tempBanner.separateAdEnabled === false ? true : false,
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                  tempBanner.separateAdEnabled !== false
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-red-500/20 text-red-400 border border-red-500/40'
                }`}
              >
                {tempBanner.separateAdEnabled !== false ? '✓ Section Enabled' : '✕ Section Hidden'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-[#9da4b8] block mb-1">Ad Network Provider</label>
                <select
                  value={tempBanner.separateAdProvider || 'none'}
                  onChange={(e) =>
                    setTempBanner({
                      ...tempBanner,
                      separateAdProvider: e.target.value as AppBannerConfig['separateAdProvider'],
                    })
                  }
                  className="w-full bg-[#181d30] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                >
                  <option value="none">None (Clean Empty Placeholder)</option>
                  <option value="adsense">Google AdSense (Web)</option>
                  <option value="admob">Google AdMob (Android)</option>
                  <option value="custom_tag">Custom Ad Network Script / Tag</option>
                </select>
              </div>

              <div>
                <label className="text-xs text-[#9da4b8] block mb-1">
                  Display Frequency (Every N Loads)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={tempBanner.separateAdFrequencyEveryN ?? 1}
                  onChange={(e) =>
                    setTempBanner({
                      ...tempBanner,
                      separateAdFrequencyEveryN: Math.max(1, Number(e.target.value || 1)),
                    })
                  }
                  className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono-numbers"
                />
              </div>

              <div>
                <label className="text-xs text-[#9da4b8] block mb-1">
                  Cooldown Between Ads (Minutes)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={tempBanner.separateAdCooldownMinutes ?? 0}
                  onChange={(e) =>
                    setTempBanner({
                      ...tempBanner,
                      separateAdCooldownMinutes: Math.max(0, Number(e.target.value || 0)),
                    })
                  }
                  className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono-numbers"
                />
              </div>
            </div>

            {tempBanner.separateAdProvider === 'adsense' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-[#9da4b8] block mb-1">Desktop AdSense Slot ID (728×90)</label>
                  <input
                    type="text"
                    value={tempBanner.separateAdDesktopSlot || ''}
                    onChange={(e) =>
                      setTempBanner({ ...tempBanner, separateAdDesktopSlot: e.target.value })
                    }
                    placeholder="e.g. 1234567890"
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#9da4b8] block mb-1">Mobile AdSense Slot ID (320×100)</label>
                  <input
                    type="text"
                    value={tempBanner.separateAdMobileSlot || ''}
                    onChange={(e) =>
                      setTempBanner({ ...tempBanner, separateAdMobileSlot: e.target.value })
                    }
                    placeholder="e.g. 0987654321"
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
              </div>
            )}

            {tempBanner.separateAdProvider === 'admob' && (
              <div>
                <label className="text-xs text-[#9da4b8] block mb-1">Android AdMob Banner Unit ID</label>
                <input
                  type="text"
                  value={tempBanner.separateAdAdMobUnitId || ''}
                  onChange={(e) =>
                    setTempBanner({ ...tempBanner, separateAdAdMobUnitId: e.target.value })
                  }
                  placeholder="ca-app-pub-XXXXXXXXXXXXXXXX/XXXXXXXXXX"
                  className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>
            )}

            {tempBanner.separateAdProvider === 'custom_tag' && (
              <div>
                <label className="text-xs text-[#9da4b8] block mb-1">Real Ad Network &lt;script&gt; Code</label>
                <textarea
                  rows={2}
                  value={tempBanner.separateAdCustomCode || ''}
                  onChange={(e) =>
                    setTempBanner({ ...tempBanner, separateAdCustomCode: e.target.value })
                  }
                  placeholder="Paste <script>...</script> code"
                  className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>
            )}
          </div>

          {/* Setup Guide */}
          <div className="p-4 rounded-2xl bg-[#0f1426] border border-[#2d3755] text-xs text-[#9da4b8] space-y-1.5">
            <strong className="text-white block font-display">Where to Paste Your Real Google AdMob / AdSense IDs:</strong>
            <p className="text-[11px] leading-relaxed">
              Paste your approved AdMob App ID / Unit IDs or Google AdSense / Adsterra keys in the fields above and tap &ldquo;Save Real Advertising Settings&rdquo;.
            </p>
          </div>

          {/* Save Button */}
          <button
            type="submit"
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-[#ff35bb] text-black font-black text-xs shadow-xl hover:brightness-110 active:scale-98 transition-all flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4 text-black" />
            <span>Save Real Advertising Settings</span>
          </button>

          {bannerSaveNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs text-center border border-emerald-500/30 animate-in fade-in">
              ✓ Advertising settings saved successfully! Real AdMob IDs updated.
            </div>
          )}
        </form>
      )}

      {/* SECTION 5.5: TELEGRAM GROUPS, CHANNELS & LINKS */}
      {activeSection === 'telegram' && (
        <AdminTelegramLinksManager
          tempBanner={tempBanner}
          setTempBanner={setTempBanner}
          onUpdateBannerConfig={onUpdateBannerConfig}
        />
      )}

      {/* SECTION 5.6: FEATURED APP / PROFILE LINK SETTINGS */}
      {activeSection === 'featured_link' && (
        <AdminFeaturedAppLinkManager
          featuredAppLink={featuredAppLink || DEFAULT_FEATURED_APP_LINK}
          onUpdateFeaturedAppLink={
            onUpdateFeaturedAppLink ||
            (async () => ({ ok: false, error: 'Featured Link handler unavailable.' }))
          }
          photos={photos}
          backendApiOrigin={bannerConfig.backendApiOrigin}
        />
      )}

      {/* SECTION 6: BANNERS & TEXT */}
      {activeSection === 'banners' && (
        <div className="space-y-4 animate-in fade-in">
          <AdminHeroBannerManager
            tempBanner={tempBanner}
            setTempBanner={setTempBanner}
            onUpdateBannerConfig={onUpdateBannerConfig}
            photosCount={photos.length}
            onNotifySaved={() => {
              setBannerSaveNotice(true);
              setTimeout(() => setBannerSaveNotice(false), 3000);
            }}
          />

        <form onSubmit={handleSaveBanner} className="space-y-4 p-5 rounded-3xl bg-[#111522] border border-[#252a3d]">
          <div>
            <h2 className="font-display font-bold text-base text-white">Live Banner & Ad Copy Controls</h2>
            <p className="text-xs text-[#9da4b8]">Edit headings, hero text, and sponsorship copy shown across the app.</p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-[#d5cce7] mb-1">Hero Tagline</label>
              <input
                type="text"
                value={tempBanner.heroTagline}
                onChange={(e) => setTempBanner({ ...tempBanner, heroTagline: e.target.value })}
                className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Hero Title Line 1</label>
                <input
                  type="text"
                  value={tempBanner.heroTitle}
                  onChange={(e) => setTempBanner({ ...tempBanner, heroTitle: e.target.value })}
                  className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Hero Gradient Highlight</label>
                <input
                  type="text"
                  value={tempBanner.heroHighlight}
                  onChange={(e) => setTempBanner({ ...tempBanner, heroHighlight: e.target.value })}
                  className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#d5cce7] mb-1">Hero Subtitle Paragraph</label>
              <textarea
                rows={2}
                value={tempBanner.heroSubtitle}
                onChange={(e) => setTempBanner({ ...tempBanner, heroSubtitle: e.target.value })}
                className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl p-3 text-xs text-white"
              />
            </div>

            <div className="pt-3 border-t border-[#252a3d]">
              <h3 className="font-bold text-xs text-white mb-2">Sponsored Space Copy</h3>
              <div className="grid grid-cols-2 gap-3 mb-2">
                <div>
                  <label className="block text-xs text-[#9da4b8] mb-1">Sponsor Title</label>
                  <input
                    type="text"
                    value={tempBanner.sponsorTitle}
                    onChange={(e) => setTempBanner({ ...tempBanner, sponsorTitle: e.target.value })}
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9da4b8] mb-1">Sponsor Badge</label>
                  <input
                    type="text"
                    value={tempBanner.sponsorBadge}
                    onChange={(e) => setTempBanner({ ...tempBanner, sponsorBadge: e.target.value })}
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#9da4b8] mb-1">Sponsor Subtitle</label>
                <input
                  type="text"
                  value={tempBanner.sponsorSubtitle}
                  onChange={(e) => setTempBanner({ ...tempBanner, sponsorSubtitle: e.target.value })}
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            {/* Quick Adsterra Banner & Direct Link Sync inside Banners & Text */}
            <div className="p-3.5 rounded-2xl bg-[#0b0e18] border border-[#00d2ff]/35 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-[#00d2ff]">
                    Adsterra Banner Code &amp; Direct Link (Live Sync)
                  </h3>
                  <p className="text-[11px] text-[#9da4b8]">
                    Paste top 320x50, in-feed 300x250/Native codes or Direct Link and save to update all galleries and Private VIP pages live.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      const nextVal = !(tempBanner.enableAds !== false || tempBanner.enableWebAdSense);
                      setTempBanner({ ...tempBanner, enableAds: nextVal, enableWebAdSense: nextVal });
                    }}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border ${
                      tempBanner.enableAds !== false || tempBanner.enableWebAdSense
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-red-500/20 text-red-300 border-red-500/40'
                    }`}
                  >
                    {tempBanner.enableAds !== false || tempBanner.enableWebAdSense ? '✓ Ads On' : '✕ Ads Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playSuccess();
                      const synced = { ...tempBanner, updatedAtMs: Date.now() };
                      setTempBanner(synced);
                      onUpdateBannerConfig(synced);
                      setBannerSaveNotice(true);
                      setTimeout(() => setBannerSaveNotice(false), 3000);
                    }}
                    className="px-3 py-1 rounded-xl bg-gradient-to-r from-[#00d2ff] to-[#8b4dff] text-white text-[11px] font-extrabold shadow"
                  >
                    Save Live Sync
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-[#9da4b8] block mb-1">Top 320x50 Banner Code / URL / Key</label>
                  <textarea
                    rows={2}
                    value={tempBanner.adsterraBanner320Tag || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, adsterraBanner320Tag: e.target.value })}
                    placeholder='<script>atOptions=...</script> or Script URL'
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-2.5 py-1.5 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#9da4b8] block mb-1">In-Feed &amp; Bottom 300x250 / Native Code / URL</label>
                  <textarea
                    rows={2}
                    value={tempBanner.adsterraBanner300Tag || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, adsterraBanner300Tag: e.target.value })}
                    placeholder='<script>...</script> or Native/300x250 Tag'
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-2.5 py-1.5 text-xs text-white font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] text-[#9da4b8] block mb-1">Adsterra Direct Link / SmartLink URL</label>
                  <input
                    type="url"
                    value={tempBanner.webSmartLinkUrl || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, webSmartLinkUrl: e.target.value })}
                    placeholder="https://www.effectivegatecpm.com/..."
                    className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-1.5 text-xs text-white font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-[#252a3d] space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#00d2ff]" />
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  Upload Permission &amp; Security
                </h3>
              </div>

              {/* Public Upload Switch */}
              <div className="p-3.5 rounded-2xl bg-[#0b0e18] border border-[#252a3d] flex flex-wrap items-center justify-between gap-3">
                <div className="max-w-md">
                  <span className="text-xs font-bold text-white block">
                    Public Visitor Uploads (Allow regular users to upload photos/videos?)
                  </span>
                  <span className="text-[11px] text-[#9da4b8] block mt-0.5">
                    {tempBanner.allowPublicUploads !== false
                      ? '✓ Open to All: Any visitor can upload photos and videos directly.'
                      : '🔒 Admin Only: Public uploads are disabled; only Admin can upload.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    setTempBanner({
                      ...tempBanner,
                      allowPublicUploads: tempBanner.allowPublicUploads === false ? true : false,
                    });
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm ${
                    tempBanner.allowPublicUploads !== false
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                      : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                  }`}
                >
                  {tempBanner.allowPublicUploads !== false ? '✓ Enabled for All' : '🔒 Admin Only'}
                </button>
              </div>



              {/* Admin Passcode PIN */}
              <div className="p-3.5 rounded-2xl bg-[#0b0e18] border border-[#252a3d]">
                <label className="block text-xs font-bold text-white mb-1">
                  Change Admin Passcode (PIN)
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showAdminSettingPin ? 'text' : 'password'}
                      maxLength={10}
                      value={tempBanner.adminPin || ''}
                      onChange={(e) => setTempBanner({ ...tempBanner, adminPin: e.target.value })}
                      className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white font-mono tracking-widest pr-10"
                      placeholder="••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminSettingPin(!showAdminSettingPin)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9da4b8] hover:text-white p-1 transition-colors"
                      title={showAdminSettingPin ? 'Hide PIN' : 'Show PIN'}
                    >
                      {showAdminSettingPin ? <EyeOff className="w-4 h-4 text-[#ff35bb]" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <span className="text-[11px] text-[#9da4b8] mt-1 block">
                  Your PIN is kept private and masked by default. Click the eye icon to reveal it.
                </span>
              </div>

              {/* Downloaded Photo IMO Watermark */}
              <div className="p-3.5 rounded-2xl bg-[#0b0e18] border border-[#ff35bb]/35">
                <label className="block text-xs font-bold text-white mb-1">
                  Photo Save Watermark Text (Bottom-left stamp on downloaded photos)
                </label>
                <input
                  type="text"
                  value={tempBanner.photoWatermarkText ?? '01632067905 ইমু নাম্বার'}
                  onChange={(e) => setTempBanner({ ...tempBanner, photoWatermarkText: e.target.value })}
                  className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
                  placeholder="Enter watermark text..."
                />
                <span className="text-[11px] text-[#9da4b8] mt-1 block">
                  Permanently stamped on the bottom-left corner whenever a photo is downloaded or saved.
                </span>
              </div>

              {/* WhatsApp / IMO Link Preview Customizer */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-[#191332] via-[#121528] to-[#0d192b] border border-[#ff35bb]/45 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#ff35bb]" />
                    <label className="text-xs font-black text-white block">
                      WhatsApp / IMO Link Preview Image Customizer
                    </label>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold">
                    1200×630 Auto Fit
                  </span>
                </div>

                {/* Live WhatsApp / IMO Preview Card Mock */}
                <div className="rounded-2xl overflow-hidden bg-[#0b0e18] border border-[#2b314d] shadow-xl max-w-md">
                  <div className="relative aspect-[1200/630] w-full bg-[#080a12] overflow-hidden">
                    <img
                      src={(tempBanner.linkPreviewImageUrl || '').trim() || '/link-preview-v5.jpg'}
                      alt="Link Preview"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/70 text-[10px] font-bold text-[#00d2ff] border border-[#00d2ff]/30">
                      Live Fit Preview
                    </span>
                  </div>
                  <div className="p-3 bg-[#14182a] border-t border-[#252a3d] space-y-1">
                    <div className="text-xs font-bold text-white line-clamp-1">
                      {tempBanner.linkPreviewTitle || 'SUZIKA Call Pic – HD Photo Gallery & Video Reels'}
                    </div>
                    <div className="text-[11px] text-[#9da4b8] line-clamp-2">
                      {tempBanner.linkPreviewDescription || 'SUZIKA Call Pic — Explore our HD photo gallery, full-screen video reels, and vibrant creator community right on your mobile or desktop.'}
                    </div>
                    <div className="text-[10px] text-[#00d2ff] font-mono truncate">
                      {latestGeneratedLinkId
                        ? buildPreviewVariantUrl(latestGeneratedLinkId, tempBanner.customShareUrl)
                        : 'suzika-call-pic.web.app'}
                    </div>
                  </div>
                </div>

                {/* Upload New Picture or Reset */}
                <input
                  ref={linkPreviewFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLinkPreviewFileUpload}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isFittingLinkPreview}
                    onClick={() => linkPreviewFileInputRef.current?.click()}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-[#ff35bb]/25 hover:opacity-95 active:scale-95 transition-all disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {isFittingLinkPreview ? 'Processing...' : 'Upload Preview Photo from Device'}
                    </span>
                  </button>

                  {tempBanner.linkPreviewImageUrl && (
                    <button
                      type="button"
                      onClick={handleResetLinkPreview}
                      className="px-3 py-2 rounded-xl bg-[#181d30] hover:bg-[#232b45] text-[#9da4b8] hover:text-white text-xs font-semibold border border-[#252a3d] flex items-center gap-1.5 transition-all"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Reset to Default Image</span>
                    </button>
                  )}
                </div>

                {/* Quick Pick From Uploaded Gallery Photos */}
                {photos.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-[#9da4b8] block">
                      Or pick a preview image from your uploaded gallery in 1 click:
                    </span>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {photos.slice(0, 14).map((p) => (
                        <button
                          key={`preview-pick-${p.id}`}
                          type="button"
                          onClick={() => handlePickGalleryPhotoForPreview(p.imageUrl)}
                          title={p.title || `Photo #${p.slotNumber}`}
                          className="relative w-14 h-14 rounded-xl overflow-hidden border border-[#252a3d] hover:border-[#ff35bb] shrink-0 group transition-all active:scale-95"
                        >
                          <img
                            src={p.imageUrl}
                            alt={p.title || 'Photo'}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[9px] text-white font-bold text-center py-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                            Select
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Optional Direct URL + Title + Description */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] text-[#9da4b8] block mb-1">
                      Link Preview Title
                    </label>
                    <input
                      type="text"
                      value={tempBanner.linkPreviewTitle ?? ''}
                      onChange={(e) => setTempBanner({ ...tempBanner, linkPreviewTitle: e.target.value })}
                      placeholder="SUZIKA Call Pic – HD Photo Gallery & Video Reels"
                      className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#9da4b8] block mb-1">
                      Or Direct Image URL (https://...)
                    </label>
                    <input
                      type="url"
                      value={
                        tempBanner.linkPreviewImageUrl && !tempBanner.linkPreviewImageUrl.startsWith('data:')
                          ? tempBanner.linkPreviewImageUrl
                          : ''
                      }
                      onChange={(e) =>
                        setTempBanner({
                          ...tempBanner,
                          linkPreviewImageUrl: e.target.value.trim(),
                          linkPreviewUpdatedAt: Date.now(),
                        })
                      }
                      placeholder="https://... (optional)"
                      className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-[#00d2ff]"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-[#9da4b8] block mb-1">
                    Link Preview Description
                  </label>
                  <input
                    type="text"
                    value={tempBanner.linkPreviewDescription ?? ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, linkPreviewDescription: e.target.value })}
                    placeholder="SUZIKA Call Pic — Explore our HD photo gallery..."
                    className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      soundFX.playSuccess();
                      const next = { ...tempBanner, linkPreviewUpdatedAt: Date.now() };
                      setTempBanner(next);
                      onUpdateBannerConfig(next);
                      const created = await createPreviewLinkVariant(
                        next.linkPreviewImageUrl || '/link-preview-v5.jpg',
                        next.linkPreviewTitle,
                        next.linkPreviewDescription
                      );
                      const uniqueUrl = buildPreviewVariantUrl(created.id, next.customShareUrl);
                      await copyToClipboard(uniqueUrl).catch(() => {});
                      setLinkPreviewNotice(`✓ Saved and generated new unique link (copied): ${uniqueUrl}`);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Save + Create Unique Link</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      soundFX.playSuccess();
                      const activeVariant =
                        (latestGeneratedLinkId &&
                          previewLinks.find((v) => v.id === latestGeneratedLinkId)) ||
                        previewLinks[0];
                      const shareUrl = activeVariant
                        ? buildPreviewVariantUrl(activeVariant.id, tempBanner.customShareUrl)
                        : buildPublicShareUrl(
                            tempBanner.customShareUrl,
                            tempBanner.linkPreviewUpdatedAt || Date.now()
                          );
                      await shareAppWithLogo(
                        shareUrl,
                        activeVariant?.imageUrl || tempBanner.linkPreviewImageUrl,
                        activeVariant?.title || tempBanner.linkPreviewTitle
                      );
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#00d2ff]/20 hover:bg-[#00d2ff]/30 text-[#00d2ff] border border-[#00d2ff]/40 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Test Share with Image</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      soundFX.playPop();
                      const shareUrl = buildPublicShareUrl(
                        tempBanner.customShareUrl,
                        tempBanner.linkPreviewUpdatedAt || Date.now()
                      );
                      await copyToClipboard(shareUrl);
                      setLinkPreviewNotice(`✓ /xx share link copied: ${shareUrl}`);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#181d30] hover:bg-[#232b45] text-white border border-[#252a3d] text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#ff35bb]" />
                    <span>Copy /xx Link</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      soundFX.playSuccess();
                      const imoUrl = buildImoShareUrl(tempBanner.customShareUrl);
                      await copyToClipboard(imoUrl);
                      setLinkPreviewNotice(`✓ IMO special link copied: ${imoUrl}`);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy IMO Link</span>
                  </button>
                </div>

                {linkPreviewNotice && (
                  <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-[11px] text-emerald-300 font-semibold leading-relaxed break-all">
                    {linkPreviewNotice}
                  </div>
                )}

                {/* Newly Generated Unique Link Highlight & Saved Per-Picture Links List */}
                {previewLinks.length > 0 && (
                  <div className="p-3 rounded-2xl bg-[#0b0e18]/90 border border-[#ff35bb]/35 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Link2 className="w-4 h-4 text-[#ff35bb]" />
                        <span className="text-xs font-black text-white">
                          Unique Links Generated by Image ({previewLinks.length})
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-[#00d2ff]">
                        Separate link per preview image
                      </span>
                    </div>

                    {(() => {
                      const featured =
                        (latestGeneratedLinkId &&
                          previewLinks.find((v) => v.id === latestGeneratedLinkId)) ||
                        previewLinks[0];
                      const featuredUrl = buildPreviewVariantUrl(
                        featured.id,
                        tempBanner.customShareUrl
                      );
                      return (
                        <div className="p-2.5 rounded-xl bg-gradient-to-r from-[#ff35bb]/15 via-[#8b4dff]/15 to-[#00d2ff]/15 border border-[#ff35bb]/40 space-y-2">
                          <div className="flex items-center gap-2.5">
                            <img
                              src={featured.imageUrl}
                              alt={featured.title || 'Preview'}
                              className="w-16 h-10 rounded-lg object-cover border border-white/15 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="inline-block px-1.5 py-0.5 rounded bg-[#ff35bb]/25 text-[#ff8be0] text-[9px] font-black mb-0.5">
                                Latest Generated Link
                              </span>
                              <div className="text-[11px] font-mono text-[#00d2ff] truncate">
                                {featuredUrl}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyVariantUrl(featured)}
                              className="px-3 py-1.5 rounded-lg bg-[#ff35bb] hover:bg-[#ff52c6] text-white text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95"
                            >
                              {copiedVariantLinkId === featured.id ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {copiedVariantLinkId === featured.id ? 'Copied!' : 'Copy New Link'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                soundFX.playSuccess();
                                await shareAppWithLogo(
                                  featuredUrl,
                                  featured.imageUrl,
                                  featured.title
                                );
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#00d2ff]/20 hover:bg-[#00d2ff]/30 text-[#00d2ff] border border-[#00d2ff]/40 text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Share with Image</span>
                            </button>
                            <a
                              href={featuredUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1.5 rounded-lg bg-[#181d30] hover:bg-[#232b45] text-[#9da4b8] hover:text-white border border-[#252a3d] text-[11px] font-semibold flex items-center gap-1 transition-colors"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Open</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDeletePreviewLink(featured.id)}
                              title="Delete"
                              className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 text-[11px] font-semibold flex items-center gap-1 transition-all"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {previewLinks.length > 1 && (
                      <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                        {previewLinks.map((variant) => {
                          const variantUrl = buildPreviewVariantUrl(
                            variant.id,
                            tempBanner.customShareUrl
                          );
                          return (
                            <div
                              key={variant.id}
                              className="flex items-center gap-2.5 p-2 rounded-xl bg-[#121628] border border-[#252a3d] hover:border-[#ff35bb]/40 transition-colors"
                            >
                              <img
                                src={variant.imageUrl}
                                alt={variant.title || variant.id}
                                loading="lazy"
                                className="w-14 h-9 rounded-lg object-cover border border-white/10 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-bold text-white truncate">
                                  {variant.title || 'SUZIKA Call Pic'}
                                </div>
                                <div className="text-[10px] font-mono text-[#00d2ff] truncate">
                                  {variantUrl}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleCopyVariantUrl(variant)}
                                  title="Copy Link"
                                  className="px-2 py-1.5 rounded-lg bg-[#1c2238] hover:bg-[#262f4d] text-white text-[10px] font-bold flex items-center gap-1 transition-all"
                                >
                                  {copiedVariantLinkId === variant.id ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3 text-[#ff35bb]" />
                                  )}
                                  <span className="hidden sm:inline">
                                    {copiedVariantLinkId === variant.id ? 'Copied' : 'Copy'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    soundFX.playSuccess();
                                    await shareAppWithLogo(
                                      variantUrl,
                                      variant.imageUrl,
                                      variant.title
                                    );
                                  }}
                                  title="Share with Image"
                                  className="p-1.5 rounded-lg bg-[#00d2ff]/15 hover:bg-[#00d2ff]/30 text-[#00d2ff] transition-all"
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePreviewLink(variant.id)}
                                  title="Delete"
                                  className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 transition-all"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-[#9da4b8] leading-relaxed">
                  💡 <strong>Unique Link per Image:</strong> Selecting or uploading a new image automatically creates a unique <code className="text-[#00d2ff]">/s/...</code> link. Works immediately on the live server; to activate new static previews on <code className="text-white">suzika-call-pic.web.app</code>, run <code className="text-[#00d2ff]">npm run build &amp;&amp; firebase deploy --only hosting</code>.
                </p>
              </div>

              {/* Public App Share Link */}
              <div className="p-3.5 rounded-2xl bg-[#0b0e18] border border-[#00d2ff]/40 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-[#00d2ff]" />
                    <label className="text-xs font-bold text-white block">
                      Public Share Link
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playSuccess();
                      if (typeof window !== 'undefined') {
                        const publicOrigin = window.location.origin.includes('ais-dev-')
                          ? window.location.origin.replace('ais-dev-', 'ais-pre-')
                          : window.location.origin;
                        setTempBanner({ ...tempBanner, customShareUrl: `${publicOrigin.replace(/\/+$/, '')}/xx` });
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#00d2ff]/20 text-[#00d2ff] hover:bg-[#00d2ff]/30 text-[11px] font-bold border border-[#00d2ff]/40 transition-all active:scale-95"
                  >
                    ✓ Use Public Live URL
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={tempBanner.customShareUrl || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, customShareUrl: e.target.value })}
                    className="flex-1 bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-[#00d2ff] font-mono"
                    placeholder="https://... (or click the button above to use current URL)"
                  />
                  {tempBanner.customShareUrl && (
                    <a
                      href={tempBanner.customShareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-2 rounded-xl bg-[#1b223c] text-[#00d2ff] text-xs font-bold border border-[#00d2ff]/30 hover:bg-[#252f52] transition-colors shrink-0"
                    >
                      Test Link
                    </a>
                  )}
                </div>

                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200/90 space-y-1 leading-relaxed">
                  <strong className="text-amber-300 block">💡 How IMO / WhatsApp Link Preview Cards Work:</strong>
                  <p>
                    Pasting private AI Studio preview URLs (<code className="text-white">ais-pre-...run.app</code>) triggers a Google privacy &quot;Cookie check&quot; for external bots. Use your public domain (like <code className="text-white">suzika-call-pic.web.app</code>) or the in-app <strong>Share</strong> buttons so IMO/WhatsApp renders the full preview image card.
                  </p>
                </div>
              </div>
            </div>

            {/* Mobile App Install / Android APK Download Popup System */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-[#161a2b] to-[#121626] border border-[#00d2ff]/35 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#00d2ff]" />
                  <span className="font-bold text-white text-xs">
                    📱 Android APK Download Popup System
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {onPreviewApkPopup && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateBannerConfig(tempBanner);
                        onPreviewApkPopup();
                      }}
                      className="px-2.5 py-1 rounded-full bg-[#ff35bb]/20 hover:bg-[#ff35bb]/35 border border-[#ff35bb]/40 text-[#ff8ce4] text-[10px] font-bold transition-all"
                    >
                      Preview Popup
                    </button>
                  )}
                  <span className="px-2 py-0.5 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/30 text-[#00d2ff] text-[10px] font-bold">
                    Web &amp; Mobile · 4s Delay
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-[#9da4b8]">
                Web and mobile visitors see this APK / App install popup <strong>4 seconds</strong> after opening the site. Saving here updates every user&apos;s screen immediately.
              </p>

              {/* Enable/Disable + Repeat Cooldown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] text-[#9da4b8] font-bold mb-1">
                    APK Popup Status (Enable / Disable):
                  </label>
                  <button
                    type="button"
                    onClick={() => setTempBanner({ ...tempBanner, showInstallPopup: tempBanner.showInstallPopup === false ? true : false })}
                    className={`w-full py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                      tempBanner.showInstallPopup !== false
                        ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                        : 'bg-[#161a2b] text-[#9da4b8] border-[#252a3d]'
                    }`}
                  >
                    {tempBanner.showInstallPopup !== false ? '✓ Enabled (Shown after 4s)' : '✕ Disabled'}
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] text-[#9da4b8] font-bold mb-1">
                    Repeat Cooldown:
                  </label>
                  <select
                    value={typeof tempBanner.apkPopupCooldownDays === 'number' ? tempBanner.apkPopupCooldownDays : 7}
                    onChange={(e) => setTempBanner({ ...tempBanner, apkPopupCooldownDays: Number(e.target.value) })}
                    className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value={7}>Show again after 7 days (Recommended)</option>
                    <option value={3}>Show again after 3 days</option>
                    <option value={1}>Show again after 1 day</option>
                    <option value={0}>Show once only (hide if dismissed)</option>
                  </select>
                </div>
              </div>

              {/* APK File Direct Upload + APK Download Link */}
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-[#00d2ff]">
                    Direct APK Download Link or Upload .apk File:
                  </label>
                  <input
                    ref={apkFileInputRef}
                    type="file"
                    accept=".apk,application/vnd.android.package-archive"
                    onChange={handleApkFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingApk}
                    onClick={() => apkFileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#00d2ff] to-[#8b4dff] hover:brightness-110 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-md disabled:opacity-60 transition-all"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingApk ? 'Uploading...' : 'Upload .apk File'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={tempBanner.mobileAppInstallUrl || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, mobileAppInstallUrl: e.target.value })}
                    className="flex-1 bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-[#00d2ff] font-mono"
                    placeholder="https://.../suzika-call-pic.apk or Google Drive / GitHub Direct Link"
                  />
                  {isValidRealApkUrl(tempBanner.mobileAppInstallUrl) && (
                    <button
                      type="button"
                      onClick={() => {
                        const directUrl = resolveDirectApkDownloadUrl(tempBanner.mobileAppInstallUrl);
                        copyToClipboard(directUrl);
                        setCopiedApkLink(true);
                        soundFX.playSuccess();
                        setTimeout(() => setCopiedApkLink(false), 2000);
                      }}
                      title="Copy Direct APK Download Link"
                      className="px-2.5 py-2 rounded-xl bg-[#192038] hover:bg-[#232d50] border border-[#2d3659] text-[#00d2ff] text-[11px] font-bold flex items-center gap-1 shrink-0"
                    >
                      {copiedApkLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedApkLink ? 'Copied' : 'Copy'}</span>
                    </button>
                  )}
                </div>

                {/* Live Server APK Verification Badge */}
                {isSameOriginLocalApkUrl(tempBanner.mobileAppInstallUrl) && apkHealthStatus.checked && (
                  <p className={`text-[11px] font-semibold ${apkHealthStatus.exists ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {apkHealthStatus.exists
                      ? `✓ APK verified on server (${(apkHealthStatus.sizeBytes / (1024 * 1024)).toFixed(2)} MB) — Users can download and install in 1 click.`
                      : '⚠ APK file not found on server. Please re-upload the .apk file or enter a Google Drive / GitHub link (1-click Web App PWA install still works if left empty).'}
                  </p>
                )}
                {!isSameOriginLocalApkUrl(tempBanner.mobileAppInstallUrl) && isValidRealApkUrl(tempBanner.mobileAppInstallUrl) && (
                  <p className="text-[11px] text-emerald-400/90 font-medium">
                    ✓ External APK link configured (Google Drive / Dropbox links convert to direct downloads automatically).
                  </p>
                )}
                {!isValidRealApkUrl(tempBanner.mobileAppInstallUrl) && (
                  <p className="text-[11px] text-[#9da4b8]">
                    ℹ️ Even without an .apk link, users can install SUZIKA Call Pic directly to their home screen as a 1-click Web App (PWA).
                  </p>
                )}

                {apkUploadNotice && (
                  <p className={`text-[11px] font-semibold ${apkUploadNotice.startsWith('✓') ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {apkUploadNotice}
                  </p>
                )}
              </div>

              {/* Popup App Version & Custom Message */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] text-[#9da4b8] font-bold mb-1">
                    App Version Badge:
                  </label>
                  <input
                    type="text"
                    value={tempBanner.mobileAppVersion || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, mobileAppVersion: e.target.value })}
                    className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white"
                    placeholder="v2.4 (Android APK)"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-[#9da4b8] font-bold mb-1">
                    Popup Message:
                  </label>
                  <textarea
                    rows={2}
                    value={tempBanner.apkPopupMessage || ''}
                    onChange={(e) => setTempBanner({ ...tempBanner, apkPopupMessage: e.target.value })}
                    className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white"
                    placeholder="Install the official SUZIKA Call Pic Android App for the best experience..."
                  />
                </div>
              </div>

              {/* Ad Duration for Unlocking / Seen */}
              <div className="pt-2 border-t border-[#252a3d] text-xs">
                <label className="block text-[11px] text-[#ff80d5] font-bold mb-1">
                  🔞 Content Unlock Ad Duration:
                </label>
                <select
                  value={tempBanner.adDurationSeconds || 30}
                  onChange={(e) => setTempBanner({ ...tempBanner, adDurationSeconds: Number(e.target.value) })}
                  className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value={15}>15 Seconds (Fast Unlock)</option>
                  <option value={30}>30 Seconds (Recommended / Standard)</option>
                  <option value={45}>45 Seconds</option>
                  <option value={60}>60 Seconds / 1 Minute</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg"
            >
              <Save className="w-4 h-4" />
              <span>Save &amp; Update Live Settings</span>
            </button>

            {bannerSaveNotice && (
              <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs text-center border border-emerald-500/30 font-bold">
                ✓ Settings saved and synced live to all users!
              </div>
            )}
          </div>
        </form>
        </div>
      )}

      {/* SECTION 7: BACKUP & RESTORE */}
      {activeSection === 'backup' && (
        <div className="p-5 rounded-3xl bg-[#111522] border border-[#252a3d] space-y-4 animate-in fade-in">
          <div>
            <h2 className="font-display font-bold text-base text-white">Backup & Restore All Applet Data</h2>
            <p className="text-xs text-[#9da4b8]">Download your full 500 photo slots, videos, comments, and messages as a portable JSON file.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <button
              onClick={() => {
                soundFX.playSuccess();
                onExportData();
              }}
              className="p-4 rounded-2xl bg-[#151a2d] hover:bg-[#1e2540] border border-[#252a3d] flex flex-col items-center justify-center text-center gap-2"
            >
              <Download className="w-6 h-6 text-[#00d2ff]" />
              <strong className="text-sm text-white">Export Full Database (.json)</strong>
              <span className="text-xs text-[#9da4b8]">Save a local backup of your photos, comments, and settings</span>
            </button>

            <button
              onClick={() => importFileRef.current?.click()}
              className="p-4 rounded-2xl bg-[#151a2d] hover:bg-[#1e2540] border border-[#252a3d] flex flex-col items-center justify-center text-center gap-2"
            >
              <Upload className="w-6 h-6 text-[#ff35bb]" />
              <strong className="text-sm text-white">Import Backup (.json)</strong>
              <span className="text-xs text-[#9da4b8]">Restore your slots and comments from a previous file</span>
            </button>
            <input
              type="file"
              ref={importFileRef}
              accept=".json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>

          <div className="pt-4 border-t border-[#252a3d] flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-red-400 block">Factory Reset</span>
              <span className="text-[11px] text-[#9da4b8]">Restore original demo 500 slots and sample seed data</span>
            </div>
            <button
              onClick={() => {
                if (window.confirm('Reset everything to factory default? All custom uploads will be replaced.')) {
                  onResetData();
                  soundFX.playSuccess();
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold hover:bg-red-500/20"
            >
              Reset App Data
            </button>
          </div>
        </div>
      )}

      {/* SECTION: PRIVATE VIP GALLERIES & COIN RECHARGE MANAGER */}
      {activeSection === 'private' && (
        <div className="space-y-3.5 animate-in fade-in">
          {/* 1. Compact Global Free Play Control + Payment Toggle */}
          {(() => {
            const globalFreeSeconds = getGlobalFreePreviewSeconds(tempBanner);
            const isFreePreviewOn = globalFreeSeconds > 0 && tempBanner.privateFreePreviewEnabled !== false;
            const saveGlobalPreview = (seconds: number, enabled?: boolean) => {
              const cleanSec = Math.max(0, Math.floor(seconds));
              const nextEnabled = enabled !== undefined ? enabled : cleanSec > 0;
              const nextConfig: AppBannerConfig = {
                ...tempBanner,
                privateFreePreviewEnabled: nextEnabled,
                privateFreePreviewSeconds: cleanSec,
              };
              setTempBanner(nextConfig);
              onUpdateBannerConfig(nextConfig);
              soundFX.playSuccess();
              setFreePreviewSavedNotice(
                nextEnabled && cleanSec > 0
                  ? `✓ Global free preview ${cleanSec}s saved`
                  : '✓ Free preview disabled (0s)'
              );
              setTimeout(() => setFreePreviewSavedNotice(null), 3000);
            };

            return (
              <div className="p-3.5 rounded-2xl bg-[#111522] border border-[#252a3d] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#00d2ff]" />
                      <span>Global Free Play:</span>
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        saveGlobalPreview(isFreePreviewOn ? 0 : (globalFreeSeconds > 0 ? globalFreeSeconds : 2), !isFreePreviewOn)
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all ${
                        isFreePreviewOn
                          ? 'bg-emerald-500 text-black'
                          : 'bg-red-500 text-white'
                      }`}
                    >
                      {isFreePreviewOn ? `ON (${globalFreeSeconds}s)` : 'OFF (0s Lock)'}
                    </button>

                    <select
                      value={
                        (FREE_PREVIEW_PRESETS as readonly number[]).includes(globalFreeSeconds)
                          ? String(globalFreeSeconds)
                          : 'custom'
                      }
                      onChange={(e) => {
                        if (e.target.value !== 'custom') {
                          const v = Math.max(0, Math.floor(Number(e.target.value) || 0));
                          saveGlobalPreview(v, v > 0);
                        }
                      }}
                      className="bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2 py-1 text-[11px] font-bold text-white focus:outline-none focus:border-[#00d2ff]"
                    >
                      {FREE_PREVIEW_PRESETS.map((sec) => (
                        <option key={sec} value={String(sec)}>
                          {sec === 0 ? '0s (No Free)' : `${sec} seconds`}
                        </option>
                      ))}
                      {!(FREE_PREVIEW_PRESETS as readonly number[]).includes(globalFreeSeconds) && (
                        <option value="custom">{globalFreeSeconds}s (Custom)</option>
                      )}
                    </select>

                    <div className="flex items-center gap-1 bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2 py-0.5">
                      <input
                        type="number"
                        min={0}
                        max={600}
                        value={tempBanner.privateFreePreviewEnabled === false ? 0 : (tempBanner.privateFreePreviewSeconds ?? 2)}
                        onChange={(e) => {
                          const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                          setTempBanner({
                            ...tempBanner,
                            privateFreePreviewEnabled: val > 0,
                            privateFreePreviewSeconds: val,
                          });
                        }}
                        className="w-12 bg-transparent text-[11px] text-white font-mono text-center focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          saveGlobalPreview(
                            tempBanner.privateFreePreviewEnabled === false
                              ? 0
                              : tempBanner.privateFreePreviewSeconds ?? 2
                          )
                        }
                        className="px-2 py-0.5 rounded bg-[#00d2ff] text-black text-[10px] font-black"
                      >
                        Save
                      </button>
                    </div>

                    {onApplyGlobalFreePreviewToAll && (
                      <button
                        type="button"
                        disabled={isApplyingAllPreview || privateVideos.length === 0}
                        onClick={async () => {
                          setIsApplyingAllPreview(true);
                          try {
                            await onApplyGlobalFreePreviewToAll(globalFreeSeconds);
                            soundFX.playSuccess();
                            setFreePreviewSavedNotice(`✓ Set ${globalFreeSeconds}s on all ${privateVideos.length} videos!`);
                            setTimeout(() => setFreePreviewSavedNotice(null), 3000);
                          } finally {
                            setIsApplyingAllPreview(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/40 text-amber-300 text-[11px] font-bold disabled:opacity-50"
                      >
                        {isApplyingAllPreview ? 'Syncing...' : `Apply to All (${globalFreeSeconds}s)`}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {freePreviewSavedNotice && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                        {freePreviewSavedNotice}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        const nextBanner: AppBannerConfig = {
                          ...tempBanner,
                          hidePaymentNumbers: !Boolean(tempBanner.hidePaymentNumbers),
                        };
                        setTempBanner(nextBanner);
                        onUpdateBannerConfig(nextBanner);
                        setPaymentNumbersSaved(true);
                        setTimeout(() => setPaymentNumbersSaved(false), 2000);
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                        tempBanner.hidePaymentNumbers
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 hover:bg-amber-500/30'
                          : 'bg-[#151a2d] border-[#252a3d] text-[#9da4b8] hover:text-white'
                      }`}
                      title="When ON, payment numbers are hidden from users until they send a request and you approve it"
                    >
                      {tempBanner.hidePaymentNumbers ? (
                        <EyeOff className="w-3 h-3 text-amber-300" />
                      ) : (
                        <Eye className="w-3 h-3 text-emerald-400" />
                      )}
                      <span>
                        {tempBanner.hidePaymentNumbers ? 'Numbers: Hidden (Request Only)' : 'Numbers: Visible'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        setShowPrivatePaymentSettings((v) => !v);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#151a2d] hover:bg-[#1e2540] border border-[#252a3d] text-[11px] font-bold text-[#ff8ce4] flex items-center gap-1"
                    >
                      <Coins className="w-3 h-3 text-amber-400" />
                      <span>{showPrivatePaymentSettings ? 'Hide Payment Setup' : 'Payment Numbers Setup'}</span>
                    </button>
                  </div>
                </div>

                {/* Collapsible Payment Numbers Row */}
                {showPrivatePaymentSettings && (
                  <div className="pt-2.5 border-t border-[#252a3d] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0b0e18] border border-[#252a3d]">
                      <div>
                        <div className="text-xs font-bold text-white flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-amber-300" />
                          <span>Hide Payment Numbers from Users (Request-to-Unlock Mode)</span>
                        </div>
                        <p className="text-[11px] text-[#9da4b8]">
                          When enabled, users must send a Payment Number Request before seeing your bKash, Nagad, or Rocket number.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          const nextBanner: AppBannerConfig = {
                            ...tempBanner,
                            hidePaymentNumbers: !Boolean(tempBanner.hidePaymentNumbers),
                          };
                          setTempBanner(nextBanner);
                          onUpdateBannerConfig(nextBanner);
                          setPaymentNumbersSaved(true);
                          setTimeout(() => setPaymentNumbersSaved(false), 2000);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black border transition-colors cursor-pointer shrink-0 ${
                          tempBanner.hidePaymentNumbers
                            ? 'bg-amber-500 text-black border-amber-300'
                            : 'bg-[#151a2d] text-[#9da4b8] border-[#252a3d] hover:text-white'
                        }`}
                      >
                        {tempBanner.hidePaymentNumbers ? 'Hidden: ON' : 'Hidden: OFF'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                      <div>
                        <label className="block text-[10px] font-bold text-[#ff6eb2] mb-1">bKash</label>
                        <input
                          type="tel"
                          value={tempBanner.bkashNumber ?? ''}
                          onChange={(e) => setTempBanner({ ...tempBanner, bkashNumber: e.target.value })}
                          placeholder="01XXXXXXXXX"
                          className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-[#fdba74] mb-1">Nagad</label>
                        <input
                          type="tel"
                          value={tempBanner.nagadNumber ?? ''}
                          onChange={(e) => setTempBanner({ ...tempBanner, nagadNumber: e.target.value })}
                          placeholder="01XXXXXXXXX"
                          className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-[#d8b4fe] mb-1">Rocket</label>
                        <input
                          type="tel"
                          value={tempBanner.rocketNumber ?? ''}
                          onChange={(e) => setTempBanner({ ...tempBanner, rocketNumber: e.target.value })}
                          placeholder="01XXXXXXXXX"
                          className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-amber-300 mb-1">Default Coins</label>
                        <input
                          type="number"
                          min={1}
                          value={tempBanner.defaultPrivateVideoCoins ?? 50}
                          onChange={(e) =>
                            setTempBanner({ ...tempBanner, defaultPrivateVideoCoins: Math.max(1, Number(e.target.value) || 50) })
                          }
                          className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playSuccess();
                          onUpdateBannerConfig(tempBanner);
                          setPaymentNumbersSaved(true);
                          setTimeout(() => setPaymentNumbersSaved(false), 2500);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold flex items-center justify-center gap-1"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{paymentNumbersSaved ? '✓ Saved!' : 'Save'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* 1B. Payment Number Requests (Shown when users request a hidden bKash/Nagad/Rocket number) */}
          {paymentNumberRequests.length === 0 ? (
            <div className="px-3.5 py-2 rounded-2xl bg-[#111522] border border-[#252a3d] flex items-center justify-between text-xs text-[#9da4b8]">
              <span className="flex items-center gap-1.5 font-bold text-white">
                <Phone className="w-3.5 h-3.5 text-[#00d2ff]" />
                <span>Payment Number Requests (0)</span>
              </span>
              <span className="text-[11px]">
                {tempBanner.hidePaymentNumbers ? 'Hidden mode active — waiting for requests' : 'Numbers are currently public'}
              </span>
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-[#111522] border border-[#00d2ff]/35 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-xs text-white flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#00d2ff]" />
                  <span>Payment Number Requests ({paymentNumberRequests.length})</span>
                </h3>
                {pendingNumberRequestCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#00d2ff]/20 border border-[#00d2ff]/40 text-[#7ce7ff] text-[10px] font-bold">
                    {pendingNumberRequestCount} Pending
                  </span>
                )}
              </div>

              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {paymentNumberRequests.map((req) => {
                  const defaultNumForMethod =
                    req.method === 'bkash'
                      ? (tempBanner.bkashNumber || '').trim()
                      : req.method === 'nagad'
                      ? (tempBanner.nagadNumber || '').trim()
                      : (tempBanner.rocketNumber || '').trim();
                  const draftNum =
                    customNumDrafts[req.id] !== undefined ? customNumDrafts[req.id] : defaultNumForMethod;
                  const feedback = numReqFeedback?.id === req.id ? numReqFeedback : null;

                  return (
                    <div
                      key={req.id}
                      className="p-2.5 rounded-xl bg-[#0b0e18] border border-[#252a3d] flex flex-col gap-2"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-bold text-white">{req.userName}</span>
                            <span className="font-mono text-emerald-300 text-[11px]">{req.userPhone}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#ff35bb]/20 text-[#ff8ce4] text-[10px] font-black uppercase">
                              {req.method}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 text-[10px] font-bold">
                              {req.coins} Coins (৳{req.amountBdt})
                            </span>
                            <span className="text-[10px] text-[#9da4b8]">{req.createdAt}</span>
                          </div>
                        </div>

                        {req.status === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <input
                              type="tel"
                              value={draftNum}
                              onChange={(e) =>
                                setCustomNumDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                              }
                              placeholder={`Enter ${req.method.toUpperCase()} #`}
                              className="w-32 bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-lg px-2 py-1 text-[11px] text-white font-mono focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await onApprovePaymentNumberRequest?.(req, draftNum);
                                if (res && !res.ok) {
                                  soundFX.playPop();
                                  setNumReqFeedback({
                                    id: req.id,
                                    text: res.error || 'Enter a valid payment number first.',
                                    isError: true,
                                  });
                                } else {
                                  soundFX.playSuccess();
                                  setNumReqFeedback({
                                    id: req.id,
                                    text: `Sent ${draftNum} to user`,
                                  });
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[11px] font-black cursor-pointer"
                            >
                              Send Number
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                soundFX.playPop();
                                onRejectPaymentNumberRequest?.(req);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-500/20 text-red-300 border border-red-500/40 text-[11px] font-bold cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 shrink-0">
                            {req.status === 'approved' && req.approvedNumber && (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-[11px] font-bold">
                                Sent: {req.approvedNumber}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                req.status === 'approved' ? 'text-emerald-300' : 'text-red-300'
                              }`}
                            >
                              {req.status === 'approved' ? 'Approved ✓' : 'Rejected'}
                            </span>
                          </div>
                        )}
                      </div>

                      {feedback && (
                        <div
                          className={`text-[11px] ${
                            feedback.isError ? 'text-red-300' : 'text-emerald-300'
                          }`}
                        >
                          {feedback.text}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. Compact Coin Recharge Requests (Slim 1-line when empty, full queue when active) */}
          {coinRechargeRequests.length === 0 ? (
            <div className="px-3.5 py-2 rounded-2xl bg-[#111522] border border-[#252a3d] flex items-center justify-between text-xs text-[#9da4b8]">
              <span className="flex items-center gap-1.5 font-bold text-white">
                <Coins className="w-3.5 h-3.5 text-amber-400" />
                <span>Coin Recharge Requests (0)</span>
              </span>
              <span className="text-[11px]">No requests yet</span>
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-[#111522] border border-[#252a3d] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-xs text-white flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Coin Recharge Requests ({coinRechargeRequests.length})</span>
                </h3>
                {pendingRechargeCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                    {pendingRechargeCount} Pending
                  </span>
                )}
              </div>

              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {coinRechargeRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-2.5 rounded-xl bg-[#0b0e18] border border-[#252a3d] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {req.screenshotUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            soundFX.playPop();
                            setRechargeScreenshotPreview(req.screenshotUrl || null);
                          }}
                          className="shrink-0 rounded-lg overflow-hidden border border-[#00d2ff]/40 cursor-pointer"
                          title="View Screenshot"
                        >
                          <img src={req.screenshotUrl} alt="Proof" className="w-10 h-10 object-cover" />
                        </button>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-bold text-white">{req.userName}</span>
                          <span className="font-mono text-emerald-300 text-[11px]">{req.userPhone}</span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 text-[10px] font-black">
                            +{req.coins} Coins (৳{req.amountBdt})
                          </span>
                          <span className="text-[10px] text-[#00d2ff] font-mono">Trx: {req.trxId}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {req.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playSuccess();
                              onApproveRechargeRequest?.(req);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black text-[11px] font-black"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playPop();
                              onRejectRechargeRequest?.(req);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-red-500/20 text-red-300 border border-red-500/40 text-[11px] font-bold"
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            req.status === 'approved' ? 'text-emerald-300' : 'text-red-300'
                          }`}
                        >
                          {req.status === 'approved' ? 'Approved ✓' : 'Rejected'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {rechargeScreenshotPreview && (
            <div
              onClick={() => setRechargeScreenshotPreview(null)}
              className="fixed inset-0 z-[400] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative max-w-md w-full bg-[#111522] border border-[#252a3d] rounded-2xl p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Payment Screenshot</span>
                  <button
                    type="button"
                    onClick={() => setRechargeScreenshotPreview(null)}
                    className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                    aria-label="Close screenshot preview"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <img
                  src={rechargeScreenshotPreview}
                  alt="Recharge Proof Full"
                  className="w-full max-h-[75vh] object-contain rounded-xl bg-black"
                />
              </div>
            </div>
          )}

          {/* 3. Collapsible Compact Private Video Upload Bar */}
          <div className="rounded-2xl bg-[#111522] border border-[#ff35bb]/35 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                setShowPrivateUploadForm((v) => !v);
              }}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#161b2e] transition-colors"
            >
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#ff35bb]" />
                <span className="font-bold text-xs text-white">Upload New Private Video (Max 500 MB / Batch)</span>
              </div>
              <span className="px-2 py-0.5 rounded-lg bg-[#ff35bb]/20 text-[#ff8ce4] text-[10px] font-bold">
                {showPrivateUploadForm ? 'Close ▲' : 'Upload ▼'}
              </span>
            </button>

            {showPrivateUploadForm && (
              <div className="p-3.5 pt-2 border-t border-[#252a3d] space-y-3">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!onAddPrivateVideo) return;

                    const urlLines = privateUrlInput
                      .split('\n')
                      .map((l) => l.trim())
                      .filter((l) => l.startsWith('http://') || l.startsWith('https://'));

                    if (privateSelectedFiles.length === 0 && urlLines.length === 0) {
                      setPrivateUploadStatus('Select at least one video file or enter a video URL.');
                      return;
                    }

                    const targetGalleries =
                      selectedPrivateGalleries.length > 0 ? selectedPrivateGalleries : (['Global Adult'] as PrivateGalleryName[]);
                    const primaryGallery = targetGalleries[0];
                    const coinCost = Math.max(1, Number(privateCoinPrice) || bannerConfig.defaultPrivateVideoCoins || 50);
                    let nextSlot = privateVideos.reduce((m, v) => Math.max(m, v.slotNumber || 0), 0) + 1;
                    const totalToUpload = privateSelectedFiles.length + urlLines.length;
                    let uploadedCount = 0;

                    try {
                      setIsUploadingPrivateVideo(true);
                      let failedCount = 0;
                      let lastErr = '';

                      if (privateSelectedFiles.length > 0) {
                        const startFileSlot = nextSlot;
                        nextSlot += privateSelectedFiles.length;
                        const CONCURRENCY = Math.min(4, privateSelectedFiles.length);
                        let nextIdx = 0;
                        let processedFiles = 0;

                        setPrivateUploadStatus(`Uploading (${privateSelectedFiles.length} files)...`);

                        const runFileWorker = async () => {
                          while (true) {
                            const idx = nextIdx++;
                            if (idx >= privateSelectedFiles.length) break;

                            const file = privateSelectedFiles[idx];
                            const currentNum = idx + 1;
                            const assignedSlot = startFileSlot + idx;

                            try {
                              const pvId = `priv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
                              let finalVideoUrl = '';
                              let finalThumbUrl = '';
                              let durationStr = '0:30';
                              let isCloudChunked = false;
                              let cloudChunkCount: number | undefined;
                              let fileSizeBytes: number | undefined;

                              if (file.size <= 80 * 1024 * 1024) {
                                saveLocalVideoBlob(pvId, file).catch(() => {});
                              }

                              const metaPromise = extractVideoMeta(file, 2500).catch(() => null);
                              const uploadPromise =
                                file.size <= MAX_INLINE_VIDEO_BYTES
                                  ? blobToDataUrl(file).then((url) => ({
                                      url,
                                      isChunked: false,
                                      totalChunks: undefined as number | undefined,
                                      sizeBytes: file.size,
                                    }))
                                  : uploadVideoToFirestoreChunks(
                                      pvId,
                                      file,
                                      file.name,
                                      (pct, msg) =>
                                        setPrivateUploadStatus(
                                          `(${processedFiles}/${totalToUpload}) #${assignedSlot}: ${msg} (${pct}%)`
                                        ),
                                      6
                                    ).then((res) => ({
                                      url: res.streamUrl,
                                      isChunked: res.totalChunks > 0,
                                      totalChunks: res.totalChunks > 0 ? res.totalChunks : undefined,
                                      sizeBytes: res.sizeBytes,
                                    }));

                              const [meta, upRes] = await Promise.all([metaPromise, uploadPromise]);
                              if (meta) {
                                durationStr = meta.durationStr || '0:30';
                                finalThumbUrl =
                                  meta.thumbnailUrl && !meta.thumbnailUrl.startsWith('blob:') ? meta.thumbnailUrl : '';
                              }
                              finalVideoUrl = upRes.url;
                              isCloudChunked = upRes.isChunked;
                              cloudChunkCount = upRes.totalChunks;
                              fileSizeBytes = upRes.sizeBytes;

                              const cleanFileTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ').trim();
                              const resolvedTitle =
                                privateTitle.trim()
                                  ? totalToUpload > 1
                                    ? `${privateTitle.trim()} #${currentNum}`
                                    : privateTitle.trim()
                                  : cleanFileTitle || `${primaryGallery} VIP #${assignedSlot}`;

                              const customFreeSeconds =
                                privateFreePreviewDraft !== 'default'
                                  ? Math.max(0, Math.floor(Number(privateFreePreviewDraft) || 0))
                                  : undefined;

                              const newPv: PrivateVideoItem = {
                                id: pvId,
                                title: resolvedTitle,
                                gallery: primaryGallery,
                                galleries: targetGalleries,
                                videoUrl: finalVideoUrl,
                                thumbnailUrl: finalThumbUrl,
                                fallbackGradient: 'linear-gradient(135deg, #ff35bb, #8b4dff)',
                                duration: durationStr,
                                coinPrice: coinCost,
                                ...(customFreeSeconds !== undefined ? { freePreviewSeconds: customFreeSeconds } : {}),
                                views: 1,
                                likes: 0,
                                author: 'SUZIKA VIP',
                                slotNumber: assignedSlot,
                                createdAt: 'Just now',
                                createdAtMs: Date.now() + idx,
                                isCloudChunked,
                                ...(cloudChunkCount !== undefined ? { cloudChunkCount } : {}),
                                ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
                                videoType: 'direct',
                              };

                              await onAddPrivateVideo(newPv);
                              uploadedCount++;
                            } catch (itemErr: any) {
                              failedCount++;
                              lastErr = itemErr?.message || 'Could not process file';
                            }

                            processedFiles++;
                            setPrivateUploadStatus(`${processedFiles}/${privateSelectedFiles.length} completed`);
                          }
                        };

                        await Promise.all(Array.from({ length: CONCURRENCY }, () => runFileWorker()));
                      }

                      if (failedCount > 0 && uploadedCount === 0) {
                        setPrivateUploadStatus(lastErr || 'Video upload failed.');
                        return;
                      }

                      for (let uIdx = 0; uIdx < urlLines.length; uIdx++) {
                        const url = urlLines[uIdx];
                        const currentNum = privateSelectedFiles.length + uIdx + 1;
                        const pvId = `priv-${Date.now()}-url-${uIdx}-${Math.random().toString(36).slice(2, 6)}`;
                        const resolvedTitle = privateTitle.trim()
                          ? totalToUpload > 1
                            ? `${privateTitle.trim()} #${currentNum}`
                            : privateTitle.trim()
                          : `${primaryGallery} VIP #${nextSlot}`;

                        const customFreeSeconds =
                          privateFreePreviewDraft !== 'default'
                            ? Math.max(0, Math.floor(Number(privateFreePreviewDraft) || 0))
                            : undefined;

                        const newPv: PrivateVideoItem = {
                          id: pvId,
                          title: resolvedTitle,
                          gallery: primaryGallery,
                          galleries: targetGalleries,
                          videoUrl: url,
                          thumbnailUrl: '',
                          fallbackGradient: 'linear-gradient(135deg, #ff35bb, #8b4dff)',
                          duration: '0:30',
                          coinPrice: coinCost,
                          ...(customFreeSeconds !== undefined ? { freePreviewSeconds: customFreeSeconds } : {}),
                          views: 1,
                          likes: 0,
                          author: 'SUZIKA VIP',
                          slotNumber: nextSlot++,
                          createdAt: 'Just now',
                          createdAtMs: Date.now() + currentNum,
                          isCloudChunked: false,
                          videoType: url.includes('youtu') ? 'youtube' : 'direct',
                        };

                        await onAddPrivateVideo(newPv);
                        uploadedCount++;
                      }

                      soundFX.playSuccess();
                      setPrivateTitle('');
                      setPrivateUrlInput('');
                      setPrivateSelectedFiles([]);
                      setPrivateUploadStatus(`✓ ${uploadedCount} video(s) published!`);
                      setTimeout(() => setPrivateUploadStatus(null), 3500);
                    } catch (err: any) {
                      setPrivateUploadStatus(err?.message || 'Upload failed.');
                    } finally {
                      setIsUploadingPrivateVideo(false);
                    }
                  }}
                  className="space-y-2.5"
                >
                  {/* Gallery Chips + All Select */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleAllPrivateGalleries}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${
                        isAllGalleriesSelected
                          ? 'bg-emerald-500 text-black'
                          : 'bg-[#ff35bb]/20 text-[#ff8ce4] border border-[#ff35bb]/40'
                      }`}
                    >
                      {isAllGalleriesSelected ? '✓ All' : 'All Select'}
                    </button>
                    {PRIVATE_GALLERIES.map((g) => {
                      const checked = selectedPrivateGalleries.includes(g.id);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => toggleOnePrivateGallery(g.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                            checked
                              ? 'bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] border-transparent text-white'
                              : 'bg-[#0b0e18] border-[#252a3d] text-[#9da4b8]'
                          }`}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Title, Coin, Free Time Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={privateTitle}
                      onChange={(e) => setPrivateTitle(e.target.value)}
                      placeholder="Title (uses filename if blank)"
                      className="bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#ff35bb]"
                    />
                    <div className="flex items-center gap-1.5 bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2.5 py-1.5">
                      <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="text-[11px] text-[#9da4b8]">Coin:</span>
                      <input
                        type="number"
                        min={1}
                        value={privateCoinPrice}
                        onChange={(e) => setPrivateCoinPrice(e.target.value)}
                        className="w-full bg-transparent text-xs text-amber-300 font-mono font-bold focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2.5 py-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#00d2ff] shrink-0" />
                      <span className="text-[11px] text-[#9da4b8]">Free:</span>
                      <select
                        value={privateFreePreviewDraft}
                        onChange={(e) => setPrivateFreePreviewDraft(e.target.value)}
                        className="w-full bg-transparent text-xs text-white font-bold focus:outline-none"
                      >
                        <option value="default" className="bg-[#0b0e18]">
                          Global ({getGlobalFreePreviewSeconds(tempBanner)}s)
                        </option>
                        {FREE_PREVIEW_PRESETS.map((sec) => (
                          <option key={sec} value={String(sec)} className="bg-[#0b0e18]">
                            {sec === 0 ? '0s (Lock)' : `${sec}s`}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* File Picker + URL Paste */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <input
                        type="file"
                        accept="video/*"
                        multiple
                        id="admin-private-video-file"
                        className="hidden"
                        onChange={(e) => {
                          const files = e.target.files ? Array.from(e.target.files) : [];
                          if (files.length > 0) {
                            setPrivateSelectedFiles((prev) => [...prev, ...files]);
                          }
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => document.getElementById('admin-private-video-file')?.click()}
                        className="w-full px-3 py-2.5 rounded-xl bg-[#0b0e18] hover:bg-[#151a2d] border border-dashed border-[#ff35bb]/60 text-xs text-white font-bold flex items-center justify-center gap-2"
                      >
                        <Upload className="w-4 h-4 text-[#ff35bb]" />
                        <span>
                          {privateSelectedFiles.length > 0
                            ? `${privateSelectedFiles.length} file(s) selected (+ more)`
                            : 'Select Videos (Max 500 MB · Ctrl+A)'}
                        </span>
                      </button>
                    </div>

                    <textarea
                      rows={1}
                      value={privateUrlInput}
                      onChange={(e) => setPrivateUrlInput(e.target.value)}
                      placeholder="Or paste video links (one URL per line)"
                      className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-2.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#ff35bb]"
                    />
                  </div>

                  {privateUploadStatus && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-[#00d2ff]/15 text-[#8ce8ff] text-xs">
                      {privateUploadStatus}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="submit"
                      disabled={isUploadingPrivateVideo}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isUploadingPrivateVideo ? 'Uploading...' : 'Publish Videos'}</span>
                    </button>

                    {videos.length > 0 && onAddPrivateVideo && (
                      <button
                        type="button"
                        onClick={() => setShowPromotePublicForm((v) => !v)}
                        className="text-[11px] font-bold text-amber-300 hover:underline"
                      >
                        {showPromotePublicForm ? 'Hide Public List' : '+ Move from Public Videos'}
                      </button>
                    )}
                  </div>
                </form>

                {showPromotePublicForm && videos.length > 0 && onAddPrivateVideo && (
                  <div className="pt-2.5 border-t border-[#252a3d] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#cbd5e1]">
                        Public Videos ({selectedPromoteVideoIds.length}/{videos.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPromoteVideoIds(
                            selectedPromoteVideoIds.length === videos.length ? [] : videos.map((v) => v.id)
                          )
                        }
                        className="text-[11px] font-bold text-amber-300"
                      >
                        {selectedPromoteVideoIds.length === videos.length ? 'Deselect All' : 'Select All'}
                      </button>
                    </div>
                    <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1">
                      {videos.map((v) => {
                        const checked = selectedPromoteVideoIds.includes(v.id);
                        return (
                          <label
                            key={v.id}
                            className={`flex items-center gap-2 px-2 py-1 rounded-lg border text-[11px] cursor-pointer ${
                              checked ? 'bg-[#ff35bb]/15 border-[#ff35bb] text-white' : 'bg-[#0b0e18] border-[#252a3d] text-[#9da4b8]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedPromoteVideoIds((prev) =>
                                  prev.includes(v.id) ? prev.filter((id) => id !== v.id) : [...prev, v.id]
                                )
                              }
                              className="accent-[#ff35bb]"
                            />
                            <span className="truncate">#{v.slotNumber} — {v.title}</span>
                          </label>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      disabled={selectedPromoteVideoIds.length === 0}
                      onClick={async () => {
                        const targetGalleries =
                          selectedPrivateGalleries.length > 0 ? selectedPrivateGalleries : (['Global Adult'] as PrivateGalleryName[]);
                        const primaryGallery = targetGalleries[0];
                        let nextSlot = privateVideos.reduce((m, v) => Math.max(m, v.slotNumber || 0), 0) + 1;
                        let added = 0;
                        const customFreeSeconds =
                          privateFreePreviewDraft !== 'default'
                            ? Math.max(0, Math.floor(Number(privateFreePreviewDraft) || 0))
                            : undefined;

                        for (const vidId of selectedPromoteVideoIds) {
                          const src = videos.find((v) => v.id === vidId);
                          if (!src) continue;
                          await onAddPrivateVideo({
                            id: `priv-${Date.now()}-${added}`,
                            title: src.title,
                            gallery: primaryGallery,
                            galleries: targetGalleries,
                            videoUrl: src.videoUrl,
                            thumbnailUrl: src.thumbnailUrl,
                            fallbackGradient: src.fallbackGradient,
                            duration: src.duration,
                            coinPrice: Math.max(1, Number(privateCoinPrice) || 50),
                            ...(customFreeSeconds !== undefined ? { freePreviewSeconds: customFreeSeconds } : {}),
                            views: 1,
                            likes: 0,
                            author: src.author,
                            slotNumber: nextSlot++,
                            createdAt: 'Just now',
                            createdAtMs: Date.now() + added,
                            isCloudChunked: src.isCloudChunked,
                            ...(src.cloudChunkCount !== undefined ? { cloudChunkCount: src.cloudChunkCount } : {}),
                            ...(src.fileSizeBytes !== undefined ? { fileSizeBytes: src.fileSizeBytes } : {}),
                            videoType: src.videoType,
                          });
                          added++;
                        }
                        soundFX.playSuccess();
                        setSelectedPromoteVideoIds([]);
                        setShowPromotePublicForm(false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 text-black text-[11px] font-black disabled:opacity-40"
                    >
                      Move {selectedPromoteVideoIds.length} Selected to Private
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4. Private Videos List (Main Workspace with Inline Free Time & Coin Controls) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-white">Uploaded Private Videos ({privateVideos.length})</h3>
              {serialBatchNotice && (
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-bold">
                  {serialBatchNotice}
                </span>
              )}
            </div>

            {privateVideos.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#111522] border border-[#252a3d] text-center text-xs text-[#9da4b8]">
                No private videos have been added yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {/* Compact 1-Line Serial / Selection Batch Bar */}
                {onBatchUpdatePrivateVideosPreviewSeconds && (
                  <div className="p-2.5 rounded-xl bg-[#111522] border border-[#252a3d] flex flex-wrap items-center gap-2 text-xs">
                    {selectedPrivateVideoIds.length > 0 ? (
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-1 rounded-lg bg-[#ff35bb]/20 text-[#ff8ce4] text-[11px] font-bold">
                          {selectedPrivateVideoIds.length} selected
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedPrivateVideoIds([])}
                          className="text-[10px] text-red-300 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] text-[#9da4b8] font-bold">Serial:</span>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, privateVideos.length)}
                          value={serialFromInput}
                          onChange={(e) => setSerialFromInput(e.target.value)}
                          className="w-12 bg-[#0b0e18] border border-[#252a3d] rounded-lg px-1.5 py-1 text-[11px] text-white font-mono text-center focus:outline-none"
                        />
                        <span className="text-[11px] text-[#9da4b8]">–</span>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, privateVideos.length)}
                          value={serialToInput}
                          onChange={(e) => setSerialToInput(e.target.value)}
                          className="w-12 bg-[#0b0e18] border border-[#252a3d] rounded-lg px-1.5 py-1 text-[11px] text-white font-mono text-center focus:outline-none"
                        />
                      </div>
                    )}

                    <select
                      value={
                        serialBatchSeconds === 'default' ||
                        FREE_PREVIEW_PRESETS.some((s) => String(s) === serialBatchSeconds)
                          ? serialBatchSeconds
                          : 'custom'
                      }
                      onChange={(e) => {
                        if (e.target.value !== 'custom') setSerialBatchSeconds(e.target.value);
                      }}
                      className="bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2 py-1 text-[11px] text-white font-bold focus:outline-none"
                    >
                      <option value="default">Default</option>
                      {FREE_PREVIEW_PRESETS.map((sec) => (
                        <option key={sec} value={String(sec)}>
                          {sec === 0 ? '0s (Lock)' : `${sec}s`}
                        </option>
                      ))}
                      {serialBatchSeconds !== 'default' &&
                        !FREE_PREVIEW_PRESETS.some((s) => String(s) === serialBatchSeconds) && (
                          <option value="custom">{serialBatchSeconds}s</option>
                        )}
                    </select>

                    <input
                      type="number"
                      min={0}
                      max={600}
                      value={serialBatchSeconds === 'default' ? '' : serialBatchSeconds}
                      onChange={(e) =>
                        setSerialBatchSeconds(
                          e.target.value === '' ? 'default' : String(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                        )
                      }
                      placeholder="Seconds"
                      className="w-16 bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2 py-1 text-[11px] text-[#00d2ff] font-mono text-center focus:outline-none"
                    />

                    <input
                      type="number"
                      min={1}
                      value={serialBatchCoins}
                      onChange={(e) => setSerialBatchCoins(e.target.value)}
                      placeholder="Coin (Optional)"
                      className="w-28 bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2 py-1 text-[11px] text-amber-300 font-mono text-center focus:outline-none"
                    />

                    <button
                      type="button"
                      disabled={isApplyingSerialBatch}
                      onClick={async () => {
                        let targetIds: string[] = [];
                        let label = '';
                        if (selectedPrivateVideoIds.length > 0) {
                          targetIds = selectedPrivateVideoIds;
                          label = `${targetIds.length} videos`;
                        } else {
                          const fromIdx = Math.max(1, Math.floor(Number(serialFromInput) || 1));
                          const toIdx = Math.max(fromIdx, Math.floor(Number(serialToInput) || fromIdx));
                          targetIds = privateVideos.slice(fromIdx - 1, toIdx).map((v) => v.id);
                          label = `#${fromIdx}–#${Math.min(toIdx, privateVideos.length)}`;
                        }
                        if (targetIds.length === 0) return;

                        const nextSec =
                          serialBatchSeconds === 'default'
                            ? undefined
                            : Math.max(0, Math.floor(Number(serialBatchSeconds) || 0));
                        const nextCoin =
                          serialBatchCoins.trim() !== ''
                            ? Math.max(1, Math.floor(Number(serialBatchCoins) || 1))
                            : undefined;

                        setIsApplyingSerialBatch(true);
                        try {
                          await onBatchUpdatePrivateVideosPreviewSeconds(targetIds, nextSec, nextCoin);
                          soundFX.playSuccess();
                          setSelectedPrivateVideoIds([]);
                          setSerialBatchNotice(`✓ ${label} Synced!`);
                          setTimeout(() => setSerialBatchNotice(null), 3000);
                        } finally {
                          setIsApplyingSerialBatch(false);
                        }
                      }}
                      className="px-3 py-1 rounded-lg bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-[11px] font-extrabold disabled:opacity-50 ml-auto"
                    >
                      {isApplyingSerialBatch ? 'Syncing...' : 'Batch Save'}
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                  {privateVideos.slice(0, visibleAdminPrivate).map((pv, idx) => (
                    <AdminPrivateVideoCard
                      key={pv.id}
                      video={pv}
                      serialIndex={idx + 1}
                      globalFreeSeconds={getGlobalFreePreviewSeconds(tempBanner)}
                      isSelected={selectedPrivateVideoIds.includes(pv.id)}
                      onToggleSelect={(id) =>
                        setSelectedPrivateVideoIds((prev) =>
                          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                        )
                      }
                      onPlay={onPlayPrivateVideo}
                      onEdit={(pv) => setEditingPrivateVideo({ ...pv })}
                      onUpdate={onUpdatePrivateVideo}
                      onDelete={onDeletePrivateVideo}
                    />
                  ))}
                </div>

                <AutoScrollSentinel
                  hasMore={privateVideos.length > visibleAdminPrivate}
                  onLoadMore={() => setVisibleAdminPrivate((c) => Math.min(privateVideos.length, c + 30))}
                  label="Loading more private videos automatically..."
                  remainingCount={Math.max(0, privateVideos.length - visibleAdminPrivate)}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* EDIT PHOTO MODAL */}
      {editingPhoto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-[#111522] border border-[#252a3d] rounded-2xl p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#252a3d]">
              <h3 className="font-bold text-base text-white">
                Edit Slot #{String(editingPhoto.slotNumber).padStart(3, '0')}
              </h3>
              <button
                onClick={() => setEditingPhoto(null)}
                className="w-7 h-7 rounded-full bg-[#161a2b] text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                soundFX.playSuccess();
                setBrokenPhotoIds((prev) => {
                  const next = new Set(prev);
                  next.delete(editingPhoto.id);
                  return next;
                });
                onEditPhoto(editingPhoto);
                setEditingPhoto(null);
              }}
              className="space-y-3 mt-4"
            >
              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editingPhoto.title}
                  onChange={(e) => setEditingPhoto({ ...editingPhoto, title: e.target.value })}
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Image URL or Browse Device</label>
                <div className="flex gap-2 mb-2">
                  <input
                    type="file"
                    accept="image/*"
                    id="admin-photo-replace"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file || !editingPhoto) return;
                      try {
                        const prepared = await preparePhotoForUpload(editingPhoto.id, file);
                        setEditingPhoto({
                          ...editingPhoto,
                          imageUrl: prepared.imageUrl,
                          hasOriginalFile: prepared.hasOriginalFile,
                          originalWidth: prepared.originalWidth,
                          originalHeight: prepared.originalHeight,
                          originalSizeBytes: prepared.originalSizeBytes,
                          originalMimeType: prepared.originalMimeType,
                        });
                        soundFX.playSuccess();
                      } catch (err) {
                        console.warn('Could not process photo:', err);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => document.getElementById('admin-photo-replace')?.click()}
                    className="px-3 py-1.5 rounded-xl bg-[#1b2138] hover:bg-[#252d4c] text-white text-xs font-medium border border-[#252a3d] flex items-center gap-1.5 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#ff35bb]" />
                    <span>Browse from device</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={editingPhoto.imageUrl}
                  onChange={(e) => setEditingPhoto({ ...editingPhoto, imageUrl: e.target.value })}
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-[#d5cce7] mb-1">Category</label>
                  <select
                    value={editingPhoto.category}
                    onChange={(e) => setEditingPhoto({ ...editingPhoto, category: e.target.value as CategoryType })}
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#d5cce7] mb-1">Author</label>
                  <input
                    type="text"
                    value={editingPhoto.author}
                    onChange={(e) => setEditingPhoto({ ...editingPhoto, author: e.target.value })}
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              {(() => {
                const editPhotoBlurMode = getAdminPhotoBlurMode(editingPhoto, bannerConfig);
                const editCoinPrice = getMediaCoinPrice(editingPhoto, bannerConfig);
                return (
                  <div className="p-3 rounded-xl bg-[#0b0e18] border border-[#252a3d] space-y-2.5">
                    <span className="text-xs font-bold text-white block">Blur &amp; Lock Control</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          setEditingPhoto({ ...editingPhoto, blurMode: 'none', isLocked: false });
                        }}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                          editPhotoBlurMode === 'none'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60'
                            : 'bg-[#151a2d] text-[#9da4b8] border-[#252a3d]'
                        }`}
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          setEditingPhoto({ ...editingPhoto, blurMode: 'blur', isLocked: false });
                        }}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                          editPhotoBlurMode === 'blur'
                            ? 'bg-[#ff35bb]/25 text-[#ff9ce0] border-[#ff35bb]/60'
                            : 'bg-[#151a2d] text-[#9da4b8] border-[#252a3d]'
                        }`}
                      >
                        Blur Only
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          setEditingPhoto({
                            ...editingPhoto,
                            blurMode: 'coin',
                            isLocked: true,
                            coinPrice: editCoinPrice,
                          });
                        }}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                          editPhotoBlurMode === 'coin'
                            ? 'bg-amber-500/25 text-amber-300 border-amber-400/60'
                            : 'bg-[#151a2d] text-[#9da4b8] border-[#252a3d]'
                        }`}
                      >
                        Coin Lock
                      </button>
                    </div>

                    {editPhotoBlurMode === 'coin' && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-amber-300 font-semibold">Unlock Coins:</span>
                        <input
                          type="number"
                          min={1}
                          value={editingPhoto.coinPrice ?? editCoinPrice}
                          onChange={(e) =>
                            setEditingPhoto({
                              ...editingPhoto,
                              blurMode: 'coin',
                              isLocked: true,
                              coinPrice: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-24 bg-[#151a2d] border border-amber-500/40 rounded-lg px-2.5 py-1 text-xs font-bold text-amber-300 text-right"
                        />
                      </div>
                    )}
                  </div>
                );
              })()}

              <button
                type="submit"
                onClick={() => {
                  const mode = getAdminPhotoBlurMode(editingPhoto, bannerConfig);
                  if (mode !== 'none') {
                    revokeMediaUnlock(editingPhoto.id);
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold mt-2"
              >
                Save Changes to Slot
              </button>
            </form>
          </div>
        </div>
      )}

      {/* EDIT VIDEO MODAL */}
      {editingVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-[#111522] border border-[#252a3d] rounded-2xl p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#252a3d]">
              <h3 className="font-bold text-base text-white">
                Edit Video Slot #{String(editingVideo.slotNumber).padStart(2, '0')}
              </h3>
              <button
                onClick={() => setEditingVideo(null)}
                className="w-7 h-7 rounded-full bg-[#161a2b] text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                soundFX.playSuccess();
                setBrokenVideoIds((prev) => {
                  const next = new Set(prev);
                  next.delete(editingVideo.id);
                  return next;
                });
                onEditVideo(editingVideo);
                setEditingVideo(null);
              }}
              className="space-y-3 mt-4"
            >
              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editingVideo.title}
                  onChange={(e) => setEditingVideo({ ...editingVideo, title: e.target.value })}
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Video Stream URL or Browse File (.mp4)</label>
                <div className="flex gap-2 mb-2">
                  <input
                    type="file"
                    accept="video/*"
                    id="admin-video-replace"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        setIsReplacingVideoFile(true);
                        soundFX.playPop();
                        const meta = await extractVideoMeta(file, 2500);
                        if (file.size <= 80 * 1024 * 1024) {
                          saveLocalVideoBlob(editingVideo.id, file).catch(() => {});
                        }
                        let persistedUrl = '';
                        let isCloudChunked = false;
                        let cloudChunkCount: number | undefined;
                        let fileSizeBytes: number | undefined;

                        if (file.size <= MAX_INLINE_VIDEO_BYTES) {
                          persistedUrl = await blobToDataUrl(file);
                        } else {
                          const cloudRes = await uploadVideoToFirestoreChunks(editingVideo.id, file, file.name);
                          persistedUrl = cloudRes.streamUrl;
                          isCloudChunked = cloudRes.totalChunks > 0;
                          cloudChunkCount = cloudRes.totalChunks > 0 ? cloudRes.totalChunks : undefined;
                          fileSizeBytes = cloudRes.sizeBytes;
                        }
                        setBrokenVideoIds((prev) => {
                          const next = new Set(prev);
                          next.delete(editingVideo.id);
                          return next;
                        });
                        setEditingVideo({
                          ...editingVideo,
                          videoUrl: persistedUrl,
                          thumbnailUrl: meta.thumbnailUrl,
                          duration: meta.durationStr,
                          isLocalIndexedDB: false,
                          isCloudChunked,
                          ...(cloudChunkCount !== undefined ? { cloudChunkCount } : {}),
                          ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
                          videoType: 'direct',
                        });
                        soundFX.playSuccess();
                      } catch (err) {
                        console.error('Could not process video file:', err);
                      } finally {
                        setIsReplacingVideoFile(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={isReplacingVideoFile}
                    onClick={() => document.getElementById('admin-video-replace')?.click()}
                    className="px-3 py-1.5 rounded-xl bg-[#1b2138] hover:bg-[#252d4c] text-white text-xs font-medium border border-[#252a3d] flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#00d2ff]" />
                    <span>{isReplacingVideoFile ? 'Uploading to Cloud...' : 'Browse MP4 from device (Cloud Save)'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={editingVideo.videoUrl}
                  onChange={(e) => setEditingVideo({ ...editingVideo, videoUrl: e.target.value })}
                  placeholder="https://... or 'local-blob'"
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Thumbnail Poster Frame</label>
                <input
                  type="text"
                  value={editingVideo.thumbnailUrl}
                  onChange={(e) => setEditingVideo({ ...editingVideo, thumbnailUrl: e.target.value })}
                  placeholder="Image URL or data:image/jpeg..."
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-[#d5cce7] mb-1">Category</label>
                  <select
                    value={editingVideo.category}
                    onChange={(e) => setEditingVideo({ ...editingVideo, category: e.target.value as CategoryType })}
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#d5cce7] mb-1">Duration (e.g. 0:45)</label>
                  <input
                    type="text"
                    value={editingVideo.duration}
                    onChange={(e) => setEditingVideo({ ...editingVideo, duration: e.target.value })}
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              {(() => {
                const editVideoBlurMode = getAdminVideoBlurMode(editingVideo, bannerConfig);
                const editCoinPrice = getMediaCoinPrice(editingVideo, bannerConfig);
                return (
                  <div className="p-3 rounded-xl bg-[#0b0e18] border border-[#252a3d] space-y-2.5">
                    <span className="text-xs font-bold text-white block">Blur &amp; Lock Control</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          setEditingVideo({ ...editingVideo, blurMode: 'none', isLocked: false });
                        }}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                          editVideoBlurMode === 'none'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60'
                            : 'bg-[#151a2d] text-[#9da4b8] border-[#252a3d]'
                        }`}
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          setEditingVideo({ ...editingVideo, blurMode: 'blur', isLocked: false });
                        }}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                          editVideoBlurMode === 'blur'
                            ? 'bg-[#ff35bb]/25 text-[#ff9ce0] border-[#ff35bb]/60'
                            : 'bg-[#151a2d] text-[#9da4b8] border-[#252a3d]'
                        }`}
                      >
                        Blur Only
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          setEditingVideo({
                            ...editingVideo,
                            blurMode: 'coin',
                            isLocked: true,
                            coinPrice: editCoinPrice,
                          });
                        }}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all ${
                          editVideoBlurMode === 'coin'
                            ? 'bg-amber-500/25 text-amber-300 border-amber-400/60'
                            : 'bg-[#151a2d] text-[#9da4b8] border-[#252a3d]'
                        }`}
                      >
                        Coin Lock
                      </button>
                    </div>

                    {editVideoBlurMode === 'coin' && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-amber-300 font-semibold">Unlock Coins:</span>
                        <input
                          type="number"
                          min={1}
                          value={editingVideo.coinPrice ?? editCoinPrice}
                          onChange={(e) =>
                            setEditingVideo({
                              ...editingVideo,
                              blurMode: 'coin',
                              isLocked: true,
                              coinPrice: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-24 bg-[#151a2d] border border-amber-500/40 rounded-lg px-2.5 py-1 text-xs font-bold text-amber-300 text-right"
                        />
                      </div>
                    )}
                  </div>
                );
              })()}

              <button
                type="submit"
                onClick={() => {
                  const mode = getAdminVideoBlurMode(editingVideo, bannerConfig);
                  if (mode !== 'none') {
                    revokeMediaUnlock(editingVideo.id);
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#8b4dff] to-[#00d2ff] text-white text-xs font-bold mt-2"
              >
                Save Video Slot
              </button>
            </form>
          </div>
        </div>
      )}

      {/* EDIT PRIVATE VIDEO MODAL */}
      {editingPrivateVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-[#111522] border border-[#ff35bb]/40 rounded-2xl p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#252a3d]">
              <h3 className="font-bold text-base text-white flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#ff35bb]" />
                <span>Edit Private Video (#{editingPrivateVideo.slotNumber || 1})</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingPrivateVideo(null)}
                className="w-7 h-7 rounded-full bg-[#161a2b] text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!onUpdatePrivateVideo) return;
                soundFX.playSuccess();
                await onUpdatePrivateVideo(editingPrivateVideo);
                setEditingPrivateVideo(null);
              }}
              className="space-y-3 mt-4"
            >
              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editingPrivateVideo.title}
                  onChange={(e) =>
                    setEditingPrivateVideo({ ...editingPrivateVideo, title: e.target.value })
                  }
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Galleries</label>
                <div className="flex flex-wrap gap-1.5">
                  {PRIVATE_GALLERIES.map((g) => {
                    const currentList =
                      editingPrivateVideo.galleries && editingPrivateVideo.galleries.length > 0
                        ? editingPrivateVideo.galleries
                        : [editingPrivateVideo.gallery];
                    const active = currentList.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          let next = active
                            ? currentList.filter((x) => x !== g.id)
                            : [...currentList, g.id];
                          if (next.length === 0) next = [g.id];
                          setEditingPrivateVideo({
                            ...editingPrivateVideo,
                            gallery: next[0],
                            galleries: next,
                          });
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all ${
                          active
                            ? 'bg-[#ff35bb]/25 text-white border-[#ff35bb]'
                            : 'bg-[#0b0e18] text-[#9da4b8] border-[#252a3d]'
                        }`}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Replace Video File / Stream URL</label>
                <div className="flex gap-2 mb-2">
                  <input
                    type="file"
                    accept="video/*"
                    id="admin-private-video-replace"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file || !editingPrivateVideo) return;
                      try {
                        setIsReplacingPrivateVideoFile(true);
                        soundFX.playPop();
                        const meta = await extractVideoMeta(file, 2500);
                        if (file.size <= 80 * 1024 * 1024) {
                          saveLocalVideoBlob(editingPrivateVideo.id, file).catch(() => {});
                        }
                        let persistedUrl = '';
                        let isCloudChunked = false;
                        let cloudChunkCount: number | undefined;
                        let fileSizeBytes: number | undefined;
                        if (file.size <= MAX_INLINE_VIDEO_BYTES) {
                          persistedUrl = await blobToDataUrl(file);
                        } else {
                          const cloudRes = await uploadVideoToFirestoreChunks(
                            editingPrivateVideo.id,
                            file,
                            file.name
                          );
                          persistedUrl = cloudRes.streamUrl;
                          isCloudChunked = cloudRes.totalChunks > 0;
                          cloudChunkCount = cloudRes.totalChunks > 0 ? cloudRes.totalChunks : undefined;
                          fileSizeBytes = cloudRes.sizeBytes;
                        }
                        setEditingPrivateVideo({
                          ...editingPrivateVideo,
                          videoUrl: persistedUrl,
                          thumbnailUrl: meta.thumbnailUrl,
                          duration: meta.durationStr,
                          isCloudChunked,
                          ...(cloudChunkCount !== undefined ? { cloudChunkCount } : {}),
                          ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
                        });
                        soundFX.playSuccess();
                      } catch (err) {
                        console.error('Could not replace private video:', err);
                      } finally {
                        setIsReplacingPrivateVideoFile(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={isReplacingPrivateVideoFile}
                    onClick={() => document.getElementById('admin-private-video-replace')?.click()}
                    className="px-3 py-1.5 rounded-xl bg-[#1b2138] hover:bg-[#252d4c] text-white text-xs font-medium border border-[#252a3d] flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#ff35bb]" />
                    <span>{isReplacingPrivateVideoFile ? 'Uploading...' : 'Select New MP4 File'}</span>
                  </button>
                  {onPlayPrivateVideo && (
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        onPlayPrivateVideo(editingPrivateVideo);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#00d2ff]/20 hover:bg-[#00d2ff]/30 text-[#00d2ff] border border-[#00d2ff]/40 text-xs font-bold flex items-center gap-1"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Play</span>
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={editingPrivateVideo.videoUrl}
                  onChange={(e) =>
                    setEditingPrivateVideo({ ...editingPrivateVideo, videoUrl: e.target.value })
                  }
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#d5cce7] mb-1">Thumbnail Image URL</label>
                <input
                  type="text"
                  value={editingPrivateVideo.thumbnailUrl}
                  onChange={(e) =>
                    setEditingPrivateVideo({ ...editingPrivateVideo, thumbnailUrl: e.target.value })
                  }
                  className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">Duration</label>
                  <input
                    type="text"
                    value={editingPrivateVideo.duration}
                    onChange={(e) =>
                      setEditingPrivateVideo({ ...editingPrivateVideo, duration: e.target.value })
                    }
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-2.5 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#00d2ff] mb-1">Free Time (Sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    placeholder={`${getGlobalFreePreviewSeconds(tempBanner)}`}
                    value={
                      typeof editingPrivateVideo.freePreviewSeconds === 'number'
                        ? editingPrivateVideo.freePreviewSeconds
                        : ''
                    }
                    onChange={(e) => {
                      const v = e.target.value.trim();
                      const next = { ...editingPrivateVideo };
                      if (v === '') {
                        delete next.freePreviewSeconds;
                      } else {
                        next.freePreviewSeconds = Math.max(0, Math.floor(Number(v) || 0));
                      }
                      setEditingPrivateVideo(next);
                    }}
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-2.5 py-2 text-xs text-[#00d2ff] font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-300 mb-1">Coins</label>
                  <input
                    type="number"
                    min={1}
                    value={editingPrivateVideo.coinPrice}
                    onChange={(e) =>
                      setEditingPrivateVideo({
                        ...editingPrivateVideo,
                        coinPrice: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full bg-[#0b0e18] border border-[#252a3d] rounded-xl px-2.5 py-2 text-xs text-amber-300 font-bold"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold mt-2 shadow-lg shadow-[#ff35bb]/25"
              >
                Save &amp; Live Sync
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
