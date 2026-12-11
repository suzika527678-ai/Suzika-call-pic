import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Play, Smartphone, Sparkles } from 'lucide-react';
import { AppBannerConfig } from '../types';
import { DEFAULT_BANNER_CONFIG } from '../data/initialData';
import { buildBannerAdsterraSrcDoc, resolveBannerAdsterraConfig } from '../utils/adsterraTagParser';

interface GoogleAdSlotProps {
  slotName?: string;
  format?: 'banner' | 'infeed' | 'rectangle' | 'compact';
  config?: AppBannerConfig;
  className?: string;
  title?: string;
  subtitle?: string;
  ctaText?: string;
}

const SLOT_PROMO_COPY: Record<string, { kicker: string; title: string; subtitle: string; cta: string }> = {
  'home-top': {
    kicker: 'Partner · SUZIKA Stream',
    title: '৫০০+ এক্সক্লুসিভ HD ফটো ও ফুলস্ক্রিন রিলস',
    subtitle: 'অ্যান্ড্রয়েড অ্যাপে দ্রুত লোডিং এবং স্মুথ প্লেব্যাক উপভোগ করুন',
    cta: 'অ্যাপ দেখুন',
  },
  'home-middle': {
    kicker: 'Sponsored · Native',
    title: 'নতুন ভিডিও রিলস ও প্রিমিয়াম গ্যালারি কালেকশন',
    subtitle: 'প্রতিদিন নতুন স্লট ও লাইভ কমিউনিটি আপডেট যুক্ত হচ্ছে',
    cta: 'বিস্তারিত',
  },
  'home-bottom': {
    kicker: 'Partner · Mobile',
    title: 'SUZIKA Call Pic অফিশিয়াল Android APK',
    subtitle: 'এক ক্লিকে ফোনে ইনস্টল করে সম্পূর্ণ গ্যালারি আনলক করুন',
    cta: 'ইনস্টল করুন',
  },
  'sponsored-banner': {
    kicker: 'Sponsored Partner',
    title: 'বিশেষ স্পনসরড অফার ও HD রিলস',
    subtitle: 'অ্যাডস্টেরা ও গুগল পার্টনার নেটওয়ার্ক স্লট',
    cta: 'ভিজিট করুন',
  },
};

