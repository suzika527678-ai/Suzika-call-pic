import React, { useEffect, useState } from 'react';
import { ArrowUpRight, ExternalLink, Globe, Pencil } from 'lucide-react';
import { FeaturedAppLinkConfig } from '../types';
import {
  buildDefaultFeaturedPreview,
  extractDomainLabel,
  isSafeImageSource,
  normalizeSafeHttpUrl,
} from '../utils/safeUrl';
import { soundFX } from '../utils/audio';

interface FeaturedAppLinkCardProps {
  config?: FeaturedAppLinkConfig | null;
  isAdmin?: boolean;
  onEditClick?: () => void;
  previewMode?: boolean;
}

export const FeaturedAppLinkCard: React.FC<FeaturedAppLinkCardProps> = ({
  config,
  isAdmin = false,
  onEditClick,
  previewMode = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const safeHref = normalizeSafeHttpUrl(config?.url);
  const rawImage =
    (config?.imageUrl && isSafeImageSource(config.imageUrl) ? config.imageUrl.trim() : '') ||
    (config?.autoFetchedImageUrl && isSafeImageSource(config.autoFetchedImageUrl)
      ? config.autoFetchedImageUrl.trim()
      : '');

  useEffect(() => {
    setImgFailed(false);
  }, [rawImage, safeHref]);

  if (!config) return null;
  if (!config.enabled && !previewMode) return null;
  if (!safeHref && !previewMode) return null;

  const domain = extractDomainLabel(safeHref) || config.autoFetchedDomain || 'suzikacallpic.app';
  const fallback = buildDefaultFeaturedPreview(safeHref || 'https://suzikacallpic-live.web.app');
  const displayTitle =
    config.title?.trim() || config.autoFetchedTitle?.trim() || fallback.title;
  const displayDescription =
    config.description?.trim() || config.autoFetchedDescription?.trim() || fallback.description;
  const displayButton = config.buttonText?.trim() || 'Visit Now';
  const showImage = Boolean(rawImage && !imgFailed);
  const initialLetter = (displayTitle || domain || 'S').charAt(0).toUpperCase();

  const cardInner = (
    <div className="relative overflow-hidden rounded-[19px] bg-gradient-to-br from-[#191130] via-[#101425] to-[#0a0f1f] p-4 sm:p-5 transition-colors duration-300 group-hover:from-[#1e1439] group-hover:via-[#12182d] group-hover:to-[#0c1326]">
      {/* Subtle ambient radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 -right-10 h-36 w-36 rounded-full bg-[#ff35bb]/15 blur-2xl transition-opacity duration-300 group-hover:opacity-100 opacity-75"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-14 -left-10 h-36 w-36 rounded-full bg-[#00d2ff]/12 blur-2xl transition-opacity duration-300 group-hover:opacity-100 opacity-70"
      />

      <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
        {/* Thumbnail */}
        <div className="flex items-center gap-3.5 sm:block shrink-0">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-gradient-to-br from-[#ff35bb]/25 via-[#8b4dff]/20 to-[#00d2ff]/25 border border-white/15 shadow-lg shadow-black/40 flex items-center justify-center shrink-0">
            {showImage ? (
              <img
                src={rawImage}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#281242] via-[#171d36] to-[#0f2538] text-white">
                <span className="font-display font-black text-2xl bg-gradient-to-r from-[#ff6bd6] to-[#68e5ff] bg-clip-text text-transparent">
                  {initialLetter}
                </span>
                <Globe className="w-3.5 h-3.5 text-[#7ce8ff]/80 mt-0.5" />
              </div>
            )}
          </div>

          {/* Mobile kicker + title next to thumbnail */}
          <div className="sm:hidden min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#9da4b8] truncate">
              <span className="text-[#ff70cf] font-semibold">Featured</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{domain}</span>
            </div>
            <h2 className="font-display font-bold text-base text-white leading-snug line-clamp-2 group-hover:text-[#7ce8ff] transition-colors">
              {displayTitle}
            </h2>
          </div>
        </div>

        {/* Details & CTA */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="hidden sm:flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#9da4b8] min-w-0">
              <span className="text-[#ff70cf] font-semibold">Featured App / Profile</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{domain}</span>
            </div>
          </div>

          <h2 className="hidden sm:block font-display font-bold text-lg text-white leading-snug line-clamp-2 group-hover:text-[#7ce8ff] transition-colors">
            {displayTitle}
          </h2>

          <p className="text-xs sm:text-[13px] text-[#c4cbe0] leading-relaxed line-clamp-2">
            {displayDescription}
          </p>

          <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#7ce8ff]/90 min-w-0">
              <Globe className="w-3.5 h-3.5 shrink-0 text-[#00d2ff]" />
              <span className="truncate">{safeHref || 'https://example.com'}</span>
            </div>

            <span className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] text-white text-xs font-bold shadow-md shadow-[#ff35bb]/25 group-hover:brightness-110 group-active:scale-95 transition-all shrink-0 whitespace-nowrap">
              <span>{displayButton}</span>
              <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-2">
      {isAdmin && !previewMode && onEditClick && (
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-medium text-[#9da4b8] flex items-center gap-1.5">
            <ExternalLink className="w-3 h-3 text-[#ff70cf]" />
            <span>Featured App / Profile Preview</span>
          </span>
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              onEditClick();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#181e34] hover:bg-[#232b49] border border-[#2f3859] text-[11px] font-semibold text-[#7ce8ff] transition-colors"
          >
            <Pencil className="w-3 h-3" />
            <span>Admin Edit</span>
          </button>
        </div>
      )}

      {previewMode || !safeHref ? (
        <div className="group block rounded-[20px] p-[1px] bg-gradient-to-r from-[#ff35bb]/60 via-[#8b4dff]/55 to-[#00d2ff]/60 shadow-[0_12px_34px_-12px_rgba(255,53,187,0.35)]">
          {cardInner}
        </div>
      ) : (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => soundFX.playPop()}
          className="group block rounded-[20px] p-[1px] bg-gradient-to-r from-[#ff35bb]/65 via-[#8b4dff]/60 to-[#00d2ff]/65 shadow-[0_12px_36px_-12px_rgba(255,53,187,0.35)] hover:shadow-[0_16px_42px_-10px_rgba(0,210,255,0.42)] hover:-translate-y-0.5 transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d2ff]"
        >
          {cardInner}
        </a>
      )}
    </div>
  );
};
