export type TabType = 'home' | 'gallery' | 'videos' | 'private' | 'comments' | 'profile' | 'admin';

export type PrivateGalleryName =
  | 'Global Adult'
  | 'VIP Exclusive'
  | 'Midnight Live'
  | 'Desi Hot'
  | 'Secret Room';

export interface LinkPreviewVariant {
  id: string;
  imageUrl: string;
  title: string;
  description: string;
  createdAtMs: number;
}

export type HeroPromoKind = 'advertisement' | 'app_promotion';
export type HeroPromoTargetType = 'android_app' | 'website';

export interface HeroPromoSlide {
  id: string;
  kind: HeroPromoKind;
  targetType?: HeroPromoTargetType;
  imageUrl: string;
  title: string;
  description: string;
  destinationUrl: string;
  buttonText: string;
  enabled: boolean;
  createdAtMs?: number;
}

export interface AppBannerConfig {
  heroTitle: string;
  heroHighlight: string;
  heroSubtitle: string;
  heroTagline: string;
  heroBannerMode?: 'auto' | 'ad_only' | 'promo_only' | 'fallback_banner';
  heroNetworkAdEnabled?: boolean;
  heroNetworkAdType?: 'adsense' | 'admob' | 'adsterra' | 'custom_tag';
  heroAdSenseSlotId?: string;
  heroAdMobBannerUnitId?: string;
  heroCustomAdTag?: string;
  heroSliderIntervalMs?: number;
  heroPromotions?: HeroPromoSlide[];
  sponsorTitle: string;
  sponsorSubtitle: string;
  sponsorBadge: string;
  sponsorButtonText: string;
  sponsorInfoBody: string;
  allowPublicUploads?: boolean;
  adminPin?: string;
  enableAds?: boolean;
  adDurationSeconds?: number;
  adSkipAfterSeconds?: number;
  customShareUrl?: string;
  linkPreviewImageUrl?: string;
  linkPreviewTitle?: string;
  linkPreviewDescription?: string;
  linkPreviewUpdatedAt?: number;
  mobileAppInstallUrl?: string;
  mobileAppVersion?: string;
  showInstallPopup?: boolean;
  apkPopupTitle?: string;
  apkPopupMessage?: string;
  apkPopupCooldownDays?: number;
  photoWatermarkText?: string;

  // Private Gallery Coin & Mobile Banking Settings (bKash / Nagad / Rocket)
  bkashNumber?: string;
  nagadNumber?: string;
  rocketNumber?: string;
  hidePaymentNumbers?: boolean;
  defaultPrivateVideoCoins?: number;
  privateFreePreviewEnabled?: boolean;
  privateFreePreviewSeconds?: number;
  
  // Real Google AdMob (Android APK) Configuration
  admobAppId?: string; // e.g. ca-app-pub-3940256099942544~3347511713 (Test)
  admobBannerUnitId?: string; // e.g. ca-app-pub-3940256099942544/6300978111 (Adaptive Banner Test)
  admobInterstitialUnitId?: string; // e.g. ca-app-pub-3940256099942544/1033173712 (Interstitial Test)
  admobRewardedUnitId?: string; // e.g. ca-app-pub-3940256099942544/5224354917 (Rewarded Test)
  admobAppOpenUnitId?: string; // e.g. ca-app-pub-3940256099942544/9257390723 (App Open Test)
  admobNativeUnitId?: string; // e.g. ca-app-pub-3940256099942544/2247696110 (Native Advanced Test)
  enableAndroidBanner?: boolean;
  enableAndroidInterstitial?: boolean;
  enableAndroidRewarded?: boolean;
  enableAndroidAppOpen?: boolean;
  enableAndroidNative?: boolean;
  interstitialFrequency?: number; // Show interstitial after every N views (5-10 recommended)
  isTestMode?: boolean; // Clearly distinguish test vs real production ads

  // Content Blur & Lock Rules (Rewarded Ad to Unlock & Download)
  lockOnlineVideosByDefault?: boolean; // When true, all uploaded online videos require ad unlock
  requireAdForPremiumPhotos?: boolean; // When true, selected premium categories require ad unlock
  requireAdForDownloads?: boolean; // When true, HD photo/video downloads require a Rewarded Ad
  lockedCategories?: CategoryType[]; // Categories that require ad to unlock (default: Sexy, Call, Hot)
  unlockDurationHours?: number; // How long reward unlock persists (e.g. 6, 12, 24 hours, 0 for permanent)