export const GoogleAdSlot: React.FC<GoogleAdSlotProps> = ({
  slotName = 'general-ad',
  format = 'banner',
  config,
  className = '',
  title,
  subtitle,
  ctaText,
}) => {
  const insRef = useRef<HTMLModElement>(null);
  const adsterraFrameId = React.useId();
  const [adsenseFilled, setAdsenseFilled] = useState(false);
  const [adsterraEmpty, setAdsterraEmpty] = useState(false);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  const isEnabled = Boolean(config?.enableAds || config?.enableWebAdSense);
  const adsenseClient = (config?.adsenseClientId || config?.googleAdClient || '').trim();
  const rawSlot =
    format === 'infeed'
      ? config?.adsenseInfeedSlot || config?.googleAdSlotRewarded || ''
      : config?.adsenseBannerSlot || config?.googleAdSlotBanner || '';
  const adsenseSlot = rawSlot.includes('/') ? rawSlot.split('/').pop() || '' : rawSlot.trim();
  const isTestMode = config?.isTestMode === true;

  const webAdScriptUrl = (config?.webAdScriptUrl || '').trim() || 'https://bicea.org/14/093a72dbe61f55a96cba26f6e5414547';

  const isInfeedSlot = format === 'infeed' || format === 'rectangle';
  const rawTagInput = (
    (isInfeedSlot
      ? config?.adsterraBanner300Tag || config?.adsterraBannerKey || config?.adsterraBanner320Tag
      : config?.adsterraBanner320Tag || config?.adsterraBannerKey) ||
    DEFAULT_BANNER_CONFIG.adsterraBanner320Tag ||
    ''
  ).trim();
  const resolvedBannerTag = useMemo(
    () => (rawTagInput ? resolveBannerAdsterraConfig(rawTagInput, 'd116591f3d2e03ba5d0c1b3a572d79d1') : null),
    [rawTagInput]
  );

  const iframeWidth =
    resolvedBannerTag?.kind === 'snippet' && resolvedBannerTag.width
      ? resolvedBannerTag.width
      : isInfeedSlot && config?.adsterraBanner300Tag?.trim()
      ? 300
      : 320;
  const iframeHeight =
    resolvedBannerTag?.kind === 'snippet' && resolvedBannerTag.height
      ? resolvedBannerTag.height
      : isInfeedSlot && config?.adsterraBanner300Tag?.trim()
      ? 250
      : 50;

  const rawBannerImageUrl = (config?.webBannerImageUrl || '').trim();
  const webSmartLinkUrl = (config?.webSmartLinkUrl || '').trim();
  const fallbackDirectUrl = resolvedBannerTag?.kind === 'direct_link' ? resolvedBannerTag.url : '';
  const webBannerClickUrl = (config?.webBannerClickUrl || webSmartLinkUrl || fallbackDirectUrl || '').trim();
  const hasExternalLink = Boolean(webBannerClickUrl && webBannerClickUrl.startsWith('http'));

  // Only treat webBannerImageUrl as a direct image if it is a real image (not a duplicate SmartLink redirect page)
  const webBannerImageUrl = useMemo(() => {
    if (!rawBannerImageUrl || bannerImgFailed) return '';
    if (rawBannerImageUrl === webSmartLinkUrl || rawBannerImageUrl === webBannerClickUrl) return '';
    if (rawBannerImageUrl.startsWith('data:image/')) return rawBannerImageUrl;
    if (/^https?:\/\//i.test(rawBannerImageUrl)) return rawBannerImageUrl;
    return '';
  }, [rawBannerImageUrl, webSmartLinkUrl, webBannerClickUrl, bannerImgFailed]);

  // Inject AdSense script once and push slot; detect genuine fill vs empty box
  useEffect(() => {
    setAdsenseFilled(false);
    if (!isEnabled || !adsenseClient || !adsenseClient.startsWith('ca-pub-') || !adsenseSlot) return;

    const scriptId = 'google-adsense-script';
    let scriptTag = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!scriptTag) {
      scriptTag = document.createElement('script');
      scriptTag.id = scriptId;
      scriptTag.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsenseClient)}`;
      scriptTag.async = true;
      scriptTag.crossOrigin = 'anonymous';
      document.head.appendChild(scriptTag);
    }

    const insEl = insRef.current;
    const checkFillStatus = () => {
      if (!insEl) return;
      const status = insEl.getAttribute('data-ad-status');
      const hasIframe = Boolean(insEl.querySelector('iframe'));
      if (status === 'filled' && hasIframe && insEl.offsetHeight > 24) {
        setAdsenseFilled(true);
      } else if (status === 'unfilled') {
        setAdsenseFilled(false);
      }
    };

    const observer = insEl
      ? new MutationObserver(() => checkFillStatus())
      : null;
    if (insEl && observer) {
      observer.observe(insEl, { attributes: true, childList: true, subtree: true });
    }

    const pushTimer = window.setTimeout(() => {
      try {
        if (
          insEl &&
          !insEl.getAttribute('data-adsbygoogle-status') &&
          !insEl.dataset.suzikaPushed
        ) {
          insEl.dataset.suzikaPushed = 'true';
          ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({});
        }
      } catch {
        // Ignore AdSense domain / blocker errors cleanly
      }
      window.setTimeout(checkFillStatus, 1400);
    }, 60);

    return () => {
      window.clearTimeout(pushTimer);
      observer?.disconnect();
    };
  }, [isEnabled, adsenseClient, adsenseSlot, slotName]);

  // Inject optional Adsterra Social Bar / Popunder script globally once & keep floating overlays inside viewport width
  useEffect(() => {
    if (!isEnabled || !webAdScriptUrl || !webAdScriptUrl.startsWith('https://')) return;
    const existing = document.querySelector(`script[data-suzika-web-ad="${webAdScriptUrl}"]`);
    if (!existing) {
      const s = document.createElement('script');
      s.src = webAdScriptUrl;
      s.async = true;
      s.setAttribute('data-cfasync', 'false');
      s.setAttribute('data-suzika-web-ad', webAdScriptUrl);
      document.head.appendChild(s);
    }

    const clampInjectedOverlays = () => {
      const vw = document.documentElement.clientWidth || window.innerWidth;
      if (!vw) return;
      Array.from(document.body.children).forEach((child) => {
        if (!(child instanceof HTMLElement)) return;
        if (child.id === 'root' || child.id === 'suzika-boot-splash' || child.tagName === 'SCRIPT') return;
        const maxAllowed = `${vw - 12}px`;
        if (child.style.maxWidth !== maxAllowed) {
          child.style.maxWidth = maxAllowed;
        }
        if (child.style.boxSizing !== 'border-box') {
          child.style.boxSizing = 'border-box';
        }
        const rect = child.getBoundingClientRect();
        if (rect.width > vw - 8 && child.style.width !== maxAllowed) {
          child.style.width = maxAllowed;
        }
        if (rect.right > vw) {
          child.style.left = '6px';
          child.style.right = '6px';
        } else if (rect.left < 0) {
          child.style.left = '6px';
        }
      });
    };

    const observer = new MutationObserver(() => {
      window.requestAnimationFrame(clampInjectedOverlays);
    });
    observer.observe(document.body, { childList: true, subtree: false });
    window.addEventListener('resize', clampInjectedOverlays);
    const settleTimer = window.setInterval(clampInjectedOverlays, 1200);
    clampInjectedOverlays();

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', clampInjectedOverlays);
      window.clearInterval(settleTimer);
    };
  }, [isEnabled, webAdScriptUrl]);

  useEffect(() => {
    setAdsterraEmpty(false);
    setBannerImgFailed(false);
  }, [resolvedBannerTag?.keyHash, rawBannerImageUrl]);

  useEffect(() => {
    const handleMsg = (event: MessageEvent) => {
      if (
        event.data &&
        (event.data.type === 'suzika-ad-slot-blocked' || event.data.type === 'suzika-adsterra-slot-empty') &&
        event.data.id === adsterraFrameId
      ) {
        setAdsterraEmpty(true);
      }
    };
    window.addEventListener('message', handleMsg);
    return () => window.removeEventListener('message', handleMsg);
  }, [adsterraFrameId]);

  // Isolated srcDoc for Adsterra Banner (320x50 or 300x250) with automatic empty/blocked detection & strict size lock
  const adsterraIframeDoc = useMemo(() => {
    if (!resolvedBannerTag || resolvedBannerTag.kind === 'direct_link') return '';
    if (resolvedBannerTag.kind === 'zone_key' && !resolvedBannerTag.zoneKey) return '';
    return buildBannerAdsterraSrcDoc(adsterraFrameId, resolvedBannerTag, iframeWidth, iframeHeight);
  }, [resolvedBannerTag, iframeWidth, iframeHeight, adsterraFrameId]);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const [wrapperWidth, setWrapperWidth] = useState<number>(320);

  useEffect(() => {
    const el = wrapperRef.current;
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

  if (!isEnabled) {
    return null;
  }

  const promoCopy = SLOT_PROMO_COPY[slotName] || {
    kicker: hasExternalLink ? 'Sponsored' : 'SUZIKA',
    title: title || config?.sponsorTitle || 'Sponsored Partner Offer',
    subtitle: subtitle || config?.sponsorSubtitle || '',
    cta: ctaText || 'দেখুন',
  };

  const handleInternalFallbackClick = () => {
    if (config?.mobileAppInstallUrl && config.mobileAppInstallUrl.trim()) {
      window.dispatchEvent(new CustomEvent('suzika-open-install-modal'));
      return;
    }
    window.dispatchEvent(new CustomEvent('suzika-navigate-tab', { detail: slotName.includes('video') ? 'videos' : 'gallery' }));
  };

  const isCompact = format === 'compact';
  const isInfeed = format === 'infeed' || format === 'rectangle';
  const isSlimBanner = iframeHeight <= 60;

  const showAdsterraIframe = Boolean(!adsenseFilled && adsterraIframeDoc && !adsterraEmpty);
  const showBannerImage = Boolean(!adsenseFilled && !showAdsterraIframe && webBannerImageUrl && webBannerClickUrl);
  const hasRealWebAdOrSponsor = adsenseFilled || showAdsterraIframe || showBannerImage || hasExternalLink;

  // Collapse cleanly when blocked/empty and there's no external link/image fallback (except explicit modal slots)
  const isModalSlot = slotName.includes('reward') || slotName.includes('fullscreen');
  if (!hasRealWebAdOrSponsor && !isTestMode && !isModalSlot) {
    return (
      adsenseClient.startsWith('ca-pub-') && adsenseSlot ? (
        <div className="h-0 overflow-hidden opacity-0 pointer-events-none" aria-hidden="true">
          <ins
            key={`${adsenseClient}-${adsenseSlot}-${slotName}`}
            ref={insRef}
            className="adsbygoogle"
            style={{ display: 'block', width: '100%' }}
            data-ad-client={adsenseClient}
            data-ad-slot={adsenseSlot}
            data-ad-format="auto"
            data-full-width-responsive="true"
          />
        </div>
      ) : null
    );
  }

  if (adsterraIframeDoc && adsterraEmpty && !adsenseFilled && !showBannerImage && !hasExternalLink) {
    return null;
  }

  const slotMaxHeightClass = isCompact || isSlimBanner ? 'max-h-[60px]' : isInfeed ? 'max-h-[264px]' : 'max-h-[100px]';
  const scale = wrapperWidth > 0 ? Math.min(isSlimBanner ? 1.25 : 1.1, Math.max(0.75, wrapperWidth / iframeWidth)) : 1;
  const scaledHeight = isSlimBanner
    ? Math.min(58, Math.max(46, Math.round(iframeHeight * scale)))
    : Math.min(iframeHeight + 8, Math.max(200, Math.round(iframeHeight * scale)));

  return (
    <div className={`my-1.5 w-full max-w-full ${slotMaxHeightClass} overflow-hidden ${className}`}>
      {/* Hidden AdSense probe until Google actually serves an ad; expands automatically when filled */}
      {adsenseClient && adsenseClient.startsWith('ca-pub-') && adsenseSlot && (
        <div
          className={
            adsenseFilled
              ? 'w-full max-w-2xl mx-auto overflow-hidden rounded-xl bg-[#0d111d] border border-[#252a3d] text-center'
              : 'h-0 overflow-hidden opacity-0 pointer-events-none'
          }
        >
          <ins
            key={`${adsenseClient}-${adsenseSlot}-${slotName}`}
            ref={insRef}
            className="adsbygoogle"
            style={{ display: 'block', width: '100%', minHeight: adsenseFilled ? (isCompact ? '50px' : '90px') : '0px' }}
            data-ad-client={adsenseClient}
            data-ad-slot={adsenseSlot}
            data-ad-format="auto"
            data-full-width-responsive="true"
          />
        </div>
      )}

      {/* Priority 2: Adsterra Live Banner Zone (clean overflow-locked frame, zero extra stacked header text) */}
      {showAdsterraIframe && (
        <div
          ref={wrapperRef}
          style={{ height: `${scaledHeight}px`, maxHeight: isSlimBanner ? '58px' : '260px' }}
          className="w-full max-w-2xl mx-auto rounded-xl sm:rounded-2xl overflow-hidden border border-[#252a3d] bg-[#0d111d] flex items-center justify-center shadow-sm"
        >
          <div
            style={{
              width: `${iframeWidth}px`,
              height: `${iframeHeight}px`,
              maxHeight: `${iframeHeight}px`,
              transform: `scale(${scale})`,
              transformOrigin: 'center center',
              flexShrink: 0,
              overflow: 'hidden',
            }}
            className="flex items-center justify-center"
          >
            <iframe
              title={`adsterra-${slotName}`}
              srcDoc={adsterraIframeDoc}
              scrolling="no"
              frameBorder={0}
              sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-top-navigation-by-user-activation"
              width={iframeWidth}
              height={iframeHeight}
              className="border-0 overflow-hidden block bg-transparent"
              style={{ width: `${iframeWidth}px`, height: `${iframeHeight}px` }}
            />
          </div>
        </div>
      )}

      {/* Priority 3: Direct Uploaded / Partner Banner Image (clean, no stacked label) */}
      {showBannerImage && (
        <a
          href={webBannerClickUrl}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className="block w-full max-w-2xl mx-auto overflow-hidden rounded-xl sm:rounded-2xl bg-[#0d111d] border border-[#252a3d] hover:border-[#ff35bb]/50 transition-colors"
        >
          <img
            src={webBannerImageUrl}
            alt="Sponsored Banner"
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setBannerImgFailed(true)}
            className={`w-full object-cover ${isCompact || isSlimBanner ? 'h-[52px] max-h-[58px]' : isInfeed ? 'max-h-48' : 'max-h-24'}`}
          />
        </a>
      )}

      {/* Priority 4: Sleek Compact Direct Link Card when fallback link is configured */}
      {!adsenseFilled && !showAdsterraIframe && !showBannerImage && (hasExternalLink || isModalSlot) && (
        isCompact ? (
          hasExternalLink ? (
            <a
              href={webBannerClickUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="w-full max-w-full min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl bg-[#111524] border border-[#252a3d] hover:border-[#ff35bb]/40 transition-colors flex items-center justify-between gap-2 sm:gap-3 cursor-pointer overflow-hidden"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-7 h-7 rounded-lg bg-[#1a2038] border border-[#2b3456] flex items-center justify-center shrink-0 text-[#ff35bb]">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-white truncate">
                    Sponsored Partner Offer
                  </div>
                  <div className="text-[10px] text-[#9da4b8] truncate">
                    Adsterra Direct · ক্লিক করে দেখুন
                  </div>
                </div>
              </div>
              <span className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-[10px] sm:text-[11px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1">
                <span>দেখুন</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </a>
          ) : (
            <div
              onClick={handleInternalFallbackClick}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') handleInternalFallbackClick();
              }}
              className="w-full max-w-full min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl bg-[#111524] border border-[#252a3d] hover:border-[#ff35bb]/40 transition-colors flex items-center justify-between gap-2 sm:gap-3 cursor-pointer overflow-hidden"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-7 h-7 rounded-lg bg-[#1a2038] border border-[#2b3456] flex items-center justify-center shrink-0 text-[#ff35bb]">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-white truncate">
                    {promoCopy.title}
                  </div>
                  <div className="text-[10px] text-[#9da4b8] truncate">
                    SUZIKA Official Mobile Experience
                  </div>
                </div>
              </div>
              <span className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-[10px] sm:text-[11px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1">
                <span>ওপেন</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>
          )
        ) : hasExternalLink ? (
          <a
            href={webBannerClickUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className={`block w-full max-w-full rounded-2xl bg-gradient-to-r from-[#13182b] via-[#111524] to-[#19142b] border border-[#272e47] hover:border-[#ff35bb]/45 transition-all cursor-pointer overflow-hidden ${
              isInfeed ? 'p-3 sm:p-4' : 'px-2.5 sm:px-3.5 py-2.5 sm:py-3'
            }`}
          >
            <div className="flex items-center justify-between gap-2 sm:gap-3 min-w-0">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-[#ff35bb]/20 to-[#8b4dff]/20 border border-[#ff35bb]/30 flex items-center justify-center shrink-0 text-[#ff6cd0]">
                  <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] text-[#9da4b8] truncate">
                    <span className="truncate">{isTestMode ? 'Test Mode' : promoCopy.kicker}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300 font-medium shrink-0">Direct Link</span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-white truncate mt-0.5">
                    {title || promoCopy.title}
                  </h4>
                  <p className="text-[10px] sm:text-[11px] text-[#9da4b8] truncate">
                    {subtitle || promoCopy.subtitle}
                  </p>
                </div>
              </div>

              <span className="min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] hover:brightness-110 active:scale-95 text-white text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 shadow-md shadow-[#ff35bb]/20 transition-all">
                <span>{ctaText || promoCopy.cta}</span>
                <ArrowUpRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </span>
            </div>
          </a>
        ) : (
          <div
            onClick={handleInternalFallbackClick}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') handleInternalFallbackClick();
            }}
            className={`w-full max-w-full rounded-2xl bg-gradient-to-r from-[#13182b] via-[#111524] to-[#19142b] border border-[#272e47] hover:border-[#ff35bb]/45 transition-all cursor-pointer overflow-hidden ${
              isInfeed ? 'p-3 sm:p-4' : 'px-2.5 sm:px-3.5 py-2.5 sm:py-3'
            }`}
          >
            <div className="flex items-center justify-between gap-2 sm:gap-3 min-w-0">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-[#ff35bb]/20 to-[#8b4dff]/20 border border-[#ff35bb]/30 flex items-center justify-center shrink-0 text-[#ff6cd0]">
                  {slotName.includes('video') ? (
                    <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-[#8b4dff] text-[#8b4dff]" />
                  ) : (
                    <Smartphone className="w-4 h-4 sm:w-5 sm:h-5 text-[#00d2ff]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] text-[#9da4b8] truncate">
                    <span className="truncate">{isTestMode ? 'Test Mode' : promoCopy.kicker}</span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-white truncate mt-0.5">
                    {title || promoCopy.title}
                  </h4>
                  <p className="text-[10px] sm:text-[11px] text-[#9da4b8] truncate">
                    {subtitle || promoCopy.subtitle}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleInternalFallbackClick();
                }}
                className="min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] hover:brightness-110 active:scale-95 text-white text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 shadow-md shadow-[#ff35bb]/20 transition-all"
              >
                <span>{ctaText || promoCopy.cta}</span>
                <ArrowUpRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </button>
            </div>
          </div>
        )
      )}
    </div>
  );
};
