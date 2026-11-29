const CACHE_NAME = 'suzika-pwa-v32';
const FIRESTORE_REST_BASE = 'https://firestore.googleapis.com/v1/projects/suzika-call-pic/databases/(default)/documents';
const CHUNK_RAW_BYTES = 680 * 1024;
const MAX_SW_CACHED_CHUNKS = 80; // ~54 MB LRU RAM cache inside Service Worker

const APP_SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/manifest.json',
  '/favicon.ico?v=5',
  '/favicon-32x32.png?v=5',
  '/favicon-16x16.png?v=5',
  '/icon.svg?v=5',
  '/pwa-192x192.png?v=5',
  '/pwa-512x512.png?v=5',
  '/pwa-maskable-512x512.png?v=5',
  '/apple-touch-icon.png?v=5',
  '/link-preview-v4.jpg',
];

let swBackendCheckPromise = null;
function hasExpressBackend() {
  if (swBackendCheckPromise) return swBackendCheckPromise;
  const host = (self.location && self.location.hostname) || '';
  if (host.endsWith('.web.app') || host.endsWith('.firebaseapp.com')) {
    swBackendCheckPromise = Promise.resolve(false);
    return swBackendCheckPromise;
  }
  swBackendCheckPromise = (async () => {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 900) : null;
      try {
        const res = await fetch('/api/health', { cache: 'no-store', signal: controller?.signal });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        return res.ok && ct.includes('application/json');
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      return false;
    }
  })();
  return swBackendCheckPromise;
}

const swManifestCache = new Map();
const swChunkCache = new Map();
const swInFlightChunks = new Map();

