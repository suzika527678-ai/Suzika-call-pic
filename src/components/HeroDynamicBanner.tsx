import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  Lock,
  Megaphone,
  PhoneCall,
  Smartphone,
  Video,
  Globe,
} from 'lucide-react';
import { AppBannerConfig, HeroPromoSlide, PhotoItem, TabType, UserProfile } from '../types';
import { soundFX } from '../utils/audio';
import { buildBannerAdsterraSrcDoc, resolveBannerAdsterraConfig } from '../utils/adsterraTagParser';
import { isNativeAndroidAdMobAvailable } from '../utils/admobBridge';
import { isAuthenticUserPhoto } from '../utils/persistentMediaStore';
import { isCoinLockedPhoto, isPhotoCardBlurred, isPhotoLocked } from '../utils/unlockStore';
import { getPhotoFallbackUrl, handleImageFallback } from '../utils/mediaFallback';

interface HeroDynamicBannerProps {
  bannerConfig?: AppBannerConfig;
  photosCount: number;
  photos?: PhotoItem[];
  userProfile?: UserProfile;
  onSelectPhoto?: (photo: PhotoItem) => void;
  onNavigateTab: (tab: TabType) => void;
  onOpenChat?: () => void;
  unreadChatCount?: number;
  isAdminPreview?: boolean;
}

export function sanitizeHeroDestinationUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^market:\/\//i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(play\.google\.com|apps\.apple\.com|www\.)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return '';
}

export function sanitizeHeroImageUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  return '';
}

