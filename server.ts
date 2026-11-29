import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, collection, getDocs, getDoc, doc, deleteDoc, setDoc } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyAUpa-fB_19rJikt32YrfLxZD5MUJbEf9o",
  authDomain: "suzika-call-pic.firebaseapp.com",
  projectId: "suzika-call-pic",
  storageBucket: "suzika-call-pic.firebasestorage.app",
  messagingSenderId: "234829978977",
  appId: "1:234829978977:web:e818627a428c5b1b03b920",
  measurementId: "G-PXPLE27797"
};

const fbApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
const fbDb = getFirestore(fbApp);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
app.use(express.json({ limit: '150mb' }));
app.use(express.urlencoded({ limit: '150mb', extended: true }));

const uploadsDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const apkDir = path.join(__dirname, 'public', 'apk');
if (!fs.existsSync(apkDir)) {
  fs.mkdirSync(apkDir, { recursive: true });
}

// Serve uploaded media & APK files publicly over HTTP/HTTPS
const setApkHeaders = (res: express.Response, filePath: string) => {
  if (filePath.toLowerCase().endsWith('.apk')) {
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="SUZIKA-Call-Pic.apk"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-cache');
  }
};

app.use('/uploads', express.static(uploadsDir, { setHeaders: setApkHeaders }));
app.use('/uploads', (_req, res) => {
  res.status(404).send('File not found');
});

app.use('/apk', express.static(apkDir, { setHeaders: setApkHeaders }));
app.use('/apk', (_req, res) => {
  res.status(404).send('APK file not found');
});

// Permanent Cloud Firestore chunked video streaming cache + HTTP Range endpoint
const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;
const CHUNK_RAW_BYTES = 680 * 1024; // 696,320 bytes per Firestore chunk

async function readFirestoreDocFastServer(collectionName: string, docId: string): Promise<Record<string, any> | null> {
  try {
    const res = await fetch(`${FIRESTORE_REST_BASE}/${collectionName}/${encodeURIComponent(docId)}`);
    if (res.ok) {
      const json: any = await res.json();
      const fields = json?.fields;
      if (fields && typeof fields === 'object') {
        const out: Record<string, any> = {};
        for (const [k, val] of Object.entries<any>(fields)) {
          if (val && typeof val === 'object') {
            if ('stringValue' in val) out[k] = val.stringValue;
            else if ('integerValue' in val) out[k] = Number(val.integerValue);
            else if ('doubleValue' in val) out[k] = Number(val.doubleValue);
            else if ('booleanValue' in val) out[k] = Boolean(val.booleanValue);
          }
        }
        return out;
      }
    } else if (res.status === 404) {
      return null;
    }
  } catch {}
  const snap = await getDoc(doc(fbDb, collectionName, docId));
  return snap.exists() ? (snap.data() as Record<string, any>) : null;
}

interface ServerVideoManifest {
  totalChunks: number;
  sizeBytes: number;
  mimeType: string;
  ext: string;
}

const videoManifestCache = new Map<string, ServerVideoManifest>();
const videoChunkCache = new Map<string, Buffer>();
const inFlightVideoChunkReads = new Map<string, Promise<Buffer | null>>();
const MAX_SERVER_CACHED_CHUNKS = 120; // ~80 MB LRU RAM cache

function getCachedChunkBuffer(cacheKey: string): Buffer | null {
  const buf = videoChunkCache.get(cacheKey);
  if (!buf) return null;
  videoChunkCache.delete(cacheKey);
  videoChunkCache.set(cacheKey, buf);
  return buf;
}

function setCachedChunkBuffer(cacheKey: string, buf: Buffer): void {
  if (videoChunkCache.has(cacheKey)) {
    videoChunkCache.delete(cacheKey);
  } else if (videoChunkCache.size >= MAX_SERVER_CACHED_CHUNKS) {
    const oldest = videoChunkCache.keys().next().value;
    if (oldest) videoChunkCache.delete(oldest);
  }
  videoChunkCache.set(cacheKey, buf);
}

async function getVideoManifestCached(safeId: string): Promise<ServerVideoManifest | null> {
  const cached = videoManifestCache.get(safeId);
  if (cached) return cached;

  const manifest = await readFirestoreDocFastServer('videoFiles', safeId);
  if (!manifest) return null;

  const totalChunks = Number(manifest.totalChunks) || 0;
  if (totalChunks <= 0) return null;

  const parsed: ServerVideoManifest = {
    totalChunks,
    sizeBytes: Number(manifest.sizeBytes) || 0,
    mimeType: String(manifest.mimeType || 'video/mp4'),
    ext: String(manifest.ext || 'mp4').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4',
  };
  if (videoManifestCache.size >= 300) {
    const oldest = videoManifestCache.keys().next().value;
    if (oldest) videoManifestCache.delete(oldest);
  }
  videoManifestCache.set(safeId, parsed);
  return parsed;
}

async function getVideoChunkCached(safeId: string, idx: number): Promise<Buffer | null> {
  const cacheKey = `${safeId}_c_${idx}`;
  const cached = getCachedChunkBuffer(cacheKey);
  if (cached) return cached;

  const existing = inFlightVideoChunkReads.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<Buffer | null> => {
    try {
      const chunkDoc = await readFirestoreDocFastServer('videoChunks', cacheKey);
      const b64 = chunkDoc?.data;
      if (typeof b64 !== 'string' || !b64) return null;
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > 0) setCachedChunkBuffer(cacheKey, buf);
      return buf;
    } catch {
      return null;
    } finally {
      inFlightVideoChunkReads.delete(cacheKey);
    }
  })();

  inFlightVideoChunkReads.set(cacheKey, promise);
  return promise;
}

function findDiskCachedVideoPath(safeId: string, requestedExt = 'mp4'): string | null {
  const cleanExt = requestedExt.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4';
  const primary = path.join(uploadsDir, `stream_${safeId}.${cleanExt}`);
  if (fs.existsSync(primary) && fs.statSync(primary).size > 0) return primary;
  for (const ext of ['mp4', 'webm', 'mov', 'm4v', 'ogg']) {
    if (ext === cleanExt) continue;
    const candidate = path.join(uploadsDir, `stream_${safeId}.${ext}`);
    if (fs.existsSync(candidate) && fs.statSync(candidate).size > 0) return candidate;
  }
  return null;
}

