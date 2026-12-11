import React, { useEffect, useRef, useState } from 'react';
import { X, Lock, Coins, Clock, Unlock, Sparkles, Loader2, ShieldAlert, Play, VolumeX, ExternalLink, Edit3, Check, Trash2 } from 'lucide-react';
import { AppBannerConfig, PrivateGalleryName, PrivateVideoItem } from '../types';
import { PRIVATE_GALLERIES } from '../data/initialData';
import { soundFX } from '../utils/audio';
import { parseYouTubeUrl, getLocalVideoBlob } from '../utils/videoStorage';
import {
  extractStreamVideoId,
  fetchVideoBlobFromFirestoreChunks,
  getCachedMemoryVideoUrl,
  setCachedMemoryVideoBlob,
  isStreamingVideoReady,
  isStreamingVideoReadySync,
} from '../utils/cloudMediaStore';
import {
  buildSecondOptions,
  getEffectiveFreePreviewSeconds,
  getGlobalFreePreviewSeconds,
  isPreviewAlreadyUsed,
  markPreviewUsedSeconds,
  parseDurationToSeconds,
} from '../utils/privatePreview';

interface PrivateVideoModalProps {
  video: PrivateVideoItem | null;
  onClose: () => void;
  userCoins: number;
  isUnlocked: boolean;
  isAdmin?: boolean;
  bannerConfig?: AppBannerConfig;
  onUnlockWithCoins: (video: PrivateVideoItem) => Promise<boolean> | boolean;
  onOpenRecharge: () => void;
  onAdminUpdateVideo?: (updated: PrivateVideoItem) => Promise<void> | void;
  onAdminDeleteVideo?: (id: string) => void;
}

