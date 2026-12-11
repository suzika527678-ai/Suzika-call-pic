import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Heart, Search, Filter, Plus, Sparkles, Layers, Download, Eye, EyeOff, Lock, Award, Coins } from 'lucide-react';
import { PhotoItem, CategoryType, AppBannerConfig, UserProfile } from '../types';
import { soundFX } from '../utils/audio';
import { BannerAd300x250 } from '../components/BannerAd300x250';
import { BannerAd320x50 } from '../components/BannerAd320x50';
import { InGridAdCard } from '../components/InGridAdCard';
import { triggerMediaDownload } from '../utils/downloadHelper';
import { formatLikes, formatViews } from '../utils/formatters';
import { isPhotoLocked, isPhotoCardBlurred, isCoinLockedPhoto, getMediaCoinPrice } from '../utils/unlockStore';
import { getPhotoFallbackUrl, handleImageFallback } from '../utils/mediaFallback';
import { isAuthenticUserPhoto } from '../utils/persistentMediaStore';
import { sortMediaNewestFirst } from '../utils/cloudMediaStore';
import { getDynamicObjectPositionClass } from '../utils/imageFraming';

interface GalleryViewProps {
  photos: PhotoItem[];
  onSelectPhoto: (photo: PhotoItem) => void;
  selectedCategory: CategoryType | 'Favorites';
  onSelectCategory: (cat: CategoryType | 'Favorites') => void;
  onOpenUpload: () => void;
  searchQuery: string;
  showUpload?: boolean;
  bannerConfig?: AppBannerConfig;
  userProfile?: UserProfile;
  onToggleLike?: (photoId: string) => void;
  onRequireLogin?: () => void;
  onRequestUnlockPhoto?: (photo: PhotoItem) => void;
}

const CATEGORIES: (CategoryType | 'Favorites')[] = [
  'All',
  'Style',
  'Hot',
  'Sexy',
  'Call',
  'Glamour',
  'Portraits',
  'Nature',
  'Aesthetic',
  'Cinematic',
  'Night',
  'Urban',
  'Favorites'
];

