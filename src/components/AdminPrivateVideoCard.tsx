import React, { useEffect, useState } from 'react';
import { Check, Clock, Coins, Edit3, Flame, Play, Trash2 } from 'lucide-react';
import { PrivateVideoItem } from '../types';
import { buildSecondOptions, parseDurationToSeconds } from '../utils/privatePreview';
import { soundFX } from '../utils/audio';

interface AdminPrivateVideoCardProps {
  video: PrivateVideoItem;
  serialIndex: number;
  globalFreeSeconds: number;
  isSelected: boolean;
  onToggleSelect: (id: string) => void;
  onPlay?: (video: PrivateVideoItem) => void;
  onEdit?: (video: PrivateVideoItem) => void;
  onUpdate?: (updated: PrivateVideoItem) => Promise<void> | void;
  onDelete?: (id: string) => void;
}

export const AdminPrivateVideoCard: React.FC<AdminPrivateVideoCardProps> = ({
  video,
  serialIndex,
  globalFreeSeconds,
  isSelected,
  onToggleSelect,
  onPlay,
  onEdit,
  onUpdate,
  onDelete,
}) => {
  const hasCustomSec =
    typeof video.freePreviewSeconds === 'number' && video.freePreviewSeconds >= 0;
  const effectiveSec = hasCustomSec
    ? Math.floor(video.freePreviewSeconds!)
    : globalFreeSeconds;

  const maxVideoSeconds = parseDurationToSeconds(video.duration, 60);
  const allSecondOptions = buildSecondOptions(maxVideoSeconds);
  const isPresetMatch =
    hasCustomSec && allSecondOptions.includes(Math.floor(video.freePreviewSeconds!));

  const [secDraft, setSecDraft] = useState<string>(
    hasCustomSec ? String(video.freePreviewSeconds) : ''
  );
  const [coinDraft, setCoinDraft] = useState<string>(String(video.coinPrice));
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    setSecDraft(hasCustomSec ? String(video.freePreviewSeconds) : '');
  }, [hasCustomSec, video.freePreviewSeconds]);

  useEffect(() => {
    setCoinDraft(String(video.coinPrice));
  }, [video.coinPrice]);

  const flashSaved = () => {
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1600);
  };

  const commitUpdate = async (
    nextFreeSec: number | undefined,
    nextCoinPrice: number
  ) => {
    if (!onUpdate) return;
    const cleanCoins = Math.max(1, Math.floor(Number(nextCoinPrice) || video.coinPrice || 50));
    const updated: PrivateVideoItem = {
      ...video,
      coinPrice: cleanCoins,
    };
    if (nextFreeSec === undefined) {
      delete updated.freePreviewSeconds;
    } else {
      updated.freePreviewSeconds = Math.max(0, Math.floor(nextFreeSec));
    }
    soundFX.playSuccess();
    await onUpdate(updated);
    flashSaved();
  };

  const handleSelectChange = (val: string) => {
    const currentCoins = Math.max(1, Math.floor(Number(coinDraft) || video.coinPrice));
    if (val === 'default') {
      setSecDraft('');
      commitUpdate(undefined, currentCoins);
    } else {
      const num = Math.max(0, Math.floor(Number(val) || 0));
      setSecDraft(String(num));
      commitUpdate(num, currentCoins);
    }
  };

  const handleSaveInputs = () => {
    const nextCoins = Math.max(1, Math.floor(Number(coinDraft) || video.coinPrice));
    const trimmedSec = secDraft.trim();
    const nextSec =
      trimmedSec === '' ? undefined : Math.max(0, Math.floor(Number(trimmedSec) || 0));
    commitUpdate(nextSec, nextCoins);
  };

  const isSecDirty =
    secDraft.trim() !== (hasCustomSec ? String(video.freePreviewSeconds) : '');
  const isCoinDirty =
    coinDraft.trim() !== '' &&
    Math.max(1, Math.floor(Number(coinDraft) || video.coinPrice)) !== video.coinPrice;
  const isDirty = isSecDirty || isCoinDirty;

  return (
    <div
      className={`p-3 rounded-2xl bg-[#111522] border space-y-2.5 transition-colors ${
        isSelected ? 'border-[#ff35bb]' : 'border-[#252a3d]'
      }`}
    >
      {/* Top Info Row */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => {
              soundFX.playPop();
              onToggleSelect(video.id);
            }}
            className="w-4 h-4 accent-[#ff35bb] shrink-0 cursor-pointer"
            title={`Select #${serialIndex}`}
          />

          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              onPlay?.(video);
            }}
            className="w-11 h-12 rounded-xl overflow-hidden bg-[#1a1f36] shrink-0 relative group cursor-pointer border border-white/10 hover:border-[#00d2ff]/60 transition-all"
            title="Play video"
          >
            {video.thumbnailUrl && !video.thumbnailUrl.startsWith('blob:') ? (
              <img
                src={video.thumbnailUrl}
                alt={video.title}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[#ff35bb]">
                <Flame className="w-4 h-4" />
              </div>
            )}
            <div className="absolute inset-0 bg-black/35 group-hover:bg-black/20 flex items-center justify-center transition-colors">
              <Play className="w-4 h-4 text-white fill-white drop-shadow" />
            </div>
            <span className="absolute top-0.5 left-0.5 px-1 rounded bg-black/80 text-[9px] font-black text-white">
              #{serialIndex}
            </span>
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1">
              <span className="px-1.5 py-0.5 rounded-full bg-[#ff35bb]/20 text-[#ff8ce4] text-[9px] font-bold">
                {video.galleries && video.galleries.length > 1
                  ? `${video.galleries.length} Galleries`
                  : video.gallery}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[9px] font-black flex items-center gap-0.5 ${
                  effectiveSec <= 0
                    ? 'bg-red-500/20 text-red-300 border border-red-500/35'
                    : hasCustomSec
                    ? 'bg-[#00d2ff]/20 text-[#00d2ff] border border-[#00d2ff]/35'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                <Clock className="w-2.5 h-2.5" />
                <span>
                  {effectiveSec <= 0
                    ? '0s · Locked'
                    : `${effectiveSec}s Free${hasCustomSec ? '' : ' (Default)'}`}
                </span>
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 text-[9px] font-black">
                {video.coinPrice} Coins
              </span>
              {justSaved && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 text-[9px] font-black">
                  ✓ Synced
                </span>
              )}
            </div>
            <h4 className="font-bold text-xs text-white truncate mt-0.5">{video.title}</h4>
            <span className="text-[10px] text-[#9da4b8]">Duration: {video.duration}</span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onPlay && (
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                onPlay(video);
              }}
              className="px-2 py-1.5 rounded-xl bg-gradient-to-r from-[#ff35bb]/25 to-[#00d2ff]/25 hover:from-[#ff35bb]/40 hover:to-[#00d2ff]/40 text-white border border-[#00d2ff]/40 text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95"
              title="Preview and play video"
            >
              <Play className="w-3 h-3 text-[#00d2ff] fill-[#00d2ff]" />
              <span>Play</span>
            </button>
          )}
          {onEdit && (
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                onEdit(video);
              }}
              className="p-1.5 rounded-xl bg-[#151a2d] hover:bg-[#202742] text-[#00d2ff] border border-[#252a3d] transition-colors"
              title="Edit title, gallery, and video settings"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                onDelete(video.id);
              }}
              className="p-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/30 text-red-400 transition-colors"
              title="Delete private video"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Direct Inline Controls: Free Time + Custom Seconds + Coin */}
      {onUpdate && (
        <div className="pt-2 border-t border-[#252a3d]/70 flex flex-wrap items-center gap-1.5">
          {/* Free Time Select Dropdown */}
          <div className="flex items-center gap-1 bg-[#0b0e18] border border-[#252a3d] rounded-lg px-2 py-1">
            <Clock className="w-3 h-3 text-[#00d2ff] shrink-0" />
            <span className="text-[10px] text-[#9da4b8] font-bold">Free:</span>
            <select
              value={
                !hasCustomSec
                  ? 'default'
                  : isPresetMatch
                  ? String(video.freePreviewSeconds)
                  : 'custom'
              }
              onChange={(e) => {
                if (e.target.value !== 'custom') {
                  handleSelectChange(e.target.value);
                }
              }}
              className="bg-transparent text-[11px] font-bold text-white focus:outline-none cursor-pointer"
              aria-label={`Free time preset for ${video.title}`}
            >
              <option value="default" className="bg-[#0b0e18]">
                Default ({globalFreeSeconds}s)
              </option>
              {allSecondOptions.map((sec) => (
                <option key={sec} value={String(sec)} className="bg-[#0b0e18]">
                  {sec === 0 ? '0s (Locked)' : `${sec}s`}
                </option>
              ))}
              {hasCustomSec && !isPresetMatch && (
                <option value="custom" className="bg-[#0b0e18]">
                  {video.freePreviewSeconds}s (Custom)
                </option>
              )}
            </select>
          </div>

          {/* Custom Free Seconds Input */}
          <div className="flex items-center gap-1 bg-[#0b0e18] border border-[#252a3d] focus-within:border-[#00d2ff] rounded-lg px-2 py-1">
            <input
              type="number"
              min={0}
              max={600}
              value={secDraft}
              onChange={(e) => setSecDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveInputs();
                }
              }}
              onBlur={() => {
                if (isSecDirty) handleSaveInputs();
              }}
              placeholder={`${effectiveSec}s`}
              className="w-11 bg-transparent text-[11px] text-[#00d2ff] font-mono font-bold text-center focus:outline-none"
              title="Custom free seconds (leave empty to use default)"
            />
            <span className="text-[10px] text-[#7c849c]">s</span>
          </div>

          {/* Direct Coin Input */}
          <div className="flex items-center gap-1 bg-[#0b0e18] border border-[#252a3d] focus-within:border-amber-400 rounded-lg px-2 py-1">
            <Coins className="w-3 h-3 text-amber-400 shrink-0" />
            <input
              type="number"
              min={1}
              value={coinDraft}
              onChange={(e) => setCoinDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveInputs();
                }
              }}
              onBlur={() => {
                if (isCoinDirty) handleSaveInputs();
              }}
              className="w-12 bg-transparent text-[11px] text-amber-300 font-mono font-bold text-center focus:outline-none"
              title="Unlock coin price"
            />
          </div>

          {/* Save Button (Highlighted when dirty, compact always) */}
          <button
            type="button"
            onClick={handleSaveInputs}
            className={`ml-auto px-2.5 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 transition-all ${
              isDirty
                ? 'bg-emerald-500 text-black shadow cursor-pointer'
                : 'bg-[#151a2d] hover:bg-[#1e2540] text-[#cbd5e1] border border-[#252a3d]'
            }`}
          >
            <Check className="w-3 h-3" />
            <span>Save</span>
          </button>
        </div>
      )}
    </div>
  );
};