const pendingVideoAssemblies = new Map<string, Promise<string | null>>();

async function resolveOrAssembleCloudVideo(videoId: string, requestedExt = 'mp4'): Promise<string | null> {
  const safeId = path.basename(videoId).replace(/[^a-zA-Z0-9._-]/g, '');
  const cleanExt = requestedExt.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4';
  if (!safeId) return null;

  const existingDisk = findDiskCachedVideoPath(safeId, cleanExt);
  if (existingDisk) return existingDisk;

  if (pendingVideoAssemblies.has(safeId)) {
    return pendingVideoAssemblies.get(safeId)!;
  }

  const assemblyPromise = (async () => {
    try {
      const manifest = await getVideoManifestCached(safeId);
      if (!manifest) return null;

      const finalExt = manifest.ext || cleanExt || 'mp4';
      const targetPath = path.join(uploadsDir, `stream_${safeId}.${finalExt}`);
      if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
        return targetPath;
      }

      const totalChunks = manifest.totalChunks;
      const buffers: Buffer[] = new Array(totalChunks);
      let nextIdx = 0;
      let aborted = false;
      const workerCount = Math.min(8, totalChunks);

      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (!aborted) {
            const idx = nextIdx++;
            if (idx >= totalChunks) break;
            const buf = await getVideoChunkCached(safeId, idx);
            if (!buf) {
              aborted = true;
              return;
            }
            buffers[idx] = buf;
          }
        })
      );

      if (aborted || buffers.some((b) => !b)) return null;

      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(targetPath, Buffer.concat(buffers));
      return targetPath;
    } catch (err) {
      console.warn('Cloud video stream assembly notice:', err);
      return null;
    } finally {
      pendingVideoAssemblies.delete(safeId);
    }
  })();

  pendingVideoAssemblies.set(safeId, assemblyPromise);
  return assemblyPromise;
}

app.head('/api/video-stream/:name', async (req, res) => {
  try {
    const safeName = path.basename(req.params.name || '');
    const dotIdx = safeName.lastIndexOf('.');
    const videoId = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
    const ext = dotIdx > 0 ? safeName.slice(dotIdx + 1) : 'mp4';
    const safeId = path.basename(videoId).replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4';

    const cachePath = findDiskCachedVideoPath(safeId, cleanExt);
    if (cachePath) {
      res.setHeader('Content-Type', `video/${cleanExt === 'mov' ? 'quicktime' : cleanExt}`);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', fs.statSync(cachePath).size);
      return res.status(200).end();
    }

    const manifest = await getVideoManifestCached(safeId);
    if (!manifest) {
      return res.status(404).end();
    }

    // Pre-warm ONLY Chunk 0 + Last Chunk (moov atom) first so video starts immediately on tap
    getVideoChunkCached(safeId, 0).catch(() => {});
    if (manifest.totalChunks > 1) {
      getVideoChunkCached(safeId, manifest.totalChunks - 1).catch(() => {});
    }

    res.setHeader('Content-Type', manifest.mimeType || 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    if (manifest.sizeBytes) {
      res.setHeader('Content-Length', manifest.sizeBytes);
    }
    return res.status(200).end();
  } catch {
    return res.status(500).end();
  }
});

app.get('/api/video-stream/:name', async (req, res) => {
  try {
    const safeName = path.basename(req.params.name || '');
    const dotIdx = safeName.lastIndexOf('.');
    const videoId = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
    const ext = dotIdx > 0 ? safeName.slice(dotIdx + 1) : 'mp4';
    const safeId = path.basename(videoId).replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4';

    const mimeMap: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.m4v': 'video/mp4',
      '.ogg': 'video/ogg',
    };

    const diskPath = findDiskCachedVideoPath(safeId, cleanExt);
    if (diskPath) {
      const stat = fs.statSync(diskPath);
      const fileSize = stat.size;
      const fileExt = path.extname(diskPath).toLowerCase();
      res.setHeader('Content-Type', mimeMap[fileExt] || 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=604800');

      const rangeHeader = req.headers?.range;
      if (rangeHeader && typeof rangeHeader === 'string' && fileSize > 0) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        if (!isNaN(start) && start < fileSize) {
          const safeEnd = Math.min(isNaN(end) ? fileSize - 1 : end, fileSize - 1);
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`);
          res.setHeader('Content-Length', safeEnd - start + 1);
          fs.createReadStream(diskPath, { start, end: safeEnd }).pipe(res);
          return;
        }
      }

      res.status(200);
      res.setHeader('Content-Length', fileSize);
      fs.createReadStream(diskPath).pipe(res);
      return;
    }

    // Progressive on-demand chunk-level HTTP Range streaming directly from Firestore chunks
    const manifest = await getVideoManifestCached(safeId);
    if (!manifest) {
      return res.status(404).send('Video stream not found');
    }

    const fileSize = manifest.sizeBytes;
    const totalChunks = manifest.totalChunks;
    const isStandardChunkLayout =
      fileSize > 0 &&
      (totalChunks - 1) * CHUNK_RAW_BYTES < fileSize &&
      fileSize <= totalChunks * CHUNK_RAW_BYTES;

    if (!isStandardChunkLayout) {
      const filePath = await resolveOrAssembleCloudVideo(videoId, ext);
      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).send('Video stream not found');
      }
      const stat = fs.statSync(filePath);
      res.setHeader('Content-Type', manifest.mimeType || 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      res.status(200);
      res.setHeader('Content-Length', stat.size);
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    const contentType = manifest.mimeType || mimeMap[`.${manifest.ext || cleanExt}`] || 'video/mp4';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=604800');

    let start = 0;
    let safeEnd = fileSize - 1;
    let isRange = false;

    const rangeHeader = req.headers?.range;
    if (rangeHeader && typeof rangeHeader === 'string' && fileSize > 0) {
      const parts = rangeHeader.replace(/bytes=/, '').split('-');
      const parsedStart = parseInt(parts[0], 10);
      if (!isNaN(parsedStart) && parsedStart >= 0 && parsedStart < fileSize) {
        start = parsedStart;
        const parsedEnd = parts[1] ? parseInt(parts[1], 10) : NaN;
        // Cap open-ended Range probes to ~2 MB (3 chunks) so playback starts after 1-2 chunks instead of waiting for all 10+ MB
        const maxOpenEnd = Math.min(fileSize - 1, start + 2 * 1024 * 1024 - 1);
        safeEnd = !isNaN(parsedEnd) ? Math.min(parsedEnd, fileSize - 1) : maxOpenEnd;
        isRange = true;
      } else if (!isNaN(parsedStart) && parsedStart >= fileSize) {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.end();
      }
    }

    if (isRange) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`);
      res.setHeader('Content-Length', safeEnd - start + 1);
    } else {
      res.status(200);
      res.setHeader('Content-Length', fileSize);
    }

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });
    res.on('close', () => {
      clientClosed = true;
    });

    const startChunk = Math.floor(start / CHUNK_RAW_BYTES);
    const endChunk = Math.floor(safeEnd / CHUNK_RAW_BYTES);

    // Prefetch chunks inside this range + 2 chunks ahead concurrently
    const lookaheadEnd = Math.min(totalChunks - 1, endChunk + 2);
    for (let i = startChunk; i <= lookaheadEnd; i++) {
      getVideoChunkCached(safeId, i).catch(() => {});
    }

    for (let idx = startChunk; idx <= endChunk; idx++) {
      if (clientClosed) return;
      const chunkBuf = await getVideoChunkCached(safeId, idx);
      if (clientClosed) return;
      if (!chunkBuf) {
        res.end();
        return;
      }

      const chunkStartByte = idx * CHUNK_RAW_BYTES;
      const sliceFrom = Math.max(0, start - chunkStartByte);
      const sliceTo = Math.min(chunkBuf.length, safeEnd - chunkStartByte + 1);
      if (sliceTo > sliceFrom) {
        const piece = sliceFrom === 0 && sliceTo === chunkBuf.length ? chunkBuf : chunkBuf.subarray(sliceFrom, sliceTo);
        const ok = res.write(piece);
        if (!ok && !clientClosed) {
          await new Promise<void>((resolve) => {
            const onDrain = () => {
              res.off('close', onClose);
              resolve();
            };
            const onClose = () => {
              res.off('drain', onDrain);
              resolve();
            };
            res.once('drain', onDrain);
            res.once('close', onClose);
          });
        }
      }
    }

    if (!clientClosed) {
      res.end();
    }

    // Complete background disk assembly once active chunks have been served
    setTimeout(() => {
      resolveOrAssembleCloudVideo(safeId, manifest.ext || cleanExt).catch(() => {});
    }, 100);
  } catch (err: any) {
    if (!res.headersSent) {
      return res.status(500).send(err?.message || 'Video stream failed');
    }
    res.end();
  }
});

