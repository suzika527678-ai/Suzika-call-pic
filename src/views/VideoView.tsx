import React, { useState, useRef, useMemo } from 'react';
import { Play, Plus, Film, Heart, Eye, EyeOff, Download, Trash2, Smartphone, Lock, Award, Upload, Coins } from 'lucide-react';
import { VideoItem, CategoryType, AppBannerConfig, UserProfile } from '../types';
import { soundFX } from '../utils/audio';
import { BannerAd300x250 } from '../components/BannerAd300x250';
import { BannerAd320x50 } from '../components/BannerAd320x50';
import { InGridAdCard } from '../components/InGridAdCard';
import { AutoScrollSentinel } from '../components/AutoScrollSentinel';
import { triggerMediaDownload } from '../utils/downloadHelper';
import { formatLikes } from '../utils/formatters';
import { isVideoLocked, isVideoCardBlurred, isCoinLockedVideo, getMediaCoinPrice } from '../utils/unlockStore';
import { getLocalVideoBlob } from '../utils/videoStorage';
import { getVideoThumbnailFallbackUrl, handleImageFallback } from '../utils/mediaFallback';
import { isAuthenticUserVideo } from '../utils/persistentMediaStore';
import { sortMediaNewestFirst, fetchVideoBlobFromFirestoreChunks, extractStreamVideoId, prefetchVideoSource } from '../utils/cloudMediaStore';

interface VideoViewProps {
  videos: VideoItem[];
  onSelectVideo: (video: VideoItem) => void;
  onOpenUpload: () => void;
  searchQuery: string;
  showUpload?: boolean;
  bannerConfig?: AppBannerConfig;
  userProfile?: UserProfile;
  isAdmin?: boolean;
  isUserAuthenticated?: boolean;
  onRequireLogin?: (reasonBn: string, onAfterLogin?: () => void) => boolean;
  onDeleteVideo?: (videoId: string) => void;
  onRequestUnlockVideo?: (video: VideoItem) => void;
  onRequestDownloadVideo?: (video: VideoItem, onEarnedReward: () => void) => void;
}

const CATEGORIES: CategoryType[] = [
  'All',
  'Aesthetic',
  'Nature',
  'Night',
  'Cinematic',
  'Glamour',
];