export const PrivateVideoModal: React.FC<PrivateVideoModalProps> = ({
  video,
  onClose,
  userCoins,
  isUnlocked,
  isAdmin = false,
  bannerConfig,
  onUnlockWithCoins,
  onOpenRecharge,
  onAdminUpdateVideo,
  onAdminDeleteVideo,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const previewCountdownIntervalRef = useRef<number | null>(null);
  const bufferingTimerRef = useRef<number | null>(null);
  const stallRecoveryTimerRef = useRef<number | null>(null);
  const pendingResumeTimeRef = useRef<number>(0);
  const recoveringStallRef = useRef<boolean>(false);
  const lastProgressAtRef = useRef<number>(Date.now());
  const playInFlightRef = useRef<boolean>(false);
  const lastMotionTimeRef = useRef<number>(0);
  const lastMotionWallRef = useRef<number>(Date.now());

  const effectivePreviewSeconds = getEffectiveFreePreviewSeconds(video, bannerConfig);
  const globalFreeSeconds = getGlobalFreePreviewSeconds(bannerConfig);

  const [resolvedUrl, setResolvedUrl] = useState('');
  const [isYouTube, setIsYouTube] = useState(false);
  const [isLoadingSource, setIsLoadingSource] = useState(true);
  const [isPreparingPlayback, setIsPreparingPlayback] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [previewLocked, setPreviewLocked] = useState(false);
  const [previewStarted, setPreviewStarted] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(effectivePreviewSeconds);
  const [unlockError, setUnlockError] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isAutoMuted, setIsAutoMuted] = useState(false);
  const [needsTapToPlay, setNeedsTapToPlay] = useState(false);

  // Admin Smart Edit state inside player
  const [showSmartEdit, setShowSmartEdit] = useState<boolean>(isAdmin);
  const [editTitle, setEditTitle] = useState<string>(video?.title || '');
  const [editGallery, setEditGallery] = useState<PrivateGalleryName>(video?.gallery || 'Global Adult');
  const [editFreeSec, setEditFreeSec] = useState<string>(
    typeof video?.freePreviewSeconds === 'number' ? String(video.freePreviewSeconds) : ''
  );
  const [editCoins, setEditCoins] = useState<string>(String(video?.coinPrice || 50));
  const [detectedDurationSec, setDetectedDurationSec] = useState<number>(() =>
    parseDurationToSeconds(video?.duration, 60)
  );
  const [smartEditSaved, setSmartEditSaved] = useState(false);

  useEffect(() => {
    if (!video) return;
    setEditTitle(video.title || '');
    setEditGallery(video.gallery || 'Global Adult');
    setEditFreeSec(typeof video.freePreviewSeconds === 'number' ? String(video.freePreviewSeconds) : '');
    setEditCoins(String(video.coinPrice || 50));
    setDetectedDurationSec(parseDurationToSeconds(video.duration, 60));
    setSmartEditSaved(false);
  }, [video?.id, video?.title, video?.gallery, video?.freePreviewSeconds, video?.coinPrice, video?.duration]);

  const maxVideoSeconds = Math.max(1, detectedDurationSec || 60);
  const allSecondOptions = buildSecondOptions(maxVideoSeconds);
  const sliderSecondsValue =
    editFreeSec.trim() === ''
      ? Math.min(maxVideoSeconds, Math.max(0, globalFreeSeconds))
      : Math.min(maxVideoSeconds, Math.max(0, Math.floor(Number(editFreeSec) || 0)));

  const hasFullAccess = isUnlocked || isAdmin;

  const attemptOneClickPlay = (el: HTMLVideoElement | null) => {
    if (!el || !el.paused || playInFlightRef.current) return;
    el.playsInline = true;
    playInFlightRef.current = true;
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        playInFlightRef.current = false;
        setNeedsTapToPlay(false);
      }).catch(() => {
        // Mobile Chrome / WebView blocks unmuted autoplay -> immediately mute & play in 1 click
        el.muted = true;
        setIsAutoMuted(true);
        const mutedPlay = el.play();
        if (mutedPlay && typeof mutedPlay.then === 'function') {
          mutedPlay
            .then(() => {
              playInFlightRef.current = false;
              setNeedsTapToPlay(false);
            })
            .catch(() => {
              playInFlightRef.current = false;
              setNeedsTapToPlay(true);
            });
        } else {
          playInFlightRef.current = false;
        }
      });
    } else {
      playInFlightRef.current = false;
    }
  };

  const clearBufferingTimers = () => {
    if (bufferingTimerRef.current) {
      window.clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    if (stallRecoveryTimerRef.current) {
      window.clearTimeout(stallRecoveryTimerRef.current);
      stallRecoveryTimerRef.current = null;
    }
  };

  const clearTimers = () => {
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (previewCountdownIntervalRef.current) {
      window.clearInterval(previewCountdownIntervalRef.current);
      previewCountdownIntervalRef.current = null;
    }
    clearBufferingTimers();
  };

  const triggerStallRecovery = async () => {
    if (!video || recoveringStallRef.current) return;
    if (resolvedUrl.startsWith('blob:')) return;
    // Never interrupt active Range streaming while bytes are actively arriving
    if (Date.now() - lastProgressAtRef.current < 6000) return;
    const targetId = extractStreamVideoId(resolvedUrl) || video.id;
    if (!targetId) return;
    recoveringStallRef.current = true;
    try {
      const currentPos = Number(videoRef.current?.currentTime) || 0;
      const localBlob = await getLocalVideoBlob(video.id).catch(() => null);
      const readyBlob =
        localBlob && localBlob.size > 0
          ? localBlob
          : await fetchVideoBlobFromFirestoreChunks(targetId);
      if (readyBlob && readyBlob.size > 0) {
        pendingResumeTimeRef.current = currentPos;
        const cachedUrl = setCachedMemoryVideoBlob(video.id, readyBlob);
        setResolvedUrl(cachedUrl);
      }
    } catch {
    } finally {
      recoveringStallRef.current = false;
    }
  };

  const triggerAutoRelock = (videoId: string) => {
    clearTimers();
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      } catch {}
    }
    if (effectivePreviewSeconds > 0) {
      markPreviewUsedSeconds(videoId, effectivePreviewSeconds);
    }
    setPreviewLocked(true);
    setRemainingSeconds(0);
  };

  const startFreePreviewTimer = (videoId: string, useVideoCurrentTime = false) => {
    if (hasFullAccess || previewLocked || previewCountdownIntervalRef.current || previewTimerRef.current) return;
    if (effectivePreviewSeconds <= 0) {
      triggerAutoRelock(videoId);
      return;
    }
    const targetSec = effectivePreviewSeconds;
    setPreviewStarted(true);
    setRemainingSeconds(targetSec);

    const startedAt = Date.now();
    previewCountdownIntervalRef.current = window.setInterval(() => {
      if (useVideoCurrentTime && videoRef.current) {
        const played = Number(videoRef.current.currentTime) || 0;
        const left = Math.max(0, Number((targetSec - played).toFixed(1)));
        setRemainingSeconds(left);
        if (played >= targetSec) {
          triggerAutoRelock(videoId);
        }
      } else {
        const elapsed = (Date.now() - startedAt) / 1000;
        const left = Math.max(0, Number((targetSec - elapsed).toFixed(1)));
        setRemainingSeconds(left);
      }
    }, 100);

    if (!useVideoCurrentTime) {
      previewTimerRef.current = window.setTimeout(() => {
        triggerAutoRelock(videoId);
      }, targetSec * 1000);
    }
  };

  // Resolve playable video source & check free preview status on open
  useEffect(() => {
    clearTimers();
    setUnlockError('');
    setIsAutoMuted(false);
    setNeedsTapToPlay(false);
    setIsPreparingPlayback(true);
    setIsBuffering(false);
    setPreviewStarted(false);
    setRemainingSeconds(effectivePreviewSeconds);
    pendingResumeTimeRef.current = 0;
    recoveringStallRef.current = false;
    playInFlightRef.current = false;
    lastMotionTimeRef.current = 0;
    lastMotionWallRef.current = Date.now();
    lastProgressAtRef.current = Date.now();

    if (!video) {
      setResolvedUrl('');
      setIsYouTube(false);
      setIsPreparingPlayback(false);
      return;
    }

    let isLockedOnOpen = false;
    if (hasFullAccess) {
      setPreviewLocked(false);
    } else if (effectivePreviewSeconds <= 0) {
      isLockedOnOpen = true;
      setPreviewLocked(true);
      setRemainingSeconds(0);
    } else {
      isLockedOnOpen = isPreviewAlreadyUsed(video.id, effectivePreviewSeconds);
      setPreviewLocked(isLockedOnOpen);
      if (isLockedOnOpen) {
        setRemainingSeconds(0);
      }
    }

    if (isLockedOnOpen) {
      setResolvedUrl('');
      setIsYouTube(false);
      setIsLoadingSource(false);
      setIsPreparingPlayback(false);
      return () => {
        clearTimers();
      };
    }

    const rawUrl = (video.videoUrl || '').trim();
    const yt = parseYouTubeUrl(rawUrl);
    if (yt.isYouTube && yt.embedUrl) {
      setIsYouTube(true);
      setResolvedUrl(`${yt.embedUrl}${yt.embedUrl.includes('?') ? '&' : '?'}autoplay=1&playsinline=1`);
      setIsLoadingSource(false);
      return () => {
        clearTimers();
      };
    }

    setIsYouTube(false);

    // Synchronous fast-path: mount <video> on the very first frame to preserve 1-click user activation
    const memUrl = getCachedMemoryVideoUrl(video.id);
    if (memUrl) {
      setResolvedUrl(memUrl);
      setIsLoadingSource(false);
      setIsPreparingPlayback(false);
      return () => {
        clearTimers();
      };
    }

    const streamId = extractStreamVideoId(rawUrl);
    const syncStreamMode = isStreamingVideoReadySync();
    if ((streamId || video.isCloudChunked) && syncStreamMode !== 'none') {
      const targetStreamUrl = streamId ? rawUrl : `/api/video-stream/${video.id}.mp4`;
      setResolvedUrl(targetStreamUrl);
      setIsLoadingSource(false);
      return () => {
        clearTimers();
      };
    }

    if (rawUrl && (rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('data:'))) {
      setResolvedUrl(rawUrl);
      setIsLoadingSource(false);
      if (rawUrl.startsWith('data:')) setIsPreparingPlayback(false);
      return () => {
        clearTimers();
      };
    }

    let cancelled = false;
    setResolvedUrl('');

    const loadVideoSource = async () => {
      setIsLoadingSource(true);

      if (streamId || video.isCloudChunked) {
        const [localBlob, streamMode] = await Promise.all([
          getLocalVideoBlob(video.id).catch(() => null),
          isStreamingVideoReady(),
        ]);

        if (localBlob && localBlob.size > 0) {
          const cachedUrl = setCachedMemoryVideoBlob(video.id, localBlob);
          if (!cancelled) {
            setResolvedUrl(cachedUrl);
            setIsLoadingSource(false);
          }
          return;
        }

        const targetStreamUrl = streamId ? rawUrl : `/api/video-stream/${video.id}.mp4`;
        if (streamMode !== 'none') {
          if (!cancelled) {
            setResolvedUrl(targetStreamUrl);
            setIsLoadingSource(false);
          }
          return;
        }

        const cloudBlob = await fetchVideoBlobFromFirestoreChunks(streamId || video.id);
        if (cloudBlob && cloudBlob.size > 0) {
          const cachedUrl = setCachedMemoryVideoBlob(video.id, cloudBlob);
          if (!cancelled) {
            setResolvedUrl(cachedUrl);
            setIsLoadingSource(false);
          }
          return;
        }
      }

      if (!cancelled) {
        setResolvedUrl(rawUrl);
        setIsLoadingSource(false);
      }
    };

    loadVideoSource();

    return () => {
      cancelled = true;
      clearTimers();
    };
  }, [video?.id, hasFullAccess, effectivePreviewSeconds]);

  // Real playback motion watchdog: keep spinner visible until video frames actually move, and show spinner immediately if playback freezes
  useEffect(() => {
    if (!video || !resolvedUrl || isYouTube || previewLocked) return;
    lastMotionTimeRef.current = Number(videoRef.current?.currentTime) || 0;
    lastMotionWallRef.current = Date.now();
    const watchdog = window.setInterval(() => {
      const el = videoRef.current;
      if (!el) return;
      const cur = Number(el.currentTime) || 0;
      if (cur > lastMotionTimeRef.current + 0.01) {
        lastMotionTimeRef.current = cur;
        lastMotionWallRef.current = Date.now();
        clearBufferingTimers();
        setIsPreparingPlayback(false);
        setIsBuffering(false);
        setNeedsTapToPlay(false);
        if (!hasFullAccess) {
          startFreePreviewTimer(video.id, true);
        }
        return;
      }
      if (!el.paused && !el.ended && !needsTapToPlay && Date.now() - lastMotionWallRef.current > 350) {
        setIsBuffering(true);
      }
    }, 200);
    return () => window.clearInterval(watchdog);
  }, [video?.id, resolvedUrl, isYouTube, previewLocked, needsTapToPlay, hasFullAccess]);

  if (!video) return null;

  const handleUnlockClick = async () => {
    setUnlockError('');
    if (userCoins < video.coinPrice) {
      soundFX.playPop();
      onOpenRecharge();
      return;
    }

    try {
      setIsUnlocking(true);
      const ok = await onUnlockWithCoins(video);
      if (ok) {
        soundFX.playSuccess();
        clearTimers();
        setPreviewLocked(false);
      } else {
        setUnlockError('পর্যাপ্ত কয়েন নেই। অনুগ্রহ করে কয়েন রিচার্জ করুন।');
      }
    } finally {
      setIsUnlocking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[340] bg-black/92 backdrop-blur-xl flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Private VIP Video Player"
    >
      <div className="relative w-full max-w-xl bg-[#111522] border border-[#ff35bb]/40 rounded-3xl overflow-y-auto shadow-2xl flex flex-col max-h-[94vh] my-auto">
        {/* Header */}
        <div className="px-4 py-3 bg-[#0c0f1c] border-b border-[#252a3d] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-[#ff35bb]/20 border border-[#ff35bb]/40 text-[#ff8ce4] text-[10px] font-bold uppercase">
                {video.gallery}
              </span>
              {hasFullAccess ? (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold flex items-center gap-1">
                  <Unlock className="w-3 h-3" />
                  <span>Unlocked</span>
                </span>
              ) : !previewLocked ? (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3 animate-pulse" />
                  <span>{previewStarted ? `ফ্রি প্রিভিউ: ${remainingSeconds.toFixed(1)}s` : `${effectivePreviewSeconds} সেকেন্ড ফ্রি প্রিভিউ`}</span>
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 text-[10px] font-bold flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>Locked ({video.coinPrice} Coins)</span>
                </span>
              )}
            </div>
            <h3 className="font-display font-bold text-sm sm:text-base text-white truncate mt-1">
              {video.title}
            </h3>
          </div>

          <button
            type="button"
            onClick={() => {
              clearTimers();
              soundFX.playPop();
              onClose();
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
            aria-label="Close private video"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Video Stage */}
        <div
          className={`relative w-full shrink-0 ${
            isAdmin ? 'aspect-video max-h-[45vh]' : 'aspect-[4/5] sm:aspect-video max-h-[60vh]'
          } bg-[#080a12] flex items-center justify-center overflow-hidden`}
        >
          {isLoadingSource && !previewLocked ? (
            <div className="relative w-full h-full flex items-center justify-center">
              {video.thumbnailUrl && (
                <img
                  src={video.thumbnailUrl}
                  alt={video.title}
                  className="w-full h-full object-cover blur-md scale-105 opacity-60"
                />
              )}
              <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2.5">
                <div className="w-14 h-14 rounded-full bg-black/75 border border-white/15 flex items-center justify-center shadow-2xl">
                  <Loader2 className="w-8 h-8 text-[#ff35bb] animate-spin" />
                </div>
                <span className="px-3 py-1 rounded-full bg-black/75 border border-white/15 text-white text-[11px] font-bold tracking-wide shadow-lg">
                  ভিডিও লোড হচ্ছে...
                </span>
              </div>
            </div>
          ) : !previewLocked && resolvedUrl ? (
            isYouTube ? (
              <div className="relative w-full h-full">
                <iframe
                  src={resolvedUrl}
                  title={video.title}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                  onLoad={() => {
                    setIsPreparingPlayback(false);
                    if (!hasFullAccess) {
                      startFreePreviewTimer(video.id);
                    }
                  }}
                  className="w-full h-full border-0"
                />
                {isPreparingPlayback && (
                  <div className="absolute inset-0 z-20 bg-black/60 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2.5 pointer-events-none">
                    <div className="w-12 h-12 rounded-full bg-black/70 border border-white/15 flex items-center justify-center shadow-xl">
                      <Loader2 className="w-7 h-7 text-[#ff35bb] animate-spin" />
                    </div>
                    <span className="text-xs font-bold text-white/90">ভিডিও লোড হচ্ছে...</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="relative w-full h-full">
                <video
                  ref={(el) => {
                    videoRef.current = el;
                  }}
                  key={resolvedUrl}
                  src={resolvedUrl}
                  poster={video.thumbnailUrl}
                  autoPlay
                  playsInline
                  preload="auto"
                  controls={hasFullAccess}
                  controlsList="nodownload"
                  onLoadStart={() => {
                    lastProgressAtRef.current = Date.now();
                    if (!resolvedUrl.startsWith('blob:') && !resolvedUrl.startsWith('data:')) {
                      setIsPreparingPlayback(true);
                    }
                  }}
                  onProgress={() => {
                    lastProgressAtRef.current = Date.now();
                  }}
                  onLoadedMetadata={(e) => {
                    lastProgressAtRef.current = Date.now();
                    const el = e.currentTarget;
                    const dur = Math.floor(el.duration || 0);
                    if (Number.isFinite(dur) && dur > 0) {
                      setDetectedDurationSec(dur);
                    }
                    if (pendingResumeTimeRef.current > 0 && Number.isFinite(el.duration) && pendingResumeTimeRef.current < el.duration) {
                      try {
                        el.currentTime = pendingResumeTimeRef.current;
                      } catch {}
                      pendingResumeTimeRef.current = 0;
                    }
                    attemptOneClickPlay(el);
                  }}
                  onLoadedData={(e) => {
                    lastProgressAtRef.current = Date.now();
                    // Do NOT clear isPreparingPlayback yet: frame 0 may still be buffering frame 2 / audio!
                    attemptOneClickPlay(e.currentTarget);
                  }}
                  onCanPlay={(e) => {
                    lastProgressAtRef.current = Date.now();
                    // Keep spinner visible until real frame motion begins; only ensure playback starts
                    attemptOneClickPlay(e.currentTarget);
                  }}
                  onWaiting={(e) => {
                    const el = e.currentTarget;
                    if (el.readyState >= 3) return;
                    clearBufferingTimers();
                    setIsBuffering(true);
                    stallRecoveryTimerRef.current = window.setTimeout(() => {
                      if (el.readyState < 3) {
                        void triggerStallRecovery();
                      }
                    }, 7500);
                  }}
                  onStalled={(e) => {
                    const el = e.currentTarget;
                    if (el.readyState < 3) {
                      setIsBuffering(true);
                    }
                    if (!stallRecoveryTimerRef.current) {
                      stallRecoveryTimerRef.current = window.setTimeout(() => {
                        void triggerStallRecovery();
                      }, 7500);
                    }
                  }}
                  onError={async () => {
                    clearBufferingTimers();
                    setIsPreparingPlayback(false);
                    setIsBuffering(false);
                    if (resolvedUrl.startsWith('blob:')) return;
                    const targetId = extractStreamVideoId(resolvedUrl) || video.id;
                    const cloudBlob = await fetchVideoBlobFromFirestoreChunks(targetId);
                    if (cloudBlob && cloudBlob.size > 0) {
                      const cachedUrl = setCachedMemoryVideoBlob(video.id, cloudBlob);
                      setResolvedUrl(cachedUrl);
                    }
                  }}
                  onPlaying={(e) => {
                    lastProgressAtRef.current = Date.now();
                    const el = e.currentTarget;
                    setNeedsTapToPlay(false);
                    // Only dismiss loading spinner when video has moved past frame 0 (or is instant local blob/data)
                    if (el.currentTime > 0.03 || resolvedUrl.startsWith('blob:') || resolvedUrl.startsWith('data:')) {
                      lastMotionTimeRef.current = el.currentTime;
                      lastMotionWallRef.current = Date.now();
                      clearBufferingTimers();
                      setIsPreparingPlayback(false);
                      setIsBuffering(false);
                      if (!hasFullAccess) {
                        startFreePreviewTimer(video.id, true);
                      }
                    }
                  }}
                  onTimeUpdate={(e) => {
                    lastProgressAtRef.current = Date.now();
                    const cur = Number(e.currentTarget.currentTime) || 0;
                    if (cur > 0.03) {
                      lastMotionTimeRef.current = cur;
                      lastMotionWallRef.current = Date.now();
                      clearBufferingTimers();
                      setIsPreparingPlayback(false);
                      setIsBuffering(false);
                      if (!hasFullAccess) {
                        startFreePreviewTimer(video.id, true);
                      }
                    }
                    if (!hasFullAccess && effectivePreviewSeconds > 0 && cur >= effectivePreviewSeconds) {
                      triggerAutoRelock(video.id);
                    }
                  }}
                  onEnded={() => {
                    clearBufferingTimers();
                    setIsPreparingPlayback(false);
                    setIsBuffering(false);
                    if (!hasFullAccess) {
                      triggerAutoRelock(video.id);
                    }
                  }}
                  className="w-full h-full object-cover bg-black"
                />

                {(isPreparingPlayback || isBuffering) && !needsTapToPlay && (
                  <div className="absolute inset-0 z-20 bg-black/50 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2.5 pointer-events-none transition-opacity duration-150">
                    <div className="relative w-14 h-14 rounded-full bg-black/75 border border-white/15 flex items-center justify-center shadow-2xl">
                      <Loader2 className="w-8 h-8 text-[#ff35bb] animate-spin" />
                    </div>
                    <span className="px-3 py-1 rounded-full bg-black/75 border border-white/15 text-white text-[11px] font-bold tracking-wide shadow-lg">
                      {isPreparingPlayback ? 'ভিডিও লোড হচ্ছে...' : 'বাফারিং হচ্ছে...'}
                    </span>
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/10 overflow-hidden">
                      <div className="h-full w-1/2 bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] animate-pulse" />
                    </div>
                  </div>
                )}

                {/* Unmute Pill if browser forced muted autoplay */}
                {isAutoMuted && !needsTapToPlay && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const el = videoRef.current;
                      if (el) {
                        el.muted = !el.muted;
                        setIsAutoMuted(el.muted);
                      }
                    }}
                    className="absolute top-3 right-3 z-20 px-3 py-1.5 rounded-full bg-black/80 hover:bg-black text-white border border-white/25 text-[11px] font-bold flex items-center gap-1.5 shadow-lg backdrop-blur-md cursor-pointer"
                  >
                    <VolumeX className="w-3.5 h-3.5 text-amber-300" />
                    <span>সাউন্ড অন করুন</span>
                  </button>
                )}

                {/* Emergency Tap-to-Play fallback ONLY if browser blocked even muted autoplay */}
                {needsTapToPlay && (
                  <button
                    type="button"
                    onClick={() => {
                      const el = videoRef.current;
                      if (el) {
                        el.muted = false;
                        setIsAutoMuted(false);
                        el.play().then(() => setNeedsTapToPlay(false)).catch(() => {
                          el.muted = true;
                          setIsAutoMuted(true);
                          el.play().then(() => setNeedsTapToPlay(false)).catch(() => {});
                        });
                      }
                    }}
                    className="absolute inset-0 z-20 flex items-center justify-center bg-black/45 cursor-pointer"
                  >
                    <span className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#ff2e63] to-[#ff7b00] text-white flex items-center justify-center shadow-2xl">
                      <Play className="w-7 h-7 fill-white ml-1" />
                    </span>
                  </button>
                )}
              </div>
            )
          ) : (
            <>
              {/* Heavy Blurred Preview Backdrop when Locked */}
              {video.thumbnailUrl ? (
                <img
                  src={video.thumbnailUrl}
                  alt={video.title}
                  className="w-full h-full object-cover blur-2xl scale-125 opacity-55"
                />
              ) : (
                <div
                  className="w-full h-full blur-xl opacity-60"
                  style={{ background: video.fallbackGradient || 'linear-gradient(135deg, #ff35bb, #8b4dff)' }}
                />
              )}
            </>
          )}

          {/* Lock Overlay after 2-Second Free Preview expires */}
          {previewLocked && !hasFullAccess && (
            <div className="absolute inset-0 bg-black/75 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center space-y-4 z-20">
              <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-[#ff35bb]/30 to-amber-500/30 border border-[#ff35bb]/50 flex items-center justify-center shadow-2xl">
                <Lock className="w-8 h-8 text-amber-300" />
              </div>

              <div className="space-y-1.5 max-w-sm">
                <h4 className="font-display font-black text-base sm:text-lg text-white">
                  {effectivePreviewSeconds <= 0
                    ? 'এই ভিডিওতে ফ্রি প্রিভিউ বন্ধ — আনলক করুন!'
                    : `${effectivePreviewSeconds} সেকেন্ড ফ্রি প্রিভিউ শেষ — ভিডিও লক হয়েছে!`}
                </h4>
                <p className="text-xs text-[#b9c0d4] leading-relaxed">
                  পুরো প্রাইভেট ভিডিও আনলক করে দেখতে <span className="text-amber-300 font-bold">{video.coinPrice} Coins</span> প্রয়োজন। আপনার বর্তমান ব্যালেন্স: <span className="text-[#00d2ff] font-bold">{userCoins} Coins</span>।
                </p>
              </div>

              {unlockError && (
                <div className="px-3 py-1.5 rounded-xl bg-red-500/20 border border-red-500/40 text-red-300 text-xs flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>{unlockError}</span>
                </div>
              )}

              <div className="flex flex-col gap-2 w-full max-w-xs">
                {userCoins >= video.coinPrice ? (
                  <button
                    type="button"
                    disabled={isUnlocking}
                    onClick={handleUnlockClick}
                    className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] text-white text-xs font-extrabold shadow-xl flex items-center justify-center gap-2 hover:brightness-110 active:scale-95 transition-all cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-white" />
                    <span>{isUnlocking ? 'আনলক হচ্ছে...' : `আনলক করুন (${video.coinPrice} Coins)`}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      onOpenRecharge();
                    }}
                    className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold shadow-xl flex items-center justify-center gap-2 hover:brightness-110 active:scale-95 transition-all cursor-pointer"
                  >
                    <Coins className="w-4 h-4 text-amber-200" />
                    <span>Coin Recharge করুন (bKash / Nagad / Rocket)</span>
                  </button>
                )}

                {bannerConfig?.webSmartLinkUrl && (
                  <a
                    href={bannerConfig.webSmartLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => soundFX.playPop()}
                    className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white/90 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#00d2ff]" />
                    <span>স্পন্সর অ্যাড দেখুন</span>
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Admin Smart Edit Panel inside Player */}
        {isAdmin && onAdminUpdateVideo && (
          <div className="bg-[#0e1222] border-t border-[#ff35bb]/35 px-3.5 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setShowSmartEdit((s) => !s);
                }}
                className="flex items-center gap-1.5 text-[11px] font-black text-[#00d2ff]"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Smart Edit (প্লে-র সাথে সাথে এডিট করুন)</span>
              </button>
              <div className="flex items-center gap-1.5">
                {smartEditSaved && (
                  <span className="text-[10px] font-black text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-full">
                    ✓ Synced
                  </span>
                )}
                {onAdminDeleteVideo && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      onAdminDeleteVideo(video.id);
                      onClose();
                    }}
                    className="px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-400 text-[10px] font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>ডিলিট</span>
                  </button>
                )}
              </div>
            </div>

            {showSmartEdit && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    placeholder="ভিডিও টাইটেল"
                    className="bg-[#080a12] border border-[#252a3d] focus:border-[#ff35bb] rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                  <select
                    value={editGallery}
                    onChange={(e) => setEditGallery(e.target.value as PrivateGalleryName)}
                    className="bg-[#080a12] border border-[#252a3d] focus:border-[#ff35bb] rounded-lg px-2.5 py-1.5 text-xs text-white"
                  >
                    {PRIVATE_GALLERIES.map((g) => (
                      <option key={g.id} value={g.id} className="bg-[#080a12]">
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Smart Slider + Scrollable Per-Second Control (0s to Full Video Duration) */}
                <div className="bg-[#080a12] border border-[#252a3d] rounded-xl p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="text-[#9da4b8] font-bold flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#00d2ff]" />
                      <span>ফ্রি সময় স্ক্রল/স্লাইড ({maxVideoSeconds}s পর্যন্ত):</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const cur = Math.floor(videoRef.current?.currentTime || 0);
                          soundFX.playPop();
                          setEditFreeSec(String(Math.min(maxVideoSeconds, Math.max(0, cur))));
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#00d2ff]/15 hover:bg-[#00d2ff]/25 text-[#00d2ff] border border-[#00d2ff]/35 font-bold cursor-pointer"
                        title="ভিডিও এখন যে সেকেন্ডে আছে তা সেট করুন"
                      >
                        এখনকার সেকেন্ড
                      </button>
                      <span className="font-black text-[#ff8ce4] tabular-nums">
                        {editFreeSec.trim() === ''
                          ? `ডিফল্ট (${globalFreeSeconds}s)`
                          : sliderSecondsValue === 0
                          ? '0s (লক)'
                          : `${sliderSecondsValue}s ফ্রি`}
                      </span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={maxVideoSeconds}
                    step={1}
                    value={sliderSecondsValue}
                    onChange={(e) => setEditFreeSec(e.target.value)}
                    className="w-full h-1.5 accent-[#00d2ff] cursor-pointer"
                    aria-label="Free preview seconds slider"
                  />
                  <div className="flex items-center justify-between text-[9px] text-[#7c849c] font-mono">
                    <span>0s (লক)</span>
                    <span>1s</span>
                    <span>{Math.max(1, Math.floor(maxVideoSeconds / 2))}s</span>
                    <span>{maxVideoSeconds}s (পুরো ভিডিও)</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={
                      editFreeSec.trim() === ''
                        ? 'default'
                        : allSecondOptions.includes(Math.floor(Number(editFreeSec)))
                        ? String(Math.floor(Number(editFreeSec)))
                        : 'custom'
                    }
                    onChange={(e) => {
                      if (e.target.value === 'default') setEditFreeSec('');
                      else if (e.target.value !== 'custom') setEditFreeSec(e.target.value);
                    }}
                    className="bg-[#080a12] border border-[#252a3d] rounded-lg px-2 py-1 text-[11px] font-bold text-white max-w-[140px]"
                  >
                    <option value="default" className="bg-[#080a12]">
                      ডিফল্ট ({globalFreeSeconds}s)
                    </option>
                    {allSecondOptions.map((s) => (
                      <option key={s} value={String(s)} className="bg-[#080a12]">
                        {s === 0 ? '0s (লক)' : `${s}s ফ্রি`}
                      </option>
                    ))}
                    {editFreeSec.trim() !== '' &&
                      !allSecondOptions.includes(Math.floor(Number(editFreeSec))) && (
                        <option value="custom" className="bg-[#080a12]">
                          {editFreeSec}s (কাস্টম)
                        </option>
                      )}
                  </select>

                  <div className="flex items-center gap-1 bg-[#080a12] border border-[#252a3d] rounded-lg px-2 py-1">
                    <Clock className="w-3 h-3 text-[#00d2ff]" />
                    <input
                      type="number"
                      min={0}
                      max={Math.max(maxVideoSeconds, 3600)}
                      value={editFreeSec}
                      onChange={(e) => setEditFreeSec(e.target.value)}
                      placeholder={`${globalFreeSeconds}s`}
                      className="w-11 bg-transparent text-[11px] text-[#00d2ff] font-bold text-center focus:outline-none"
                    />
                    <span className="text-[10px] text-[#9da4b8]">s</span>
                  </div>

                  <div className="flex items-center gap-1 bg-[#080a12] border border-[#252a3d] rounded-lg px-2 py-1">
                    <Coins className="w-3 h-3 text-amber-400" />
                    <input
                      type="number"
                      min={1}
                      value={editCoins}
                      onChange={(e) => setEditCoins(e.target.value)}
                      className="w-12 bg-transparent text-[11px] text-amber-300 font-bold text-center focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      const nextCoins = Math.max(1, Math.floor(Number(editCoins) || video.coinPrice || 50));
                      const updated: PrivateVideoItem = {
                        ...video,
                        title: editTitle.trim() || video.title,
                        gallery: editGallery,
                        galleries:
                          video.galleries && video.galleries.length > 1
                            ? Array.from(new Set([editGallery, ...video.galleries]))
                            : [editGallery],
                        coinPrice: nextCoins,
                      };
                      if (editFreeSec.trim() === '') {
                        delete updated.freePreviewSeconds;
                      } else {
                        updated.freePreviewSeconds = Math.max(0, Math.floor(Number(editFreeSec) || 0));
                      }
                      soundFX.playSuccess();
                      await onAdminUpdateVideo(updated);
                      setSmartEditSaved(true);
                      window.setTimeout(() => setSmartEditSaved(false), 1800);
                    }}
                    className="ml-auto px-3 py-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 text-black text-[11px] font-black flex items-center gap-1 shadow active:scale-95"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>সেভ + সিঙ্ক</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Info & Quick Recharge Bar */}
        <div className="p-3.5 bg-[#0c0f1c] border-t border-[#252a3d] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <Coins className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-[#9da4b8]">
              ব্যালেন্স: <strong className="text-white">{userCoins} Coins</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              onOpenRecharge();
            }}
            className="px-3.5 py-1.5 rounded-xl bg-[#151a2d] hover:bg-[#1f2642] border border-[#ff35bb]/40 text-[#ff8ce4] text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>+ কয়েন রিচার্জ</span>
          </button>
        </div>
      </div>
    </div>
  );
};