  // Web Version (Google AdSense + Adsterra / Direct Partner Web Ad Network) Configuration
  enableWebAdSense?: boolean;
  adsenseClientId?: string; // e.g. ca-pub-XXXXXXXXXXXXXXXX
  adsenseBannerSlot?: string;
  adsenseInfeedSlot?: string;
  webAdScriptUrl?: string; // Optional external HTTPS script URL (e.g. Adsterra Social Bar / Popunder)
  adsterraBannerKey?: string; // Legacy Adsterra Banner 320x50 / 300x250 invoke.js zone key
  adsterraBanner320Tag?: string; // Adsterra 320x50 Top/Slim Banner <script> snippet, URL, or Zone Key
  adsterraBanner300Tag?: string; // Adsterra 300x250 / Native In-Feed & Bottom Banner <script> snippet, URL, or Zone Key
  webVideoAdUrl?: string; // Optional Adsterra VAST XML Tag URL or direct MP4/WebM video ad URL
  webSmartLinkUrl?: string; // Optional Adsterra Direct Link / SmartLink URL
  webBannerImageUrl?: string; // Optional direct sponsor banner image URL for web
  webBannerClickUrl?: string; // Optional direct sponsor banner destination URL
  enableTimedFullscreenAd?: boolean; // Trigger full-screen ad after active usage interval
  timedAdIntervalMinutes?: number; // Default: 5 minutes

  // Placement 1: Gallery Photo Open Full-Screen Interstitial Ad
  enableGalleryInterstitialAd?: boolean;
  galleryInterstitialTagUrl?: string; // Adsterra Interstitial Script URL or HTML Snippet (never Social Bar)
  galleryInterstitialFrequency?: number; // Show after every N photo opens (default: 3)
  galleryInterstitialCooldownSeconds?: number; // Minimum gap in seconds between image ads (default: 45)

  // Placement 2: Video Play VAST / Interstitial Ad
  enableVideoPlayAd?: boolean;
  videoPlayAdTagUrl?: string; // Adsterra VAST Video Ad Tag URL or Interstitial Script/Snippet (never Social Bar)
  videoPlayAdCooldownSeconds?: number; // Minimum gap in seconds between video play ads (default: 0)

  // Legacy mappings for backward compatibility
  googleAdClient?: string;
  googleAdSlotBanner?: string;
  googleAdSlotInterstitial?: string;
  googleAdSlotRewarded?: string;
  googleAdmobAppId?: string;
  adMode?: 'all' | 'google_adsense' | 'sponsors';
  updatedAtMs?: number;

  // Separate Responsive Advertisement Box (Independent of Photo Display Boxes)
  separateAdEnabled?: boolean;
  separateAdProvider?: 'none' | 'adsense' | 'admob' | 'custom_tag';
  separateAdDesktopSlot?: string;
  separateAdMobileSlot?: string;
  separateAdAdMobUnitId?: string;
  separateAdCustomCode?: string;
  separateAdFrequencyEveryN?: number;
  separateAdCooldownMinutes?: number;

  // SUZIKA Official Chat Avatar & Gemini AI Auto-Reply Settings
  suzikaOfficialName?: string;
  suzikaOfficialAvatarUrl?: string;
  suzikaAiAutoReplyEnabled?: boolean;
  suzikaAiPersonaPrompt?: string;
  backendApiOrigin?: string;

  // Profile Page Telegram Groups / Channels / Promo Links with Thumbnail / Avatar
  telegramSectionTitle?: string;
  telegramSectionSubtitle?: string;
  telegramLinks?: TelegramLinkItem[];
}

export interface TelegramLinkItem {
  id: string;
  name: string;
  kind: 'group' | 'channel' | 'link';
  url: string;
  imageUrl?: string;
  description?: string;
  badgeText?: string;
  buttonText?: string;
  isActive?: boolean;
}

export interface FeaturedAppLinkConfig {
  url: string;
  title: string;
  description: string;
  imageUrl: string;
  buttonText: string;
  enabled: boolean;
  autoFetchedTitle?: string;
  autoFetchedDescription?: string;
  autoFetchedImageUrl?: string;
  autoFetchedDomain?: string;
  updatedAtMs?: number;
  updatedByEmail?: string;
}

export type CategoryType = 
  | 'All'
  | 'Sexy'
  | 'Hot'
  | 'Call'
  | 'Glamour'
  | 'Portraits'
  | 'Nature'
  | 'Aesthetic'
  | 'Cinematic'
  | 'Urban'
  | 'Night'
  | 'Style';

export interface ChatMessage {
  id: string;
  userId: string;
  userName: string;
  userAvatarText?: string;
  photoId?: string;
  photoTitle?: string;
  photoUrl?: string;
  text: string;
  sender: 'user' | 'admin';
  timestamp: string;
  createdAt: number;
  read?: boolean;
}

export interface SmartChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl?: string;
  senderAvatarText?: string;
  senderRole: 'user' | 'admin';
  text: string;
  imageUrl?: string;
  createdAtMs: number;
  readByAdmin?: boolean;
  readByUser?: boolean;
  replyToMsgId?: string;
  needsServerAiReply?: boolean;
}

export interface SmartChatParticipantStatus {
  id: string;
  name: string;
  avatarUrl?: string;
  avatarText?: string;
  role: 'user' | 'admin';
  isOnline: boolean;
  lastSeenAtMs: number;
  typingInRoom?: string;
  typingUpdatedAtMs?: number;
}

