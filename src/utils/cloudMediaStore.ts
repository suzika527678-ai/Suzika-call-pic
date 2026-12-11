import { db, auth, doc, getDoc, setDoc, deleteDoc, firebaseConfig } from '../firebase';
import { getLocalVideoBlob, saveLocalVideoBlob } from './videoStorage';

/**
 * Permanent Cloud Firestore Binary Chunk Storage for ZUZika Call Pic.
 * Uses Direct Firestore REST API parallel HTTP/2 streams for both upload & playback
 * plus an in-memory LRU ObjectURL cache + native C++ base64 decoding for instant video start.
 */

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;

export const CHUNK_RAW_BYTES = 680 * 1024; // 680 KB binary -> ~906 KB base64 (safely < 1 MiB Firestore doc limit)
export const MAX_CLOUD_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB max per long/large cloud video

// In-memory LRU video cache so repeated or prefetched video opens are 0ms
const MAX_MEMORY_VIDEOS = 20;
const memoryVideoCache = new Map<string, { blob: Blob; objectUrl: string }>();
const inFlightVideoDownloads = new Map<string, Promise<Blob | null>>();

export function getCachedMemoryVideoUrl(videoId: string): string | null {
  const entry = memoryVideoCache.get(videoId);
  if (!entry) return null;
  memoryVideoCache.delete(videoId);
  memoryVideoCache.set(videoId, entry);
  return entry.objectUrl;
}

export function setCachedMemoryVideoBlob(videoId: string, blob: Blob): string {
  const existing = memoryVideoCache.get(videoId);
  if (existing && existing.blob === blob) {
    memoryVideoCache.delete(videoId);
    memoryVideoCache.set(videoId, existing);
    return existing.objectUrl;
  }
  if (existing) {
    try {
      URL.revokeObjectURL(existing.objectUrl);
    } catch {}
    memoryVideoCache.delete(videoId);
  }
  if (memoryVideoCache.size >= MAX_MEMORY_VIDEOS) {
    const oldestKey = memoryVideoCache.keys().next().value;
    if (oldestKey) {
      const oldest = memoryVideoCache.get(oldestKey);
      if (oldest) {
        try {
          URL.revokeObjectURL(oldest.objectUrl);
        } catch {}
      }
      memoryVideoCache.delete(oldestKey);
    }
  }
  const objectUrl = URL.createObjectURL(blob);
  memoryVideoCache.set(videoId, { blob, objectUrl });
  return objectUrl;
}

// Session-cached check for Express /api/video-stream backend (false on Firebase static hosting)
let backendStreamProbePromise: Promise<boolean> | null = null;
let cachedBackendAvailable: boolean | null = null;

function isStaticFirebaseHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname || '';
  return host.endsWith('.web.app') || host.endsWith('.firebaseapp.com');
}

export function isBackendStreamAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    cachedBackendAvailable = false;
    return Promise.resolve(false);
  }
  if (isStaticFirebaseHost()) {
    cachedBackendAvailable = false;
    backendStreamProbePromise = Promise.resolve(false);
    return backendStreamProbePromise;
  }
  if (cachedBackendAvailable !== null) {
    return Promise.resolve(cachedBackendAvailable);
  }
  if (backendStreamProbePromise) return backendStreamProbePromise;

  backendStreamProbePromise = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 2200) : null;
    try {
      const res = await fetch('/api/health', {
        cache: 'no-store',
        signal: controller?.signal,
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.includes('application/json')) {
        cachedBackendAvailable = true;
        return true;
      }
      if (res.status === 404 || ct.includes('text/html')) {
        cachedBackendAvailable = false;
        return false;
      }
      return false;
    } catch {
      // Never lock cachedBackendAvailable = false on a transient cold-boot timeout
      return false;
    } finally {
      if (timer !== null) window.clearTimeout(timer);
      backendStreamProbePromise = null;
    }
  })();

  return backendStreamProbePromise;
}

// Eagerly resolve backend availability at app boot so the first video tap has 0ms probe delay
if (typeof window !== 'undefined') {
  isBackendStreamAvailable().catch(() => {});
}

function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreRestValue) : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

function notifyNetworkAlive(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('suzika-network-alive'));
  }
}

function encodeFirestoreRestValue(val: any): Record<string, any> | undefined {
  if (val === undefined) return undefined;
  if (val === null) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    const values = val
      .map((item) => encodeFirestoreRestValue(item))
      .filter((item): item is Record<string, any> => item !== undefined);
    return { arrayValue: { values } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      const encoded = encodeFirestoreRestValue(v);
      if (encoded !== undefined) {
        fields[k] = encoded;
      }
    }
    return { mapValue: { fields } };
  }
  return undefined;
}

