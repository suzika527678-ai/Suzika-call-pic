import React, { useMemo } from 'react';
import { Flame, Lock, Unlock, Coins, Play, Clock, ShieldCheck, Sparkles, PlusCircle } from 'lucide-react';
import { AppBannerConfig, CoinRechargeRequest, PrivateGalleryName, PrivateVideoItem, UserProfile } from '../types';
import { PRIVATE_GALLERIES } from '../data/initialData';
import { soundFX } from '../utils/audio';
import { BannerAd320x50 } from '../components/BannerAd320x50';
import { BannerAd300x250 } from '../components/BannerAd300x250';
import { InGridAdCard } from '../components/InGridAdCard';
import { AutoScrollSentinel } from '../components/AutoScrollSentinel';
import { sortMediaNewestFirst, prefetchVideoSource } from '../utils/cloudMediaStore';
import {
  getEffectiveFreePreviewSeconds,
  getGlobalFreePreviewSeconds,
  loadUsedPreviewMap,
} from '../utils/privatePreview';

interface PrivateGalleryViewProps {
  privateVideos: PrivateVideoItem[];
  selectedGallery: PrivateGalleryName | 'All';
  onSelectGallery: (gallery: PrivateGalleryName | 'All') => void;
  userProfile: UserProfile;
  userRequests: CoinRechargeRequest[];
  onSelectVideo: (video: PrivateVideoItem) => void;
  onOpenRecharge: () => void;
  isAdmin?: boolean;
  onOpenAdminPrivate?: () => void;
  bannerConfig?: AppBannerConfig;
}