export const HeroDynamicBanner: React.FC<HeroDynamicBannerProps> = ({
  bannerConfig,
  photosCount,
  photos = [],
  userProfile,
  onSelectPhoto,
  onNavigateTab,
  onOpenChat,
  unreadChatCount = 0,
  isAdminPreview = false,
}) => {
  const networkSlotId = useId();
  const [currentSlideIdx, setCurrentSlideIdx] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isBoxesPaused, setIsBoxesPaused] = useState(false);
  const [boxOneStep, setBoxOneStep] = useState(0);
  const [boxTwoStep, setBoxTwoStep] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [networkAdFilled, setNetworkAdFilled] = useState(false);
  const [networkAdBlocked, setNetworkAdBlocked] = useState(false);

  const [adWrapperWidth, setAdWrapperWidth] = useState<number>(320);

  const touchStartXRef = useRef<number | null>(null);
  const adBoxWrapperRef = useRef<HTMLDivElement>(null);
  const adsenseInsRef = useRef<HTMLModElement>(null);
  const customAdIframeRef = useRef<HTMLIFrameElement>(null);

  // Safe, read-only list of the user's own uploaded photos (never stock images, never mutated)
  const showcasePhotos = useMemo(() => {
    const valid = photos.filter(
      (p) => isAuthenticUserPhoto(p) && typeof p.imageUrl === 'string' && p.imageUrl.trim() !== ''
    );
    const unlockedClean = valid.filter(
      (p) =>
        !isCoinLockedPhoto(p, userProfile) &&
        !isPhotoLocked(p, bannerConfig, userProfile) &&
        !isPhotoCardBlurred(p, bannerConfig, userProfile)
    );
    return unlockedClean.length > 0 ? unlockedClean : valid;
  }, [photos, bannerConfig, userProfile]);

  const boxOnePhotos = useMemo(() => {
    if (showcasePhotos.length <= 1) return showcasePhotos;
    const even = showcasePhotos.filter((_, idx) => idx % 2 === 0);
    return even.length > 0 ? even : showcasePhotos;
  }, [showcasePhotos]);

  const boxTwoPhotos = useMemo(() => {
    if (showcasePhotos.length <= 1) return showcasePhotos;
    const odd = showcasePhotos.filter((_, idx) => idx % 2 === 1);
    return odd.length > 0 ? odd : showcasePhotos;
  }, [showcasePhotos]);

  useEffect(() => {
    if (boxOnePhotos.length === 0) setBoxOneStep(0);
    else if (boxOneStep >= boxOnePhotos.length) setBoxOneStep(0);
  }, [boxOnePhotos.length, boxOneStep]);

  useEffect(() => {
    if (boxTwoPhotos.length === 0) setBoxTwoStep(0);
    else if (boxTwoStep >= boxTwoPhotos.length) setBoxTwoStep(0);
  }, [boxTwoPhotos.length, boxTwoStep]);

  useEffect(() => {
    if (isBoxesPaused || boxOnePhotos.length <= 1) return;
    const t1 = window.setInterval(() => {
      setBoxOneStep((prev) => (prev + 1) % boxOnePhotos.length);
    }, 3800);
    return () => window.clearInterval(t1);
  }, [isBoxesPaused, boxOnePhotos.length]);

  useEffect(() => {
    if (isBoxesPaused || boxTwoPhotos.length <= 1) return;
    const t2 = window.setInterval(() => {
      setBoxTwoStep((prev) => (prev + 1) % boxTwoPhotos.length);
    }, 4600);
    return () => window.clearInterval(t2);
  }, [isBoxesPaused, boxTwoPhotos.length]);

  const mode = bannerConfig?.heroBannerMode || 'auto';
  const isAdsGloballyEnabled = bannerConfig ? bannerConfig.enableAds !== false : true;

  // Filter & order active dynamic promotions/advertisements configured in Admin Panel
  const activeSlides: HeroPromoSlide[] = useMemo(() => {
    if (mode === 'fallback_banner') return [];
    const list = Array.isArray(bannerConfig?.heroPromotions) ? bannerConfig.heroPromotions : [];
    const enabledItems = list.filter(
      (item) =>
        item &&
        item.enabled !== false &&
        Boolean(
          (item.title || '').trim() ||
            (item.description || '').trim() ||
            sanitizeHeroImageUrl(item.imageUrl)
        )
    );

    if (mode === 'ad_only') {
      return enabledItems.filter((item) => item.kind === 'advertisement');
    }
    if (mode === 'promo_only') {
      return enabledItems.filter((item) => item.kind === 'app_promotion');
    }
    const ads = enabledItems.filter((item) => item.kind === 'advertisement');
    const promos = enabledItems.filter((item) => item.kind !== 'advertisement');
    return [...ads, ...promos];
  }, [bannerConfig?.heroPromotions, mode]);

  const adsenseClient = (bannerConfig?.adsenseClientId || bannerConfig?.googleAdClient || '').trim();
  const adsenseSlot = (
    bannerConfig?.heroAdSenseSlotId ||
    bannerConfig?.adsenseBannerSlot ||
    bannerConfig?.googleAdSlotBanner ||
    ''
  ).trim();
  const explicitHeroTag = (bannerConfig?.heroCustomAdTag || '').trim();
  const fallbackAppAdTag = (
    bannerConfig?.adsterraBanner320Tag ||
    bannerConfig?.adsterraBanner300Tag ||
    bannerConfig?.adsterraBannerKey ||
    ''
  ).trim();
  const effectiveRawTag = explicitHeroTag || fallbackAppAdTag;

  const networkAdType: 'adsense' | 'admob' | 'adsterra' | 'custom_tag' = useMemo(() => {
    if (bannerConfig?.heroNetworkAdEnabled === true && bannerConfig?.heroNetworkAdType) {
      return bannerConfig.heroNetworkAdType;
    }
    if (isNativeAndroidAdMobAvailable()) return 'admob';
    if (effectiveRawTag) return 'adsterra';
    if (adsenseClient.startsWith('ca-pub-') && adsenseSlot) return 'adsense';
    return 'adsterra';
  }, [
    bannerConfig?.heroNetworkAdEnabled,
    bannerConfig?.heroNetworkAdType,
    effectiveRawTag,
    adsenseClient,
    adsenseSlot,
  ]);

  const shouldAttemptNetworkAd =
    !isAdminPreview &&
    mode !== 'promo_only' &&
    mode !== 'fallback_banner' &&
    isAdsGloballyEnabled &&
    (bannerConfig?.heroNetworkAdEnabled === true ||
      (activeSlides.length === 0 &&
        Boolean(effectiveRawTag || (adsenseClient.startsWith('ca-pub-') && adsenseSlot))));

  const resolvedCustomTag = useMemo(
    () => (effectiveRawTag ? resolveBannerAdsterraConfig(effectiveRawTag, 'd116591f3d2e03ba5d0c1b3a572d79d1') : null),
    [effectiveRawTag]
  );

  // Track responsive width of Hero Ad Box so embedded 320x50 / 300x250 tags scale cleanly
  useEffect(() => {
    const el = adBoxWrapperRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) setAdWrapperWidth(el.clientWidth);
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep slide index within bounds when promotions are edited or filtered
  useEffect(() => {
    if (activeSlides.length === 0) {
      setCurrentSlideIdx(0);
    } else if (currentSlideIdx >= activeSlides.length) {
      setCurrentSlideIdx(0);
    }
  }, [activeSlides.length, currentSlideIdx]);

  // Auto-rotate Slider/Carousel when multiple promotions exist
  const sliderIntervalMs = Math.max(2500, Number(bannerConfig?.heroSliderIntervalMs || 5000));
  useEffect(() => {
    if (isPaused || activeSlides.length <= 1 || (shouldAttemptNetworkAd && networkAdFilled)) return;
    const timer = window.setInterval(() => {
      setCurrentSlideIdx((prev) => (prev + 1) % activeSlides.length);
    }, sliderIntervalMs);
    return () => window.clearInterval(timer);
  }, [isPaused, activeSlides.length, sliderIntervalMs, shouldAttemptNetworkAd, networkAdFilled]);

  // Ad Network Slot lifecycle (Google AdSense / AdMob Android / Custom Adsterra Tag)
  useEffect(() => {
    setNetworkAdFilled(false);
    setNetworkAdBlocked(false);

    if (!shouldAttemptNetworkAd) return;

    if (networkAdType === 'admob') {
      const unitId = (bannerConfig?.heroAdMobBannerUnitId || bannerConfig?.admobBannerUnitId || '').trim();
      const nativeBridge = typeof window !== 'undefined' ? (window as any).SuzikaNativeAdMob : null;
      if (
        isNativeAndroidAdMobAvailable() &&
        unitId &&
        nativeBridge &&
        typeof nativeBridge.showHeroBanner === 'function'
      ) {
        try {
          const ok = nativeBridge.showHeroBanner(unitId);
          if (ok !== false) {
            setNetworkAdFilled(true);
            return;
          }
        } catch {}
      }
      setNetworkAdBlocked(true);
      return;
    }

    if (networkAdType === 'adsense') {
      if (!adsenseClient.startsWith('ca-pub-') || !adsenseSlot) {
        setNetworkAdBlocked(true);
        return;
      }

      const scriptId = 'google-adsense-script';
      if (!document.getElementById(scriptId)) {
        const scriptTag = document.createElement('script');
        scriptTag.id = scriptId;
        scriptTag.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsenseClient)}`;
        scriptTag.async = true;
        scriptTag.crossOrigin = 'anonymous';
        document.head.appendChild(scriptTag);
      }

      const insEl = adsenseInsRef.current;
      const checkFill = () => {
        if (!insEl) return;
        const status = insEl.getAttribute('data-ad-status');
        const hasFrame = Boolean(insEl.querySelector('iframe'));
        if (status === 'filled' && hasFrame && insEl.offsetHeight > 24) {
          setNetworkAdFilled(true);
          setNetworkAdBlocked(false);
        } else if (status === 'unfilled') {
          setNetworkAdFilled(false);
          setNetworkAdBlocked(true);
        }
      };

      const observer = insEl ? new MutationObserver(checkFill) : null;
      if (insEl && observer) {
        observer.observe(insEl, { attributes: true, childList: true, subtree: true });
      }

      const pushTimer = window.setTimeout(() => {
        try {
          if (insEl && !insEl.getAttribute('data-adsbygoogle-status') && !insEl.dataset.heroPushed) {
            insEl.dataset.heroPushed = 'true';
            ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({});
          }
        } catch {
          setNetworkAdBlocked(true);
        }
      }, 80);

      const fallbackTimer = window.setTimeout(() => {
        if (!insEl) return;
        const status = insEl.getAttribute('data-ad-status');
        if (status !== 'filled') {
          setNetworkAdBlocked(true);
        }
      }, 2800);

      return () => {
        observer?.disconnect();
        window.clearTimeout(pushTimer);
        window.clearTimeout(fallbackTimer);
      };
    }

    if ((networkAdType === 'adsterra' || networkAdType === 'custom_tag') && resolvedCustomTag) {
      if (resolvedCustomTag.kind === 'direct_link') {
        setNetworkAdFilled(true);
        return;
      }
      const iframeEl = customAdIframeRef.current;
      if (!iframeEl) return;
      try {
        const adW = resolvedCustomTag.kind === 'snippet' && resolvedCustomTag.width ? resolvedCustomTag.width : 320;
        const adH = resolvedCustomTag.kind === 'snippet' && resolvedCustomTag.height ? resolvedCustomTag.height : 50;
        iframeEl.srcdoc = buildBannerAdsterraSrcDoc(networkSlotId, resolvedCustomTag, adW, adH);
        const readyTimer = window.setTimeout(() => {
          setNetworkAdFilled(true);
        }, 700);
        const handleMsg = (ev: MessageEvent) => {
          if (
            ev.data &&
            (ev.data.type === 'suzika-ad-slot-blocked' || ev.data.type === 'suzika-bicea-ad-blocked') &&
            ev.data.id === networkSlotId
          ) {
            setNetworkAdFilled(false);
            setNetworkAdBlocked(true);
          }
        };
        window.addEventListener('message', handleMsg);
        return () => {
          window.clearTimeout(readyTimer);
          window.removeEventListener('message', handleMsg);
        };
      } catch {
        setNetworkAdBlocked(true);
      }
      return;
    }

    setNetworkAdBlocked(true);
  }, [
    shouldAttemptNetworkAd,
    networkAdType,
    adsenseClient,
    adsenseSlot,
    resolvedCustomTag,
    networkSlotId,
    bannerConfig?.heroAdMobBannerUnitId,
    bannerConfig?.admobBannerUnitId,
  ]);

  const handlePrev = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    soundFX.playPop();
    setCurrentSlideIdx((prev) => (prev === 0 ? activeSlides.length - 1 : prev - 1));
  };

  const handleNext = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    soundFX.playPop();
    setCurrentSlideIdx((prev) => (prev + 1) % activeSlides.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (activeSlides.length <= 1) return;
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
    setIsPaused(true);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (activeSlides.length <= 1 || touchStartXRef.current === null) {
      setIsPaused(false);
      return;
    }
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const diff = touchStartXRef.current - endX;
    if (Math.abs(diff) > 40) {
      soundFX.playPop();
      if (diff > 0) {
        setCurrentSlideIdx((prev) => (prev + 1) % activeSlides.length);
      } else {
        setCurrentSlideIdx((prev) => (prev === 0 ? activeSlides.length - 1 : prev - 1));
      }
    }
    touchStartXRef.current = null;
    setIsPaused(false);
  };

  const activeSlide = activeSlides[currentSlideIdx] || activeSlides[0] || null;
  const showNetworkAdLayer = shouldAttemptNetworkAd && !networkAdBlocked;

  // Render a single automatic photo display box with subtle animated RGB neon frame
  const renderAutoPhotoBox = (
    photoList: PhotoItem[],
    activeIndex: number,
    boxLabel: string
  ) => {
    const activePhoto = photoList[activeIndex % Math.max(1, photoList.length)] || null;
    const isLockedOrBlurred = activePhoto
      ? isCoinLockedPhoto(activePhoto, userProfile) ||
        isPhotoLocked(activePhoto, bannerConfig, userProfile) ||
        isPhotoCardBlurred(activePhoto, bannerConfig, userProfile)
      : false;

    return (
      <div className="relative rounded-2xl p-[1.5px] overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.45)] group aspect-[4/3] sm:aspect-[4/4.3]">
        {/* Subtle rotating 5-color RGB neon border */}
        <div
          aria-hidden="true"
          className="suzika-rgb-photo-ring absolute -inset-[45%] opacity-75 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none"
        />

        <button
          type="button"
          onClick={() => {
            soundFX.playPop();
            if (activePhoto && onSelectPhoto) {
              onSelectPhoto(activePhoto);
            } else {
              onNavigateTab('gallery');
            }
          }}
          aria-label={activePhoto ? activePhoto.title || boxLabel : boxLabel}
          className="relative z-10 w-full h-full rounded-[14.5px] overflow-hidden bg-[#0c101e] block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00d2ff]"
        >
          {activePhoto ? (
            <>
              <div
                className="absolute inset-0"
                style={{
                  background:
                    activePhoto.fallbackGradient ||
                    'linear-gradient(135deg, #27103d, #14182b)',
                }}
              />
              <img
                key={`${boxLabel}-${activePhoto.id}`}
                src={activePhoto.imageUrl}
                alt={activePhoto.title || 'Uploaded photo'}
                referrerPolicy="no-referrer"
                loading="eager"
                decoding="async"
                onError={(e) =>
                  handleImageFallback(e, getPhotoFallbackUrl(activePhoto.slotNumber))
                }
                className={`absolute inset-0 w-full h-full object-cover transition-all duration-700 ease-out animate-in fade-in ${
                  isLockedOrBlurred
                    ? 'blur-md scale-110 opacity-75'
                    : 'group-hover:scale-105'
                }`}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent pointer-events-none" />

              {isLockedOrBlurred && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/35 pointer-events-none">
                  <Lock className="w-4 h-4 text-amber-300 drop-shadow" />
                </div>
              )}

              <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-1.5 pointer-events-none">
                <span className="text-[10px] font-medium text-white/95 truncate drop-shadow">
                  {activePhoto.title || `Photo #${activePhoto.slotNumber}`}
                </span>
                <span className="text-[10px] font-mono-numbers text-white/75 shrink-0">
                  #{activePhoto.slotNumber}
                </span>
              </div>
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-gradient-to-br from-[#14192d] to-[#0d101d]">
              <ImageIcon className="w-6 h-6 text-[#9da4b8]/70 mb-1.5" />
              <span className="text-[11px] font-medium text-[#9da4b8] leading-snug">
                আপলোড করা ছবি এখানে ঘুরবে
              </span>
            </div>
          )}
        </button>
      </div>
    );
  };

  // Compact Hero Ad Box rendered inside the top-left space (no welcome text)
  const renderHeroAdSlot = () => {
    const customW =
      resolvedCustomTag?.kind === 'snippet' && resolvedCustomTag.width
        ? resolvedCustomTag.width
        : 320;
    const customH =
      resolvedCustomTag?.kind === 'snippet' && resolvedCustomTag.height
        ? resolvedCustomTag.height
        : 50;
    const scaleX = adWrapperWidth > 0 ? adWrapperWidth / customW : 1;
    const scaleY = 114 / customH;
    const scale = Math.min(1.25, Math.max(0.45, Math.min(scaleX, scaleY)));

    const fallbackWebBannerImg = sanitizeHeroImageUrl(bannerConfig?.webBannerImageUrl);
    const fallbackWebBannerUrl = sanitizeHeroDestinationUrl(
      bannerConfig?.webBannerClickUrl || bannerConfig?.webSmartLinkUrl
    );

    const renderCleanEmptyAdBox = () => {
      if (fallbackWebBannerImg && fallbackWebBannerUrl) {
        return (
          <a
            href={fallbackWebBannerUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            onClick={() => soundFX.playPop()}
            className="relative block w-full h-full overflow-hidden group/adimg"
          >
            <img
              src={fallbackWebBannerImg}
              alt="Advertisement"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover/adimg:scale-[1.02] transition-transform duration-300"
            />
            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/70 border border-white/15 text-[9px] font-bold tracking-wider uppercase text-amber-200">
              AD
            </span>
          </a>
        );
      }

      return (
        <div className="w-full h-full flex items-center justify-center border border-dashed border-[#3b2f58] rounded-2xl pointer-events-none">
          <span className="px-2.5 py-0.5 rounded-md bg-white/5 border border-white/10 text-[10px] font-bold tracking-widest uppercase text-[#9da4b8]/75">
            AD
          </span>
        </div>
      );
    };

    const renderPromoSlideCompact = (slide: HeroPromoSlide) => {
      const safeUrl = sanitizeHeroDestinationUrl(slide.destinationUrl);
      const safeImg = !failedImages[slide.id] ? sanitizeHeroImageUrl(slide.imageUrl) : '';
      const isAd = slide.kind === 'advertisement';
      const isAndroidTarget = slide.targetType !== 'website';
      const ctaLabel =
        (slide.buttonText || '').trim() ||
        (isAd ? 'বিস্তারিত' : isAndroidTarget ? 'Install' : 'Visit');

      return (
        <div
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative w-full h-full flex items-center justify-between overflow-hidden select-none"
        >
          {safeImg ? (
            <>
              {safeUrl ? (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  onClick={() => soundFX.playPop()}
                  className="absolute inset-0 block"
                >
                  <img
                    src={safeImg}
                    alt={slide.title || 'Advertisement'}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({
                        ...prev,
                        [slide.id]: true,
                      }))
                    }
                    className="w-full h-full object-cover"
                  />
                </a>
              ) : (
                <img
                  src={safeImg}
                  alt={slide.title || 'Advertisement'}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedImages((prev) => ({
                      ...prev,
                      [slide.id]: true,
                    }))
                  }
                  className="w-full h-full object-cover"
                />
              )}
              <span className="absolute top-2 left-2 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/75 border border-amber-400/40 text-amber-200 text-[9px] font-extrabold uppercase tracking-wider pointer-events-none">
                <Megaphone className="w-2.5 h-2.5" />
                <span>{isAd ? 'AD' : 'Sponsored'}</span>
              </span>
              {safeUrl && (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  onClick={() => soundFX.playPop()}
                  className="absolute bottom-2 right-2 z-20 px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-[10px] font-bold inline-flex items-center gap-1 shadow-md"
                >
                  <span>{ctaLabel}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </>
          ) : (
            <div className="w-full h-full px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[9px] font-extrabold uppercase tracking-wider mb-1">
                  {isAd ? (
                    <Megaphone className="w-2.5 h-2.5" />
                  ) : isAndroidTarget ? (
                    <Smartphone className="w-2.5 h-2.5" />
                  ) : (
                    <Globe className="w-2.5 h-2.5" />
                  )}
                  <span>{isAd ? 'AD' : 'Sponsored'}</span>
                </span>
                {slide.title && (
                  <div className="text-xs sm:text-sm font-bold text-white truncate">
                    {slide.title}
                  </div>
                )}
              </div>
              {safeUrl && (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  onClick={() => soundFX.playPop()}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-1 shadow"
                >
                  <span>{ctaLabel}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {activeSlides.length > 1 && (
            <div className="absolute bottom-2 left-2 z-20 flex items-center gap-1 bg-black/60 px-1.5 py-0.5 rounded-full border border-white/10">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous slide"
                className="text-white/80 hover:text-white p-0.5"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              {activeSlides.map((dotItem, idx) => (
                <button
                  key={dotItem.id || idx}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    soundFX.playPop();
                    setCurrentSlideIdx(idx);
                  }}
                  aria-label={`Slide ${idx + 1}`}
                  className={`h-1 rounded-full transition-all ${
                    idx === currentSlideIdx ? 'w-3 bg-[#00d2ff]' : 'w-1 bg-white/40'
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next slide"
                className="text-white/80 hover:text-white p-0.5"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      );
    };

    return (
      <div
        ref={adBoxWrapperRef}
        aria-label="Hero Advertisement Slot"
        className="relative w-full h-[116px] sm:h-[126px] rounded-2xl overflow-hidden bg-[#0b0f1d]/95 border border-[#3a2b56] flex items-center justify-center mb-3.5"
      >
        {/* Base fallback: Admin Promo Slide (if any) or Clean Minimal AD Box */}
        <div
          className={`absolute inset-0 transition-opacity duration-200 ${
            showNetworkAdLayer && networkAdFilled ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {activeSlide ? renderPromoSlideCompact(activeSlide) : renderCleanEmptyAdBox()}
        </div>

        {/* Real Ad Network Layer (Adsterra / AdSense / Custom Tag / Direct Link) */}
        {showNetworkAdLayer && (
          <div
            className={`absolute inset-0 flex items-center justify-center overflow-hidden transition-opacity duration-300 ${
              networkAdFilled ? 'opacity-100 z-20 pointer-events-auto' : 'opacity-0 -z-10 pointer-events-none'
            }`}
          >
            <span className="absolute top-1.5 left-2 z-30 inline-flex items-center px-1.5 py-0.5 rounded bg-black/75 border border-amber-400/35 text-amber-200 text-[8px] font-extrabold uppercase tracking-wider pointer-events-none">
              AD
            </span>

            {networkAdType === 'adsense' && adsenseClient.startsWith('ca-pub-') && adsenseSlot ? (
              <div className="w-full h-full flex items-center justify-center overflow-hidden">
                <ins
                  ref={adsenseInsRef}
                  className="adsbygoogle block w-full max-h-[120px] overflow-hidden"
                  style={{ display: 'block', width: '100%', height: '116px' }}
                  data-ad-client={adsenseClient}
                  data-ad-slot={adsenseSlot}
                  data-ad-format="horizontal"
                  data-full-width-responsive="true"
                />
              </div>
            ) : resolvedCustomTag?.kind === 'direct_link' ? (
              <a
                href={resolvedCustomTag.url}
                target="_blank"
                rel="noopener noreferrer sponsored"
                onClick={() => soundFX.playPop()}
                className="w-full h-full flex items-center justify-center"
              >
                {fallbackWebBannerImg ? (
                  <img
                    src={fallbackWebBannerImg}
                    alt="Advertisement"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow">
                    <span>{bannerConfig?.sponsorButtonText || 'Visit'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </span>
                )}
              </a>
            ) : (
              <div
                style={{
                  width: `${customW}px`,
                  height: `${customH}px`,
                  transform: `scale(${scale})`,
                  transformOrigin: 'center center',
                }}
                className="flex items-center justify-center shrink-0 overflow-hidden"
              >
                <iframe
                  ref={customAdIframeRef}
                  title="Hero Advertisement Slot"
                  width={customW}
                  height={customH}
                  scrolling="no"
                  frameBorder={0}
                  sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-top-navigation-by-user-activation"
                  className="border-0 block bg-transparent overflow-hidden"
                  style={{ width: `${customW}px`, height: `${customH}px` }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      onMouseEnter={() => setIsBoxesPaused(true)}
      onMouseLeave={() => setIsBoxesPaused(false)}
      className="relative overflow-hidden p-4 sm:p-6 rounded-3xl bg-gradient-to-br from-[#27103d] via-[#14182b] to-[#20153f] border border-[#52376b] shadow-xl min-h-[224px] flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-5"
    >
      <div className="absolute top-0 right-0 -mr-10 -mt-10 w-44 h-44 rounded-full bg-gradient-to-br from-[#ff35bb]/15 to-[#8b4dff]/15 blur-3xl pointer-events-none" />

      {/* Left Column: Hero Advertisement Slot (No Welcome Text) + Action Buttons */}
      <div className="relative z-10 flex-1 min-w-0 w-full sm:max-w-lg flex flex-col justify-between">
        {renderHeroAdSlot()}

        <div className="flex flex-col gap-2.5 w-full">
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              onNavigateTab('gallery');
            }}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white font-display font-bold text-xs sm:text-sm tracking-wide shadow-md shadow-[#ff35bb]/30 hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
          >
            <span>সব ফটো দেখুন ({photosCount})</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>

          {/* Special Call Button with Large Glowing Call Logo & Full Fit-Screen Layout */}
          <div className="relative w-full rounded-2xl p-[2px] overflow-hidden group shadow-[0_8px_28px_rgba(255,53,187,0.28)]">
            <div
              aria-hidden="true"
              className="suzika-rgb-conic-bg absolute -inset-[85%] opacity-90 group-hover:opacity-100 pointer-events-none"
            />
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                if (onOpenChat) {
                  onOpenChat();
                } else {
                  onNavigateTab('profile');
                }
              }}
              aria-label="সুজিকা স্পেশাল কল"
              className="relative z-10 w-full min-h-[58px] sm:min-h-[62px] px-3.5 sm:px-4 py-2.5 rounded-[14px] bg-gradient-to-r from-[#11152c] via-[#1a1130] to-[#0d1c2e] hover:from-[#161c38] hover:via-[#22163d] hover:to-[#11243b] text-white transition-all active:scale-[0.99] flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                {/* Large Glowing Call Logo */}
                <div className="relative w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(0,210,255,0.5)] group-hover:scale-105 transition-transform">
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-gradient-to-br from-[#ff35bb] to-[#00d2ff] opacity-55 blur-md animate-pulse pointer-events-none"
                  />
                  <PhoneCall className="relative z-10 w-6 h-6 sm:w-7 sm:h-7 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.85)]" />
                </div>

                <div className="text-left min-w-0">
                  <div className="font-display font-extrabold text-sm sm:text-base text-white leading-tight tracking-wide flex items-center gap-1.5">
                    <span>সুজিকা স্পেশাল কল</span>
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse shrink-0" />
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-[#7ce8ff] leading-tight mt-0.5">
                    স্পেশাল ভিডিও ও অডিও কল করতে ট্যাপ করুন
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {unreadChatCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#ff2a5f] text-white text-[11px] font-mono-numbers font-bold leading-none shadow-md">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
                <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center text-[#ff8ce4] group-hover:bg-[#ff35bb] group-hover:text-white transition-colors">
                  <Video className="w-4 h-4" />
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Right Column: Two Separate Automatic Photo Display Boxes */}
      <div
        aria-label="Automatic photo display boxes"
        className="relative z-10 grid grid-cols-2 gap-2.5 sm:gap-3 w-full sm:w-[270px] md:w-[320px] lg:w-[356px] shrink-0"
      >
        {renderAutoPhotoBox(boxOnePhotos, boxOneStep, 'Featured uploaded photo 1')}
        {renderAutoPhotoBox(
          boxTwoPhotos,
          boxTwoPhotos.length > 1 && boxTwoPhotos === boxOnePhotos
            ? (boxTwoStep + 1) % boxTwoPhotos.length
            : boxTwoStep,
          'Featured uploaded photo 2'
        )}
      </div>
    </div>
  );
};