function encodeFirestoreFields(obj: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    const encoded = encodeFirestoreRestValue(v);
    if (encoded !== undefined) {
      fields[k] = encoded;
    }
  }
  return fields;
}

/**
 * Reliable Cloud Firestore save: attempts Web SDK `setDoc` with a timeout,
 * and falls back to direct HTTP/2 Firestore REST `PATCH` if WebChannel stalls or fails.
 */
export async function saveDocToFirestoreReliable(
  collectionPath: string,
  docId: string,
  data: Record<string, any>
): Promise<{ ok: boolean; quotaExceeded?: boolean; error?: string }> {
  if (!collectionPath || !docId) {
    return { ok: false, error: 'Missing collectionPath or docId' };
  }

  let sdkQuotaExceeded = false;
  let sdkErrorMsg = '';

  try {
    await Promise.race([
      setDoc(doc(db, collectionPath, docId), data),
      new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error('Firestore setDoc timeout')), 5500)
      ),
    ]);
    notifyNetworkAlive();
    return { ok: true };
  } catch (err: any) {
    sdkErrorMsg = String(err?.message || err || '');
    const code = String(err?.code || '').toLowerCase();
    if (code.includes('resource-exhausted') || sdkErrorMsg.toLowerCase().includes('quota')) {
      sdkQuotaExceeded = true;
    }
  }

  if (sdkQuotaExceeded) {
    return { ok: false, quotaExceeded: true, error: sdkErrorMsg || 'Quota exceeded' };
  }

  // Fallback: Direct Firestore REST PATCH (forwards Firebase Auth ID Token when signed in)
  if (typeof fetch !== 'undefined') {
    const url = `${FIRESTORE_REST_BASE}/${collectionPath}/${encodeURIComponent(docId)}`;
    const body = JSON.stringify({ fields: encodeFirestoreFields(data) });
    let idToken = '';
    try {
      if (auth.currentUser) {
        idToken = await auth.currentUser.getIdToken();
      }
    } catch {}
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? window.setTimeout(() => controller.abort(), 7000) : null;
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
        const res = await fetch(url, {
          method: 'PATCH',
          headers,
          cache: 'no-store',
          body,
          signal: controller?.signal,
        });
        if (res.ok) {
          notifyNetworkAlive();
          return { ok: true };
        }
        if (res.status === 429) {
          return { ok: false, quotaExceeded: true, error: 'Firestore quota exceeded (429)' };
        }
        const errText = await res.text().catch(() => '');
        sdkErrorMsg = errText || `HTTP ${res.status}`;
        if (res.status >= 400 && res.status < 500) break;
      } catch (e: any) {
        sdkErrorMsg = String(e?.message || e || sdkErrorMsg);
      } finally {
        if (timer !== null) window.clearTimeout(timer);
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }

  return { ok: false, error: sdkErrorMsg || 'Firestore write failed' };
}

/**
 * Ultra-fast direct HTTP/2 Firestore REST bootstrap for top N newest items.
 * Renders the Home feed in ~150-300ms before the full SDK collection sync runs.
 */
