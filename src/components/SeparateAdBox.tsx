import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { AppBannerConfig } from '../types';
import { DEFAULT_BANNER_CONFIG } from '../data/initialData';
import {
  buildBannerAdsterraSrcDoc,
  parseAdsterraTag,
  resolveBannerAdsterraConfig,
  ResolvedBannerSource,
} from '../utils/adsterraTagParser';
import { isNativeAndroidAdMobAvailable } from '../utils/admobBridge';

interface SeparateAdBoxProps {
  config?: AppBannerConfig;
  className?: string;
}

const DEFAULT_AD_KEY_320X50 = 'd116591f3d2e03ba5d0c1b3a572d79d1';
const FREQ_VISIT_KEY = 'suzika_separate_ad_visits_v1';
const FREQ_LAST_SHOWN_KEY = 'suzika_separate_ad_last_shown_v1';

export const SeparateAdBox: React.FC<SeparateAdBoxProps> = React.memo(
  ({ config, className = '' }) => {
    const slotInstanceId = useId();
    const insRef = useRef<HTMLModElement>(null);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const frameWrapperRef = useRef<HTMLDivElement>(null);

    const [isDesktop, setIsDesktop] = useState<boolean>(() =>
      typeof window !== 'undefined' ? window.innerWidth >= 640 : true
    );
    const [wrapperWidth, setWrapperWidth] = useState<number>(320);
    const [adsenseFilled, setAdsenseFilled] = useState(false);
    const [adNetworkBlocked, setAdNetworkBlocked] = useState(false);
    const [nativeAdShown, setNativeAdShown] = useState(false);
    const [shouldDisplayThisCycle, setShouldDisplayThisCycle] = useState(true);
    const [bannerImgFailed, setBannerImgFailed] = useState(false);
    const cycleEvaluatedKeyRef = useRef<string>('');

    const isEnabled = config ? config.separateAdEnabled !== false && config.enableAds !== false : true;
    const explicitProvider = config?.separateAdProvider || 'none';
    const adsenseClient = (config?.adsenseClientId || config?.googleAdClient || '').trim();
    const dedicatedAdSenseSlot = (
      isDesktop ? config?.separateAdDesktopSlot : config?.separateAdMobileSlot || config?.separateAdDesktopSlot
    )?.trim() || '';
    const admobUnitId = (config?.separateAdAdMobUnitId || config?.admobBannerUnitId || '').trim();
    const rawDedicatedCustom = (config?.separateAdCustomCode || '').trim();

    // Inherit existing real configured Adsterra / Banner tag when dedicated Separate Ad provider isn't explicitly set
    const inheritedAppAdTag = useMemo(() => {
      const candidates = [
        rawDedicatedCustom,
        (config?.heroCustomAdTag || '').trim(),
        (config?.adsterraBanner320Tag || '').trim(),
        (config?.adsterraBannerKey || '').trim(),
        (config?.adsterraBanner300Tag || '').trim(),
        (DEFAULT_BANNER_CONFIG.adsterraBanner320Tag || '').trim(),
      ];
      return candidates.find((c) => Boolean(c)) || '';
    }, [
      rawDedicatedCustom,
      config?.heroCustomAdTag,
      config?.adsterraBanner320Tag,
      config?.adsterraBannerKey,
      config?.adsterraBanner300Tag,
    ]);

    const resolvedCustomSnippet: ResolvedBannerSource | null = useMemo(() => {
      if (explicitProvider === 'custom_tag' && rawDedicatedCustom) {
        const parsed = parseAdsterraTag(rawDedicatedCustom);
        if (parsed.kind === 'script_snippet' || (parsed.kind === 'vast_or_script_url' && parsed.isDefinitelyScriptUrl)) {
          return resolveBannerAdsterraConfig(rawDedicatedCustom, DEFAULT_AD_KEY_320X50);
        }
        if (/^[a-f0-9]{16,64}$/i.test(rawDedicatedCustom)) {
          return resolveBannerAdsterraConfig(rawDedicatedCustom, DEFAULT_AD_KEY_320X50);
        }
        return null;
      }

      if (inheritedAppAdTag) {
        return resolveBannerAdsterraConfig(inheritedAppAdTag, DEFAULT_AD_KEY_320X50);
      }

      return null;
    }, [explicitProvider, rawDedicatedCustom, inheritedAppAdTag]);

    const effectiveProvider: 'none' | 'adsense' | 'admob' | 'custom_tag' = useMemo(() => {
      if (!isEnabled) return 'none';

      if (explicitProvider === 'adsense' && adsenseClient.startsWith('ca-pub-') && /^\d{6,}$/.test(dedicatedAdSenseSlot)) {
        return 'adsense';
      }
      if (explicitProvider === 'admob' && isNativeAndroidAdMobAvailable() && admobUnitId.startsWith('ca-app-pub-')) {
        return 'admob';
      }
      if (explicitProvider === 'custom_tag' && resolvedCustomSnippet) {
        return 'custom_tag';
      }

      // Auto-resolve to active native Android AdMob or configured Adsterra / Custom web banner
      if (isNativeAndroidAdMobAvailable() && admobUnitId.startsWith('ca-app-pub-')) {
        return 'admob';
      }
      if (resolvedCustomSnippet) {
        return 'custom_tag';
      }
      const fallbackAdSenseSlot = (config?.adsenseBannerSlot || config?.googleAdSlotBanner || '').trim();
      if (adsenseClient.startsWith('ca-pub-') && /^\d{6,}$/.test(fallbackAdSenseSlot)) {
        return 'adsense';
      }
      return 'none';
    }, [
      isEnabled,
      explicitProvider,
      adsenseClient,
      dedicatedAdSenseSlot,
      admobUnitId,
      resolvedCustomSnippet,
      config?.adsenseBannerSlot,
      config?.googleAdSlotBanner,
    ]);

    const activeAdSenseSlot =
      dedicatedAdSenseSlot || (config?.adsenseBannerSlot || config?.googleAdSlotBanner || '').trim();

    const directClickUrl = useMemo(() => {
      if (resolvedCustomSnippet?.kind === 'direct_link') return resolvedCustomSnippet.url;
      const click = (config?.webBannerClickUrl || '').trim();
      const smart = (config?.webSmartLinkUrl || '').trim();
      if (click.startsWith('http')) return click;
      if (smart.startsWith('http')) return smart;
      return '';
    }, [resolvedCustomSnippet, config?.webBannerClickUrl, config?.webSmartLinkUrl]);

    const directBannerImage = useMemo(() => {
      const img = (config?.webBannerImageUrl || '').trim();
      if (!img || bannerImgFailed || img === directClickUrl) return '';
      if (img.startsWith('data:image/') || /^https?:\/\//i.test(img)) return img;
      return '';
    }, [config?.webBannerImageUrl, directClickUrl, bannerImgFailed]);

    const hasValidAdConfig = effectiveProvider !== 'none';

    // Periodic display frequency evaluation (runs in effect once per active config cycle)
    useEffect(() => {
      if (!hasValidAdConfig) {
        cycleEvaluatedKeyRef.current = '';
        setShouldDisplayThisCycle(false);
        return;
      }

      const everyN = Math.max(1, Math.floor(Number(config?.separateAdFrequencyEveryN || 1)));
      const cooldownMinutes = Math.max(0, Number(config?.separateAdCooldownMinutes || 0));
      const evalKey = `${effectiveProvider}:${adsenseClient}:${activeAdSenseSlot}:${admobUnitId}:${
        resolvedCustomSnippet?.keyHash || ''
      }:${everyN}:${cooldownMinutes}`;

      if (cycleEvaluatedKeyRef.current === evalKey) return;
      cycleEvaluatedKeyRef.current = evalKey;

      if (everyN <= 1 && cooldownMinutes <= 0) {
        setShouldDisplayThisCycle(true);
        return;
      }

      try {
        const now = Date.now();
        const lastShown = Number(localStorage.getItem(FREQ_LAST_SHOWN_KEY) || '0');
        if (cooldownMinutes > 0 && lastShown > 0 && now - lastShown < cooldownMinutes * 60_000) {
          setShouldDisplayThisCycle(false);
          return;
        }
        const prevCount = Number(localStorage.getItem(FREQ_VISIT_KEY) || '0');
        const nextCount = prevCount + 1;
        localStorage.setItem(FREQ_VISIT_KEY, String(nextCount));

        if (everyN > 1 && (nextCount - 1) % everyN !== 0) {
          setShouldDisplayThisCycle(false);
          return;
        }

        localStorage.setItem(FREQ_LAST_SHOWN_KEY, String(now));
        setShouldDisplayThisCycle(true);
      } catch {
        setShouldDisplayThisCycle(true);
      }
    }, [
      hasValidAdConfig,
      effectiveProvider,
      adsenseClient,
      activeAdSenseSlot,
      admobUnitId,
      resolvedCustomSnippet?.keyHash,
      config?.separateAdFrequencyEveryN,
      config?.separateAdCooldownMinutes,
    ]);

    useEffect(() => {
      const handleResize = () => {
        setIsDesktop(window.innerWidth >= 640);
      };
      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
      const el = frameWrapperRef.current;
      if (!el) return;
      const update = () => {
        if (el.clientWidth > 0) setWrapperWidth(el.clientWidth);
      };
      update();
      if (typeof ResizeObserver === 'undefined') {
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
      }
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    useEffect(() => {
      setAdsenseFilled(false);
      setAdNetworkBlocked(false);
      setNativeAdShown(false);
      setBannerImgFailed(false);

      if (!shouldDisplayThisCycle || effectiveProvider === 'none') return;

      if (effectiveProvider === 'admob' && admobUnitId) {
        const nativeBridge = typeof window !== 'undefined' ? (window as any).SuzikaNativeAdMob : null;
        if (nativeBridge && typeof nativeBridge.showSeparateBanner === 'function') {
          try {
            const ok = nativeBridge.showSeparateBanner(admobUnitId);
            if (ok !== false) {
              setNativeAdShown(true);
              return;
            }
          } catch {}
        }
        setAdNetworkBlocked(true);
        return;
      }

      if (effectiveProvider === 'adsense' && adsenseClient.startsWith('ca-pub-') && activeAdSenseSlot) {
        const scriptId = 'google-adsense-script';
        if (!document.getElementById(scriptId)) {
          const scriptTag = document.createElement('script');
          scriptTag.id = scriptId;
          scriptTag.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsenseClient)}`;
          scriptTag.async = true;
          scriptTag.crossOrigin = 'anonymous';
          document.head.appendChild(scriptTag);
        }

        const insEl = insRef.current;
        const checkFill = () => {
          if (!insEl) return;
          const status = insEl.getAttribute('data-ad-status');
          const hasFrame = Boolean(insEl.querySelector('iframe'));
          if (status === 'filled' && hasFrame && insEl.offsetHeight > 24) {
            setAdsenseFilled(true);
            setAdNetworkBlocked(false);
          } else if (status === 'unfilled') {
            setAdsenseFilled(false);
            setAdNetworkBlocked(true);
          }
        };

        const observer = insEl ? new MutationObserver(checkFill) : null;
        if (insEl && observer) {
          observer.observe(insEl, { attributes: true, childList: true, subtree: true });
        }

        const pushTimer = window.setTimeout(() => {
          try {
            if (insEl && !insEl.getAttribute('data-adsbygoogle-status') && !insEl.dataset.sepPushed) {
              insEl.dataset.sepPushed = 'true';
              ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({});
            }
          } catch {
            setAdNetworkBlocked(true);
          }
        }, 120);

        const timeoutTimer = window.setTimeout(() => {
          if (!insEl) return;
          if (insEl.getAttribute('data-ad-status') !== 'filled') {
            setAdNetworkBlocked(true);
          }
        }, 3200);

        return () => {
          observer?.disconnect();
          window.clearTimeout(pushTimer);
          window.clearTimeout(timeoutTimer);
        };
      }

      if (
        effectiveProvider === 'custom_tag' &&
        resolvedCustomSnippet &&
        resolvedCustomSnippet.kind !== 'direct_link'
      ) {
        const iframeEl = iframeRef.current;
        if (!iframeEl) return;

        const targetW =
          resolvedCustomSnippet.kind === 'snippet' && resolvedCustomSnippet.width
            ? resolvedCustomSnippet.width
            : 320;
        const targetH =
          resolvedCustomSnippet.kind === 'snippet' && resolvedCustomSnippet.height
            ? resolvedCustomSnippet.height
            : 50;

        try {
          iframeEl.srcdoc = buildBannerAdsterraSrcDoc(slotInstanceId, resolvedCustomSnippet, targetW, targetH);
        } catch {
          setAdNetworkBlocked(true);
          return;
        }

        const onMsg = (ev: MessageEvent) => {
          if (
            ev.data &&
            (ev.data.type === 'suzika-ad-slot-blocked' || ev.data.type === 'suzika-adsterra-slot-empty') &&
            ev.data.id === slotInstanceId
          ) {
            setAdNetworkBlocked(true);
          }
        };
        window.addEventListener('message', onMsg);
        return () => {
          window.removeEventListener('message', onMsg);
        };
      }
    }, [
      shouldDisplayThisCycle,
      effectiveProvider,
      adsenseClient,
      activeAdSenseSlot,
      admobUnitId,
      resolvedCustomSnippet,
      slotInstanceId,
    ]);

    if (config?.separateAdEnabled === false || config?.enableAds === false) {
      return null;
    }

    // Determine exact natural dimensions of the configured ad so container & scale fit edge-to-edge cleanly
    const customW =
      effectiveProvider === 'custom_tag' && resolvedCustomSnippet?.kind === 'snippet' && resolvedCustomSnippet.width
        ? resolvedCustomSnippet.width
        : effectiveProvider === 'custom_tag'
        ? 320
        : isDesktop
        ? 728
        : 320;
    const customH =
      effectiveProvider === 'custom_tag' && resolvedCustomSnippet?.kind === 'snippet' && resolvedCustomSnippet.height
        ? resolvedCustomSnippet.height
        : effectiveProvider === 'custom_tag'
        ? 50
        : isDesktop
        ? 90
        : 100;

    // Fit scale cleanly to the available container width (never exceeds sensible height or overflows screen)
    const maxScaleForBanner = customH <= 60 ? 1.85 : 1.25;
    const scale =
      wrapperWidth > 0 ? Math.min(maxScaleForBanner, Math.max(0.5, wrapperWidth / customW)) : 1;
    const fittedHeightPx = Math.max(50, Math.round(customH * scale));

    const isDirectLinkMode =
      effectiveProvider === 'custom_tag' && resolvedCustomSnippet?.kind === 'direct_link';

    const showCleanPlaceholder =
      !shouldDisplayThisCycle ||
      effectiveProvider === 'none' ||
      adNetworkBlocked ||
      (effectiveProvider === 'adsense' && !adsenseFilled) ||
      (effectiveProvider === 'admob' && !nativeAdShown);

    return (
      <section
        aria-label="Advertisement Section"
        className={`relative z-0 w-full max-w-3xl mx-auto ${className}`}
      >
        <div className="flex items-center justify-between px-1 mb-1 text-[11px] text-[#9da4b8]">
          <span>Advertisement</span>
          <span className="font-mono-numbers text-[10px]">
            {isDesktop ? 'Desktop Slot' : 'Mobile Slot'}
          </span>
        </div>

        {/* Exact-Fit Responsive Ad Container (Adapts to active ad dimensions so it fits cleanly with zero distortion) */}
        <div
          ref={frameWrapperRef}
          style={
            effectiveProvider === 'custom_tag' && !isDirectLinkMode && !adNetworkBlocked && shouldDisplayThisCycle
              ? { height: `${fittedHeightPx}px` }
              : undefined
          }
          className={`relative w-full rounded-2xl overflow-hidden bg-[#0c101d] border border-[#252a3d] flex items-center justify-center shadow-sm ${
            effectiveProvider === 'custom_tag' && !isDirectLinkMode && !adNetworkBlocked && shouldDisplayThisCycle
              ? ''
              : 'min-h-[60px] aspect-[320/70] sm:aspect-[728/90]'
          }`}
        >
          {/* Fallback Direct Link / Web Banner Image when script is blocked or Direct Link mode is set */}
          {(isDirectLinkMode || adNetworkBlocked) && (directBannerImage || directClickUrl) ? (
            directBannerImage && directClickUrl ? (
              <a
                href={directClickUrl}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="relative z-20 block w-full h-full min-h-[60px]"
              >
                <img
                  src={directBannerImage}
                  alt="Sponsored Ad"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              </a>
            ) : (
              <a
                href={directClickUrl}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="relative z-20 w-full h-full min-h-[60px] px-3.5 py-2 bg-gradient-to-r from-[#111524] via-[#151a2e] to-[#1a132b] flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-lg bg-[#ff35bb]/15 border border-[#ff35bb]/35 flex items-center justify-center shrink-0 text-[#ff6cd0]">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="text-xs font-bold text-white truncate">
                      {config?.sponsorTitle || 'Sponsored Partner Offer'}
                    </div>
                    <div className="text-[10px] text-[#9da4b8] truncate">
                      {config?.sponsorSubtitle || 'Official Partner · Tap to Visit'}
                    </div>
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-[10px] font-extrabold whitespace-nowrap shrink-0 flex items-center gap-1">
                  <span>{config?.sponsorButtonText || 'VISIT'}</span>
                  <ArrowUpRight className="w-3 h-3" />
                </span>
              </a>
            )
          ) : (
            <>
              {/* Clean Empty Ad Placeholder when no valid real ad is active or blocked without fallback */}
              {showCleanPlaceholder && (
                <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center border border-dashed border-[#2b334f] rounded-2xl pointer-events-none">
                  <span className="text-xs font-medium text-[#9da4b8]">Advertisement</span>
                  <span className="text-[10px] text-[#9da4b8]/65 mt-0.5">
                    {isDesktop ? 'Desktop Ad Slot' : 'Mobile Ad Slot'}
                  </span>
                </div>
              )}

              {/* Real Google AdSense Slot */}
              {shouldDisplayThisCycle && !adNetworkBlocked && effectiveProvider === 'adsense' && (
                <div
                  className={`relative z-10 w-full h-full flex items-center justify-center transition-opacity duration-200 ${
                    adsenseFilled ? 'opacity-100' : 'opacity-0'
                  }`}
                >
                  <ins
                    key={`${adsenseClient}-${activeAdSenseSlot}-${isDesktop ? 'd' : 'm'}`}
                    ref={insRef}
                    className="adsbygoogle block w-full h-full"
                    style={{ display: 'block', width: '100%', height: '100%' }}
                    data-ad-client={adsenseClient}
                    data-ad-slot={activeAdSenseSlot}
                    data-ad-format="horizontal"
                    data-full-width-responsive="true"
                  />
                </div>
              )}

              {/* Real Custom / Adsterra Banner Iframe Scaled to Fit Container Cleanly */}
              {shouldDisplayThisCycle &&
                !adNetworkBlocked &&
                effectiveProvider === 'custom_tag' &&
                resolvedCustomSnippet &&
                resolvedCustomSnippet.kind !== 'direct_link' && (
                  <div
                    style={{
                      width: `${customW}px`,
                      height: `${customH}px`,
                      transform: `scale(${scale})`,
                      transformOrigin: 'center center',
                    }}
                    className="relative z-10 flex items-center justify-center shrink-0 overflow-hidden"
                  >
                    <iframe
                      ref={iframeRef}
                      title="Separate Advertisement Slot"
                      width={customW}
                      height={customH}
                      scrolling="no"
                      frameBorder={0}
                      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-top-navigation-by-user-activation"
                      className="border-0 block bg-transparent overflow-hidden"
                      style={{ width: `${customW}px`, height: `${customH}px` }}
                    />
                  </div>
                )}
            </>
          )}
        </div>
      </section>
    );
  }
);

SeparateAdBox.displayName = 'SeparateAdBox';
