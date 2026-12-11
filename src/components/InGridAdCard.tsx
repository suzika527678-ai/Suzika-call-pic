import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { AppBannerConfig } from '../types';
import { DEFAULT_BANNER_CONFIG } from '../data/initialData';
import { buildBannerAdsterraSrcDoc, resolveBannerAdsterraConfig } from '../utils/adsterraTagParser';

interface InGridAdCardProps {
  placement: string;
  config?: AppBannerConfig;
  aspectClass?: string;
  className?: string;
}

const DEFAULT_AD_KEY_320X50 = 'd116591f3d2e03ba5d0c1b3a572d79d1';

export const InGridAdCard: React.FC<InGridAdCardProps> = React.memo(
  ({ placement, config, aspectClass = 'aspect-[3/4]', className = '' }) => {
    const instanceId = useId();
    const cardRef = useRef<HTMLDivElement>(null);
    const slotBoxRef = useRef<HTMLDivElement>(null);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const loadedHashRef = useRef<string>('');
    const [isBlocked, setIsBlocked] = useState(false);
    const [bannerImgFailed, setBannerImgFailed] = useState(false);
    const [shouldLoad, setShouldLoad] = useState(false);
    const [boxWidth, setBoxWidth] = useState<number>(170);

    const isAdsEnabled = config ? Boolean(config.enableAds !== false || config.enableWebAdSense) : true;
    const rawTag = (
      config?.adsterraBanner300Tag?.trim() ||
      config?.adsterraBanner320Tag?.trim() ||
      config?.adsterraBannerKey?.trim() ||
      DEFAULT_BANNER_CONFIG.adsterraBanner320Tag ||
      ''
    ).trim();

    const resolvedSource = useMemo(
      () => resolveBannerAdsterraConfig(rawTag, DEFAULT_AD_KEY_320X50),
      [rawTag]
    );

    const adW =
      resolvedSource.kind === 'snippet' && resolvedSource.width
        ? resolvedSource.width
        : config?.adsterraBanner300Tag?.trim()
        ? 300
        : 320;
    const adH =
      resolvedSource.kind === 'snippet' && resolvedSource.height
        ? resolvedSource.height
        : config?.adsterraBanner300Tag?.trim()
        ? 250
        : 50;

    const directClickUrl = useMemo(() => {
      if (resolvedSource.kind === 'direct_link') return resolvedSource.url;
      const smart = (config?.webSmartLinkUrl || '').trim();
      const click = (config?.webBannerClickUrl || '').trim();
      if (click.startsWith('http')) return click;
      if (smart.startsWith('http')) return smart;
      return '';
    }, [resolvedSource, config?.webSmartLinkUrl, config?.webBannerClickUrl]);

    const directBannerImage = useMemo(() => {
      const img = (config?.webBannerImageUrl || '').trim();
      if (!img || bannerImgFailed) return '';
      if (img === directClickUrl) return '';
      if (img.startsWith('data:image/') || /^https?:\/\//i.test(img)) return img;
      return '';
    }, [config?.webBannerImageUrl, directClickUrl, bannerImgFailed]);

    useEffect(() => {
      setIsBlocked(false);
      setBannerImgFailed(false);
      loadedHashRef.current = '';
      if (iframeRef.current) {
        delete iframeRef.current.dataset.adLoaded;
      }
    }, [resolvedSource.keyHash]);

    useEffect(() => {
      const box = slotBoxRef.current;
      if (!box) return;

      const update = () => {
        const w = box.clientWidth;
        if (w > 0) setBoxWidth(w);
      };
      update();

      if (typeof ResizeObserver === 'undefined') {
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
      }

      const ro = new ResizeObserver(update);
      ro.observe(box);
      return () => ro.disconnect();
    }, []);

    useEffect(() => {
      const onMsg = (event: MessageEvent) => {
        if (
          event.data &&
          (event.data.type === 'suzika-ad-slot-blocked' || event.data.type === 'suzika-adsterra-slot-empty') &&
          event.data.id === instanceId
        ) {
          setIsBlocked(true);
        }
      };
      window.addEventListener('message', onMsg);
      return () => window.removeEventListener('message', onMsg);
    }, [instanceId]);

    useEffect(() => {
      const el = cardRef.current;
      if (!el || shouldLoad) return;

      if (typeof IntersectionObserver === 'undefined') {
        setShouldLoad(true);
        return;
      }

      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setShouldLoad(true);
            io.disconnect();
          }
        },
        { rootMargin: '400px 0px' }
      );

      io.observe(el);
      return () => io.disconnect();
    }, [shouldLoad]);

    useEffect(() => {
      if (!isAdsEnabled || resolvedSource.kind === 'direct_link') return;
      const iframeEl = iframeRef.current;
      if (!iframeEl || isBlocked || !shouldLoad) return;

      if (
        loadedHashRef.current === resolvedSource.keyHash &&
        iframeEl.dataset.adLoaded === resolvedSource.keyHash
      ) {
        return;
      }

      loadedHashRef.current = resolvedSource.keyHash;
      iframeEl.dataset.adLoaded = resolvedSource.keyHash;

      try {
        iframeEl.srcdoc = buildBannerAdsterraSrcDoc(instanceId, resolvedSource, adW, adH);
      } catch {
        setIsBlocked(true);
      }
    }, [instanceId, isAdsEnabled, isBlocked, shouldLoad, resolvedSource, adW, adH]);

    if (!isAdsEnabled) {
      return null;
    }

    if (resolvedSource.kind === 'direct_link' || isBlocked) {
      if (directBannerImage && directClickUrl) {
        return (
          <a
            ref={cardRef as any}
            href={directClickUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className={`${aspectClass} rounded-xl sm:rounded-2xl overflow-hidden relative border border-[#252a3d] bg-[#0d111d] shadow-lg flex items-center justify-center group ${className}`}
          >
            <img
              src={directBannerImage}
              alt="Sponsored Ad"
              referrerPolicy="no-referrer"
              onError={() => setBannerImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
            <span className="absolute top-2 right-2 z-10 px-1.5 py-0.5 rounded bg-black/65 border border-white/10 text-[9px] font-bold text-white/80 pointer-events-none">
              AD
            </span>
          </a>
        );
      }

      if (directClickUrl) {
        return (
          <a
            ref={cardRef as any}
            href={directClickUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className={`${aspectClass} rounded-xl sm:rounded-2xl overflow-hidden relative border border-[#252a3d] bg-gradient-to-br from-[#19122e] via-[#0d111d] to-[#11192e] shadow-lg flex flex-col items-center justify-center p-3 text-center gap-2 group ${className}`}
          >
            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/65 border border-white/10 text-[9px] font-bold text-white/75 pointer-events-none">
              AD
            </span>
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#ff35bb]/25 to-[#8b4dff]/25 border border-[#ff35bb]/40 flex items-center justify-center text-[#ff8ce4]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="text-[11px] font-bold text-white line-clamp-2 leading-snug">
              {config?.sponsorTitle || 'Sponsored Offer'}
            </div>
            <span className="px-3 py-1 rounded-full bg-gradient-to-r from-[#ff2e63] via-[#ff35bb] to-[#8b4dff] text-white text-[10px] font-extrabold flex items-center gap-1 shadow">
              <span>দেখুন</span>
              <ArrowUpRight className="w-3 h-3" />
            </span>
          </a>
        );
      }

      return null;
    }

    const scale = boxWidth > 0 ? Math.min(1, Math.max(0.32, boxWidth / adW)) : 0.5;
    const scaledHeight = Math.max(26, Math.round(adH * scale));

    return (
      <div
        ref={cardRef}
        aria-label={`In-Grid Advertisement (${placement})`}
        className={`${aspectClass} w-full max-h-full rounded-xl sm:rounded-2xl overflow-hidden relative border border-[#252a3d] bg-[#0d111d] shadow-lg flex items-center justify-center p-1.5 ${className}`}
      >
        <span className="absolute top-2 right-2 z-10 px-1.5 py-0.5 rounded bg-black/65 border border-white/10 text-[9px] font-bold text-white/75 pointer-events-none">
          AD
        </span>

        <div
          ref={slotBoxRef}
          className="w-full h-full min-h-0 flex flex-col items-center justify-center gap-2 overflow-hidden"
        >
          <div
            style={{
              width: '100%',
              height: `${scaledHeight}px`,
              maxHeight: '100%',
            }}
            className="rounded-lg overflow-hidden bg-[#080a12] flex items-center justify-center"
          >
            <div
              style={{
                width: `${adW}px`,
                height: `${adH}px`,
                maxHeight: `${adH}px`,
                transform: `scale(${scale})`,
                transformOrigin: 'center center',
                flexShrink: 0,
                overflow: 'hidden',
              }}
              className="flex items-center justify-center"
            >
              <iframe
                ref={iframeRef}
                title={`In-Grid Ad ${placement}`}
                width={adW}
                height={adH}
                scrolling="no"
                frameBorder={0}
                sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-top-navigation-by-user-activation"
                className="border-0 block bg-transparent overflow-hidden"
                style={{ width: `${adW}px`, height: `${adH}px` }}
              />
            </div>
          </div>

          {adH <= 60 && directClickUrl && (
            <a
              href={directClickUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="px-2.5 py-1 rounded-full bg-gradient-to-r from-[#ff2e63] via-[#ff35bb] to-[#8b4dff] text-white text-[9px] font-extrabold shadow flex items-center gap-1 hover:brightness-110 transition-all"
            >
              <span>স্পনসর দেখুন</span>
              <ArrowUpRight className="w-2.5 h-2.5" />
            </a>
          )}
        </div>
      </div>
    );
  },
  (prev, next) =>
    prev.placement === next.placement &&
    prev.aspectClass === next.aspectClass &&
    prev.className === next.className &&
    prev.config?.enableAds === next.config?.enableAds &&
    prev.config?.enableWebAdSense === next.config?.enableWebAdSense &&
    prev.config?.adsterraBanner320Tag === next.config?.adsterraBanner320Tag &&
    prev.config?.adsterraBanner300Tag === next.config?.adsterraBanner300Tag &&
    prev.config?.adsterraBannerKey === next.config?.adsterraBannerKey &&
    prev.config?.webSmartLinkUrl === next.config?.webSmartLinkUrl &&
    prev.config?.webBannerImageUrl === next.config?.webBannerImageUrl &&
    prev.config?.webBannerClickUrl === next.config?.webBannerClickUrl &&
    prev.config?.updatedAtMs === next.config?.updatedAtMs
);

InGridAdCard.displayName = 'InGridAdCard';