export interface PhotoComment {
  id: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  timestamp: string;
}

export interface PhotoItem {
  id: string;
  title: string;
  category: CategoryType;
  imageUrl: string;
  fallbackGradient: string;
  author: string;
  views: number;
  likes: number;
  isLiked?: boolean;
  isLocked?: boolean;
  blurMode?: 'none' | 'blur' | 'coin';
  coinPrice?: number;
  tags: string[];
  slotNumber: number;
  resolution?: string;
  hasOriginalFile?: boolean;
  originalWidth?: number;
  originalHeight?: number;
  originalSizeBytes?: number;
  originalMimeType?: string;
  comments: PhotoComment[];
  createdAt: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface VideoItem {
  id: string;
  title: string;
  category: CategoryType;
  videoUrl: string;
  thumbnailUrl: string;
  fallbackGradient: string;
  duration: string;
  views: number;
  likes: number;
  isLiked?: boolean;
  isLocked?: boolean;
  blurMode?: 'none' | 'blur' | 'coin';
  coinPrice?: number;
  isPrivatePhoneVideo?: boolean;
  author: string;
  slotNumber: number;
  tags: string[];
  createdAt: string;
  createdAtMs?: number;
  updatedAtMs?: number;
  isLocalIndexedDB?: boolean;
  isCloudChunked?: boolean;
  cloudChunkCount?: number;
  fileSizeBytes?: number;
  videoType?: 'youtube' | 'direct' | 'local';
}

export interface CommunityComment {
  id: string;
  authorName: string;
  authorAvatarText: string;
  avatarColor: string;
  content: string;
  timestamp: string;
  likes: number;
  isLiked?: boolean;
  category?: 'General' | 'Photo' | 'Video' | 'VIP';
  replies?: {
    id: string;
    authorName: string;
    content: string;
    timestamp: string;
  }[];
}

export interface AdminMessage {
  id: string;
  senderName: string;
  category: 'General' | 'Photo Request' | 'Video Upload' | 'Sponsorship' | 'Bug Report';
  message: string;
  timestamp: string;
  status: 'sent' | 'replied';
  reply?: {
    adminName: string;
    text: string;
    timestamp: string;
  };
}

export interface UserProfile {
  name: string;
  bio: string;
  avatarColor: string;
  avatarText: string;
  joinedDate: string;
  likedPhotoIds: string[];
  likedVideoIds: string[];
  isLoggedIn?: boolean;
  phone?: string;
  avatarUrl?: string;
  coins?: number;
  freeSmsUsed?: number;
  deviceId?: string;
  unlockedPrivateVideoIds?: string[];
}

export interface UserAccount {
  id: string;
  name: string;
  phone: string;
  avatarUrl: string;
  avatarText: string;
  joinedDate: string;
  createdAtMs: number;
  isActive?: boolean;
  lastActiveAtMs?: number;
  likedPhotoIds?: string[];
  likedVideoIds?: string[];
  coins?: number;
  freeSmsUsed?: number;
  deviceId?: string;
  unlockedPrivateVideoIds?: string[];
}

export interface GuestVisitor {
  id: string;
  device: string;
  platform?: string;
  currentTab?: string;
  isActive: boolean;
  firstSeenAtMs: number;
  lastActiveAtMs: number;
  visitCount?: number;
}

export interface PrivateVideoItem {
  id: string;
  title: string;
  gallery: PrivateGalleryName;
  galleries?: PrivateGalleryName[];
  videoUrl: string;
  thumbnailUrl: string;
  fallbackGradient: string;
  duration: string;
  coinPrice: number;
  freePreviewSeconds?: number;
  views: number;
  likes: number;
  author: string;
  slotNumber: number;
  createdAt: string;
  createdAtMs?: number;
  updatedAtMs?: number;
  isCloudChunked?: boolean;
  cloudChunkCount?: number;
  fileSizeBytes?: number;
  videoType?: 'youtube' | 'direct' | 'local';
}

export interface CoinPackage {
  id: string;
  coins: number;
  priceBdt: number;
  bonusLabel?: string;
  popular?: boolean;
}

export interface CoinRechargeRequest {
  id: string;
  userId: string;
  userName: string;
  userPhone: string;
  method: 'bkash' | 'nagad' | 'rocket';
  packageId: string;
  coins: number;
  amountBdt: number;
  senderNumber?: string;
  trxId: string;
  screenshotUrl?: string;
  targetNumber: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  createdAtMs: number;
  processedAtMs?: number;
}

export interface PaymentNumberRequest {
  id: string;
  requesterId: string;
  userName: string;
  userPhone: string;
  method: 'bkash' | 'nagad' | 'rocket';
  packageId: string;
  coins: number;
  amountBdt: number;
  status: 'pending' | 'approved' | 'rejected';
  approvedNumber?: string;
  createdAt: string;
  createdAtMs: number;
  processedAtMs?: number;
}


