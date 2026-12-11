import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { AppBannerConfig } from '../types';
import { buildBannerAdsterraSrcDoc, resolveBannerAdsterraConfig } from '../utils/adsterraTagParser';

interface BannerAd300x250Props {
  placement?: 'home' | 'gallery' | 'videos' | 'private' | string;
  className?: string;
  config?: AppBannerConfig;
}

const DEFAULT_AD_KEY = 'd116591f3d2e03ba5d0c1b3a572d79d1';

export const BannerAd300x250: React.FC<BannerAd300x250Props> = React.memo(
  ({ placement = 'home', className = '', config }) => {
    const instanceId = useId();
    const containerRef = useRef<HTMLElement>(null);
    const frameWrapperRef = useRef<HTMLDivElement>(null);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const loadedHashRef = useRef<string>('');
    const [isBlocked, setIsBlocked] = useState(false);
    const [bannerImgFailed, setBannerImgFailed] = useState(false);
    const [shouldLoad, setShouldLoad] = useState(false);
    const [wrapperWidth, setWrapperWidth] = useState<number>(320);

    const isAdsEnabled = config ? Boolean(config.enableAds !== false || config.enableWebAdSense) : true;
    const explicit300Tag = (config?.adsterraBanner300Tag || '').trim();
    const rawTag = (explicit300Tag || config?.adsterraBanner320Tag || config?.adsterraBannerKey || '').trim();
    const resolvedSource = useMemo(
      () => resolveBannerAdsterraConfig(rawTag, DEFAULT_AD_KEY),
      [rawTag]
    );

    const adW =
      resolvedSource.kind === 'snippet' && resolvedSource.width
        ? resolvedSource.width
        : explicit300Tag
        ? 300
        : 320;
    const adH =
      resolvedSource.kind === 'snippet' && resolvedSource.height
        ? resolvedSource.height
        : explicit300Tag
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
      const wrapperEl = frameWrapperRef.current;
      if (!wrapperEl) return;

      const updateWidth = () => {
        const nextWidth = wrapperEl.clientWidth;
        if (nextWidth > 0) {
          setWrapperWidth(nextWidth);
        }
      };

      updateWidth();

      if (typeof ResizeObserver === 'undefined') {
        window.addEventListener('resize', updateWidth);
        return () => window.removeEventListener('resize', updateWidth);
      }

      const ro = new ResizeObserver(updateWidth);
      ro.observe(wrapperEl);
      return () => ro.disconnect();
    }, []);

    useEffect(() => {
      const handleMessage = (event: MessageEvent) => {
        if (
          event.data &&
          (event.data.type === 'suzika-ad-slot-blocked' || event.data.type === 'suzika-bicea-ad-blocked') &&
          event.data.id === instanceId
        ) {
          setIsBlocked(true);
        }
      };

      window.addEventListener('message', handleMessage);
      return () => window.removeEventListener('message', handleMessage);
    }, [instanceId]);

    useEffect(() => {
      const el = containerRef.current;
      if (!el || shouldLoad) return;

      if (typeof IntersectionObserver === 'undefined') {
        setShouldLoad(true);
        return;
      }

      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setShouldLoad(true);
            observer.disconnect();
          }
        },
        { rootMargin: '500px 0px' }
      );

      observer.observe(el);
      return () => observer.disconnect();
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
          <aside
            ref={containerRef}
            aria-label={`Sponsored Banner (${placement})`}
            className={`relative z-0 my-1.5 w-full max-w-full overflow-hidden flex flex-col items-center justify-center ${className}`}
          >
            <a
              href={directClickUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="w-full max-w-2xl mx-auto max-h-[200px] rounded-xl sm:rounded-2xl overflow-hidden border border-[#252a3d] bg-[#0d111d] block shadow-sm"
            >
              <img
                src={directBannerImage}
                alt="Sponsored Banner"
                referrerPolicy="no-referrer"
                onError={() => setBannerImgFailed(true)}
                className="w-full max-h-[200px] object-cover"
              />
            </a>
          </aside>
        );
      }

      if (directClickUrl) {
        return (
          <aside
            ref={containerRef}
            aria-label={`Sponsored Offer (${placement})`}
            className={`relative z-0 my-1.5 w-full max-w-full overflow-hidden flex flex-col items-center justify-center ${className}`}
          >
            <a
              href={directClickUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="w-full max-w-2xl mx-auto h-[52px] max-h-[58px] px-3 rounded-xl bg-gradient-to-r from-[#13182b] via-[#111524] to-[#19142b] border border-[#272e47] hover:border-[#ff35bb]/45 transition-all flex items-center justify-between gap-2 overflow-hidden shadow-sm"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-[#ff35bb]/20 to-[#8b4dff]/20 border border-[#ff35bb]/35 flex items-center justify-center shrink-0 text-[#ff6cd0]">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {config?.sponsorTitle || 'Sponsored Partner Offer'}
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-[10px] font-extrabold whitespace-nowrap shrink-0 flex items-center gap-1">
                <span>CLICK HERE</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </a>
          </aside>
        );
      }

      return null;
    }

    const isSlim = adH <= 60;
    const scale = wrapperWidth > 0 ? Math.min(isSlim ? 1.25 : 1.1, Math.max(0.75, wrapperWidth / adW)) : 1;
    const scaledHeight = isSlim
      ? Math.min(58, Math.max(46, Math.round(adH * scale)))
      : Math.min(adH + 8, Math.max(200, Math.round(adH * scale)));

    return (
      <aside
        ref={containerRef}
        aria-label={`Advertisement (${placement})`}
        className={`relative z-0 my-1.5 w-full max-w-full ${isSlim ? 'max-h-[60px]' : 'max-h-[264px]'} overflow-hidden flex flex-col items-center justify-center ${className}`}
      >
        <div
          ref={frameWrapperRef}
          style={{ height: `${scaledHeight}px`, maxHeight: isSlim ? '58px' : '260px' }}
          className={`w-full ${isSlim ? 'max-w-2xl' : 'max-w-full sm:max-w-[420px]'} mx-auto rounded-xl sm:rounded-2xl overflow-hidden border border-[#252a3d] bg-[#0d111d] flex items-center justify-center shadow-sm`}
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
              title={`Banner Ad ${placement}`}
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
      </aside>
    );
  },
  (prevProps, nextProps) =>
    prevProps.placement === nextProps.placement &&
    prevProps.className === nextProps.className &&
    prevProps.config?.enableAds === nextProps.config?.enableAds &&
    prevProps.config?.enableWebAdSense === nextProps.config?.enableWebAdSense &&
    prevProps.config?.adsterraBanner320Tag === nextProps.config?.adsterraBanner320Tag &&
    prevProps.config?.adsterraBanner300Tag === nextProps.config?.adsterraBanner300Tag &&
    prevProps.config?.adsterraBannerKey === nextProps.config?.adsterraBannerKey &&
    prevProps.config?.webSmartLinkUrl === nextProps.config?.webSmartLinkUrl &&
    prevProps.config?.webBannerImageUrl === nextProps.config?.webBannerImageUrl &&
    prevProps.config?.webBannerClickUrl === nextProps.config?.webBannerClickUrl &&
    prevProps.config?.updatedAtMs === nextProps.config?.updatedAtMs
);

BannerAd300x250.displayName = 'BannerAd300x250';