export const VideoView: React.FC<VideoViewProps> = ({
  videos,
  onSelectVideo,
  onOpenUpload,
  searchQuery,
  showUpload = false,
  bannerConfig,
  userProfile,
  isAdmin = false,
  isUserAuthenticated = false,
  onRequireLogin,
  onDeleteVideo,
  onRequestUnlockVideo,
  onRequestDownloadVideo,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<CategoryType>('All');
  const [visibleCount, setVisibleCount] = useState(24);
  const privateFileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setVisibleCount(24);
  }, [selectedCategory, searchQuery]);

  const handlePlayPrivatePhoneVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    const privateItem: VideoItem = {
      id: `private-local-${Date.now()}`,
      title: file.name.replace(/\.[^/.]+$/, ''),
      category: 'All',
      videoUrl: objectUrl,
      thumbnailUrl: '',
      fallbackGradient: 'linear-gradient(135deg, #8b4dff, #00d2ff)',
      duration: 'Gallery',
      views: 1,
      likes: 1,
      author: 'Phone Gallery',
      slotNumber: 0,
      tags: ['Private', 'Local'],
      createdAt: 'Just now',
      videoType: 'direct',
      isPrivatePhoneVideo: true,
      isLocked: false,
    };
    (privateItem as any).rawFile = file;
    soundFX.playSuccess();
    onSelectVideo(privateItem);
    if (privateFileInputRef.current) privateFileInputRef.current.value = '';
  };

  const filtered = useMemo(
    () =>
      videos.filter((video) => {
        if (!video || !isAuthenticUserVideo(video)) return false;
        if (selectedCategory !== 'All' && video.category !== selectedCategory) {
          return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchTitle = (video.title || '').toLowerCase().includes(q);
          const matchTag = Array.isArray(video.tags) && video.tags.some((t) => (t || '').toLowerCase().includes(q));
          const matchAuthor = (video.author || '').toLowerCase().includes(q);
          if (!matchTitle && !matchTag && !matchAuthor) return false;
        }
        return true;
      }),
    [videos, selectedCategory, searchQuery]
  );

  // Sort newest uploaded videos first so newly added slots appear at the top
  const sortedVideos = useMemo(() => [...filtered].sort(sortMediaNewestFirst), [filtered]);

  // Pre-warm VideoPlayerModal chunk + start/end metadata chunks of top 4 unlocked videos when progressive streaming is ready
  React.useEffect(() => {
    import('../components/VideoPlayerModal').catch(() => {});
    if (sortedVideos.length === 0) return;
    const timer = window.setTimeout(() => {
      let warmed = 0;
      for (const vid of sortedVideos) {
        if (warmed >= 2) break;
        if (!isVideoLocked(vid, bannerConfig, userProfile)) {
          prefetchVideoSource(vid, { lightweightOnly: true });
          warmed++;
        }
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [sortedVideos, bannerConfig, userProfile]);

  return (
    <div className="space-y-4 pb-24 animate-in fade-in duration-300">
      {/* Title & 50 Slots counter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#252a3d]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-xl font-bold text-white">Video Gallery</h1>
            <span className="text-[11px] font-mono-numbers px-2 py-0.5 rounded-full bg-[#8b4dff]/15 border border-[#8b4dff]/30 text-[#c084fc] font-bold">
              {videos.length} / 500 Slots
            </span>
          </div>
          <p className="text-xs text-[#9da4b8] mt-0.5">
            High definition video clips, cinematic loops & reels. Tap any slot to stream.
          </p>
        </div>

        {/* Action Controls: Upload Video & Phone Play */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Main Direct Video Upload Button */}
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              onOpenUpload();
            }}
            className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] hover:brightness-110 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-lg shadow-[#ff35bb]/25 active:scale-95 transition-all"
            title="নতুন ভিডিও গ্যালারিতে আপলোড ও পাবলিশ করুন"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>ভিডিও আপলোড করুন (Upload Video)</span>
          </button>

          {/* Play from Phone Gallery Privately */}
          <input
            type="file"
            ref={privateFileInputRef}
            accept="video/*"
            onChange={handlePlayPrivatePhoneVideo}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              privateFileInputRef.current?.click();
            }}
            className="px-3 py-1.5 rounded-xl bg-[#151a2d] hover:bg-[#1f2642] text-[#9da4b8] hover:text-white border border-[#252a3d] text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 shadow-sm"
            title="আপনার ফোনের যেকোনো পার্সোনাল ভিডিও সরাসরি প্লেয়ারে চালান"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#00d2ff]" />
            <span>📱 ফোন থেকে প্লে</span>
          </button>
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
                setSelectedCategory(cat);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-gradient-to-r from-[#8b4dff] to-[#00d2ff] text-white shadow-md shadow-[#8b4dff]/30'
                  : 'bg-[#151a2d] text-[#9da4b8] hover:text-white hover:bg-[#1f2642] border border-[#252a3d]'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Video Grid: 2 videos per line */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4 w-full max-w-2xl mx-auto">
        {sortedVideos.slice(0, visibleCount).map((video, index) => {
          const isCoinLocked = isCoinLockedVideo(video, userProfile);
          const isAdLocked = !isCoinLocked && isVideoLocked(video, bannerConfig, userProfile);
          const isBlurred = isVideoCardBlurred(video, bannerConfig, userProfile);
          const isBlurOnly = isBlurred && !isCoinLocked && !isAdLocked;
          const isLocked = isCoinLocked || isAdLocked;
          const coinPrice = getMediaCoinPrice(video, bannerConfig);
          const showInGridAd = index === 2 || (index > 2 && (index - 2) % 5 === 0);
          const adCardsSoFar = index >= 2 ? 1 + Math.floor((index - 2) / 5) : 0;
          const totalGridCells = index + 1 + adCardsSoFar;
          const showFullBanner = totalGridCells % 6 === 0 && index < Math.min(sortedVideos.length, visibleCount) - 1;
          const adStep = Math.floor(totalGridCells / 6);

          return (
            <React.Fragment key={video.id ? `video-${video.id}` : `video-slot-${video.slotNumber}-${index}`}>
              <div
                onMouseEnter={() => { if (!isLocked) prefetchVideoSource(video, { lightweightOnly: true }); }}
                onPointerDown={() => { if (!isLocked) prefetchVideoSource(video, { lightweightOnly: true }); }}
                onClick={() => {
                  soundFX.playPop();
                  if (isAdLocked) {
                    if (onRequestUnlockVideo) onRequestUnlockVideo(video);
                  } else {
                    onSelectVideo(video);
                  }
                }}
                className={`group relative rounded-xl sm:rounded-2xl overflow-hidden bg-[#151a2d] border cursor-pointer transition-all flex flex-col shadow-md ${
                  isLocked
                    ? 'border-amber-500/40 hover:border-amber-500/70 shadow-amber-500/10'
                    : isBlurOnly
                    ? 'border-[#ff35bb]/40 hover:border-[#ff35bb]/70'
                    : 'border-[#252a3d] hover:border-[#8b4dff]/60'
                }`}
              >
                {/* Thumbnail aspect */}
                <div className="relative aspect-video bg-[#0b0e18] overflow-hidden">
                  <div
                    className="absolute inset-0"
                    style={{ background: video.fallbackGradient || 'linear-gradient(135deg, #1b2138, #5a1c72)' }}
                  />
                  {video.thumbnailUrl && video.thumbnailUrl.trim() !== '' ? (
                    <img
                      src={video.thumbnailUrl}
                      alt={video.title || 'Video'}
                      referrerPolicy="no-referrer"
                      loading={index < 6 ? 'eager' : 'lazy'}
                      fetchPriority={index < 4 ? 'high' : 'auto'}
                      decoding="async"
                      onError={(e) => handleImageFallback(e, getVideoThumbnailFallbackUrl(video.slotNumber))}
                      className={`w-full h-full object-cover transition-transform duration-300 ${
                        isBlurred ? 'blur-md scale-110 opacity-55' : 'group-hover:scale-105 opacity-90'
                      }`}
                    />
                  ) : null}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20" />

                  {/* Play Icon / Coin Lock Blur / Blur Only / Ad Lock Overlay */}
                  {isCoinLocked ? (
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-md flex flex-col items-center justify-center p-2 text-center z-20 space-y-1.5">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/25 border border-amber-500/50 text-amber-300 flex items-center justify-center shadow-lg shadow-amber-500/20">
                        <Coins className="w-4 h-4 text-amber-300" />
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-[9px] font-extrabold shadow-md flex items-center gap-1 border border-white/20">
                        <Lock className="w-3 h-3" />
                        <span>{coinPrice} Coins আনলক</span>
                      </span>
                    </div>
                  ) : isBlurOnly ? (
                    <div className="absolute inset-0 bg-black/35 backdrop-blur-sm flex flex-col items-center justify-center p-2 text-center z-20 space-y-1">
                      <div className="w-9 h-9 rounded-full bg-black/75 border border-[#ff35bb]/50 text-[#ff9ce0] flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                        <Play className="w-3.5 h-3.5 fill-white ml-0.5 text-white" />
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-black/80 border border-[#ff35bb]/40 text-[#ff9ce0] text-[9px] font-bold">
                        শুধু ব্লার
                      </span>
                    </div>
                  ) : !isLocked ? (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-9 h-9 rounded-full bg-black/75 group-hover:bg-[#ff35bb] text-white flex items-center justify-center transition-all group-hover:scale-110 shadow-lg">
                        <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                      </div>
                    </div>
                  ) : (
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-md flex flex-col items-center justify-center p-2 text-center z-20 space-y-1.5">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/25 border border-amber-500/50 text-amber-300 flex items-center justify-center shadow-lg shadow-amber-500/20">
                        <Lock className="w-4 h-4 text-amber-400" />
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          soundFX.playPop();
                          if (onRequestUnlockVideo) onRequestUnlockVideo(video);
                        }}
                        className="px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] hover:opacity-95 text-white text-[9px] font-extrabold shadow-md shadow-amber-500/30 active:scale-95 transition-all flex items-center gap-1 border border-white/20"
                      >
                        <Award className="w-3 h-3 text-amber-200 fill-amber-200" />
                        <span>Watch Ad to Unlock</span>
                      </button>
                    </div>
                  )}

                  {/* Top slot pill */}
                  <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/75 text-[9px] font-mono-numbers text-white/90">
                    Slot #{String(video.slotNumber).padStart(2, '0')}/500
                  </div>

                {/* Direct Download Button */}
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (isCoinLocked) {
                      soundFX.playPop();
                      onSelectVideo(video);
                      return;
                    }
                    if (isAdLocked) {
                      soundFX.playPop();
                      if (onRequestUnlockVideo) onRequestUnlockVideo(video);
                      return;
                    }
                    const runDownload = async () => {
                      soundFX.playSuccess();
                      const filename = `SUZIKA_${(video.title || 'Video').replace(/\s+/g, '_')}_Slot${video.slotNumber}.mp4`;
                      let targetUrl = video.videoUrl;
                      if (!targetUrl || targetUrl === 'local-blob' || targetUrl === 'local-indexeddb' || (!targetUrl.startsWith('http') && !targetUrl.startsWith('data:') && !targetUrl.startsWith('blob:') && !targetUrl.startsWith('/'))) {
                        const blob = (await getLocalVideoBlob(video.id)) || (await fetchVideoBlobFromFirestoreChunks(video.id));
                        if (blob) {
                          targetUrl = URL.createObjectURL(blob);
                        }
                      } else if (targetUrl.startsWith('/api/video-stream/')) {
                        try {
                          const headRes = await fetch(targetUrl, { method: 'HEAD' });
                          if (!headRes.ok) {
                            const chunkId = extractStreamVideoId(targetUrl) || video.id;
                            const blob = (await getLocalVideoBlob(video.id)) || (await fetchVideoBlobFromFirestoreChunks(chunkId));
                            if (blob) targetUrl = URL.createObjectURL(blob);
                          }
                        } catch {}
                      }
                      if (targetUrl) {
                        await triggerMediaDownload(targetUrl, filename);
                      }
                    };
                    const proceedDownload = async () => {
                      if (bannerConfig?.enableAds !== false && bannerConfig?.requireAdForDownloads !== false && onRequestDownloadVideo) {
                        soundFX.playPop();
                        onRequestDownloadVideo(video, () => {
                          runDownload();
                        });
                      } else {
                        await runDownload();
                      }
                    };
                    await proceedDownload();
                  }}
                  className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/75 hover:bg-emerald-600 text-emerald-400 hover:text-white flex items-center justify-center transition-all shadow-md z-10"
                  title="ভিডিও ডাউনলোড করুন (Download Video)"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>

                {/* Admin Delete Video Button */}
                {isAdmin && onDeleteVideo && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      soundFX.playPop();
                      onDeleteVideo(video.id);
                    }}
                    className="absolute bottom-2 left-2 w-7 h-7 rounded-lg bg-red-900/80 hover:bg-red-600 text-red-300 hover:text-white flex items-center justify-center transition-all shadow-md z-10 active:scale-95"
                    title="সরাসরি ভিডিও ডিলিট করুন (Delete Video)"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Duration badge */}
                <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/80 text-[9px] font-mono-numbers text-white font-semibold">
                  ▶ {video.duration}
                </div>
              </div>

              {/* Video Card Details */}
              <div className="p-3 flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="font-display font-bold text-xs text-white line-clamp-1 group-hover:text-[#ff35bb] transition-colors">
                    {video.title}
                  </h3>
                  <p className="text-[11px] text-[#9da4b8] mt-0.5">{video.author} · {video.category}</p>
                </div>

                <div className="flex items-center justify-between text-[10px] text-[#9da4b8] pt-2 border-t border-[#252a3d]/60 mt-2 font-mono-numbers">
                  <span className="flex items-center gap-1">
                    <Eye className="w-3 h-3 text-[#00d2ff]" />
                    {video.views.toLocaleString()}
                  </span>
                  <span className="flex items-center gap-1">
                    <Heart className={`w-3 h-3 ${video.isLiked ? 'text-[#ff35bb] fill-[#ff35bb]' : ''}`} />
                    {formatLikes(video.likes, video.slotNumber, video.id)}
                  </span>
                </div>
              </div>
            </div>

            {/* Native In-Grid AD Card (slot #4 Row 2 Right & repeating every 5 videos) */}
            {showInGridAd && (
              <InGridAdCard
                placement={`video-ingrid-${index}`}
                config={bannerConfig}
                aspectClass="min-h-[168px] h-full"
              />
            )}

            {/* In-feed Video Ad Banner aligned cleanly on even 2-column rows */}
            {showFullBanner && (
              <div className="col-span-full w-full max-w-full overflow-hidden my-1">
                {adStep % 2 === 1 ? (
                  <BannerAd320x50 placement={`video-scroll-${adStep}`} config={bannerConfig} className="!my-0" />
                ) : (
                  <BannerAd300x250 placement={`video-scroll-${adStep}`} config={bannerConfig} className="!my-0" />
                )}
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>

      <AutoScrollSentinel
        hasMore={sortedVideos.length > visibleCount}
        onLoadMore={() => setVisibleCount((c) => Math.min(sortedVideos.length, c + 24))}
        label="আরও ভিডিও অটোমেটিক লোড হচ্ছে..."
        remainingCount={Math.max(0, sortedVideos.length - visibleCount)}
      />

      {/* Bottom Ad matching exact video grid width */}
      <div className="w-full max-w-2xl mx-auto overflow-hidden">
        <BannerAd300x250 placement="videos" config={bannerConfig} className="!my-0" />
      </div>
    </div>
  );
};
