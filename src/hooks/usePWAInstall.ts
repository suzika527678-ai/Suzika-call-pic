import { useCallback, useEffect, useState } from 'react';
import {
  isAndroidMobileDevice,
  isInAppSocialBrowser,
  isIOSDevice,
  isStandaloneApp,
} from '../utils/deviceDetection';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? ((window as any).__suzikaDeferredInstallPrompt as BeforeInstallPromptEvent) || null : null
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandaloneApp());
  const [isIOS] = useState<boolean>(() => isIOSDevice());
  const [isAndroid] = useState<boolean>(() => isAndroidMobileDevice());
  const [isInAppBrowser] = useState<boolean>(() => isInAppSocialBrowser());

  useEffect(() => {
    setIsInstalled(isStandaloneApp());

    if (typeof window !== 'undefined' && (window as any).__suzikaDeferredInstallPrompt) {
      setDeferredPrompt((window as any).__suzikaDeferredInstallPrompt as BeforeInstallPromptEvent);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      (window as any).__suzikaDeferredInstallPrompt = e;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handlePromptReady = () => {
      if ((window as any).__suzikaDeferredInstallPrompt) {
        setDeferredPrompt((window as any).__suzikaDeferredInstallPrompt as BeforeInstallPromptEvent);
      }
    };

    const handleAppInstalled = () => {
      (window as any).__suzikaDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsInstalled(true);
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('suzika-pwa-prompt-ready', handlePromptReady);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery?.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('suzika-pwa-prompt-ready', handlePromptReady);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery?.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    const promptEvt =
      deferredPrompt ||
      (typeof window !== 'undefined'
        ? ((window as any).__suzikaDeferredInstallPrompt as BeforeInstallPromptEvent | null)
        : null);

    if (!promptEvt) return false;

    try {
      await promptEvt.prompt();
      const { outcome } = await promptEvt.userChoice;
      if (outcome === 'accepted') {
        (window as any).__suzikaDeferredInstallPrompt = null;
        setDeferredPrompt(null);
        setIsInstalled(true);
        return true;
      }
    } catch {
      // Browser declined or prompt already consumed
    }
    return false;
  }, [deferredPrompt]);

  return {
    deferredPrompt,
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    install,
  };
}

async function probeLiveConnectivity(timeoutMs = 2500): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return true;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`/manifest.webmanifest?netcheck=${Date.now()}`, {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller?.signal,
    });
    return res.ok || res.status < 500;
  } catch {
    return false;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

export function useOnlineStatus() {
  // Start optimistic so mobile WebViews / flaky navigator.onLine never flicker false offline UI on boot
  const [isOnline, setIsOnline] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    let offlinePollTimer: number | null = null;
    let verifyInFlight = false;

    const clearOfflinePoll = () => {
      if (offlinePollTimer !== null) {
        window.clearInterval(offlinePollTimer);
        offlinePollTimer = null;
      }
    };

    const markConfirmedOnline = (wasOffline: boolean) => {
      clearOfflinePoll();
      setIsOnline(true);
      if (wasOffline) {
        window.dispatchEvent(new Event('suzika-force-live-sync'));
      }
    };

    const verifyOfflineState = async () => {
      if (!active || verifyInFlight) return;
      verifyInFlight = true;
      try {
        const reachable = await probeLiveConnectivity(2500);
        if (!active) return;
        if (reachable) {
          setIsOnline((prev) => {
            if (!prev) {
              window.dispatchEvent(new Event('suzika-force-live-sync'));
            }
            return true;
          });
          clearOfflinePoll();
          return;
        }
        // Double-check after a short pause to avoid transient Wi-Fi/cellular handoff flickers
        await new Promise((r) => setTimeout(r, 800));
        if (!active) return;
        const stillUnreachable = !(await probeLiveConnectivity(2500));
        if (!active) return;
        if (stillUnreachable) {
          setIsOnline(false);
          if (offlinePollTimer === null) {
            offlinePollTimer = window.setInterval(async () => {
              const backOnline = await probeLiveConnectivity(2500);
              if (!active) return;
              if (backOnline) {
                markConfirmedOnline(true);
              }
            }, 8000);
          }
        }
      } finally {
        verifyInFlight = false;
      }
    };

    const handleOnline = () => {
      setIsOnline((prev) => {
        if (!prev) {
          window.dispatchEvent(new Event('suzika-force-live-sync'));
        }
        return true;
      });
      clearOfflinePoll();
    };

    const handleOffline = () => {
      verifyOfflineState();
    };

    const handleNetworkAlive = () => {
      setIsOnline((prev) => {
        if (!prev) {
          clearOfflinePoll();
          return true;
        }
        return prev;
      });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          verifyOfflineState();
        } else {
          probeLiveConnectivity(2500).then((ok) => {
            if (!active) return;
            if (ok) {
              setIsOnline((prev) => {
                if (!prev) {
                  clearOfflinePoll();
                  window.dispatchEvent(new Event('suzika-force-live-sync'));
                }
                return true;
              });
            }
          });
        }
      }
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      verifyOfflineState();
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('suzika-network-alive', handleNetworkAlive);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      clearOfflinePoll();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('suzika-network-alive', handleNetworkAlive);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return isOnline;
}
