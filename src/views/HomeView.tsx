import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ArrowRight, Sparkles, Heart, Eye, EyeOff, Play, PlusCircle, Flame, Compass, ChevronLeft, ChevronRight, Maximize2, Lock, Smartphone, X, Coins } from 'lucide-react';
import { PhotoItem, VideoItem, TabType, CategoryType, AppBannerConfig, UserProfile } from '../types';
import { SuzikaLogo } from '../components/SuzikaLogo';
import { BannerAd300x250 } from '../components/BannerAd300x250';
import { BannerAd320x50 } from '../components/BannerAd320x50';
import { InGridAdCard } from '../components/InGridAdCard';
import { HeroDynamicBanner } from '../components/HeroDynamicBanner';
import { SeparateAdBox } from '../components/SeparateAdBox';
import { soundFX } from '../utils/audio';
import { formatLikes, formatViews } from '../utils/formatters';
import { getPhotoFallbackUrl, getVideoThumbnailFallbackUrl, handleImageFallback } from '../utils/mediaFallback';
import { isAuthenticUserPhoto, isAuthenticUserVideo } from '../utils/persistentMediaStore';
import { sortMediaNewestFirst, prefetchVideoSource } from '../utils/cloudMediaStore';
import {
  isPhotoLocked,
  isVideoLocked,
  isPhotoCardBlurred,
  isVideoCardBlurred,
  isCoinLockedPhoto,
  isCoinLockedVideo,
  getMediaCoinPrice,
} from '../utils/unlockStore';

interface HomeViewProps {
  photos: PhotoItem[];
  videos: VideoItem[];
  onSelectPhoto: (photo: PhotoItem) => void;
  onSelectVideo: (video: VideoItem) => void;
  onNavigateTab: (tab: TabType) => void;
  onOpenUpload: () => void;
  onSelectCategory: (cat: CategoryType) => void;
  bannerConfig?: AppBannerConfig;
  userProfile?: UserProfile;
  isPwaInstalled?: boolean;
  isInstallable?: boolean;
  onInstallAppClick?: () => void;
  onOpenChat?: () => void;
  unreadChatCount?: number;
}