function swDecodeBase64(b64) {
  if (typeof Uint8Array.fromBase64 === 'function') {
    return Uint8Array.fromBase64(b64);
  }
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function swReadFirestoreDoc(col, docId) {
  const fetchCache = col === 'videoChunks' ? 'force-cache' : 'default';
  const res = await fetch(`${FIRESTORE_REST_BASE}/${col}/${encodeURIComponent(docId)}`, { cache: fetchCache });
  if (!res.ok) return null;
  const json = await res.json();
  const fields = json && json.fields;
  if (!fields || typeof fields !== 'object') return null;
  const out = {};
  for (const [k, val] of Object.entries(fields)) {
    if (val && typeof val === 'object') {
      if ('stringValue' in val) out[k] = val.stringValue;
      else if ('integerValue' in val) out[k] = Number(val.integerValue);
      else if ('doubleValue' in val) out[k] = Number(val.doubleValue);
      else if ('booleanValue' in val) out[k] = Boolean(val.booleanValue);
    }
  }
  return out;
}

async function swGetManifest(videoId) {
  if (swManifestCache.has(videoId)) return swManifestCache.get(videoId);
  const raw = await swReadFirestoreDoc('videoFiles', videoId);
  if (!raw || !Number(raw.totalChunks)) return null;
  const parsed = {
    totalChunks: Number(raw.totalChunks) || 0,
    sizeBytes: Number(raw.sizeBytes) || 0,
    mimeType: String(raw.mimeType || 'video/mp4'),
    ext: String(raw.ext || 'mp4'),
  };
  if (swManifestCache.size >= 200) {
    const oldest = swManifestCache.keys().next().value;
    if (oldest) swManifestCache.delete(oldest);
  }
  swManifestCache.set(videoId, parsed);
  return parsed;
}

function swGetChunk(videoId, idx) {
  const key = `${videoId}_c_${idx}`;
  const cached = swChunkCache.get(key);
  if (cached) {
    swChunkCache.delete(key);
    swChunkCache.set(key, cached);
    return Promise.resolve(cached);
  }
  if (swInFlightChunks.has(key)) return swInFlightChunks.get(key);

  const p = (async () => {
    try {
      const docData = await swReadFirestoreDoc('videoChunks', key);
      const b64 = docData && docData.data;
      if (typeof b64 !== 'string' || !b64) return null;
      const bytes = swDecodeBase64(b64);
      if (bytes.length > 0) {
        if (swChunkCache.size >= MAX_SW_CACHED_CHUNKS) {
          const oldest = swChunkCache.keys().next().value;
          if (oldest) swChunkCache.delete(oldest);
        }
        swChunkCache.set(key, bytes);
      }
      return bytes;
    } catch {
      return null;
    } finally {
      swInFlightChunks.delete(key);
    }
  })();

  swInFlightChunks.set(key, p);
  return p;
}

function parseStreamVideoId(pathname) {
  const rawName = decodeURIComponent(pathname.split('/').pop() || '');
  const dotIdx = rawName.lastIndexOf('.');
  const videoId = dotIdx > 0 ? rawName.slice(0, dotIdx) : rawName;
  return videoId.replace(/[^a-zA-Z0-9._-]/g, '');
}

async function handleSwVideoStream(request, pathname) {
  const videoId = parseStreamVideoId(pathname);
  if (!videoId) return new Response('Not found', { status: 404 });

  const manifest = await swGetManifest(videoId);
  if (!manifest || manifest.totalChunks <= 0 || manifest.sizeBytes <= 0) {
    return new Response('Video stream not found', { status: 404 });
  }

  const fileSize = manifest.sizeBytes;
  const totalChunks = manifest.totalChunks;

  if (request.method === 'HEAD') {
    swGetChunk(videoId, 0).catch(() => {});
    if (totalChunks > 1) swGetChunk(videoId, totalChunks - 1).catch(() => {});
    return new Response(null, {
      status: 200,
      headers: {
        'Content-Type': manifest.mimeType || 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(fileSize),
        'Cache-Control': 'no-store',
      },
    });
  }

  let start = 0;
  let safeEnd = fileSize - 1;
  let isRange = false;
  const rangeHeader = request.headers.get('range');

  if (rangeHeader) {
    const parts = rangeHeader.replace(/bytes=/, '').split('-');
    const parsedStart = parseInt(parts[0], 10);
    if (!Number.isNaN(parsedStart) && parsedStart >= 0 && parsedStart < fileSize) {
      start = parsedStart;
      const parsedEnd = parts[1] ? parseInt(parts[1], 10) : NaN;
      // Cap open-ended Range responses to 2 chunks (~1.36 MB) so Chrome starts playing after 1-2 chunks
      const maxOpenEnd = Math.min(fileSize - 1, start + CHUNK_RAW_BYTES * 2 - 1);
      safeEnd = !Number.isNaN(parsedEnd) ? Math.min(parsedEnd, fileSize - 1) : maxOpenEnd;
      isRange = true;
    } else if (!Number.isNaN(parsedStart) && parsedStart >= fileSize) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${fileSize}` },
      });
    }
  }

  const startChunk = Math.floor(start / CHUNK_RAW_BYTES);
  const endChunk = Math.floor(safeEnd / CHUNK_RAW_BYTES);

  // Start prefetching chunks in this window + 2 chunks ahead + tail MOOV chunk concurrently
  const lookaheadEnd = Math.min(totalChunks - 1, endChunk + 2);
  for (let i = startChunk; i <= lookaheadEnd; i++) {
    swGetChunk(videoId, i).catch(() => {});
  }
  if (start === 0 && totalChunks > 1) {
    swGetChunk(videoId, totalChunks - 1).catch(() => {});
  }

  let currentIdx = startChunk;
  let cancelled = false;

  const stream = new ReadableStream({
    async pull(controller) {
      while (currentIdx <= endChunk) {
        if (cancelled) return;
        const idx = currentIdx++;
        const chunkBytes = await swGetChunk(videoId, idx);
        if (cancelled) return;
        if (!chunkBytes) {
          controller.error(new Error('Missing video chunk'));
          return;
        }
        const chunkStartByte = idx * CHUNK_RAW_BYTES;
        const sliceFrom = Math.max(0, start - chunkStartByte);
        const sliceTo = Math.min(chunkBytes.length, safeEnd - chunkStartByte + 1);
        if (sliceTo > sliceFrom) {
          const piece =
            sliceFrom === 0 && sliceTo === chunkBytes.length
              ? chunkBytes
              : chunkBytes.subarray(sliceFrom, sliceTo);
          controller.enqueue(piece);
          return;
        }
      }
      controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });

  const headers = {
    'Content-Type': manifest.mimeType || 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(safeEnd - start + 1),
    'Cache-Control': 'no-store',
  };
  if (isRange) {
    headers['Content-Range'] = `bytes ${start}-${safeEnd}/${fileSize}`;
  }

  return new Response(stream, {
    status: isRange ? 206 : 200,
    headers,
  });
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        APP_SHELL_URLS.map((url) => cache.add(url).catch(() => null))
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
      .then(async () => {
        try {
          const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          for (const client of allClients) {
            client.postMessage({ type: 'SUZIKA_SW_ACTIVATED', cacheName: CACHE_NAME });
          }
        } catch {}
      })
  );
});

self.addEventListener('message', (event) => {
  const data = event?.data;
  if (!data) return;
  if (data === 'SKIP_WAITING' || data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data === 'CLEAR_ALL_CACHES' || data.type === 'CLEAR_ALL_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;

  const url = new URL(request.url);

  // Only intercept same-origin requests; leave external CDNs and ad networks untouched
  if (url.origin !== self.location.origin) return;

  // Real connectivity probe must always bypass SW caches and hit the live network
  if (url.searchParams.has('netcheck')) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  // Report SW Range-Stream capability immediately to client
  if (url.pathname === '/api/sw-video-ping') {
    event.respondWith(
      new Response(JSON.stringify({ swStream: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    );
    return;
  }

  // On static Firebase Hosting (no Express backend), handle progressive HTTP Range video streaming & prefetch directly in SW
  if (url.pathname.startsWith('/api/video-stream/') || url.pathname.startsWith('/api/video-prefetch/')) {
    event.respondWith(
      (async () => {
        const hasBackend = await hasExpressBackend();
        if (hasBackend) {
          return fetch(request);
        }
        if (url.pathname.startsWith('/api/video-prefetch/')) {
          const videoId = parseStreamVideoId(url.pathname);
          if (videoId) {
            swGetManifest(videoId)
              .then((m) => {
                if (!m) return;
                swGetChunk(videoId, 0).catch(() => {});
                if (m.totalChunks > 1) swGetChunk(videoId, m.totalChunks - 1).catch(() => {});
              })
              .catch(() => {});
          }
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
          });
        }
        return handleSwVideoStream(request, url.pathname);
      })()
    );
    return;
  }

  // Never cache or intercept API calls, SSE streams, uploaded media, APK binaries, or range requests
  if (
    request.headers.has('range') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/apk/') ||
    url.pathname.endsWith('.apk')
  ) {
    return;
  }

  // Network-first (no-store) for document navigation so new deploys always appear immediately;
  // only fall back to cached shell when genuinely offline or after a generous 6s failure timeout.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cachedShell = await cache.match('/');
        const networkPromise = fetch(request, { cache: 'no-store' })
          .then((response) => {
            if (response && response.ok && !response.redirected) {
              cache.put('/', response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => null);

        if (!cachedShell) {
          const netRes = await networkPromise;
          return netRes || Response.error();
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          const quickNet = await Promise.race([
            networkPromise,
            new Promise((resolve) => setTimeout(() => resolve(null), 1200)),
          ]);
          return quickNet || cachedShell;
        }

        const raceWinner = await Promise.race([
          networkPromise,
          new Promise((resolve) => setTimeout(() => resolve(null), 6000)),
        ]);
        return raceWinner || cachedShell;
      })()
    );
    return;
  }

  // Cache-First ONLY for Vite content-hashed production JS/CSS/font bundles (never cache unhashed dev /src/* files)
  const isImmutableAsset = /^\/assets\/(?!aistudio\/).+-[A-Za-z0-9_-]{6,}\.(js|css|woff2)$/.test(url.pathname);

  if (isImmutableAsset) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          const ct = (response.headers.get('content-type') || '').toLowerCase();
          if (response && response.ok && !response.redirected && !ct.includes('text/html')) {
            cache.put(request, response.clone()).catch(() => {});
          }
          return response;
        } catch {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  // Network-first with cache fallback for icons/manifest/other static files
  event.respondWith(
    fetch(request)
      .then((response) => {
        const ct = (response.headers.get('content-type') || '').toLowerCase();
        const isAssetPath =
          url.pathname.startsWith('/assets/') ||
          url.pathname.endsWith('.png') ||
          url.pathname.endsWith('.svg') ||
          url.pathname.endsWith('.ico') ||
          url.pathname.endsWith('.webmanifest');
        if (response && response.ok && !response.redirected && isAssetPath && !ct.includes('text/html')) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || Response.error()))
  );
});