export async function fetchTopMediaFastFromFirestore<T = Record<string, any>>(
  collectionName: 'photos' | 'videos' | 'privateVideos',
  limitCount = 12
): Promise<T[]> {
  if (typeof fetch === 'undefined') return [];
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 4500) : null;
  try {
    const parentUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents:runQuery`;
    const res = await fetch(parentUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: controller?.signal,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          orderBy: [{ field: { fieldPath: 'slotNumber' }, direction: 'DESCENDING' }],
          limit: limitCount,
        },
      }),
    });
    if (!res.ok) return [];
    notifyNetworkAlive();
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    const items: T[] = [];
    for (const row of rows) {
      const docObj = row?.document;
      const fields = docObj?.fields;
      if (!fields || typeof fields !== 'object') continue;
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(fields)) {
        out[k] = decodeFirestoreRestValue(v);
      }
      if (!out.id && typeof docObj.name === 'string') {
        out.id = docObj.name.split('/').pop();
      }
      items.push(out as T);
    }
    return items;
  } catch {
    return [];
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

/**
 * Paginated HTTP/2 Firestore REST loader: streams a collection page-by-page
 * so large photo/privateVideo lists populate progressively without a single multi-megabyte stall.
 */
export async function fetchAllMediaPaginatedFromFirestore<T = Record<string, any>>(
  collectionName: 'photos' | 'videos' | 'privateVideos',
  pageSize = 50,
  onPage: (items: T[], isDone: boolean) => void,
  shouldStop?: () => boolean
): Promise<T[]> {
  if (typeof fetch === 'undefined') return [];
  const allItems: T[] = [];
  let pageToken = '';
  let safetyPages = 0;

  while (safetyPages < 25) {
    if (shouldStop?.()) break;
    safetyPages++;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 12000) : null;
    try {
      const url = `${FIRESTORE_REST_BASE}/${collectionName}?pageSize=${pageSize}${
        pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
      }`;
      const res = await fetch(url, { cache: 'no-store', signal: controller?.signal });
      if (!res.ok) break;
      notifyNetworkAlive();
      const json = await res.json();
      if (shouldStop?.()) break;

      const docs = Array.isArray(json?.documents) ? json.documents : [];
      const pageItems: T[] = [];
      for (const docObj of docs) {
        const fields = docObj?.fields;
        if (!fields || typeof fields !== 'object') continue;
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(fields)) {
          out[k] = decodeFirestoreRestValue(v);
        }
        if (!out.id && typeof docObj.name === 'string') {
          out.id = docObj.name.split('/').pop();
        }
        pageItems.push(out as T);
      }

      allItems.push(...pageItems);
      const nextToken = typeof json?.nextPageToken === 'string' ? json.nextPageToken : '';
      const isDone = !nextToken;
      onPage(pageItems, isDone);

      if (isDone) break;
      pageToken = nextToken;
    } catch {
      break;
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  }

  return allItems;
}

export function isStreamingVideoReadySync(): 'backend' | 'sw' | 'none' {
  if (cachedBackendAvailable === true) return 'backend';
  if (typeof window !== 'undefined' && !isStaticFirebaseHost() && cachedBackendAvailable !== false) {
    return 'backend';
  }
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
    return 'sw';
  }
  return 'none';
}

export async function isStreamingVideoReady(): Promise<'backend' | 'sw' | 'none'> {
  if (await isBackendStreamAvailable()) return 'backend';
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    if (!navigator.serviceWorker.controller) {
      await Promise.race([
        navigator.serviceWorker.ready.catch(() => null),
        new Promise((r) => setTimeout(r, 700)),
      ]);
    }
    if (navigator.serviceWorker.controller) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? window.setTimeout(() => controller.abort(), 400) : null;
        try {
          const res = await fetch('/api/sw-video-ping', { cache: 'no-store', signal: controller?.signal });
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res.ok && ct.includes('application/json')) {
            const data = await res.json();
            if (data?.swStream) return 'sw';
          }
        } finally {
          if (timer !== null) window.clearTimeout(timer);
        }
      } catch {}
    }
  }
  return 'none';
}

async function writeFirestoreDocFast(
  collectionName: string,
  docId: string,
  restFields: Record<string, { stringValue?: string; integerValue?: string }>,
  sdkData: Record<string, any>
): Promise<void> {
  const url = `${FIRESTORE_REST_BASE}/${collectionName}/${encodeURIComponent(docId)}`;
  const body = JSON.stringify({ fields: restFields });
  let lastStatus = 0;

  for (let attempt = 0; attempt < 4; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 14000) : null;
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller?.signal,
      });
      if (res.ok) return;
      lastStatus = res.status;
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        break;
      }
    } catch {
      // Retry with backoff on transient network blips
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
    const backoffMs = 300 * Math.pow(2, attempt);
    await new Promise((r) => setTimeout(r, backoffMs));
  }

  if (lastStatus === 429) {
    throw new Error('Firestore কোটা সাময়িকভাবে পূর্ণ (429)। ডাইরেক্ট ভিডিও লিংক বা একটু পরে চেষ্টা করুন।');
  }

  // Fallback to Firestore Web SDK if REST call failed
  await setDoc(doc(db, collectionName, docId), sdkData);
}

async function readFirestoreDocFast(
  collectionName: string,
  docId: string
): Promise<Record<string, any> | null> {
  const url = `${FIRESTORE_REST_BASE}/${collectionName}/${encodeURIComponent(docId)}`;
  try {
    const fetchCacheMode: RequestCache =
      collectionName === 'videoChunks' || collectionName === 'photoChunks' ? 'force-cache' : 'no-store';
    const res = await fetch(url, { cache: fetchCacheMode });
    if (res.ok) {
      notifyNetworkAlive();
      const json = await res.json();
      const fields = json?.fields;
      if (fields && typeof fields === 'object') {
        const out: Record<string, any> = {};
        for (const [k, val] of Object.entries<any>(fields)) {
          const decoded = decodeFirestoreRestValue(val);
          if (decoded !== undefined) out[k] = decoded;
        }
        return out;
      }
    } else if (res.status === 404) {
      return null;
    }
  } catch {
    // Fall back to SDK below
  }

  try {
    const snap = await getDoc(doc(db, collectionName, docId));
    if (snap.exists()) {
      notifyNetworkAlive();
      return snap.data() as Record<string, any>;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchBannerConfigFromFirestore(): Promise<Record<string, any> | null> {
  return readFirestoreDocFast('settings', 'bannerConfig');
}

export async function fetchFeaturedAppLinkFromFirestore(): Promise<Record<string, any> | null> {
  return readFirestoreDocFast('settings', 'featuredAppLink');
}

export interface CloudVideoUploadResult {
  streamUrl: string;
  totalChunks: number;
  sizeBytes: number;
  mimeType: string;
  ext: string;
}

export function sortMediaNewestFirst<T extends { slotNumber?: number; createdAtMs?: number }>(a: T, b: T): number {
  const slotDiff = (Number(b.slotNumber) || 0) - (Number(a.slotNumber) || 0);
  if (slotDiff !== 0) return slotDiff;
  return (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0);
}

export function extractStreamVideoId(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim().split('?')[0];
  if (!trimmed.startsWith('/api/video-stream/')) return null;
  const filename = trimmed.slice('/api/video-stream/'.length);
  if (!filename) return null;
  return filename.replace(/\.[^.]+$/, '');
}

export function isPermanentVideoSource(video?: { videoUrl?: string; isCloudChunked?: boolean } | null): boolean {
  if (!video) return false;
  const url = (video.videoUrl || '').trim();
  if (!url) return false;
  if (video.isCloudChunked || url.startsWith('/api/video-stream/')) return true;
  if (url.startsWith('data:video/') || url.startsWith('http://') || url.startsWith('https://')) return true;
  return false;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

async function base64ToUint8ArrayAsync(base64: string): Promise<Uint8Array> {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const uint8WithFromBase64 = Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array };
  if (typeof uint8WithFromBase64.fromBase64 === 'function') {
    return uint8WithFromBase64.fromBase64(base64);
  }
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function detectVideoExtension(fileOrBlob: Blob, originalName?: string): { ext: string; mimeType: string } {
  const mimeType = fileOrBlob.type && fileOrBlob.type.startsWith('video/') ? fileOrBlob.type : 'video/mp4';
  const rawName = originalName || (typeof File !== 'undefined' && fileOrBlob instanceof File ? fileOrBlob.name : '');
  const rawExt = rawName.includes('.') ? rawName.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const mimeExt = mimeType.split('/')[1]?.split(';')[0]?.toLowerCase().replace(/[^a-z0-9]/g, '');
  const ext = rawExt && ['mp4', 'webm', 'mov', 'm4v', 'ogg'].includes(rawExt)
    ? rawExt
    : mimeExt && ['mp4', 'webm', 'mov', 'm4v', 'ogg'].includes(mimeExt)
    ? mimeExt
    : 'mp4';
  return { ext, mimeType };
}

/**
 * Upload a video Blob permanently to Cloud Firestore (`videoChunks` + `videoFiles` collections)
 * using 680 KB chunks & parallel HTTP/2 REST PATCH streams for maximum upload speed.
 */
export async function uploadVideoToFirestoreChunks(
  videoId: string,
  fileOrBlob: Blob,
  originalName?: string,
  onProgress?: (percent: number, message: string) => void,
  chunkConcurrency = 6
): Promise<CloudVideoUploadResult> {
  if (!videoId || !fileOrBlob || fileOrBlob.size === 0) {
    throw new Error('ভিডিও ফাইলটি খালি বা অকার্যকর।');
  }

  if (fileOrBlob.size > MAX_CLOUD_VIDEO_BYTES) {
    throw new Error(
      `ভিডিও সাইজ ${(fileOrBlob.size / (1024 * 1024)).toFixed(1)} MB, যা সর্বোচ্চ সীমা (500 MB) ছাড়িয়ে গেছে।`
    );
  }

  const { ext, mimeType } = detectVideoExtension(fileOrBlob, originalName);
  const totalChunks = Math.ceil(fileOrBlob.size / CHUNK_RAW_BYTES);
  const sizeMb = (fileOrBlob.size / (1024 * 1024)).toFixed(1);

  onProgress?.(4, `ক্লাউডে পাঠানো হচ্ছে (${sizeMb} MB · ${totalChunks} খণ্ড)...`);

  // If Express backend is active, stream raw video file onto server disk in background so users stream instantly at full speed
  let rawServerUrl: string | null = null;
  const backendWarmPromise = (async () => {
    try {
      if (await isBackendStreamAvailable()) {
        const res = await fetch('/api/upload-raw', {
          method: 'POST',
          headers: {
            'x-filename': `stream_${videoId}.${ext}`,
            'Content-Type': mimeType,
          },
          body: fileOrBlob,
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.url) rawServerUrl = String(data.url);
        }
      }
    } catch {}
  })();

  let nextChunkIdx = 0;
  let completedChunks = 0;
  // Scale up parallel HTTP/2 upload workers for large/long videos (up to 8 concurrent workers)
  const effectiveConcurrency = totalChunks >= 30 ? Math.max(chunkConcurrency, 8) : chunkConcurrency;
  const workers = Math.min(Math.max(1, effectiveConcurrency), totalChunks);

  const runChunkWorker = async () => {
    while (true) {
      const idx = nextChunkIdx++;
      if (idx >= totalChunks) break;

      const byteStart = idx * CHUNK_RAW_BYTES;
      const byteEnd = Math.min(byteStart + CHUNK_RAW_BYTES, fileOrBlob.size);
      const sliceBuf = await fileOrBlob.slice(byteStart, byteEnd).arrayBuffer();
      const slice = new Uint8Array(sliceBuf);
      const base64Data = uint8ArrayToBase64(slice);
      const chunkDocId = `${videoId}_c_${idx}`;

      await writeFirestoreDocFast(
        'videoChunks',
        chunkDocId,
        {
          videoId: { stringValue: videoId },
          index: { integerValue: String(idx) },
          sizeBytes: { integerValue: String(slice.length) },
          data: { stringValue: base64Data },
        },
        {
          videoId,
          index: idx,
          sizeBytes: slice.length,
          data: base64Data,
        }
      );

      completedChunks++;
      const pct = Math.min(95, Math.round((completedChunks / totalChunks) * 88) + 6);
      onProgress?.(pct, `ক্লাউডে সেভ হচ্ছে (${completedChunks}/${totalChunks} খণ্ড)...`);
    }
  };

  try {
    await Promise.all(Array.from({ length: workers }, () => runChunkWorker()));

    const nowMs = Date.now();
    await writeFirestoreDocFast(
      'videoFiles',
      videoId,
      {
        videoId: { stringValue: videoId },
        totalChunks: { integerValue: String(totalChunks) },
        sizeBytes: { integerValue: String(fileOrBlob.size) },
        mimeType: { stringValue: mimeType },
        ext: { stringValue: ext },
        updatedAt: { integerValue: String(nowMs) },
      },
      {
        videoId,
        totalChunks,
        sizeBytes: fileOrBlob.size,
        mimeType,
        ext,
        updatedAt: nowMs,
      }
    );
  } catch (cloudErr) {
    // Wait for raw backend upload if running; if backend succeeded, use persistent /uploads/ URL without losing the big video!
    await backendWarmPromise;
    if (rawServerUrl) {
      setCachedMemoryVideoBlob(videoId, fileOrBlob);
      onProgress?.(100, `সার্ভারে সরাসরি সংরক্ষিত হয়েছে (${sizeMb} MB)!`);
      return {
        streamUrl: rawServerUrl,
        totalChunks: 0,
        sizeBytes: fileOrBlob.size,
        mimeType,
        ext,
      };
    }
    throw cloudErr;
  }

  // Cache immediately in memory (zero-copy ObjectURL) so uploader gets 0ms playback
  setCachedMemoryVideoBlob(videoId, fileOrBlob);

  onProgress?.(100, `স্থায়ীভাবে ক্লাউডে সংরক্ষিত হয়েছে (${sizeMb} MB)!`);

  return {
    streamUrl: `/api/video-stream/${videoId}.${ext}`,
    totalChunks,
    sizeBytes: fileOrBlob.size,
    mimeType,
    ext,
  };
}

/**
 * Reassemble a chunked video Blob rapidly from Cloud Firestore using
 * 12 parallel HTTP/2 REST streams + native C++ base64 decoding + in-flight deduplication.
 */
export async function fetchVideoBlobFromFirestoreChunks(videoId: string): Promise<Blob | null> {
  if (!videoId) return null;

  const memCached = memoryVideoCache.get(videoId);
  if (memCached?.blob) return memCached.blob;

  const existingPromise = inFlightVideoDownloads.get(videoId);
  if (existingPromise) return existingPromise;

  const downloadPromise = (async (): Promise<Blob | null> => {
    try {
      const manifest = await readFirestoreDocFast('videoFiles', videoId);
      if (!manifest) return null;

      const totalChunks = Number(manifest.totalChunks) || 0;
      if (totalChunks <= 0) return null;

      const parts: Uint8Array[] = new Array(totalChunks);
      let nextIdx = 0;
      let aborted = false;
      const workerCount = Math.min(16, totalChunks);

      const worker = async () => {
        while (!aborted) {
          const idx = nextIdx++;
          if (idx >= totalChunks) break;
          const chunkDoc = await readFirestoreDocFast('videoChunks', `${videoId}_c_${idx}`);
          const data = chunkDoc?.data;
          if (typeof data !== 'string' || !data) {
            aborted = true;
            return;
          }
          parts[idx] = await base64ToUint8ArrayAsync(data);
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      if (aborted || parts.some((p) => !p)) return null;

      const blob = new Blob(parts as BlobPart[], { type: String(manifest.mimeType || 'video/mp4') });
      if (blob.size > 0) {
        setCachedMemoryVideoBlob(videoId, blob);
        saveLocalVideoBlob(videoId, blob).catch(() => {});
      }
      return blob;
    } catch (err) {
      console.warn('Could not reassemble video from Firestore chunks:', err);
      return null;
    } finally {
      inFlightVideoDownloads.delete(videoId);
    }
  })();

  inFlightVideoDownloads.set(videoId, downloadPromise);
  return downloadPromise;
}

const prefetchedVideoIds = new Set<string>();

/**
 * Pre-warm a video source in background when user hovers/presses on a video card
 * so clicking opens an already-cached or already-downloading video!
 */
export function prefetchVideoSource(
  video?: { id?: string; videoUrl?: string; isCloudChunked?: boolean; fileSizeBytes?: number } | null,
  options?: { lightweightOnly?: boolean }
): void {
  if (!video || !video.id) return;
  const videoId = video.id;
  if (memoryVideoCache.has(videoId) || inFlightVideoDownloads.has(videoId)) return;

  const isLightweight = Boolean(options?.lightweightOnly);
  const prefetchKey = `${videoId}:${isLightweight ? 'light' : 'full'}`;
  if (prefetchedVideoIds.has(prefetchKey)) return;
  prefetchedVideoIds.add(prefetchKey);

  const rawUrl = (video.videoUrl || '').trim();
  const streamId = extractStreamVideoId(rawUrl);
  if (!streamId && !video.isCloudChunked) return;

  Promise.all([
    getLocalVideoBlob(videoId).catch(() => null),
    isStreamingVideoReady(),
  ]).then(([localBlob, streamMode]) => {
    if (localBlob && localBlob.size > 0) {
      setCachedMemoryVideoBlob(videoId, localBlob);
      return;
    }
    const resolvedId = streamId || videoId;
    const fullQuery = isLightweight ? '' : '?full=1';
    if (streamMode === 'backend' || streamMode === 'sw') {
      fetch(`/api/video-prefetch/${encodeURIComponent(resolvedId)}.mp4${fullQuery}`).catch(() => {});
      return;
    }
    // Only when neither backend nor Service Worker streaming is available, pre-assemble blob in browser
    if (!isLightweight && (!video.fileSizeBytes || video.fileSizeBytes <= 35 * 1024 * 1024)) {
      fetchVideoBlobFromFirestoreChunks(resolvedId).catch(() => {});
    }
  }).catch(() => {});
}

export async function hasVideoManifestInFirestore(videoId: string): Promise<boolean> {
  try {
    const manifest = await readFirestoreDocFast('videoFiles', videoId);
    return Boolean(manifest && Number(manifest.totalChunks) > 0);
  } catch {
    return false;
  }
}

export async function deleteVideoChunksFromFirestore(videoId: string): Promise<void> {
  try {
    const manifestSnap = await getDoc(doc(db, 'videoFiles', videoId));
    const totalChunks = manifestSnap.exists() ? Number(manifestSnap.data()?.totalChunks) || 0 : 0;

    if (totalChunks > 0) {
      const batchSize = 8;
      for (let start = 0; start < totalChunks; start += batchSize) {
        const promises: Promise<void>[] = [];
        for (let idx = start; idx < Math.min(start + batchSize, totalChunks); idx++) {
          promises.push(deleteDoc(doc(db, 'videoChunks', `${videoId}_c_${idx}`)).catch(() => {}));
        }
        await Promise.all(promises);
      }
    }

    await deleteDoc(doc(db, 'videoFiles', videoId)).catch(() => {});
  } catch (err) {
    console.warn('Error deleting Firestore video chunks:', err);
  }
}

export const MAX_CLOUD_APK_BYTES = 60 * 1024 * 1024; // 60 MB max per cloud-chunked APK

export interface CloudApkUploadResult {
  downloadUrl: string;
  totalChunks: number;
  sizeBytes: number;
}

/**
 * Upload an Android .apk file permanently to Cloud Firestore (`apkChunks` + `apkFiles`)
 * and warm server disk cache so users can always download it permanently via /api/apk-stream/:name.
 */
export async function uploadApkToFirestoreChunks(
  apkId: string,
  fileOrBlob: Blob,
  onProgress?: (percent: number, message: string) => void
): Promise<CloudApkUploadResult> {
  if (!apkId || !fileOrBlob || fileOrBlob.size === 0) {
    throw new Error('APK ফাইলটি খালি বা অকার্যকর।');
  }

  if (fileOrBlob.size > MAX_CLOUD_APK_BYTES) {
    throw new Error(
      `APK সাইজ ${(fileOrBlob.size / (1024 * 1024)).toFixed(1)} MB (সর্বোচ্চ সরাসরি আপলোড সীমা 60 MB)। এর চেয়ে বড় APK হলে Google Drive বা GitHub Direct Link নিচে দিন।`
    );
  }

  const totalChunks = Math.ceil(fileOrBlob.size / CHUNK_RAW_BYTES);

  onProgress?.(5, `ক্লাউড সার্ভারে APK পাঠানো হচ্ছে (${totalChunks} খণ্ড)...`);

  let nextChunkIdx = 0;
  let completedChunks = 0;
  const workers = Math.min(6, totalChunks);

  const runApkWorker = async () => {
    while (true) {
      const idx = nextChunkIdx++;
      if (idx >= totalChunks) break;

      const byteStart = idx * CHUNK_RAW_BYTES;
      const byteEnd = Math.min(byteStart + CHUNK_RAW_BYTES, fileOrBlob.size);
      const sliceBuf = await fileOrBlob.slice(byteStart, byteEnd).arrayBuffer();
      const slice = new Uint8Array(sliceBuf);
      const base64Data = uint8ArrayToBase64(slice);
      const chunkDocId = `${apkId}_c_${idx}`;

      await writeFirestoreDocFast(
        'apkChunks',
        chunkDocId,
        {
          apkId: { stringValue: apkId },
          index: { integerValue: String(idx) },
          sizeBytes: { integerValue: String(slice.length) },
          data: { stringValue: base64Data },
        },
        {
          apkId,
          index: idx,
          sizeBytes: slice.length,
          data: base64Data,
        }
      );

      completedChunks++;
      const pct = Math.min(94, Math.round((completedChunks / totalChunks) * 88) + 5);
      onProgress?.(pct, `APK স্থায়ীভাবে সেভ হচ্ছে (${completedChunks}/${totalChunks})...`);
    }
  };

  await Promise.all(Array.from({ length: workers }, () => runApkWorker()));

  const nowMs = Date.now();
  await writeFirestoreDocFast(
    'apkFiles',
    apkId,
    {
      apkId: { stringValue: apkId },
      totalChunks: { integerValue: String(totalChunks) },
      sizeBytes: { integerValue: String(fileOrBlob.size) },
      updatedAt: { integerValue: String(nowMs) },
    },
    {
      apkId,
      totalChunks,
      sizeBytes: fileOrBlob.size,
      updatedAt: nowMs,
    }
  );

  // Warm the local disk stream cache so first user download starts immediately
  if (typeof fetch !== 'undefined') {
    const cacheName = `stream_apk_${apkId}.apk`;
    fetch('/api/upload-raw', {
      method: 'POST',
      headers: {
        'x-filename': cacheName,
        'Content-Type': 'application/vnd.android.package-archive',
      },
      body: fileOrBlob,
    }).catch(() => {});
  }

  onProgress?.(100, 'APK ফাইল স্থায়ীভাবে সংরক্ষিত হয়েছে!');

  return {
    downloadUrl: `/api/apk-stream/${apkId}.apk`,
    totalChunks,
    sizeBytes: fileOrBlob.size,
  };
}

export const MAX_CLOUD_PHOTO_BYTES = 20 * 1024 * 1024; // 20 MB max per original photo
const MAX_MEMORY_ORIGINAL_PHOTOS = 15;
const memoryOriginalPhotoCache = new Map<string, Blob>();
const inFlightOriginalPhotoDownloads = new Map<string, Promise<Blob | null>>();

function setCachedOriginalPhotoBlob(photoId: string, blob: Blob): void {
  if (memoryOriginalPhotoCache.has(photoId)) {
    memoryOriginalPhotoCache.delete(photoId);
  } else if (memoryOriginalPhotoCache.size >= MAX_MEMORY_ORIGINAL_PHOTOS) {
    const oldestKey = memoryOriginalPhotoCache.keys().next().value;
    if (oldestKey) memoryOriginalPhotoCache.delete(oldestKey);
  }
  memoryOriginalPhotoCache.set(photoId, blob);
}

/**
 * Permanently stores the 100% untouched original photo Blob in Cloud Firestore
 * (`photoFiles` + `photoChunks` collections) so downloads always use original pixel dimensions & quality.
 */
export async function uploadOriginalPhotoToFirestoreChunks(
  photoId: string,
  fileOrBlob: Blob,
  chunkConcurrency = 4
): Promise<{ totalChunks: number; sizeBytes: number; mimeType: string }> {
  if (!photoId || !fileOrBlob || fileOrBlob.size === 0) {
    throw new Error('ছবির অরিজিনাল ফাইলটি খালি বা অকার্যকর।');
  }
  if (fileOrBlob.size > MAX_CLOUD_PHOTO_BYTES) {
    throw new Error('ছবির সাইজ 20 MB এর বেশি হওয়ায় অরিজিনাল সংরক্ষণ করা যায়নি।');
  }

  const mimeType = fileOrBlob.type && fileOrBlob.type.startsWith('image/') ? fileOrBlob.type : 'image/jpeg';
  const totalChunks = Math.ceil(fileOrBlob.size / CHUNK_RAW_BYTES);
  let nextChunkIdx = 0;
  const workers = Math.min(Math.max(1, chunkConcurrency), totalChunks);

  const runWorker = async () => {
    while (true) {
      const idx = nextChunkIdx++;
      if (idx >= totalChunks) break;
      const byteStart = idx * CHUNK_RAW_BYTES;
      const byteEnd = Math.min(byteStart + CHUNK_RAW_BYTES, fileOrBlob.size);
      const sliceBuf = await fileOrBlob.slice(byteStart, byteEnd).arrayBuffer();
      const base64Data = uint8ArrayToBase64(new Uint8Array(sliceBuf));
      const chunkDocId = `${photoId}_c_${idx}`;

      await writeFirestoreDocFast(
        'photoChunks',
        chunkDocId,
        {
          photoId: { stringValue: photoId },
          index: { integerValue: String(idx) },
          sizeBytes: { integerValue: String(byteEnd - byteStart) },
          data: { stringValue: base64Data },
        },
        {
          photoId,
          index: idx,
          sizeBytes: byteEnd - byteStart,
          data: base64Data,
        }
      );
    }
  };

  await Promise.all(Array.from({ length: workers }, () => runWorker()));

  const nowMs = Date.now();
  await writeFirestoreDocFast(
    'photoFiles',
    photoId,
    {
      photoId: { stringValue: photoId },
      totalChunks: { integerValue: String(totalChunks) },
      sizeBytes: { integerValue: String(fileOrBlob.size) },
      mimeType: { stringValue: mimeType },
      updatedAt: { integerValue: String(nowMs) },
    },
    {
      photoId,
      totalChunks,
      sizeBytes: fileOrBlob.size,
      mimeType,
      updatedAt: nowMs,
    }
  );

  setCachedOriginalPhotoBlob(photoId, fileOrBlob);
  return { totalChunks, sizeBytes: fileOrBlob.size, mimeType };
}

/**
 * Fetches and reassembles the untouched original photo Blob from Cloud Firestore.
 */
export async function fetchOriginalPhotoBlobFromFirestoreChunks(photoId: string): Promise<Blob | null> {
  if (!photoId) return null;

  const cached = memoryOriginalPhotoCache.get(photoId);
  if (cached && cached.size > 0) return cached;

  const existing = inFlightOriginalPhotoDownloads.get(photoId);
  if (existing) return existing;

  const downloadPromise = (async (): Promise<Blob | null> => {
    try {
      const manifest = await readFirestoreDocFast('photoFiles', photoId);
      if (!manifest) return null;
      const totalChunks = Number(manifest.totalChunks) || 0;
      if (totalChunks <= 0) return null;

      const parts: Uint8Array[] = new Array(totalChunks);
      let nextIdx = 0;
      let aborted = false;
      const workerCount = Math.min(8, totalChunks);

      const worker = async () => {
        while (!aborted) {
          const idx = nextIdx++;
          if (idx >= totalChunks) break;
          const chunkDoc = await readFirestoreDocFast('photoChunks', `${photoId}_c_${idx}`);
          const data = chunkDoc?.data;
          if (typeof data !== 'string' || !data) {
            aborted = true;
            return;
          }
          parts[idx] = await base64ToUint8ArrayAsync(data);
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      if (aborted || parts.some((p) => !p)) return null;

      const blob = new Blob(parts as BlobPart[], { type: String(manifest.mimeType || 'image/jpeg') });
      if (blob.size > 0) {
        setCachedOriginalPhotoBlob(photoId, blob);
      }
      return blob;
    } catch {
      return null;
    } finally {
      inFlightOriginalPhotoDownloads.delete(photoId);
    }
  })();

  inFlightOriginalPhotoDownloads.set(photoId, downloadPromise);
  return downloadPromise;
}

export async function deleteOriginalPhotoChunksFromFirestore(photoId: string): Promise<void> {
  if (!photoId) return;
  memoryOriginalPhotoCache.delete(photoId);
  try {
    const manifestSnap = await getDoc(doc(db, 'photoFiles', photoId));
    const totalChunks = manifestSnap.exists() ? Number(manifestSnap.data()?.totalChunks) || 0 : 0;
    if (totalChunks > 0) {
      for (let start = 0; start < totalChunks; start += 8) {
        const batch: Promise<void>[] = [];
        for (let idx = start; idx < Math.min(start + 8, totalChunks); idx++) {
          batch.push(deleteDoc(doc(db, 'photoChunks', `${photoId}_c_${idx}`)).catch(() => {}));
        }
        await Promise.all(batch);
      }
    }
    await deleteDoc(doc(db, 'photoFiles', photoId)).catch(() => {});
  } catch {}
}

