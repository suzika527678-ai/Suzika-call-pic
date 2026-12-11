import React, { ComponentType } from 'react';

const CHUNK_RECOVERY_STORAGE_KEY = 'suzika_chunk_recover_at';
const CHUNK_RECOVERY_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name || ''} ${error.message || ''}`
      : String(error || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading chunk .* failed/i.test(
    message
  );
}

export async function recoverFromStaleChunk(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const lastAttempt = Number(sessionStorage.getItem(CHUNK_RECOVERY_STORAGE_KEY) || '0');
    if (lastAttempt && Date.now() - lastAttempt < CHUNK_RECOVERY_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }

  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore cache errors
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => r.unregister().catch(() => {}))));
    }
  } catch {
    // ignore SW errors
  }

  window.location.reload();
  return true;
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      return await importer();
    } catch (firstErr) {
      if (!isChunkLoadError(firstErr)) {
        throw firstErr;
      }

      // Brief retry in case of a transient network hiccup
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        return await importer();
      } catch (secondErr) {
        if (isChunkLoadError(secondErr)) {
          const reloaded = await recoverFromStaleChunk();
          if (reloaded) {
            return new Promise<{ default: T }>(() => {});
          }
        }
        throw secondErr;
      }
    }
  });
}
