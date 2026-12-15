import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

declare const __SUZIKA_BUILD_ID__: string;

if (typeof window !== 'undefined') {
  const runtimeBuildId = typeof __SUZIKA_BUILD_ID__ !== 'undefined' ? __SUZIKA_BUILD_ID__ : 'dev';
  try {
    if (runtimeBuildId && runtimeBuildId !== 'dev') {
      const prevBuildId = localStorage.getItem('suzika_build_id');
      if (prevBuildId !== runtimeBuildId) {
        [
          'zuzika_photos_v4',
          'zuzika_videos_v4',
          'zuzika_private_videos_v1',
          'zuzika_banner_config_v1',
          'zuzika_photos_archive_synced_v1',
          'zuzika_pv_archive_synced_v1',
        ].forEach((k) => {
          try {
            localStorage.removeItem(k);
          } catch {}
        });
        localStorage.setItem('suzika_build_id', runtimeBuildId);
        if (prevBuildId && 'caches' in window) {
          caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).catch(() => {});
        }
      }
    }
  } catch {}

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    (window as any).__suzikaDeferredInstallPrompt = e;
    window.dispatchEvent(new Event('suzika-pwa-prompt-ready'));
  });

  const isDevRuntime =
    !runtimeBuildId ||
    runtimeBuildId === 'dev' ||
    window.location.hostname.includes('ais-dev-') ||
    window.location.hostname === 'localhost';

  if ('serviceWorker' in navigator) {
    if (isDevRuntime) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if ('caches' in window) {
        caches
          .keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
          .catch(() => {});
      }
    } else {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let refreshing = false;

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          if (reg.waiting && navigator.serviceWorker.controller) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }

          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                newWorker.postMessage({ type: 'SKIP_WAITING' });
              }
            });
          });

          reg.update().catch(() => {});

          let lastUpdateCheckAt = Date.now();
          const checkForSwUpdate = () => {
            const now = Date.now();
            if (now - lastUpdateCheckAt < 60_000) return;
            lastUpdateCheckAt = now;
            reg.update().catch(() => {});
          };

          window.addEventListener('online', checkForSwUpdate);
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              checkForSwUpdate();
            }
          });
        })
        .catch(() => {});
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