// Permanent Cloud Firestore chunked APK download cache + HTTP Range endpoint
const pendingApkAssemblies = new Map<string, Promise<string | null>>();

async function resolveOrAssembleCloudApk(apkId: string): Promise<string | null> {
  const safeId = path.basename(apkId).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeId) return null;

  const cachePath = path.join(uploadsDir, `stream_apk_${safeId}.apk`);
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
    return cachePath;
  }

  if (pendingApkAssemblies.has(safeId)) {
    return pendingApkAssemblies.get(safeId)!;
  }

  const assemblyPromise = (async () => {
    try {
      const manifest = await readFirestoreDocFastServer('apkFiles', safeId);
      if (!manifest) return null;

      const totalChunks = Number(manifest.totalChunks) || 0;
      if (totalChunks <= 0) return null;

      if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
        return cachePath;
      }

      const buffers: Buffer[] = new Array(totalChunks);
      let nextIdx = 0;
      let aborted = false;
      const workerCount = Math.min(12, totalChunks);

      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (!aborted) {
            const idx = nextIdx++;
            if (idx >= totalChunks) break;
            const chunkDoc = await readFirestoreDocFastServer('apkChunks', `${safeId}_c_${idx}`);
            const b64 = chunkDoc?.data;
            if (typeof b64 !== 'string' || !b64) {
              aborted = true;
              return;
            }
            buffers[idx] = Buffer.from(b64, 'base64');
          }
        })
      );

      if (aborted || buffers.some((b) => !b)) return null;

      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(cachePath, Buffer.concat(buffers));
      return cachePath;
    } catch (err) {
      console.warn('Cloud APK stream assembly notice:', err);
      return null;
    } finally {
      pendingApkAssemblies.delete(safeId);
    }
  })();

  pendingApkAssemblies.set(safeId, assemblyPromise);
  return assemblyPromise;
}