export const HomeView: React.FC<HomeViewProps> = ({
  photos,
  videos,
  onSelectPhoto,
  onSelectVideo,
  onNavigateTab,
  onOpenUpload,
  onSelectCategory,
  bannerConfig,
  userProfile,
  isPwaInstalled = false,
  isInstallable = false,
  onInstallAppClick,
  onOpenChat,
  unreadChatCount = 0,
}) => {
  type SlideItem =
    | { type: 'photo'; data: PhotoItem }
    | { type: 'video'; data: VideoItem };

  const [sliderFilter, setSliderFilter] = useState<'all' | 'photos' | 'videos'>('all');
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [dismissedInstallCard, setDismissedInstallCard] = useState(false);

  // Newest uploaded authentic photos & videos sorted by slotNumber (memoized to prevent lag)
  const authenticPhotos = useMemo(() => photos.filter(isAuthenticUserPhoto), [photos]);
  const authenticVideos = useMemo(() => videos.filter(isAuthenticUserVideo), [videos]);

  const sortedPhotos = useMemo(() => [...authenticPhotos].sort(sortMediaNewestFirst), [authenticPhotos]);
  const sortedVideos = useMemo(() => [...authenticVideos].sort(sortMediaNewestFirst), [authenticVideos]);

  const allSlideItems: SlideItem[] = useMemo(
    () =>
      [
        ...sortedPhotos.slice(0, 8).map((p) => ({ type: 'photo' as const, data: p })),
        ...sortedVideos.slice(0, 8).map((v) => ({ type: 'video' as const, data: v })),
      ].sort((a, b) => sortMediaNewestFirst(a.data, b.data)),
    [sortedPhotos, sortedVideos]
  );

  const sliderItems: SlideItem[] = useMemo(
    () =>
      sliderFilter === 'photos'
        ? sortedPhotos.slice(0, 8).map((p) => ({ type: 'photo' as const, data: p }))
        : sliderFilter === 'videos'
        ? sortedVideos.slice(0, 8).map((v) => ({ type: 'video' as const, data: v }))
        : allSlideItems.slice(0, 10),
    [sliderFilter, sortedPhotos, sortedVideos, allSlideItems]
  );

  useEffect(() => {
    if (isPaused || sliderItems.length <= 1) return;
    const interval = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % sliderItems.length);
    }, 4200);
    return () => clearInterval(interval);
  }, [isPaused, sliderItems.length]);

  const handlePrevSlide = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundFX.playPop();
    setCurrentSlide((prev) => (prev === 0 ? sliderItems.length - 1 : prev - 1));
  };

  const handleNextSlide = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundFX.playPop();
    setCurrentSlide((prev) => (prev + 1) % sliderItems.length);
  };

  // Automatically reveal all uploaded photos progressively on scroll without any "See More" button
  const [visiblePhotoCount, setVisiblePhotoCount] = useState(24);
  const [visibleHomeVideoCount, setVisibleHomeVideoCount] = useState(12);
  const photoLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const featuredPhotos = sortedPhotos.slice(0, visiblePhotoCount);
  const hasMorePhotos = visiblePhotoCount < sortedPhotos.length;
  const featuredVideos = sortedVideos.slice(0, 6);

  useEffect(() => {
    if (!hasMorePhotos) return;
    const el = photoLoadMoreRef.current;
    if (!el) return;

    let scheduled = false;
    const loadNextBatch = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        setVisiblePhotoCount((prev) => {
          if (prev >= sortedPhotos.length) return prev;
          return Math.min(sortedPhotos.length, prev + 24);
        });
      });
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            loadNextBatch();
          }
        },
        { rootMargin: '900px 0px', threshold: 0.01 }
      );
      observer.observe(el);
    }

    const handleScrollCheck = () => {
      const rect = el.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 900) {
        loadNextBatch();
      }
    };

    window.addEventListener('scroll', handleScrollCheck, { passive: true });
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('scroll', handleScrollCheck);
    };
  }, [hasMorePhotos, sortedPhotos.length, visiblePhotoCount]);

  // Warm top 2 unlocked videos immediately on Home so 1-click play starts instantaneously
  useEffect(() => {
    if (sortedVideos.length === 0) return;
    let warmed = 0;
    for (const vid of sortedVideos) {
      if (warmed >= 2) break;
      if (!isVideoLocked(vid, bannerConfig, userProfile)) {
        prefetchVideoSource(vid, { lightweightOnly: true });
        warmed++;
      }
    }
  }, [sortedVideos, bannerConfig, userProfile]);

  const categories: { name: CategoryType; icon: string }[] = [
    { name: 'Glamour', icon: '✨' },
    { name: 'Portraits', icon: '👤' },
    { name: 'Nature', icon: '🌿' },
    { name: 'Aesthetic', icon: '🔮' },
    { name: 'Night', icon: '🌙' },
    { name: 'Cinematic', icon: '🎬' },
  ];

  const activeSlide = sliderItems[currentSlide] || sliderItems[0];

  return (
    <div className="w-full max-w-full min-w-0 space-y-6 pb-20 animate-in fade-in duration-300">
      {/* TOP STREAM CONTROLS: Switch between All, Photos, Uploaded Videos */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          <Flame className="w-4 h-4 text-[#ff35bb] animate-pulse" />
          <h2 className="text-xs font-black uppercase tracking-wider text-white">
            টপ ফিচার্ড স্ট্রীম (Top Stream)
          </h2>
        </div>

        <div className="flex items-center gap-1 bg-[#111524] p-1 rounded-xl border border-[#252a3d]">
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              setSliderFilter('all');
              setCurrentSlide(0);
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
              sliderFilter === 'all'
                ? 'bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white shadow-sm'
                : 'text-[#9da4b8] hover:text-white'
            }`}
          >
            🔥 সব ({authenticPhotos.length + authenticVideos.length})
          </button>
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              setSliderFilter('photos');
              setCurrentSlide(0);
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
              sliderFilter === 'photos'
                ? 'bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white shadow-sm'
                : 'text-[#9da4b8] hover:text-white'
            }`}
          >
            📸 ফটো ({authenticPhotos.length})
          </button>
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              setSliderFilter('videos');
              setCurrentSlide(0);
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
              sliderFilter === 'videos'
                ? 'bg-gradient-to-r from-[#8b4dff] to-[#00d2ff] text-white shadow-sm'
                : 'text-[#9da4b8] hover:text-white'
            }`}
          >
            🎬 ভিডিও ({authenticVideos.length})
          </button>
        </div>
      </div>

      {/* LARGE AUTO-ROTATING TOP SLIDESHOW (SHOWS BOTH PHOTOS AND UPLOADED VIDEOS) */}
      {sliderItems.length > 0 && activeSlide && (
        <div
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
          onClick={() => {
            soundFX.playPop();
            if (activeSlide.type === 'photo') {
              onSelectPhoto(activeSlide.data);
            } else {
              onSelectVideo(activeSlide.data);
            }
          }}
          className="relative w-full h-[320px] sm:h-[400px] md:h-[450px] rounded-3xl overflow-hidden border border-[#52376b]/70 shadow-[0_10px_40px_rgba(255,53,187,0.18)] group cursor-pointer bg-[#0b0e18] select-none"
        >
          {/* Ambient blurred glow background */}
          <div
            className="absolute inset-0 opacity-40 blur-2xl scale-110 transition-all duration-700 pointer-events-none"
            style={{ background: activeSlide.data.fallbackGradient || 'linear-gradient(135deg, #ff35bb, #8b4dff)' }}
          />

          {/* Active slide visual */}
          {(() => {
            const isActiveSlideCoinLocked =
              activeSlide.type === 'photo'
                ? isCoinLockedPhoto(activeSlide.data, userProfile)
                : isCoinLockedVideo(activeSlide.data, userProfile);
            const isActiveSlideLocked =
              activeSlide.type === 'photo'
                ? isPhotoLocked(activeSlide.data, bannerConfig, userProfile)
                : isVideoLocked(activeSlide.data, bannerConfig, userProfile);
            const isActiveSlideBlurred =
              activeSlide.type === 'photo'
                ? isPhotoCardBlurred(activeSlide.data, bannerConfig, userProfile)
                : isVideoCardBlurred(activeSlide.data, bannerConfig, userProfile);
            const isActiveSlideBlurOnly = isActiveSlideBlurred && !isActiveSlideLocked && !isActiveSlideCoinLocked;
            const slideCoinPrice = getMediaCoinPrice(activeSlide.data, bannerConfig);

            return activeSlide.type === 'photo' ? (
              <div className="absolute inset-0">
                {activeSlide.data.imageUrl && activeSlide.data.imageUrl.trim() !== '' ? (
                  <img
                    key={activeSlide.data.id}
                    src={activeSlide.data.imageUrl}
                    alt={activeSlide.data.title || 'Top Photo'}
                    referrerPolicy="no-referrer"
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    onError={(e) => handleImageFallback(e, getPhotoFallbackUrl((activeSlide.data as any).slotNumber))}
                    className={`absolute inset-0 w-full h-full object-cover transition-transform duration-700 ${
                      isActiveSlideBlurred ? 'blur-md scale-105 opacity-65' : 'group-hover:scale-105 animate-in fade-in duration-500'
                    }`}
                  />
                ) : (
                  <div
                    className="absolute inset-0 flex items-center justify-center text-4xl"
                    style={{ background: activeSlide.data.fallbackGradient }}
                  >
                    📸
                  </div>
                )}
                {isActiveSlideCoinLocked ? (
                  <div className="absolute inset-0 bg-black/55 backdrop-blur-md flex flex-col items-center justify-center z-10 text-center px-4 space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-amber-500/25 border border-amber-400/50 text-amber-300 flex items-center justify-center shadow-lg">
                      <Coins className="w-6 h-6" />
                    </div>
                    <span className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold shadow-lg">
                      🪙 {slideCoinPrice} Coins লক — আনলক করতে ক্লিক করুন
                    </span>
                  </div>
                ) : isActiveSlideBlurOnly ? (
                  <div className="absolute inset-0 bg-black/35 backdrop-blur-sm flex flex-col items-center justify-center z-10 text-center px-4 space-y-2">
                    <div className="w-11 h-11 rounded-2xl bg-[#ff35bb]/25 border border-[#ff35bb]/50 text-[#ff9ce0] flex items-center justify-center shadow-lg">
                      <EyeOff className="w-5 h-5" />
                    </div>
                    <span className="px-3.5 py-1 rounded-full bg-black/75 border border-[#ff35bb]/40 text-white text-xs font-bold shadow-lg">
                      শুধু ব্লার · দেখতে ট্যাপ করুন
                    </span>
                  </div>
                ) : isActiveSlideLocked ? (
                  <div className="absolute inset-0 bg-black/55 backdrop-blur-md flex flex-col items-center justify-center z-10 text-center px-4 space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-amber-500/25 border border-amber-400/50 text-amber-300 flex items-center justify-center shadow-lg">
                      <Lock className="w-6 h-6" />
                    </div>
                    <span className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold shadow-lg">
                      🔞 ব্লার করা কন্টেন্ট — দেখতে ক্লিক করুন
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              /* Video Slide Visual with Center Pulsing Play Button */
              <div className="absolute inset-0">
                {activeSlide.data.thumbnailUrl && activeSlide.data.thumbnailUrl.trim() !== '' ? (
                  <img
                    key={activeSlide.data.id}
                    src={activeSlide.data.thumbnailUrl}
                    alt={activeSlide.data.title || 'Top Video'}
                    referrerPolicy="no-referrer"
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    onError={(e) => handleImageFallback(e, getVideoThumbnailFallbackUrl((activeSlide.data as any).slotNumber))}
                    className={`w-full h-full object-cover transition-transform duration-700 ${
                      isActiveSlideBlurred ? 'blur-md scale-110 opacity-55' : 'group-hover:scale-105'
                    }`}
                  />
                ) : (
                  <div
                    className="w-full h-full flex items-center justify-center"
                    style={{ background: activeSlide.data.fallbackGradient || 'linear-gradient(135deg, #8b4dff, #00d2ff)' }}
                  />
                )}

                {isActiveSlideCoinLocked ? (
                  <div className="absolute inset-0 bg-black/60 backdrop-blur-md flex flex-col items-center justify-center z-10 text-center px-4 space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-amber-500/25 border border-amber-400/50 text-amber-300 flex items-center justify-center shadow-lg">
                      <Coins className="w-6 h-6" />
                    </div>
                    <span className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold shadow-lg">
                      🪙 {slideCoinPrice} Coins লক — আনলক করতে ক্লিক করুন
                    </span>
                  </div>
                ) : isActiveSlideBlurOnly ? (
                  <div className="absolute inset-0 bg-black/35 backdrop-blur-sm flex flex-col items-center justify-center z-10 gap-2">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-tr from-[#ff35bb] to-[#8b4dff] p-0.5 shadow-[0_0_30px_rgba(255,53,187,0.5)] group-hover:scale-110 transition-transform">
                      <div className="w-full h-full rounded-full bg-[#0a0d1a]/85 backdrop-blur-md flex items-center justify-center text-white">
                        <Play className="w-7 h-7 sm:w-9 sm:h-9 fill-white ml-1 text-[#ff80d5]" />
                      </div>
                    </div>
                    <span className="px-3 py-0.5 rounded-full bg-black/75 border border-[#ff35bb]/40 text-[#ff9ce0] text-[10px] font-bold">
                      শুধু ব্লার · দেখতে ট্যাপ করুন
                    </span>
                  </div>
                ) : isActiveSlideLocked ? (
                  <div className="absolute inset-0 bg-black/60 backdrop-blur-md flex flex-col items-center justify-center z-10 text-center px-4 space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-amber-500/25 border border-amber-400/50 text-amber-300 flex items-center justify-center shadow-lg">
                      <Lock className="w-6 h-6" />
                    </div>
                    <span className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold shadow-lg">
                      Watch Ad to Unlock
                    </span>
                  </div>
                ) : (
                  /* Pulsing Center Play Button for Videos */
                  <div className="absolute inset-0 flex items-center justify-center z-10">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-tr from-[#8b4dff] to-[#00d2ff] p-0.5 shadow-[0_0_35px_rgba(139,77,255,0.7)] group-hover:scale-110 transition-transform">
                      <div className="w-full h-full rounded-full bg-[#0a0d1a]/85 backdrop-blur-md flex items-center justify-center text-white">
                        <Play className="w-7 h-7 sm:w-9 sm:h-9 fill-white ml-1 text-[#00d2ff]" />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Deep cinematic gradient overlay */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#080a12] via-[#080a12]/30 to-black/40" />

          {/* Top Status & Slot Badges */}
          <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between z-10 pointer-events-none">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full backdrop-blur-md border text-[11px] font-bold uppercase tracking-wider shadow-lg ${
                  activeSlide.type === 'video'
                    ? 'bg-black/75 border-[#8b4dff]/50 text-[#c084fc]'
                    : 'bg-black/75 border-[#ff35bb]/50 text-[#ff8ce4]'
                }`}
              >
                {activeSlide.type === 'video' ? (
                  <>
                    <Play className="w-3.5 h-3.5 fill-[#8b4dff] text-[#8b4dff]" />
                    <span>🎬 ভিডিও #{String(currentSlide + 1).padStart(2, '0')}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-[#ff35bb]" />
                    <span>📸 ফটো #{String(currentSlide + 1).padStart(2, '0')}</span>
                  </>
                )}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-white text-[10px] font-mono font-medium">
                {activeSlide.type === 'video'
                  ? `⏱ ${activeSlide.data.duration || '0:30'}`
                  : activeSlide.data.resolution || '4K UltraHD'}
              </span>
              <div className="w-8 h-8 rounded-full bg-black/60 backdrop-blur-md border border-white/20 flex items-center justify-center text-white group-hover:bg-[#ff35bb] transition-colors">
                <Maximize2 className="w-3.5 h-3.5" />
              </div>
            </div>
          </div>

          {/* Left / Right Carousel Navigation Buttons */}
          <button
            type="button"
            onClick={handlePrevSlide}
            aria-label="Previous slide"
            className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/60 hover:bg-[#ff35bb] text-white flex items-center justify-center backdrop-blur-md border border-white/10 transition-all opacity-80 hover:opacity-100 active:scale-95 shadow-lg"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={handleNextSlide}
            aria-label="Next slide"
            className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/60 hover:bg-[#ff35bb] text-white flex items-center justify-center backdrop-blur-md border border-white/10 transition-all opacity-80 hover:opacity-100 active:scale-95 shadow-lg"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          {/* Bottom Card Controls - Pure Clean Image, No Title Over Photo */}
          <div className="absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-4 z-10">
            <div className="flex items-center justify-between gap-3">
              {/* For Video show duration/likes; For Photo show likes only - NO title text covering image */}
              <div className="flex items-center gap-2">
                <span className="px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/15 text-xs text-white flex items-center gap-1.5 font-mono-numbers">
                  <Heart className="w-3.5 h-3.5 text-[#ff35bb] fill-[#ff35bb]" />
                  <span>{formatLikes(activeSlide.data.likes, activeSlide.data.slotNumber, activeSlide.data.id)}</span>
                </span>
              </div>

              {/* View/Play Button */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    soundFX.playPop();
                    if (activeSlide.type === 'photo') {
                      onSelectPhoto(activeSlide.data);
                    } else {
                      onSelectVideo(activeSlide.data);
                    }
                  }}
                  className={`px-4 py-2 rounded-xl text-white font-display font-bold text-xs shadow-lg hover:opacity-95 active:scale-95 transition-all flex items-center gap-1.5 ${
                    activeSlide.type === 'video'
                      ? 'bg-gradient-to-r from-[#8b4dff] to-[#00d2ff] shadow-[#8b4dff]/40'
                      : 'bg-gradient-to-r from-[#ff35bb] via-[#f72585] to-[#8b4dff] shadow-[#ff35bb]/40'
                  }`}
                >
                  {activeSlide.type === 'video' ? (
                    <>
                      <Play className="w-3.5 h-3.5 fill-white" />
                      <span>ভিডিওটি প্লে করুন</span>
                    </>
                  ) : (
                    <>
                      <span>ছবিটি বড় করে দেখুন</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Slider Dots Indicator */}
            <div className="flex items-center justify-center gap-1.5 mt-3 pt-2 border-t border-white/10">
              {sliderItems.map((item, idx) => (
                <button
                  key={item.data.id ? `slide-dot-${item.data.id}` : `slide-dot-${idx}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    soundFX.playPop();
                    setCurrentSlide(idx);
                  }}
                  aria-label={`Go to slide ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    idx === currentSlide
                      ? 'w-6 bg-gradient-to-r from-[#ff35bb] to-[#00d2ff] shadow-[0_0_8px_rgba(255,53,187,0.8)]'
                      : 'w-1.5 bg-white/30 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED VIDEOS & REELS ROW */}
      {videos.length > 0 && (
        <div className="w-full max-w-full min-w-0 p-3.5 sm:p-5 rounded-3xl bg-gradient-to-r from-[#191330] via-[#101426] to-[#0d1c2d] border border-[#8b4dff]/40 shadow-xl space-y-3 overflow-hidden">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-xl bg-[#8b4dff]/20 text-[#c084fc] border border-[#8b4dff]/40 flex items-center justify-center shrink-0">
                <Play className="w-4 h-4 fill-[#c084fc]" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display font-bold text-sm text-white truncate">
                  🎬 ভিডিও রিলস ({videos.length})
                </h3>
                <p className="text-[11px] text-[#9da4b8] truncate">ক্লিক করে সরাসরি ফুলস্ক্রিনে প্লে করুন</p>
              </div>
            </div>

            <button
              onClick={() => {
                soundFX.playPop();
                onNavigateTab('videos');
              }}
              className="text-xs font-bold text-[#00d2ff] hover:underline flex items-center gap-1 shrink-0 whitespace-nowrap"
            >
              <span>সব ভিডিও ({videos.length}) →</span>
            </button>
          </div>

          {/* Horizontal Reel Cards (Auto-loads more on horizontal scroll) */}
          <div
            onScroll={(e) => {
              const el = e.currentTarget;
              if (visibleHomeVideoCount < sortedVideos.length && el.scrollLeft + el.clientWidth >= el.scrollWidth - 360) {
                setVisibleHomeVideoCount((prev) => Math.min(sortedVideos.length, prev + 12));
              }
            }}
            className="flex gap-3 overflow-x-auto pb-2 no-scrollbar w-full max-w-full"
          >
            {sortedVideos.slice(0, visibleHomeVideoCount).map((vid, vidIdx) => {
              const isCoinLocked = isCoinLockedVideo(vid, userProfile);
              const isAdLocked = !isCoinLocked && isVideoLocked(vid, bannerConfig, userProfile);
              const isBlurred = isVideoCardBlurred(vid, bannerConfig, userProfile);
              const isBlurOnly = isBlurred && !isCoinLocked && !isAdLocked;
              const isLocked = isCoinLocked || isAdLocked;
              const coinPrice = getMediaCoinPrice(vid, bannerConfig);

              return (
                <div
                  key={vid.id}
                  onMouseEnter={() => { if (!isLocked) prefetchVideoSource(vid, { lightweightOnly: true }); }}
                  onPointerDown={() => { if (!isLocked) prefetchVideoSource(vid, { lightweightOnly: true }); }}
                  onClick={() => {
                    soundFX.playPop();
                    onSelectVideo(vid);
                  }}
                  className={`min-w-[170px] sm:min-w-[200px] rounded-2xl overflow-hidden aspect-[9/14] bg-[#0c0f1c] border transition-all cursor-pointer group relative flex flex-col justify-between p-3 select-none shrink-0 shadow-lg ${
                    isLocked
                      ? 'border-amber-500/50 hover:border-amber-400 shadow-amber-500/10'
                      : isBlurOnly
                      ? 'border-[#ff35bb]/50 hover:border-[#ff35bb]'
                      : 'border-[#252a3d] hover:border-[#8b4dff]'
                  }`}
                >
                  {/* Background Video Poster */}
                  <div
                    className={`absolute inset-0 ${isBlurred ? 'blur-md scale-110 opacity-60' : ''}`}
                    style={{ background: vid.fallbackGradient || 'linear-gradient(135deg, #8b4dff, #00d2ff)' }}
                  />
                  {vid.thumbnailUrl ? (
                    <img
                      src={vid.thumbnailUrl}
                      alt={vid.title}
                      referrerPolicy="no-referrer"
                      loading={vidIdx < 4 ? 'eager' : 'lazy'}
                      fetchPriority={vidIdx < 2 ? 'high' : 'auto'}
                      decoding="async"
                      onError={(e) => handleImageFallback(e, getVideoThumbnailFallbackUrl(vid.slotNumber))}
                      className={`absolute inset-0 w-full h-full object-cover transition-transform duration-300 ${
                        isBlurred ? 'blur-md scale-110 opacity-50' : 'group-hover:scale-105'
                      }`}
                    />
                  ) : null}

                  <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-black/50" />

                  {isBlurred && (
                    <div
                      className={`absolute inset-0 pointer-events-none ${
                        isLocked ? 'bg-black/45 backdrop-blur-md' : 'bg-black/25 backdrop-blur-sm'
                      }`}
                    />
                  )}

                  {/* Top Badge */}
                  <div className="relative z-10 flex items-center justify-between gap-1">
                    <span className="px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-mono-numbers text-white font-bold border border-white/20">
                      Slot #{vid.slotNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#8b4dff]/80 text-[10px] font-bold text-white">
                      {vid.duration || '0:30'}
                    </span>
                  </div>

                  {/* Center Play / Coin Lock / Blur Only Overlay */}
                  {isCoinLocked ? (
                    <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-1.5 my-auto px-1">
                      <div className="w-11 h-11 rounded-2xl bg-amber-500/25 border border-amber-400/60 text-amber-300 flex items-center justify-center shadow-lg shadow-amber-500/20">
                        <Coins className="w-5 h-5 text-amber-300" />
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-[10px] font-extrabold shadow-lg border border-white/20 flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        <span>{coinPrice} Coins লক</span>
                      </span>
                    </div>
                  ) : isBlurOnly ? (
                    <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-1.5 my-auto">
                      <div className="w-11 h-11 rounded-full bg-black/75 border border-[#ff35bb]/60 text-[#ff9ce0] flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                        <Play className="w-4 h-4 fill-white ml-0.5 text-white" />
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-black/80 border border-[#ff35bb]/50 text-[#ff9ce0] text-[10px] font-bold shadow">
                        শুধু ব্লার
                      </span>
                    </div>
                  ) : isAdLocked ? (
                    <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-1.5 my-auto">
                      <div className="w-11 h-11 rounded-2xl bg-amber-500/25 border border-amber-400/50 text-amber-300 flex items-center justify-center shadow-lg">
                        <Lock className="w-5 h-5 text-amber-300" />
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-[10px] font-extrabold shadow-lg border border-white/20">
                        Watch Ad to Unlock
                      </span>
                    </div>
                  ) : (
                    <div className="relative z-10 mx-auto w-12 h-12 rounded-full bg-black/65 border border-white/40 flex items-center justify-center text-white group-hover:scale-110 group-hover:bg-[#8b4dff] transition-all">
                      <Play className="w-5 h-5 fill-white ml-0.5" />
                    </div>
                  )}

                  {/* Bottom Title & Stats */}
                  <div className="relative z-10 space-y-1">
                    <h4 className="font-bold text-xs text-white leading-tight truncate drop-shadow">
                      {vid.title}
                    </h4>
                    <div className="flex items-center justify-between text-[10px] text-[#9da4b8]">
                      <span>{vid.category || 'Reel'}</span>
                      <span className="flex items-center gap-1 text-white font-mono-numbers">
                        <Heart className="w-3 h-3 text-[#ff35bb] fill-[#ff35bb]" />
                        {formatLikes(vid.likes, vid.slotNumber, vid.id)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hero Dynamic Advertisement & App Promotion Banner with Two Automatic Photo Display Boxes */}
      <HeroDynamicBanner
        bannerConfig={bannerConfig}
        photosCount={photos.length}
        photos={photos}
        userProfile={userProfile}
        onSelectPhoto={onSelectPhoto}
        onNavigateTab={onNavigateTab}
        onOpenChat={onOpenChat}
        unreadChatCount={unreadChatCount}
      />

      {/* Stats row displaying showcase media counts */}
      <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
        <div
          onClick={() => onNavigateTab('gallery')}
          className="cursor-pointer p-2.5 sm:p-3.5 rounded-2xl bg-[#111522] border border-[#252a3d] hover:border-[#ff35bb]/40 transition-all group"
        >
          <div className="font-display font-black text-lg sm:text-xl text-white group-hover:text-[#ff35bb] transition-colors font-mono-numbers tracking-tight">
            14,656
          </div>
          <div className="text-[11px] font-medium text-[#9da4b8] mt-0.5 truncate">Uploaded photos</div>
          <div className="text-[10px] text-emerald-400 font-mono-numbers mt-1 truncate">
            14,656 active
          </div>
        </div>

        <div
          onClick={() => onNavigateTab('videos')}
          className="cursor-pointer p-2.5 sm:p-3.5 rounded-2xl bg-[#111522] border border-[#252a3d] hover:border-[#8b4dff]/40 transition-all group"
        >
          <div className="font-display font-black text-lg sm:text-xl text-white group-hover:text-[#8b4dff] transition-colors font-mono-numbers tracking-tight">
            24,142
          </div>
          <div className="text-[11px] font-medium text-[#9da4b8] mt-0.5 truncate">Video slots</div>
          <div className="text-[10px] text-[#00d2ff] font-mono-numbers mt-1 truncate">
            24,142 active
          </div>
        </div>

        <div
          onClick={() => onNavigateTab('private')}
          className="cursor-pointer p-2.5 sm:p-3.5 rounded-2xl bg-[#111522] border border-[#252a3d] hover:border-[#ff35bb]/45 transition-all group"
        >
          <div className="font-display font-black text-lg sm:text-xl text-white group-hover:text-[#ff35bb] transition-colors font-mono-numbers tracking-tight">
            3,152
          </div>
          <div className="text-[11px] font-medium text-[#9da4b8] mt-0.5 truncate">18+ Private VIP</div>
          <div className="text-[10px] text-[#ff35bb] font-mono-numbers mt-1 truncate">
            Global Adult
          </div>
        </div>
      </div>

      {/* Completely Separate Responsive Advertisement Section (Independent of Photo Display Boxes) */}
      <SeparateAdBox config={bannerConfig} />

      {/* Compact 1-Tap Phone App Install Card (automatically hidden once opened as installed app) */}
      {!isPwaInstalled && !dismissedInstallCard && onInstallAppClick && (
        <div className="p-3 rounded-2xl bg-gradient-to-r from-[#141a33] via-[#121629] to-[#1e1233] border border-[#00d2ff]/35 shadow-lg shadow-[#00d2ff]/10 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <SuzikaLogo size="sm" className="shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-white truncate">
                ফোনে অ্যাপ হিসেবে ব্যবহার করুন
              </div>
              <div className="text-[10px] text-[#9da4b8] truncate">
                {isInstallable
                  ? '১-ক্লিকে ফোনের হোমস্ক্রিনে সরাসরি ইনস্টল হবে'
                  : 'ব্রাউজার মেনু ছাড়াই দ্রুত ও ফুল-স্ক্রিনে চালাতে ইনস্টল করুন'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundFX.playSuccess();
                onInstallAppClick();
              }}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#00d2ff] hover:brightness-110 text-white text-[11px] font-extrabold flex items-center gap-1 shadow-md active:scale-95 transition-all cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>ইনস্টল</span>
            </button>
            <button
              type="button"
              onClick={() => setDismissedInstallCard(true)}
              aria-label="Dismiss install banner"
              className="p-1.5 rounded-lg text-[#9da4b8] hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Quick Category Rail */}
      <div className="w-full max-w-full min-w-0 overflow-hidden">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#d5cce7]">
            <Compass className="w-3.5 h-3.5 text-[#ff35bb]" />
            <span>Featured Vibes</span>
          </div>
          <button
            onClick={() => onNavigateTab('gallery')}
            className="text-[11px] text-[#9da4b8] hover:text-white"
          >
            All categories →
          </button>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar w-full max-w-full">
          {categories.map((cat) => (
            <button
              key={cat.name}
              onClick={() => {
                soundFX.playPop();
                onSelectCategory(cat.name);
                onNavigateTab('gallery');
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#151a2d] hover:bg-[#202742] border border-[#252a3d] text-xs font-medium text-[#f7f7fb] whitespace-nowrap active:scale-95 transition-all"
            >
              <span>{cat.icon}</span>
              <span>{cat.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Featured Photos Section */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">Featured Photos</h2>
            <p className="text-[11px] text-[#9da4b8]">Curated slots & trending previews</p>
          </div>
          <button
            onClick={() => {
              soundFX.playPop();
              onNavigateTab('gallery');
            }}
            className="text-xs font-semibold text-[#ff35bb] hover:underline"
          >
            সব ছবি দেখুন ({photos.length}) →
          </button>
        </div>

        {/* 2 Pictures per line grid with periodic in-feed banner ads while scrolling */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3 w-full max-w-2xl mx-auto">
          {featuredPhotos.map((photo, idx) => {
            const isCoinLocked = isCoinLockedPhoto(photo, userProfile);
            const isLocked = !isCoinLocked && isPhotoLocked(photo, bannerConfig, userProfile);
            const isBlurred = isPhotoCardBlurred(photo, bannerConfig, userProfile);
            const isBlurOnly = isBlurred && !isCoinLocked && !isLocked;
            const coinPrice = getMediaCoinPrice(photo, bannerConfig);
            const showInGridAd = idx === 2 || (idx > 2 && (idx - 2) % 5 === 0);
            const adCardsSoFar = idx >= 2 ? 1 + Math.floor((idx - 2) / 5) : 0;
            const totalGridCells = idx + 1 + adCardsSoFar;
            const showScrollAd = totalGridCells % 8 === 0 && idx < featuredPhotos.length - 1;
            const adStep = Math.floor(totalGridCells / 8);
            return (
              <React.Fragment key={photo.id ? `${photo.id}-${idx}` : `featured-photo-${idx}`}>
                <div
                  onClick={() => {
                    soundFX.playPop();
                    onSelectPhoto(photo);
                  }}
                  className={`aspect-[3/4] rounded-xl sm:rounded-2xl overflow-hidden relative cursor-pointer group border bg-[#161a2b] shadow-lg transition-all active:scale-[0.98] ${
                    isCoinLocked || isLocked
                      ? 'border-amber-500/40 hover:border-amber-500/80 shadow-amber-500/10'
                      : isBlurOnly
                      ? 'border-[#ff35bb]/40 hover:border-[#ff35bb]/80'
                      : 'border-[#252a3d] hover:border-[#ff35bb]/70 hover:shadow-[#ff35bb]/20'
                  }`}
                >
                  {/* Fallback stylized gradient */}
                  <div
                    className="absolute inset-0"
                    style={{ background: photo.fallbackGradient || 'linear-gradient(135deg, #2d3654, #a13c8c)' }}
                  />

                  {/* Pure Clean Photo - Blurred if locked or blur-only */}
                  {photo.imageUrl && photo.imageUrl.trim() !== '' ? (
                    <img
                      src={photo.imageUrl}
                      alt={photo.title || 'Photo'}
                      referrerPolicy="no-referrer"
                      loading={idx < 6 ? 'eager' : 'lazy'}
                      fetchPriority={idx < 4 ? 'high' : 'auto'}
                      decoding="async"
                      onError={(e) => handleImageFallback(e, getPhotoFallbackUrl(photo.slotNumber))}
                      className={`absolute inset-0 w-full h-full object-cover transition-all duration-300 ${
                        isBlurred ? 'blur-md scale-105 opacity-70' : 'group-hover:scale-105'
                      }`}
                    />
                  ) : null}

                  {/* Subtle shine overlay */}
                  {!isBlurred && (
                    <div className="absolute inset-0 photo-shine-overlay opacity-60 group-hover:opacity-40 transition-opacity" />
                  )}

                  {/* Coin Lock / Blur Only / Ad Lock Overlay on Home Featured */}
                  {isCoinLocked ? (
                    <div className="absolute inset-0 bg-black/65 backdrop-blur-md flex flex-col items-center justify-center p-2 text-center z-20 space-y-1.5">
                      <div className="w-9 h-9 rounded-xl bg-amber-500/25 border border-amber-400/50 text-amber-300 flex items-center justify-center shadow-lg">
                        <Coins className="w-4 h-4 text-amber-300" />
                      </div>
                      <span className="text-[10px] font-bold text-amber-300 block drop-shadow">
                        🪙 {coinPrice} Coins লক
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-[9px] font-extrabold shadow">
                        আনলক করুন ({coinPrice} Coins)
                      </span>
                    </div>
                  ) : isBlurOnly ? (
                    <div className="absolute inset-0 bg-black/35 backdrop-blur-sm flex flex-col items-center justify-center p-2 text-center z-20 space-y-1.5">
                      <div className="w-9 h-9 rounded-xl bg-[#ff35bb]/25 border border-[#ff35bb]/50 text-[#ff9ce0] flex items-center justify-center shadow-lg">
                        <EyeOff className="w-4 h-4" />
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-black/75 border border-[#ff35bb]/40 text-white text-[9px] font-bold shadow">
                        শুধু ব্লার · ট্যাপ করে দেখুন
                      </span>
                    </div>
                  ) : isLocked ? (
                    <div className="absolute inset-0 bg-black/65 backdrop-blur-md flex flex-col items-center justify-center p-2 text-center z-20 space-y-1.5">
                      <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#ff35bb]/30 to-amber-500/30 border border-[#ff35bb]/50 text-[#ff35bb] flex items-center justify-center shadow-lg">
                        <Lock className="w-4 h-4 text-amber-400" />
                      </div>
                      <span className="text-[10px] font-bold text-[#ff80d5] block drop-shadow">
                        🔞 {photo.category} ব্লার
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-[9px] font-extrabold shadow">
                        দেখতে ৩০s বিজ্ঞাপন দেখুন
                      </span>
                    </div>
                  ) : null}

                  {/* Subtle bottom gradient for contrast */}
                  <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/80 via-black/25 to-transparent pointer-events-none" />

                  {/* Clean Bottom Bar: ONLY Likes and Views ~1k */}
                  <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between pointer-events-none z-10 text-[10px] font-mono-numbers text-white drop-shadow">
                    <div className="flex items-center gap-1 bg-black/75 px-2 py-0.5 rounded-full border border-white/10">
                      <Heart className={`w-3 h-3 ${photo.isLiked ? 'fill-[#ff35bb] text-[#ff35bb]' : 'text-[#ff35bb]'}`} />
                      <span>{formatLikes(photo.likes, photo.slotNumber, photo.id)}</span>
                    </div>

                    <div className="flex items-center gap-1 bg-black/75 px-2 py-0.5 rounded-full border border-white/10 text-white/90">
                      <Eye className="w-3 h-3 text-[#00d2ff]" />
                      <span>{formatViews(photo.views, photo.slotNumber || (idx + 1))}</span>
                    </div>
                  </div>
                </div>

                {showInGridAd && (
                  <InGridAdCard
                    placement={`home-ingrid-${idx}`}
                    config={bannerConfig}
                    aspectClass="aspect-[3/4]"
                  />
                )}

                {showScrollAd && (
                  <div className="col-span-full w-full max-w-full overflow-hidden my-1">
                    {adStep % 2 === 1 ? (
                      <BannerAd320x50 placement={`home-scroll-${adStep}`} config={bannerConfig} className="!my-0" />
                    ) : (
                      <BannerAd300x250 placement={`home-scroll-${adStep}`} config={bannerConfig} className="!my-0" />
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {hasMorePhotos && (
          <div
            ref={photoLoadMoreRef}
            className="mt-4 py-3 flex items-center justify-center gap-2 text-[11px] font-medium text-[#9da4b8] max-w-2xl mx-auto"
          >
            <span className="w-2 h-2 rounded-full bg-[#ff35bb] animate-ping" />
            <span>আরও ছবি অটোমেটিক লোড হচ্ছে...</span>
          </div>
        )}
      </section>

      {/* Display Banner Advertisement (Home) matching grid width */}
      <div className="w-full max-w-2xl mx-auto overflow-hidden">
        <BannerAd300x250 placement="home" config={bannerConfig} className="!my-0" />
      </div>

      {/* Featured Video Reels */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">Video Reels</h2>
            <p className="text-[11px] text-[#9da4b8]">Short clips & cinematic visuals</p>
          </div>
          <button
            onClick={() => {
              soundFX.playPop();
              onNavigateTab('videos');
            }}
            className="text-xs font-semibold text-[#8b4dff] hover:underline"
          >
            All 50 video slots →
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:gap-3 w-full max-w-2xl mx-auto">
          {featuredVideos.map((video, idx) => {
            const isCoinLocked = isCoinLockedVideo(video, userProfile);
            const isLocked = !isCoinLocked && isVideoLocked(video, bannerConfig, userProfile);
            const isBlurred = isVideoCardBlurred(video, bannerConfig, userProfile);
            const isBlurOnly = isBlurred && !isCoinLocked && !isLocked;
            const coinPrice = getMediaCoinPrice(video, bannerConfig);
            return (
              <div
                key={video.id ? `${video.id}-${idx}` : `featured-video-${idx}`}
                onClick={() => {
                  soundFX.playPop();
                  onSelectVideo(video);
                }}
                className={`relative rounded-xl sm:rounded-2xl overflow-hidden aspect-[16/10] bg-[#161a2b] border cursor-pointer group transition-all ${
                  isCoinLocked || isLocked
                    ? 'border-amber-500/40 hover:border-amber-500/70 shadow-md shadow-amber-500/10'
                    : isBlurOnly
                    ? 'border-[#ff35bb]/40 hover:border-[#ff35bb]/70'
                    : 'border-[#252a3d] hover:border-[#8b4dff]/60'
                }`}
              >
                <div
                  className="absolute inset-0"
                  style={{ background: video.fallbackGradient || 'linear-gradient(135deg, #8b4dff, #00d2ff)' }}
                />
                {video.thumbnailUrl && video.thumbnailUrl.trim() !== '' ? (
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title || 'Video'}
                    referrerPolicy="no-referrer"
                    loading={idx < 4 ? 'eager' : 'lazy'}
                    fetchPriority={idx < 2 ? 'high' : 'auto'}
                    decoding="async"
                    onError={(e) => handleImageFallback(e, getVideoThumbnailFallbackUrl(video.slotNumber))}
                    className={`absolute inset-0 w-full h-full object-cover transition-transform duration-300 ${
                      isBlurred ? 'blur-md scale-110 opacity-55' : 'group-hover:scale-105 opacity-90'
                    }`}
                  />
                ) : null}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                {/* Play Badge / Coin Lock / Blur Only / Ad Lock Badge */}
                {isCoinLocked ? (
                  <div className="absolute inset-0 bg-black/55 backdrop-blur-md flex flex-col items-center justify-center p-2 text-center z-10 space-y-1">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/25 border border-amber-500/50 text-amber-300 flex items-center justify-center shadow-lg">
                      <Coins className="w-4 h-4 text-amber-300" />
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-[9px] font-extrabold shadow">
                      🪙 {coinPrice} Coins লক
                    </span>
                  </div>
                ) : isBlurOnly ? (
                  <div className="absolute inset-0 bg-black/30 backdrop-blur-sm flex flex-col items-center justify-center p-2 text-center z-10 space-y-1">
                    <div className="w-9 h-9 rounded-full bg-black/75 border border-[#ff35bb]/50 text-[#ff9ce0] flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                      <Play className="w-3.5 h-3.5 fill-white ml-0.5 text-white" />
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-black/75 border border-[#ff35bb]/40 text-[#ff9ce0] text-[9px] font-bold">
                      শুধু ব্লার
                    </span>
                  </div>
                ) : isLocked ? (
                  <div className="absolute inset-0 bg-black/55 backdrop-blur-md flex flex-col items-center justify-center p-2 text-center z-10 space-y-1">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/25 border border-amber-500/50 text-amber-300 flex items-center justify-center shadow-lg">
                      <Lock className="w-4 h-4 text-amber-400" />
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-[9px] font-extrabold shadow">
                      Watch Ad to Unlock
                    </span>
                  </div>
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-10 h-10 rounded-full bg-black/75 group-hover:bg-[#ff35bb] text-white flex items-center justify-center transition-all group-hover:scale-110 shadow-lg">
                      <Play className="w-4 h-4 fill-white ml-0.5" />
                    </div>
                  </div>
                )}

                {/* Video metadata tags */}
                <div className="absolute top-2 right-2 bg-black/75 px-1.5 py-0.5 rounded text-[9px] font-mono-numbers text-white font-bold z-20">
                  {video.duration || '0:15'}
                </div>

                <div className="absolute bottom-2 left-2 right-2 z-20">
                  <p className="text-xs font-bold text-white truncate leading-tight">
                    {video.title}
                  </p>
                  <p className="text-[10px] text-[#9da4b8] font-mono-numbers">
                    Slot #{String(video.slotNumber).padStart(2, '0')} · {video.views.toLocaleString()} views
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Banner matching grid width */}
      <div className="w-full max-w-2xl mx-auto overflow-hidden">
        <BannerAd320x50 placement="home-bottom" config={bannerConfig} className="!my-0" />
      </div>
    </div>
  );
};
