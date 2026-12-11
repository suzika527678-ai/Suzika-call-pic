import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { AppBannerConfig } from '../types';
import { buildBannerAdsterraSrcDoc, resolveBannerAdsterraConfig } from '../utils/adsterraTagParser';

interface BannerAd320x50Props {
  placement?: 'home' | 'gallery' | 'videos' | 'footer' | 'lightbox-top' | 'lightbox-mid' | 'lightbox-bottom' | string;
  className?: string;
  config?: AppBannerConfig;
}

const DEFAULT_AD_KEY_320X50 = 'd116591f3d2e03ba5d0c1b3a572d79d1';

export const BannerAd320x50: React.FC<BannerAd320x50Props> = React.memo(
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
    const rawTag = (config?.adsterraBanner320Tag || config?.adsterraBannerKey || '').trim();
    const resolvedSource = useMemo(
      () => resolveBannerAdsterraConfig(rawTag, DEFAULT_AD_KEY_320X50),
      [rawTag]
    );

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
          (event.data.type === 'suzika-ad-slot-blocked' || event.data.type === 'suzika-bicea-320x50-blocked') &&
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
        iframeEl.srcdoc = buildBannerAdsterraSrcDoc(instanceId, resolvedSource, 320, 50);
      } catch {
        setIsBlocked(true);
      }
    }, [instanceId, isAdsEnabled, isBlocked, shouldLoad, resolvedSource]);

    if (!isAdsEnabled) {
      return null;
    }

    // If Direct Link mode or script blocked with Direct Link/Image fallback available, show slim locked bar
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
              className="w-full max-w-2xl mx-auto h-[52px] max-h-[58px] rounded-xl overflow-hidden border border-[#252a3d] bg-[#0d111d] block shadow-sm"
            >
              <img
                src={directBannerImage}
                alt="Sponsored Ad"
                referrerPolicy="no-referrer"
                onError={() => setBannerImgFailed(true)}
                className="w-full h-full object-cover"
              />
            </a>
          </aside>
        );
      }

      if (directClickUrl) {
        return (
          <aside
            ref={containerRef}
            aria-label={`Sponsored Link (${placement})`}
            className={`relative z-0 my-1.5 w-full max-w-full overflow-hidden flex flex-col items-center justify-center ${className}`}
          >
            <a
              href={directClickUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="w-full max-w-2xl mx-auto h-[50px] max-h-[56px] px-3 rounded-xl border border-[#252a3d] hover:border-[#ff35bb]/45 bg-gradient-to-r from-[#111524] via-[#151a2e] to-[#1a132b] flex items-center justify-between gap-2 overflow-hidden transition-colors shadow-sm"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-7 h-7 rounded-lg bg-[#ff35bb]/15 border border-[#ff35bb]/35 flex items-center justify-center shrink-0 text-[#ff6cd0]">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="text-[11px] font-bold text-white truncate">
                    {config?.sponsorTitle || 'Sponsored Partner Offer'}
                  </div>
                  <div className="text-[9px] text-[#9da4b8] truncate">
                    {config?.sponsorSubtitle || 'Adsterra Partner · Click Here'}
                  </div>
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

      // Clean collapse when blocked/unfilled and no fallback link exists
      return null;
    }

    const scale = wrapperWidth > 0 ? Math.min(1.25, Math.max(0.85, wrapperWidth / 320)) : 1;
    const scaledHeight = Math.min(58, Math.max(46, Math.round(50 * scale)));

    return (
      <aside
        ref={containerRef}
        aria-label={`Mobile Banner Advertisement (${placement})`}
        className={`relative z-0 my-1.5 w-full max-w-full max-h-[62px] overflow-hidden flex flex-col items-center justify-center ${className}`}
      >
        <div
          ref={frameWrapperRef}
          style={{ height: `${scaledHeight}px`, maxHeight: '60px' }}
          className="w-full max-w-2xl mx-auto rounded-xl sm:rounded-2xl overflow-hidden border border-[#252a3d] bg-[#0d111d] flex items-center justify-center shadow-sm"
        >
          <div
            style={{
              width: '320px',
              height: '50px',
              maxHeight: '50px',
              transform: `scale(${scale})`,
              transformOrigin: 'center center',
              flexShrink: 0,
              overflow: 'hidden',
            }}
            className="flex items-center justify-center"
          >
            <iframe
              ref={iframeRef}
              title={`Banner 320x50 ${placement}`}
              width={320}
              height={50}
              scrolling="no"
              frameBorder={0}
              sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-top-navigation-by-user-activation"
              className="w-[320px] h-[50px] border-0 block bg-transparent overflow-hidden"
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
    prevProps.config?.adsterraBannerKey === nextProps.config?.adsterraBannerKey &&
    prevProps.config?.webSmartLinkUrl === nextProps.config?.webSmartLinkUrl &&
    prevProps.config?.webBannerImageUrl === nextProps.config?.webBannerImageUrl &&
    prevProps.config?.webBannerClickUrl === nextProps.config?.webBannerClickUrl &&
    prevProps.config?.updatedAtMs === nextProps.config?.updatedAtMs
);

BannerAd320x50.displayName = 'BannerAd320x50';