app.get('/api/apk-stream/:name', async (req, res) => {
  try {
    const safeName = path.basename(req.params.name || '');
    const apkId = safeName.replace(/\.apk$/i, '');
    const filePath = await resolveOrAssembleCloudApk(apkId);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).send('APK file not found');
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="SUZIKA-Call-Pic.apk"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-cache');

    const rangeHeader = req.headers?.range;
    if (rangeHeader && typeof rangeHeader === 'string' && fileSize > 0) {
      const parts = rangeHeader.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      if (!isNaN(start) && start < fileSize) {
        const safeEnd = Math.min(isNaN(end) ? fileSize - 1 : end, fileSize - 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`);
        res.setHeader('Content-Length', safeEnd - start + 1);
        fs.createReadStream(filePath, { start, end: safeEnd }).pipe(res);
        return;
      }
    }

    res.status(200);
    res.setHeader('Content-Length', fileSize);
    fs.createReadStream(filePath).pipe(res);
  } catch (err: any) {
    return res.status(500).send(err?.message || 'APK download failed');
  }
});

// Verify local or Cloud-stored APK presence and file size before users attempt download
app.get('/api/apk-status', async (req, res) => {
  try {
    const target = String(req.query.url || '').trim();
    const cleanTarget = target.split('?')[0];

    if (cleanTarget.startsWith('/api/apk-stream/')) {
      const safeName = path.basename(cleanTarget);
      const apkId = safeName.replace(/\.apk$/i, '').replace(/[^a-zA-Z0-9._-]/g, '');
      const cachePath = path.join(uploadsDir, `stream_apk_${apkId}.apk`);
      if (fs.existsSync(cachePath) && fs.statSync(cachePath).isFile()) {
        return res.json({ exists: true, sizeBytes: fs.statSync(cachePath).size, url: target });
      }
      const manifestSnap = await getDoc(doc(fbDb, 'apkFiles', apkId));
      if (manifestSnap.exists()) {
        const sizeBytes = Number(manifestSnap.data()?.sizeBytes) || 0;
        return res.json({ exists: true, sizeBytes, url: target });
      }
      return res.json({ exists: false, sizeBytes: 0, url: target });
    }

    let resolvedPath = '';
    if (cleanTarget.startsWith('/uploads/')) {
      resolvedPath = path.resolve(uploadsDir, path.basename(cleanTarget));
    } else if (cleanTarget.startsWith('/apk/')) {
      resolvedPath = path.resolve(apkDir, path.basename(cleanTarget));
    }
    const exists =
      Boolean(resolvedPath) &&
      (resolvedPath.startsWith(uploadsDir) || resolvedPath.startsWith(apkDir)) &&
      fs.existsSync(resolvedPath) &&
      fs.statSync(resolvedPath).isFile();
    const sizeBytes = exists ? fs.statSync(resolvedPath).size : 0;
    res.json({ exists, sizeBytes, url: target });
  } catch {
    res.json({ exists: false, sizeBytes: 0, url: '' });
  }
});

// Cloud Run health check endpoint
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    name: 'SUZIKA Call Pic',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

let cachedBannerForOg: { ts: number; data: Record<string, any> | null } = { ts: 0, data: null };
async function getActiveBannerConfigForOg(): Promise<Record<string, any> | null> {
  const now = Date.now();
  if (cachedBannerForOg.data && now - cachedBannerForOg.ts < 30000) {
    return cachedBannerForOg.data;
  }
  const localBanner = readLocalMediaDb().bannerConfig || null;
  try {
    const cloudBanner = await readFirestoreDocFastServer('settings', 'bannerConfig');
    const merged = localBanner || cloudBanner ? { ...(localBanner || {}), ...(cloudBanner || {}) } : null;
    cachedBannerForOg = { ts: now, data: merged };
    return merged;
  } catch {
    cachedBannerForOg = { ts: now, data: localBanner };
    return localBanner;
  }
}

async function getPreviewLinkById(linkId: string): Promise<Record<string, any> | null> {
  const safeId = String(linkId || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeId) return null;
  const localList = readLocalMediaDb().previewLinks || [];
  const localMatch = localList.find((x: any) => x && x.id === safeId);
  try {
    const cloudDoc = await readFirestoreDocFastServer('linkPreviews', safeId);
    if (cloudDoc) return { ...(localMatch || {}), ...cloudDoc, id: safeId };
  } catch {}
  return localMatch || null;
}

app.get('/api/og-preview/:idWithExt', async (req, res) => {
  try {
    const rawParam = path.basename(req.params.idWithExt || '');
    const linkId = rawParam.replace(/\.(jpg|jpeg|png|webp)$/i, '');
    const variant = await getPreviewLinkById(linkId);
    const rawUrl = String(variant?.imageUrl || '').trim();
    if (rawUrl.startsWith('data:image/')) {
      const m = rawUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        const buf = Buffer.from(m[2], 'base64');
        res.setHeader('Content-Type', m[1]);
        res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
        res.setHeader('Content-Length', buf.length);
        return res.send(buf);
      }
    }
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      return res.redirect(302, rawUrl);
    }
  } catch {}
  const distPreview = path.join(__dirname, 'dist', 'link-preview-v4.jpg');
  const pubPreview = path.join(__dirname, 'public', 'link-preview-v4.jpg');
  const filePath = fs.existsSync(distPreview) ? distPreview : pubPreview;
  if (fs.existsSync(filePath)) {
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
    return res.sendFile(filePath);
  }
  return res.status(404).send('Preview image not found');
});

app.get('/api/og-preview.jpg', async (_req, res) => {
  try {
    const banner = await getActiveBannerConfigForOg();
    const rawUrl = String(banner?.linkPreviewImageUrl || '').trim();
    if (rawUrl.startsWith('data:image/')) {
      const m = rawUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        const buf = Buffer.from(m[2], 'base64');
        res.setHeader('Content-Type', m[1]);
        res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
        res.setHeader('Content-Length', buf.length);
        return res.send(buf);
      }
    }
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      return res.redirect(302, rawUrl);
    }
  } catch {}
  const distPreview = path.join(__dirname, 'dist', 'link-preview-v4.jpg');
  const pubPreview = path.join(__dirname, 'public', 'link-preview-v4.jpg');
  const filePath = fs.existsSync(distPreview) ? distPreview : pubPreview;
  if (fs.existsSync(filePath)) {
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
    return res.sendFile(filePath);
  }
  return res.status(404).send('Preview image not found');
});

app.get('/api/proxy-image', async (req, res) => {
  try {
    const rawUrl = String(req.query?.url || '').trim();
    if (!rawUrl) return res.status(400).send('Missing url');
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).send('Invalid url');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return res.status(400).send('Unsupported protocol');
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return res.status(403).send('Forbidden host');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const upstream = await fetch(parsed.toString(), { signal: controller.signal });
    clearTimeout(timer);
    if (!upstream.ok) {
      return res.status(upstream.status).send('Upstream error');
    }
    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/')) {
      return res.status(415).send('Not an image');
    }
    const ab = await upstream.arrayBuffer();
    if (ab.byteLength > 25 * 1024 * 1024) {
      return res.status(413).send('Image too large');
    }
    res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Content-Length', ab.byteLength);
    return res.send(Buffer.from(ab));
  } catch {
    return res.status(502).send('Image proxy failed');
  }
});

// Persistent server-side JSON storage for uploaded media & live banner/APK settings
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}
const mediaDbPath = path.join(dataDir, 'media_db.json');

interface LocalMediaDb {
  photos: any[];
  videos: any[];
  bannerConfig?: any;
  previewLinks?: any[];
  deletedPhotoIds?: string[];
  deletedVideoIds?: string[];
}

function readLocalMediaDb(): LocalMediaDb {
  try {
    if (fs.existsSync(mediaDbPath)) {
      const parsed = JSON.parse(fs.readFileSync(mediaDbPath, 'utf-8'));
      return {
        photos: Array.isArray(parsed.photos) ? parsed.photos : [],
        videos: Array.isArray(parsed.videos) ? parsed.videos : [],
        bannerConfig: parsed.bannerConfig || null,
        previewLinks: Array.isArray(parsed.previewLinks) ? parsed.previewLinks : [],
        deletedPhotoIds: Array.isArray(parsed.deletedPhotoIds) ? parsed.deletedPhotoIds : [],
        deletedVideoIds: Array.isArray(parsed.deletedVideoIds) ? parsed.deletedVideoIds : [],
      };
    }
  } catch (e) {
    console.warn('Error reading media_db.json:', e);
  }
  return { photos: [], videos: [], bannerConfig: null, previewLinks: [], deletedPhotoIds: [], deletedVideoIds: [] };
}

function writeLocalMediaDb(dbData: LocalMediaDb) {
  try {
    fs.writeFileSync(mediaDbPath, JSON.stringify(dbData, null, 2), 'utf-8');
  } catch (e) {
    console.warn('Error writing media_db.json:', e);
  }
}

// SSE live sync clients for instant Admin-to-Users updates
const sseClients = new Set<express.Response>();
function broadcastSyncEvent(eventType: string, payload: Record<string, any> = {}) {
  const msg = `event: sync\ndata: ${JSON.stringify({ type: eventType, ts: Date.now(), ...payload })}\n\n`;
  sseClients.forEach((clientRes) => {
    try {
      clientRes.write(msg);
    } catch {
      sseClients.delete(clientRes);
    }
  });
}

let firestoreServerWatcherStarted = false;
function ensureServerFirestoreWatcher() {
  if (firestoreServerWatcherStarted) return;
  firestoreServerWatcherStarted = true;
  import('firebase/firestore')
    .then(({ onSnapshot: fsOnSnapshot }) => {
      let photosReady = false;
      let videosReady = false;
      let privateReady = false;
      let bannerReady = false;
      let syncMetaReady = false;

      fsOnSnapshot(collection(fbDb, 'photos'), (snap) => {
        if (!photosReady) {
          photosReady = true;
          return;
        }
        feedCache = null;
        const changes = snap.docChanges();
        if (changes.length === 0) return;
        const removed = changes.filter((c) => c.type === 'removed');
        if (removed.length > 0 && removed.length === changes.length) {
          removed.forEach((c) => broadcastSyncEvent('photo_deleted', { id: c.doc.id, source: 'firestore' }));
        } else {
          broadcastSyncEvent('photo_saved', { source: 'firestore' });
        }
      }, () => {});

      fsOnSnapshot(collection(fbDb, 'videos'), (snap) => {
        if (!videosReady) {
          videosReady = true;
          return;
        }
        feedCache = null;
        const changes = snap.docChanges();
        if (changes.length === 0) return;
        const removed = changes.filter((c) => c.type === 'removed');
        if (removed.length > 0 && removed.length === changes.length) {
          removed.forEach((c) => broadcastSyncEvent('video_deleted', { id: c.doc.id, source: 'firestore' }));
        } else {
          broadcastSyncEvent('video_saved', { source: 'firestore' });
        }
      }, () => {});

      fsOnSnapshot(collection(fbDb, 'privateVideos'), (snap) => {
        if (!privateReady) {
          privateReady = true;
          return;
        }
        feedCache = null;
        const changes = snap.docChanges();
        if (changes.length === 0) return;
        const removed = changes.filter((c) => c.type === 'removed');
        if (removed.length > 0 && removed.length === changes.length) {
          removed.forEach((c) => broadcastSyncEvent('private_video_deleted', { id: c.doc.id, source: 'firestore' }));
        } else {
          broadcastSyncEvent('private_video_saved', { source: 'firestore' });
        }
      }, () => {});

      fsOnSnapshot(doc(fbDb, 'settings', 'bannerConfig'), (docSnap) => {
        if (!bannerReady) {
          bannerReady = true;
          return;
        }
        feedCache = null;
        if (docSnap.exists()) {
          broadcastSyncEvent('banner_updated', { bannerConfig: docSnap.data(), source: 'firestore' });
        }
      }, () => {});

      fsOnSnapshot(doc(fbDb, 'settings', 'syncMeta'), (docSnap) => {
        if (!syncMetaReady) {
          syncMetaReady = true;
          return;
        }
        feedCache = null;
        if (docSnap.exists()) {
          const sData = docSnap.data();
          broadcastSyncEvent('sync_meta_updated', {
            deletedPhotoIds: Array.isArray(sData?.deletedPhotoIds) ? sData.deletedPhotoIds : [],
            deletedVideoIds: Array.isArray(sData?.deletedVideoIds) ? sData.deletedVideoIds : [],
            source: 'firestore',
          });
        }
      }, () => {});
    })
    .catch(() => {
      firestoreServerWatcherStarted = false;
    });
}

app.get('/api/events', (req, res) => {
  ensureServerFirestoreWatcher();
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`: connected\n\n`);
  sseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// Fast in-memory feed cache (invalidated immediately on local or Firestore changes)
let feedCache: { timestamp: number; data: any } | null = null;

// Public feed endpoint returning all synced photos, videos, privateVideos, and banner/APK config
app.get('/api/feed', async (req, res) => {
  ensureServerFirestoreWatcher();
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const limitParam = parseInt(String(req.query?.limit || '0'), 10);
    const slicePayload = (data: any) => {
      if (!Number.isFinite(limitParam) || limitParam <= 0) return data;
      return {
        ...data,
        photos: Array.isArray(data.photos) ? data.photos.slice(0, limitParam) : [],
        videos: Array.isArray(data.videos) ? data.videos.slice(0, limitParam) : [],
        privateVideos: Array.isArray(data.privateVideos) ? data.privateVideos.slice(0, limitParam) : [],
      };
    };

    const now = Date.now();
    if (feedCache && now - feedCache.timestamp < 60000) {
      return res.json(slicePayload(feedCache.data));
    }

    const localDb = readLocalMediaDb();

    let cloudPhotos: any[] = [];
    let cloudVideos: any[] = [];
    let cloudPrivateVideos: any[] = [];
    let cloudBannerConfig: any = null;
    let cloudDeletedPhotos: string[] = [];
    let cloudDeletedVideos: string[] = [];
    try {
      const [pSnap, vSnap, pvSnap, bSnap, syncSnap] = await Promise.all([
        getDocs(collection(fbDb, 'photos')),
        getDocs(collection(fbDb, 'videos')),
        getDocs(collection(fbDb, 'privateVideos')),
        getDoc(doc(fbDb, 'settings', 'bannerConfig')),
        getDoc(doc(fbDb, 'settings', 'syncMeta')),
      ]);
      cloudPhotos = pSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
      cloudVideos = vSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
      cloudPrivateVideos = pvSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
      if (bSnap.exists()) cloudBannerConfig = bSnap.data();
      if (syncSnap.exists()) {
        const sData = syncSnap.data();
        if (Array.isArray(sData.deletedPhotoIds)) cloudDeletedPhotos = sData.deletedPhotoIds;
        if (Array.isArray(sData.deletedVideoIds)) cloudDeletedVideos = sData.deletedVideoIds;
      }
    } catch (fsErr) {
      console.warn('Firestore feed read notice (using local db):', fsErr);
    }

    const deletedPhotoIds = Array.from(new Set([...(localDb.deletedPhotoIds || []), ...cloudDeletedPhotos]));
    const deletedVideoIds = Array.from(new Set([...(localDb.deletedVideoIds || []), ...cloudDeletedVideos]));
    const deletedPhotoSet = new Set(deletedPhotoIds);
    const deletedVideoSet = new Set(deletedVideoIds);

    const photoMap = new Map<string, any>();
    localDb.photos.forEach((p) => {
      if (!deletedPhotoSet.has(p.id)) photoMap.set(p.id, p);
    });
    cloudPhotos.forEach((p) => {
      if (!deletedPhotoSet.has(p.id)) photoMap.set(p.id, p);
    });

    const videoMap = new Map<string, any>();
    localDb.videos.forEach((v) => {
      if (!deletedVideoSet.has(v.id)) videoMap.set(v.id, v);
    });
    cloudVideos.forEach((v) => {
      if (!deletedVideoSet.has(v.id)) videoMap.set(v.id, v);
    });

    const photos = Array.from(photoMap.values()).filter((p: any) => {
      if (!p || !p.id) return false;
      if (p.imageUrl && p.imageUrl.startsWith('/uploads/')) {
        return fs.existsSync(path.join(uploadsDir, path.basename(p.imageUrl.split('?')[0])));
      }
      return Boolean(p.imageUrl && !String(p.imageUrl).startsWith('blob:'));
    });
    photos.sort((a, b) => ((b.slotNumber || 0) - (a.slotNumber || 0)) || ((b.createdAtMs || 0) - (a.createdAtMs || 0)));

    const videos = Array.from(videoMap.values())
      .filter((v: any) => {
        if (!v || !v.id || v.isPrivatePhoneVideo || String(v.id).startsWith('private-local-')) return false;
        const url = String(v.videoUrl || '').trim();
        if (!url || url.startsWith('blob:')) return false;
        if (url.startsWith('/uploads/')) {
          return fs.existsSync(path.join(uploadsDir, path.basename(url.split('?')[0])));
        }
        if (url === 'local-blob' || url === 'local-indexeddb' || url.startsWith('indexeddb:')) {
          return false;
        }
        return true;
      })
      .map((v: any) => {
        const url = String(v.videoUrl || '').trim();
        const hasPublicUrl = Boolean(
          url &&
          (url.startsWith('/') || url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:'))
        );
        return hasPublicUrl ? { ...v, isLocalIndexedDB: false } : v;
      });
    videos.sort((a, b) => ((b.slotNumber || 0) - (a.slotNumber || 0)) || ((b.createdAtMs || 0) - (a.createdAtMs || 0)));

    const privateVideos = cloudPrivateVideos
      .filter((pv: any) => pv && pv.id && !deletedVideoSet.has(pv.id))
      .map((pv: any) => ({
        ...pv,
        gallery: pv.gallery || 'Global Adult',
        galleries: Array.isArray(pv.galleries) ? pv.galleries : undefined,
        coinPrice: typeof pv.coinPrice === 'number' ? pv.coinPrice : 50,
        slotNumber: typeof pv.slotNumber === 'number' ? pv.slotNumber : 1,
      }));
    privateVideos.sort((a, b) => ((b.slotNumber || 0) - (a.slotNumber || 0)) || ((b.createdAtMs || 0) - (a.createdAtMs || 0)));

    const mergedBannerConfig = localDb.bannerConfig || cloudBannerConfig
      ? { ...(localDb.bannerConfig || {}), ...(cloudBannerConfig || {}) }
      : null;

    const payload = {
      photos,
      videos,
      privateVideos,
      bannerConfig: mergedBannerConfig,
      deletedPhotoIds,
      deletedVideoIds,
      ts: now,
    };
    feedCache = { timestamp: now, data: payload };
    return res.json(slicePayload(payload));
  } catch (err: any) {
    console.error('Error in /api/feed:', err);
    const localDb = readLocalMediaDb();
    return res.json({ ...localDb, privateVideos: [] });
  }
});

app.get('/api/preview-links', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const localList = readLocalMediaDb().previewLinks || [];
    let cloudList: any[] = [];
    try {
      const snap = await getDocs(collection(fbDb, 'linkPreviews'));
      cloudList = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    } catch {}
    const map = new Map<string, any>();
    localList.forEach((x: any) => { if (x && x.id) map.set(x.id, x); });
    cloudList.forEach((x: any) => { if (x && x.id) map.set(x.id, x); });
    const merged = Array.from(map.values()).sort((a, b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0));
    return res.json({ previewLinks: merged, links: merged });
  } catch (err: any) {
    const fallback = readLocalMediaDb().previewLinks || [];
    return res.json({ previewLinks: fallback, links: fallback });
  }
});

app.post('/api/save-preview-link', async (req, res) => {
  try {
    const item = req.body?.link || req.body;
    if (!item || !item.id) {
      return res.status(400).json({ error: 'Missing preview link id' });
    }
    const localDb = readLocalMediaDb();
    const list = Array.isArray(localDb.previewLinks) ? localDb.previewLinks : [];
    const idx = list.findIndex((x: any) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.unshift(item);
    localDb.previewLinks = list.slice(0, 100);
    writeLocalMediaDb(localDb);
    try {
      await setDoc(doc(fbDb, 'linkPreviews', item.id), item);
    } catch {}
    return res.json({ success: true, item });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Save preview link failed' });
  }
});

app.delete('/api/preview-link/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const localDb = readLocalMediaDb();
    localDb.previewLinks = (localDb.previewLinks || []).filter((x: any) => x.id !== id);
    writeLocalMediaDb(localDb);
    try {
      await deleteDoc(doc(fbDb, 'linkPreviews', id));
    } catch {}
    return res.json({ success: true, id });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Delete preview link failed' });
  }
});

// Save live Admin banner / ad / APK popup settings & broadcast instantly
app.post('/api/save-banner', async (req, res) => {
  try {
    const bannerConfig = req.body;
    const localDb = readLocalMediaDb();
    localDb.bannerConfig = bannerConfig;
    writeLocalMediaDb(localDb);
    try {
      await setDoc(doc(fbDb, 'settings', 'bannerConfig'), bannerConfig);
    } catch {}
    feedCache = null;
    cachedBannerForOg = { ts: Date.now(), data: bannerConfig };
    broadcastSyncEvent('banner_updated', { bannerConfig });
    return res.json({ success: true, bannerConfig });
  } catch (err: any) {
    console.error('Error saving banner on server:', err);
    return res.status(500).json({ error: err.message || 'Save banner failed' });
  }
});

// Endpoint to permanently save photo metadata on server
app.post('/api/save-photo', async (req, res) => {
  try {
    const photo = req.body;
    if (!photo || !photo.id) {
      return res.status(400).json({ error: 'Missing photo item' });
    }

    const localDb = readLocalMediaDb();
    const existingIndex = localDb.photos.findIndex((p) => p.id === photo.id);
    if (existingIndex >= 0) {
      localDb.photos[existingIndex] = photo;
    } else {
      localDb.photos.unshift(photo);
    }
    localDb.deletedPhotoIds = (localDb.deletedPhotoIds || []).filter((id) => id !== photo.id);
    writeLocalMediaDb(localDb);

    try {
      await setDoc(doc(fbDb, 'photos', photo.id), photo);
    } catch (fsErr) {
      console.warn('Firestore save-photo notice:', fsErr);
    }

    feedCache = null;
    broadcastSyncEvent('photo_saved', { id: photo.id });
    return res.json({ success: true, photo });
  } catch (err: any) {
    console.error('Error saving photo on server:', err);
    return res.status(500).json({ error: err.message || 'Failed to save photo' });
  }
});

// Endpoint to permanently save video metadata on server
app.post('/api/save-video', async (req, res) => {
  try {
    const video = req.body;
    if (!video || !video.id) {
      return res.status(400).json({ error: 'Missing video item' });
    }

    const localDb = readLocalMediaDb();
    const existingIndex = localDb.videos.findIndex((v) => v.id === video.id);
    if (existingIndex >= 0) {
      localDb.videos[existingIndex] = video;
    } else {
      localDb.videos.unshift(video);
    }
    localDb.deletedVideoIds = (localDb.deletedVideoIds || []).filter((id) => id !== video.id);
    writeLocalMediaDb(localDb);

    try {
      await setDoc(doc(fbDb, 'videos', video.id), video);
    } catch (fsErr) {
      console.warn('Firestore save-video notice:', fsErr);
    }

    feedCache = null;
    broadcastSyncEvent('video_saved', { id: video.id });
    return res.json({ success: true, video });
  } catch (err: any) {
    console.error('Error saving video on server:', err);
    return res.status(500).json({ error: err.message || 'Failed to save video' });
  }
});

// Upload media endpoint for persistent public video, photo, and APK hosting
app.post('/api/upload-media', (req, res) => {
  try {
    const { filename, dataUrl } = req.body;
    if (!filename || !dataUrl) {
      return res.status(400).json({ error: 'Missing filename or dataUrl' });
    }
    const safeName = path.basename(filename);
    const matches = dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    const buffer = matches ? Buffer.from(matches[2], 'base64') : Buffer.from(dataUrl, 'base64');

    fs.writeFileSync(path.join(uploadsDir, safeName), buffer);

    const distPath = path.join(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      const distUploads = path.join(distPath, 'uploads');
      if (!fs.existsSync(distUploads)) fs.mkdirSync(distUploads, { recursive: true });
      fs.writeFileSync(path.join(distUploads, safeName), buffer);
    }

    feedCache = null;
    return res.json({ success: true, url: `/uploads/${safeName}` });
  } catch (err: any) {
    console.error('Server upload error:', err);
    return res.status(500).json({ error: err.message || 'Upload failed' });
  }
});

// Fast raw binary streaming upload endpoint (ideal for large MP4/WebM videos and .apk files)
app.post('/api/upload-raw', express.raw({ type: '*/*', limit: '250mb' }), (req, res) => {
  try {
    const rawFilename = (req.headers['x-filename'] as string) || `media_${Date.now()}.mp4`;
    const safeName = path.basename(rawFilename);
    const buffer = req.body;

    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ error: 'Empty file payload' });
    }

    fs.writeFileSync(path.join(uploadsDir, safeName), buffer);

    const distPath = path.join(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      const distUploads = path.join(distPath, 'uploads');
      if (!fs.existsSync(distUploads)) fs.mkdirSync(distUploads, { recursive: true });
      fs.writeFileSync(path.join(distUploads, safeName), buffer);
    }

    feedCache = null;
    return res.json({ success: true, url: `/uploads/${safeName}` });
  } catch (err: any) {
    console.error('Server raw upload error:', err);
    return res.status(500).json({ error: err.message || 'Raw upload failed' });
  }
});

// Delete photo endpoint with local DB and Firestore sync
app.delete('/api/photo/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const localDb = readLocalMediaDb();
    localDb.photos = localDb.photos.filter((p) => p.id !== id);
    localDb.deletedPhotoIds = Array.from(new Set([...(localDb.deletedPhotoIds || []), id])).slice(-500);
    writeLocalMediaDb(localDb);

    try {
      await deleteDoc(doc(fbDb, 'photos', id));
      const mSnap = await getDoc(doc(fbDb, 'photoFiles', id));
      if (mSnap.exists()) {
        const total = Number(mSnap.data()?.totalChunks) || 0;
        for (let idx = 0; idx < total; idx++) {
          await deleteDoc(doc(fbDb, 'photoChunks', `${id}_c_${idx}`)).catch(() => {});
        }
        await deleteDoc(doc(fbDb, 'photoFiles', id)).catch(() => {});
      }
    } catch {}

    feedCache = null;
    broadcastSyncEvent('photo_deleted', { id });
    return res.json({ success: true, id });
  } catch (err: any) {
    console.error('Server photo delete error:', err);
    return res.status(500).json({ error: err.message || 'Delete failed' });
  }
});

// Delete video endpoint with local DB and Firestore sync
app.delete('/api/video/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const localDb = readLocalMediaDb();
    localDb.videos = localDb.videos.filter((v) => v.id !== id);
    localDb.deletedVideoIds = Array.from(new Set([...(localDb.deletedVideoIds || []), id])).slice(-500);
    writeLocalMediaDb(localDb);

    try {
      const safeId = path.basename(id).replace(/[^a-zA-Z0-9._-]/g, '');
      ['mp4', 'webm', 'mov', 'm4v', 'ogg'].forEach((ext) => {
        const cachedFile = path.join(uploadsDir, `stream_${safeId}.${ext}`);
        if (fs.existsSync(cachedFile)) fs.unlinkSync(cachedFile);
      });
    } catch {}

    try {
      await deleteDoc(doc(fbDb, 'videos', id));
      const mSnap = await getDoc(doc(fbDb, 'videoFiles', id));
      if (mSnap.exists()) {
        const total = Number(mSnap.data()?.totalChunks) || 0;
        for (let idx = 0; idx < total; idx++) {
          await deleteDoc(doc(fbDb, 'videoChunks', `${id}_c_${idx}`)).catch(() => {});
        }
        await deleteDoc(doc(fbDb, 'videoFiles', id)).catch(() => {});
      }
    } catch {}

    feedCache = null;
    broadcastSyncEvent('video_deleted', { id });
    return res.json({ success: true, id });
  } catch (err: any) {
    console.error('Server video delete error:', err);
    return res.status(500).json({ error: err.message || 'Delete failed' });
  }
});

// Production static assets serving
const distPath = path.join(__dirname, 'dist');

if (fs.existsSync(distPath)) {
  // Serve static files from dist with proper MIME types for manifest, icons & SW
  app.use(
    express.static(distPath, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('manifest.webmanifest') || filePath.endsWith('manifest.json')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
        } else if (filePath.endsWith('sw.js')) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Service-Worker-Allowed', '/');
          res.setHeader('Cache-Control', 'no-cache');
        } else if (filePath.endsWith('link-preview-v4.jpg') || filePath.endsWith('og-image.png')) {
          res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
        }
      },
    })
  );

  const distIndexPath = path.join(distPath, 'index.html');
  const escapeHtmlAttr = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sendBrandedHtml = async (req: express.Request, res: express.Response) => {
    try {
      let html = fs.readFileSync(distIndexPath, 'utf-8');
      const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
      const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
      const envOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
      const origin = envOrigin || (rawHost ? `${rawProto}://${rawHost}` : '');

      const sMatch = req.path.match(/^\/s\/([a-zA-Z0-9._-]+)/);
      const variantId = (sMatch?.[1] || String(req.query?.p || '')).trim();
      const variant = variantId ? await getPreviewLinkById(variantId).catch(() => null) : null;
      const banner = await getActiveBannerConfigForOg().catch(() => null);

      const customImg = String(variant?.imageUrl || banner?.linkPreviewImageUrl || '').trim();
      const customTitle = String(variant?.title || banner?.linkPreviewTitle || '').trim();
      const customDesc = String(variant?.description || banner?.linkPreviewDescription || '').trim();
      const verNum = variant?.createdAtMs || banner?.linkPreviewUpdatedAt || '';
      const ver = verNum ? `?v=${verNum}` : '';

      if (origin) {
        const ogImageAbs = customImg
          ? customImg.startsWith('data:')
            ? variant && variantId
              ? `${origin}/api/og-preview/${encodeURIComponent(variantId)}.jpg${ver}`
              : `${origin}/api/og-preview.jpg${ver}`
            : customImg
          : `${origin}/link-preview-v4.jpg${ver}`;
        const canonicalHref = variantId ? `${origin}/s/${encodeURIComponent(variantId)}` : `${origin}/`;
        html = html
          .replace('<!-- CANONICAL_TAG -->', `<link rel="canonical" href="${escapeHtmlAttr(canonicalHref)}" />`)
          .replace(/<link rel="image_src" href="[^"]*" \/>/, `<link rel="image_src" href="${escapeHtmlAttr(ogImageAbs)}" />`)
          .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${escapeHtmlAttr(ogImageAbs)}" />`)
          .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${escapeHtmlAttr(ogImageAbs)}" />`)
          .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${escapeHtmlAttr(ogImageAbs)}" />`)
          .replace(/"image":\s*"[^"]*"/, `"image": "${escapeHtmlAttr(ogImageAbs)}"`);
      }
      if (customTitle) {
        const safeT = escapeHtmlAttr(customTitle);
        html = html
          .replace(/<title>[^<]*<\/title>/, `<title>${safeT}</title>`)
          .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${safeT}" />`)
          .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${safeT}" />`);
      }
      if (customDesc) {
        const safeD = escapeHtmlAttr(customDesc);
        html = html
          .replace(/<meta property="og:description"[\s\S]*?content="[^"]*"\s*\/>/, `<meta property="og:description" content="${safeD}" />`)
          .replace(/<meta name="twitter:description"[\s\S]*?content="[^"]*"\s*\/>/, `<meta name="twitter:description" content="${safeD}" />`);
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } catch {
      res.sendFile(distIndexPath);
    }
  };

  // Explicit root route "/" and SPA fallback serve SUZIKA Call Pic with full absolute OG tags
  app.get('/', sendBrandedHtml);
  app.get('*', sendBrandedHtml);
} else {
  // Graceful fallback if dist is building
  app.get('*', (_req, res) => {
    res.status(200).send(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <title>SUZIKA Call Pic</title>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <link rel="icon" href="/favicon.ico?v=4" sizes="any">
        </head>
        <body style="background:#080a12;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
          <div style="text-align:center;">
            <img src="/pwa-192x192.png?v=4" alt="SUZIKA Call Pic" style="width:76px;height:76px;border-radius:18px;margin:0 auto 14px;display:block;" />
            <h1 style="color:#ff35bb;margin:0 0 8px;">SUZIKA Call Pic</h1>
            <p style="color:#9da4b8;font-size:14px;">Ready to deploy. Run <code>npm run build</code> to generate production bundle.</p>
          </div>
        </body>
      </html>
    `);
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`SUZIKA Call Pic server running at http://0.0.0.0:${PORT}`);
});