export const GalleryView: React.FC<GalleryViewProps> = ({
  photos,
  onSelectPhoto,
  selectedCategory,
  onSelectCategory,
  onOpenUpload,
  searchQuery,
  showUpload = false,
  bannerConfig,
  userProfile,
  onToggleLike,
  onRequireLogin,
  onRequestUnlockPhoto,
}) => {
  const [sortBy, setSortBy] = useState<'newest' | 'slot' | 'likes' | 'views'>('newest');
  const [visibleCount, setVisibleCount] = useState(24);
  const galleryLoadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(24);
  }, [selectedCategory, searchQuery, sortBy]);

  // Memoized filtering & sorting so scrolling/state updates stay fast
  const filtered = useMemo(
    () =>
      photos.filter((photo) => {
        if (!photo || !isAuthenticUserPhoto(photo)) return false;
        if (selectedCategory === 'Favorites') {
          if (!photo.isLiked) return false;
        } else if (selectedCategory !== 'All') {
          if (photo.category !== selectedCategory) return false;
        }

        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchTitle = (photo.title || '').toLowerCase().includes(q);
          const matchTag = Array.isArray(photo.tags) && photo.tags.some((t) => (t || '').toLowerCase().includes(q));
          const matchCat = (photo.category || '').toLowerCase().includes(q);
          const matchAuthor = (photo.author || '').toLowerCase().includes(q);
          if (!matchTitle && !matchTag && !matchCat && !matchAuthor) return false;
        }

        return true;
      }),
    [photos, selectedCategory, searchQuery]
  );

  const sorted = useMemo(
    () =>
      [...filtered].sort((a, b) => {
        if (sortBy === 'newest') return sortMediaNewestFirst(a, b);
        if (sortBy === 'likes') return b.likes - a.likes;
        if (sortBy === 'views') return b.views - a.views;
        return (a.slotNumber || 0) - (b.slotNumber || 0);
      }),
    [filtered, sortBy]
  );

  const hasMoreGalleryPhotos = visibleCount < sorted.length;

  useEffect(() => {
    if (!hasMoreGalleryPhotos) return;
    const el = galleryLoadMoreRef.current;
    if (!el) return;

    let scheduled = false;
    const loadNextBatch = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        setVisibleCount((prev) => {
          if (prev >= sorted.length) return prev;
          return Math.min(sorted.length, prev + 24);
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
  }, [hasMoreGalleryPhotos, sorted.length, visibleCount]);

  return (
    <div className="w-full max-w-full min-w-0 space-y-4 pb-24 animate-in fade-in duration-300">
      {/* Title & Slot Capacity Notice */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#252a3d]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-xl font-bold text-white">Photo Gallery</h1>
            <span className="text-[11px] font-mono-numbers px-2 py-0.5 rounded-full bg-[#ff35bb]/15 border border-[#ff35bb]/30 text-[#ff8ce4] font-bold">
              {photos.length} টি ফটো
            </span>
          </div>
          <p className="text-xs text-[#9da4b8] mt-0.5">
            আপনার আপলোড করা সমস্ত এইচডি ফটো গ্যালারি
          </p>
        </div>

      </div>

      {/* Filter Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {CATEGORIES.map((cat) => {
          const isActive = selectedCategory === cat;
          return (
            <button
              key={cat}
              onClick={() => {
                soundFX.playPop();
                onSelectCategory(cat);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white shadow-md shadow-[#ff35bb]/30'
                  : 'bg-[#151a2d] text-[#9da4b8] hover:text-white hover:bg-[#1f2642] border border-[#252a3d]'
              }`}
            >
              {cat === 'Favorites' ? '❤️ Favorites' : cat}
            </button>
          );
        })}
      </div>

      {/* Controls Bar: Results count & Sort */}
      <div className="flex items-center justify-between text-xs text-[#9da4b8]">
        <div>
          Showing <span className="text-white font-mono-numbers font-bold">{sorted.length}</span> photos
          {searchQuery && <span> for &ldquo;{searchQuery}&rdquo;</span>}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px]">Sort:</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'slot' | 'likes' | 'views')}
            className="bg-[#111522] border border-[#252a3d] text-white rounded-lg px-2 py-1 text-xs focus:outline-none"
          >
            <option value="newest">✨ Newest First (Uploaded)</option>
            <option value="slot">Slot Number (1-500)</option>
            <option value="likes">Most Liked</option>
            <option value="views">Most Views</option>
          </select>
        </div>
      </div>

      {/* Photos Grid: 3 columns matching original prototype */}
      {sorted.length === 0 ? (
        <div className="text-center py-16 bg-[#111522] border border-dashed border-[#252a3d] rounded-2xl p-6">
          <Layers className="w-8 h-8 text-[#9da4b8] mx-auto mb-2 opacity-50" />
          <h3 className="text-sm font-bold text-white mb-1">No photos in this view</h3>
          <p className="text-xs text-[#9da4b8] max-w-xs mx-auto mb-4">
            {selectedCategory === 'Favorites'
              ? "You haven't liked any photos yet. Tap the heart icon on any photo to save it here!"
              : 'Try clearing your search query or upload a new photo to this category.'}
          </p>
          {showUpload && (
            <button
              onClick={() => {
                soundFX.playPop();
                onOpenUpload();
              }}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold"
            >
              Upload a Photo
            </button>
          )}
        </div>
      ) : (
        <>
        <div className="grid grid-cols-2 gap-2 sm:gap-4 w-full max-w-2xl mx-auto">
          {sorted.slice(0, visibleCount).map((photo, index) => {
            const isCoinLocked = isCoinLockedPhoto(photo, userProfile);
            const isAdLocked = !isCoinLocked && isPhotoLocked(photo, bannerConfig, userProfile);
            const isBlurred = isPhotoCardBlurred(photo, bannerConfig, userProfile);
            const isBlurOnly = isBlurred && !isCoinLocked && !isAdLocked;
            const isLocked = isCoinLocked || isAdLocked;
            const coinPrice = getMediaCoinPrice(photo, bannerConfig);
            const showInGridAd = index === 2 || (index > 2 && (index - 2) % 5 === 0);
            const adCardsSoFar = index >= 2 ? 1 + Math.floor((index - 2) / 5) : 0;
            const totalGridCells = index + 1 + adCardsSoFar;
            const showFullBanner = totalGridCells % 8 === 0 && index < Math.min(sorted.length, visibleCount) - 1;
            const adStep = Math.floor(totalGridCells / 8);

            return (
              <React.Fragment key={photo.id ? `gallery-photo-${photo.id}` : `gallery-slot-${photo.slotNumber}-${index}`}>
                <div
                  onClick={() => {
                    soundFX.playPop();
                    if (isAdLocked) {
                      if (onRequestUnlockPhoto) onRequestUnlockPhoto(photo);
                    } else {
                      onSelectPhoto(photo);
                    }
                  }}
                  className={`aspect-[3/4] rounded-xl sm:rounded-2xl overflow-hidden relative flex items-center justify-center cursor-pointer group border bg-[#161a2b] shadow-lg transition-all active:scale-[0.98] ${
                    isCoinLocked || isAdLocked
                      ? 'border-amber-500/40 hover:border-amber-500/70 shadow-amber-500/10'
                      : isBlurOnly
                      ? 'border-[#ff35bb]/40 hover:border-[#ff35bb]/70'
                      : 'border-[#252a3d] hover:border-[#ff35bb]/70 hover:shadow-[#ff35bb]/20'
                  }`}
                >
                  {/* Fallback stylized gradient */}
                  <div
                    className="absolute inset-0"
                    style={{ background: photo.fallbackGradient || 'linear-gradient(135deg, #1f253d, #622055)' }}
                  />

                  {/* Pure Clean Photo - Blurred if locked or blur-only */}
                  {photo.imageUrl && photo.imageUrl.trim() !== '' ? (
                    <img
                      src={photo.imageUrl}
                      alt={photo.title || 'Photo'}
                      referrerPolicy="no-referrer"
                      loading={index < 6 ? 'eager' : 'lazy'}
                      fetchPriority={index < 4 ? 'high' : 'auto'}
                      decoding="async"
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        const computed = getDynamicObjectPositionClass(
                          img.naturalWidth,
                          img.naturalHeight,
                          img.clientWidth || 3,
                          img.clientHeight || 4
                        );
                        img.classList.remove('object-[50%_18%]', 'object-[50%_24%]', 'object-[50%_28%]', 'object-[50%_35%]', 'object-center');
                        img.classList.add(computed);
                      }}
                      onError={(e) => handleImageFallback(e, getPhotoFallbackUrl(photo.slotNumber))}
                      className={`absolute inset-0 w-full h-full object-cover object-[50%_24%] transition-all duration-300 ${
                        isBlurred ? 'blur-md scale-105 opacity-70' : 'group-hover:scale-105'
                      }`}
                    />
                  ) : (
                    <img
                      src={getPhotoFallbackUrl(photo.slotNumber)}
                      alt={photo.title || 'Photo'}
                      className={`absolute inset-0 w-full h-full object-cover ${
                        isBlurred ? 'blur-md scale-105 opacity-70' : 'opacity-85'
                      }`}
                    />
                  )}

                  {/* Subtle shine overlay */}
                  {!isBlurred && (
                    <div className="absolute inset-0 photo-shine-overlay opacity-60 group-hover:opacity-40 transition-opacity" />
                  )}

                  {/* Coin Lock Blur / Blur Only / Ad Lock Overlay */}
                  {isCoinLocked ? (
                    <div className="absolute inset-0 bg-black/65 backdrop-blur-md flex flex-col items-center justify-center p-3 text-center z-20 space-y-2">
                      <div className="w-11 h-11 rounded-2xl bg-amber-500/25 border border-amber-400/50 text-amber-300 flex items-center justify-center shadow-lg">
                        <Coins className="w-5 h-5 text-amber-300" />
                      </div>
                      <div className="space-y-0.5">
                        <span className="text-[11px] font-extrabold text-amber-300 block drop-shadow">
                          🪙 {coinPrice} Coins লক
                        </span>
                        <span className="text-[10px] text-[#c8cde0] block">
                          কয়েন দিয়ে আনলক করুন
                        </span>
                      </div>
                      <span className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-[10px] font-extrabold shadow-lg flex items-center gap-1 border border-white/20">
                        <Lock className="w-3 h-3" />
                        <span>Unlock ({coinPrice} Coins)</span>
                      </span>
                    </div>
                  ) : isBlurOnly ? (
                    <div className="absolute inset-0 bg-black/35 backdrop-blur-sm flex flex-col items-center justify-center p-3 text-center z-20 space-y-1.5">
                      <div className="w-10 h-10 rounded-2xl bg-[#ff35bb]/25 border border-[#ff35bb]/50 text-[#ff9ce0] flex items-center justify-center shadow-lg">
                        <EyeOff className="w-5 h-5" />
                      </div>
                      <span className="px-3 py-1 rounded-full bg-black/75 border border-[#ff35bb]/40 text-white text-[10px] font-bold shadow">
                        শুধু ব্লার · দেখতে ট্যাপ করুন
                      </span>
                    </div>
                  ) : isLocked ? (
                    <div className="absolute inset-0 bg-black/70 backdrop-blur-md flex flex-col items-center justify-center p-3 text-center z-20 space-y-2">
                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-[#ff35bb]/30 to-amber-500/30 border border-[#ff35bb]/50 text-[#ff35bb] flex items-center justify-center shadow-lg shadow-[#ff35bb]/20">
                        <Lock className="w-5 h-5 text-amber-400" />
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-[11px] font-extrabold text-[#ff80d5] block drop-shadow flex items-center justify-center gap-1">
                          <span>🔞</span>
                          <span>{photo.category} ব্লার করা কন্টেন্ট</span>
                        </span>
                        <span className="text-[10px] text-[#b8bfd2] block">
                          দেখতে ৩০ সেকেন্ড বিজ্ঞাপন দেখুন
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          soundFX.playPop();
                          if (onRequestUnlockPhoto) onRequestUnlockPhoto(photo);
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] hover:opacity-95 text-white text-[10px] font-extrabold shadow-lg shadow-[#ff35bb]/30 active:scale-95 transition-all flex items-center gap-1.5 border border-white/20"
                      >
                        <Award className="w-3.5 h-3.5 text-amber-200 fill-amber-200" />
                        <span>আনলক করুন (30s Ad)</span>
                      </button>
                    </div>
                  ) : null}

                  {/* Subtle bottom gradient for contrast */}
                  <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/80 via-black/25 to-transparent pointer-events-none" />

                  {/* Clean Bottom Bar: ONLY Likes and Views ~1k as requested */}
                  <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between z-10 text-[10px] font-mono-numbers text-white drop-shadow">
                    {/* Like Counter */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        soundFX.playHeart();
                        if (onToggleLike) onToggleLike(photo.id);
                      }}
                      className="flex items-center gap-1 bg-black/75 hover:bg-[#ff35bb]/25 px-2 py-0.5 rounded-full border border-white/10 active:scale-95 transition-all cursor-pointer pointer-events-auto"
                      title="লাইক দিন"
                    >
                      <Heart className={`w-3 h-3 ${photo.isLiked ? 'fill-[#ff35bb] text-[#ff35bb]' : 'text-[#ff35bb]'}`} />
                      <span>{formatLikes(photo.likes, photo.slotNumber, photo.id)}</span>
                    </button>

                    {/* Views Counter (showing ~1k) */}
                    <div className="flex items-center gap-1 bg-black/75 px-2 py-0.5 rounded-full border border-white/10 text-white/90 pointer-events-none">
                      <Eye className="w-3 h-3 text-[#00d2ff]" />
                      <span>{formatViews(photo.views, photo.slotNumber)}</span>
                    </div>
                  </div>
                </div>

              {/* Native In-Grid AD Card (slot #4 Row 2 Right & repeating every 5 photos) */}
              {showInGridAd && (
                <InGridAdCard
                  placement={`gallery-ingrid-${index}`}
                  config={bannerConfig}
                  aspectClass="aspect-[3/4]"
                />
              )}

              {/* In-Feed Full-Width Banner Ad aligned cleanly on even 2-column rows */}
              {showFullBanner && (
                <div className="col-span-full w-full max-w-full overflow-hidden my-1">
                  {adStep % 2 === 1 ? (
                    <BannerAd320x50 placement={`gallery-scroll-${adStep}`} config={bannerConfig} className="!my-0" />
                  ) : (
                    <BannerAd300x250 placement={`gallery-scroll-${adStep}`} config={bannerConfig} className="!my-0" />
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
      {hasMoreGalleryPhotos && (
        <div
          ref={galleryLoadMoreRef}
          className="flex items-center justify-center gap-2 pt-2 text-[11px] font-medium text-[#9da4b8]"
        >
          <span className="w-2 h-2 rounded-full bg-[#ff35bb] animate-ping" />
          <span>আরও ছবি অটোমেটিক লোড হচ্ছে...</span>
        </div>
      )}
      </>
      )}

      {/* Bottom Banner Advertisement matching exact grid width */}
      <div className="w-full max-w-2xl mx-auto overflow-hidden">
        <BannerAd300x250 placement="gallery" config={bannerConfig} className="!my-0" />
      </div>
    </div>
  );
};