export const PrivateGalleryView: React.FC<PrivateGalleryViewProps> = ({
  privateVideos,
  selectedGallery,
  onSelectGallery,
  userProfile,
  userRequests,
  onSelectVideo,
  onOpenRecharge,
  isAdmin = false,
  onOpenAdminPrivate,
  bannerConfig,
}) => {
  const [visibleCount, setVisibleCount] = React.useState(24);
  React.useEffect(() => {
    setVisibleCount(24);
  }, [selectedGallery]);

  const [previewRevision, setPreviewRevision] = React.useState(0);
  React.useEffect(() => {
    const onPreviewUpdated = () => setPreviewRevision((r) => r + 1);
    window.addEventListener('suzika-preview-used-updated', onPreviewUpdated);
    return () => window.removeEventListener('suzika-preview-used-updated', onPreviewUpdated);
  }, []);

  const unlockedIds = userProfile.unlockedPrivateVideoIds || [];
  const userCoins = userProfile.coins || 0;
  const pendingCount = userRequests.filter((r) => r.status === 'pending').length;
  const globalFreeSeconds = getGlobalFreePreviewSeconds(bannerConfig);
  const usedPreviewMap = useMemo(
    () => loadUsedPreviewMap(),
    [privateVideos.length, globalFreeSeconds, previewRevision]
  );

  const filteredVideos = useMemo(
    () =>
      [...privateVideos]
        .filter(
          (v) =>
            selectedGallery === 'All' ||
            v.gallery === selectedGallery ||
            (Array.isArray(v.galleries) && v.galleries.includes(selectedGallery))
        )
        .sort(sortMediaNewestFirst),
    [privateVideos, selectedGallery]
  );

  // Pre-warm PrivateVideoModal chunk + Chunk 0/MOOV atom for top 8 visible videos so 1-click playback starts instantly
  React.useEffect(() => {
    import('../components/PrivateVideoModal').catch(() => {});
    if (filteredVideos.length === 0) return;
    const timer = window.setTimeout(() => {
      let warmed = 0;
      for (const vid of filteredVideos) {
        if (warmed >= 3) break;
        const unlocked = isAdmin || unlockedIds.includes(vid.id);
        const freeSec = getEffectiveFreePreviewSeconds(vid, bannerConfig);
        const usedSec = usedPreviewMap[vid.id];
        const previewAvailable = freeSec > 0 && !(typeof usedSec === 'number' && usedSec >= freeSec);
        if (unlocked || previewAvailable) {
          prefetchVideoSource(vid, { lightweightOnly: true });
          warmed++;
        }
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [filteredVideos, isAdmin, unlockedIds, usedPreviewMap, bannerConfig]);

  return (
    <div className="w-full max-w-full min-w-0 space-y-4 pb-24 animate-in fade-in duration-300">
      {/* Top Wallet & Private VIP Header */}
      <div className="p-4 rounded-3xl bg-gradient-to-br from-[#2a0e3f] via-[#15182c] to-[#0e1e36] border border-[#ff35bb]/40 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 text-[10px] font-black uppercase">
                <Flame className="w-3 h-3" />
                <span>18+ Global Adult &amp; VIP</span>
              </span>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                  {pendingCount} Pending Request
                </span>
              )}
            </div>
            <h1 className="font-display font-black text-xl text-white mt-1.5">
              Private VIP Galleries
            </h1>
            <p className="text-xs text-[#c8cde0]">
              {globalFreeSeconds <= 0
                ? 'ফ্রি প্রিভিউ বন্ধ (0s) — পুরো ভিডিও আনলক করতে কয়েন ব্যবহার করুন।'
                : `প্রতিটি ভিডিওতে ডিফল্ট ${globalFreeSeconds} সেকেন্ড ফ্রি প্রিভিউ — পুরো ভিডিও আনলক করতে কয়েন ব্যবহার করুন।`}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="px-3.5 py-2 rounded-2xl bg-[#080a12]/90 border border-amber-400/40 flex items-center gap-2">
              <Coins className="w-4 h-4 text-amber-400" />
              <div className="text-left leading-tight">
                <span className="text-[10px] text-[#9da4b8] block">আপনার কয়েন</span>
                <span className="text-sm font-black text-white font-mono-numbers">{userCoins} Coins</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                onOpenRecharge();
              }}
              className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] text-white text-xs font-extrabold shadow-lg shadow-[#ff35bb]/25 hover:brightness-110 active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>কয়েন রিচার্জ</span>
            </button>
          </div>
        </div>

        {/* Supported Mobile Payment Badges */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px] text-[#b8bfd2]">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>পেমেন্ট সাপোর্ট:</span>
            <span className="px-2 py-0.5 rounded-md bg-[#e2136e]/20 text-[#ff6eb2] font-bold">bKash</span>
            <span className="px-2 py-0.5 rounded-md bg-[#f6921e]/20 text-[#fdba74] font-bold">Nagad</span>
            <span className="px-2 py-0.5 rounded-md bg-[#8c3494]/25 text-[#d8b4fe] font-bold">Rocket</span>
          </div>

          {isAdmin && onOpenAdminPrivate && (
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                onOpenAdminPrivate();
              }}
              className="px-3 py-1 rounded-xl bg-amber-400 text-black font-black text-[11px] flex items-center gap-1 shadow"
            >
              <Sparkles className="w-3 h-3" />
              <span>Admin: Add Private Video</span>
            </button>
          )}
        </div>
      </div>

      {/* Private Gallery Selector Cards */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        <button
          type="button"
          onClick={() => {
            soundFX.playPop();
            onSelectGallery('All');
          }}
          className={`px-3.5 py-2.5 rounded-2xl border text-left shrink-0 transition-all cursor-pointer ${
            selectedGallery === 'All'
              ? 'bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] border-transparent text-white shadow-lg shadow-[#ff35bb]/25'
              : 'bg-[#111522] border-[#252a3d] text-[#9da4b8] hover:text-white'
          }`}
        >
          <div className="text-xs font-extrabold">সব গ্যালারি (All)</div>
          <div className="text-[10px] opacity-80">{privateVideos.length} Videos</div>
        </button>

        {PRIVATE_GALLERIES.map((gal) => {
          const active = selectedGallery === gal.id;
          const count = privateVideos.filter(
            (v) => v.gallery === gal.id || (Array.isArray(v.galleries) && v.galleries.includes(gal.id))
          ).length;
          return (
            <button
              key={gal.id}
              type="button"
              onClick={() => {
                soundFX.playPop();
                onSelectGallery(gal.id);
              }}
              className={`px-3.5 py-2 rounded-2xl border text-left shrink-0 min-w-[140px] transition-all cursor-pointer ${
                active
                  ? `bg-gradient-to-r ${gal.gradient} border-transparent text-white shadow-lg`
                  : 'bg-[#111522] border-[#252a3d] text-[#9da4b8] hover:text-white'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-extrabold">{gal.label}</span>
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-black/30 text-white">
                  {gal.badge}
                </span>
              </div>
              <div className="text-[10px] opacity-80 mt-0.5">
                {gal.subtitle} · {count}
              </div>
            </button>
          );
        })}
      </div>

      {/* Blurred Private Videos Grid */}
      {filteredVideos.length === 0 ? (
        <div className="p-8 rounded-3xl bg-[#111522] border border-dashed border-[#ff35bb]/35 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#ff35bb]/15 border border-[#ff35bb]/35 flex items-center justify-center mx-auto text-[#ff35bb]">
            <Lock className="w-7 h-7" />
          </div>
          <h3 className="font-display font-bold text-base text-white">
            {selectedGallery === 'All'
              ? 'প্রাইভেট গ্যালারিতে এখনো ভিডিও যোগ করা হয়নি'
              : `${selectedGallery} গ্যালারিতে এখনো কোনো ভিডিও নেই`}
          </h3>
          <p className="text-xs text-[#9da4b8] max-w-sm mx-auto leading-relaxed">
            অ্যাডমিন প্যানেল থেকে <strong>Private VIP &amp; Coins</strong> সেকশনে গিয়ে Global Adult ও অন্যান্য প্রাইভেট গ্যালারির ভিডিও আপলোড করলেই এখানে আপনার সেট করা ফ্রি প্রিভিউ সময় ও কয়েন লকসহ দেখা যাবে।
          </p>
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              onOpenRecharge();
            }}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Coins className="w-3.5 h-3.5" />
            <span>কয়েন রিচার্জ দেখুন</span>
          </button>
        </div>
      ) : (
        <>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4 w-full max-w-3xl mx-auto">
          {filteredVideos.slice(0, visibleCount).map((video, index) => {
            const isUnlocked = isAdmin || unlockedIds.includes(video.id);
            const freeSec = getEffectiveFreePreviewSeconds(video, bannerConfig);
            const usedSec = usedPreviewMap[video.id];
            const previewUsed = freeSec <= 0 || (typeof usedSec === 'number' && usedSec >= freeSec);

            const canPrefetch = isUnlocked || !previewUsed;
            const showInGridAd = index === 2 || (index > 2 && (index - 2) % 5 === 0);
            const adCardsSoFar = index >= 2 ? 1 + Math.floor((index - 2) / 5) : 0;
            const totalGridCells = index + 1 + adCardsSoFar;
            const showFullBanner = totalGridCells % 12 === 0 && index < Math.min(filteredVideos.length, visibleCount) - 1;
            const adStep = Math.floor(totalGridCells / 12);

            return (
              <React.Fragment key={video.id}>
                <div
                  onMouseEnter={() => { if (canPrefetch) prefetchVideoSource(video, { lightweightOnly: true }); }}
                  onPointerDown={() => { if (canPrefetch) prefetchVideoSource(video, { lightweightOnly: true }); }}
                  onClick={() => {
                  soundFX.playPop();
                  onSelectVideo(video);
                }}
                className={`aspect-[3/4] rounded-2xl overflow-hidden relative cursor-pointer group border bg-[#151a2d] shadow-xl transition-all active:scale-[0.98] ${
                  isUnlocked
                    ? 'border-emerald-500/45 hover:border-emerald-400'
                    : 'border-[#ff35bb]/35 hover:border-[#ff35bb]'
                }`}
              >
                {/* Fallback gradient */}
                <div
                  className="absolute inset-0"
                  style={{ background: video.fallbackGradient || 'linear-gradient(135deg, #2d1447, #6e184b)' }}
                />

                {/* Blurred Video Thumbnail (Unblurred if unlocked) */}
                {video.thumbnailUrl && !video.thumbnailUrl.startsWith('blob:') ? (
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    loading={index < 6 ? 'eager' : 'lazy'}
                    fetchPriority={index < 4 ? 'high' : 'auto'}
                    decoding="async"
                    className={`absolute inset-0 w-full h-full object-cover object-center transition-all duration-300 ${
                      isUnlocked ? 'group-hover:scale-105' : 'blur-md scale-105 opacity-65'
                    }`}
                  />
                ) : null}

                {/* Dark Vignette */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/40" />

                {/* Top Badges: Gallery + Free Timing Status + Coin Cost */}
                <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1 z-10">
                  <span className="px-2 py-0.5 rounded-full bg-black/75 border border-white/15 text-[9px] font-bold text-[#ff8ce4] truncate">
                    {video.gallery}
                  </span>

                  {isUnlocked ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/50 text-emerald-300 text-[9px] font-bold flex items-center gap-0.5 shrink-0">
                      <Unlock className="w-2.5 h-2.5" />
                      <span>Open</span>
                    </span>
                  ) : (
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="px-2 py-0.5 rounded-full bg-amber-400 text-black text-[9px] font-black flex items-center gap-0.5 shadow">
                        <Coins className="w-2.5 h-2.5" />
                        <span>{video.coinPrice}</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[8px] font-black flex items-center gap-0.5 border backdrop-blur-sm ${
                          freeSec <= 0
                            ? 'bg-red-500/85 border-red-300/40 text-white'
                            : previewUsed
                            ? 'bg-black/80 border-amber-400/50 text-amber-300'
                            : 'bg-[#00d2ff]/85 border-white/30 text-black'
                        }`}
                      >
                        {freeSec <= 0 || previewUsed ? (
                          <Lock className="w-2 h-2" />
                        ) : (
                          <Clock className="w-2 h-2" />
                        )}
                        <span>
                          {freeSec <= 0 ? '0s · লক' : previewUsed ? `${freeSec}s শেষ · লক` : `${freeSec}s ফ্রি`}
                        </span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Center Play / Lock CTA */}
                <div className="absolute inset-0 flex flex-col items-center justify-center p-3 text-center z-10 space-y-2">
                  {(() => {
                    const canPlayOneClick = isUnlocked || !previewUsed;
                    return (
                      <>
                        <div
                          className={`w-12 h-12 rounded-2xl flex items-center justify-center border shadow-xl transition-transform group-hover:scale-110 ${
                            isUnlocked
                              ? 'bg-emerald-500/30 border-emerald-400/70 text-white shadow-emerald-500/30'
                              : canPlayOneClick
                              ? 'bg-gradient-to-tr from-[#ff2e63]/85 to-[#ff7b00]/85 border-white/40 text-white shadow-[#ff2e63]/40'
                              : 'bg-black/75 border-[#ff35bb]/60 text-amber-300'
                          }`}
                        >
                          {canPlayOneClick ? (
                            <Play className="w-5 h-5 fill-white ml-0.5" />
                          ) : (
                            <Lock className="w-5 h-5" />
                          )}
                        </div>

                        {!isUnlocked && (
                          <span
                            className={`px-2.5 py-1 rounded-full text-white text-[10px] font-extrabold shadow-lg flex items-center gap-1 ${
                              canPlayOneClick
                                ? 'bg-gradient-to-r from-[#ff2e63] via-[#ff35bb] to-[#8b4dff]'
                                : 'bg-black/80 border border-amber-400/50 text-amber-300'
                            }`}
                          >
                            {canPlayOneClick ? <Clock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                            <span>
                              {canPlayOneClick
                                ? `১ ক্লিকে প্লে (${freeSec}s ফ্রি)`
                                : freeSec <= 0
                                ? `0s ফ্রি নেই · ${video.coinPrice} Coins`
                                : `আনলক (${video.coinPrice} Coins)`}
                            </span>
                          </span>
                        )}
                      </>
                    );
                  })()}
                </div>

                {/* Bottom Title & Duration */}
                <div className="absolute bottom-2 left-2.5 right-2.5 z-10">
                  <h3 className="text-xs font-bold text-white truncate drop-shadow">{video.title}</h3>
                  <div className="flex items-center justify-between text-[10px] text-[#cbd5e1] mt-0.5">
                    <span>{video.duration || '0:30'}</span>
                    <span>{isUnlocked ? 'Full HD Unlocked' : `${video.coinPrice} Coins`}</span>
                  </div>
                </div>
              </div>

              {/* Native In-Grid AD Card (placed at Row 2 Right slot #4 & repeating every 5 videos) */}
              {showInGridAd && (
                <InGridAdCard
                  placement={`private-ingrid-${index}`}
                  config={bannerConfig}
                  aspectClass="aspect-[3/4]"
                />
              )}

              {/* Periodic In-Feed Full-Width Banner Ad aligned cleanly on complete rows */}
              {showFullBanner && (
                <div className="col-span-full w-full max-w-full overflow-hidden my-1">
                  {adStep % 2 === 1 ? (
                    <BannerAd320x50 placement={`private-scroll-${adStep}`} config={bannerConfig} className="!my-0" />
                  ) : (
                    <BannerAd300x250 placement={`private-scroll-${adStep}`} config={bannerConfig} className="!my-0" />
                  )}
                </div>
              )}
            </React.Fragment>
            );
          })}
        </div>
        <AutoScrollSentinel
          hasMore={filteredVideos.length > visibleCount}
          onLoadMore={() => setVisibleCount((c) => Math.min(filteredVideos.length, c + 24))}
          label="আরও প্রাইভেট ভিডিও অটোমেটিক লোড হচ্ছে..."
          remainingCount={Math.max(0, filteredVideos.length - visibleCount)}
        />
        </>
      )}

      {/* Bottom Ad matching exact video grid width */}
      <div className="w-full max-w-3xl mx-auto overflow-hidden">
        <BannerAd300x250 placement="private-bottom" config={bannerConfig} className="!my-0" />
      </div>
    </div>
  );
};
