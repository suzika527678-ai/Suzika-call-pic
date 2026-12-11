import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import dns from 'dns';
import net from 'net';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, collection, getDocs, getDoc, doc, deleteDoc, setDoc, query, orderBy, limit } from 'firebase/firestore';
import { generateSuzikaAiReply, SuzikaAiError } from './src/server/suzikaAiReply.ts';
import { computeHumanReplyDelayMs } from './src/utils/chatTiming.ts';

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

const ALLOWED_CORS_ORIGINS = new Set([
  'https://suzikacallpic-live.web.app',
  'https://suzikacallpic-live.firebaseapp.com',
  'https://suzika-call-pic.web.app',
  'https://suzika-call-pic.firebaseapp.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

function isAllowedCorsOrigin(origin?: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (ALLOWED_CORS_ORIGINS.has(parsed.origin)) return true;
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.run.app')) return true;
    if (parsed.protocol === 'https:' && (parsed.hostname.endsWith('.web.app') || parsed.hostname.endsWith('.firebaseapp.com'))) {
      return parsed.hostname.includes('suzika');
    }
    if ((parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
      return true;
    }
  } catch {}
  return false;
}

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isAllowedCorsOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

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
const MAX_SERVER_CACHED_CHUNKS = 240; // ~163 MB LRU RAM cache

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
      const workerCount = Math.min(2, totalChunks);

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

function hasEarlyMoovAtom(buf: Buffer | null | undefined): boolean {
  if (!buf || buf.length < 16) return false;
  let off = 0;
  let boxes = 0;
  while (off + 8 <= buf.length && boxes < 6) {
    const size = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    if (type === 'moov') return true;
    if (type === 'mdat' || size < 8) return false;
    off += size;
    boxes++;
  }
  return false;
}

function warmVideoInitialChunks(safeId: string, totalChunks: number): void {
  if (totalChunks <= 0) return;
  getVideoChunkCached(safeId, 0)
    .then((chunk0) => {
      // Only warm tail chunks if MOOV atom is NOT already at the start of chunk 0
      if (totalChunks > 1 && !hasEarlyMoovAtom(chunk0)) {
        getVideoChunkCached(safeId, totalChunks - 1).catch(() => {});
        if (totalChunks > 2) {
          getVideoChunkCached(safeId, totalChunks - 2).catch(() => {});
        }
      }
    })
    .catch(() => {});
}

app.get('/api/video-prefetch/:name', async (req, res) => {
  try {
    const safeName = path.basename(req.params.name || '');
    const dotIdx = safeName.lastIndexOf('.');
    const videoId = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
    const ext = dotIdx > 0 ? safeName.slice(dotIdx + 1) : 'mp4';
    const safeId = path.basename(videoId).replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4';
    if (!safeId) return res.status(400).json({ ok: false });

    const manifest = await getVideoManifestCached(safeId);
    if (manifest) {
      warmVideoInitialChunks(safeId, manifest.totalChunks);
      if (req.query?.full === '1') {
        resolveOrAssembleCloudVideo(safeId, manifest.ext || cleanExt).catch(() => {});
      }
    }
    return res.json({ ok: true });
  } catch {
    return res.json({ ok: false });
  }
});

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

    // Pre-warm initial chunks + tail MOOV chunks so first frame + seek start instantly
    warmVideoInitialChunks(safeId, manifest.totalChunks);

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

    // Peek Range header early so start === 0 fetches manifest + chunk 0 in parallel
    const rangeHeader = req.headers?.range;
    let peekStart = 0;
    if (rangeHeader && typeof rangeHeader === 'string') {
      const parsedPeek = parseInt(rangeHeader.replace(/bytes=/, '').split('-')[0], 10);
      if (!isNaN(parsedPeek) && parsedPeek >= 0) {
        peekStart = parsedPeek;
      }
    }

    const [manifest, preloadedChunk0] = await Promise.all([
      getVideoManifestCached(safeId),
      peekStart === 0 ? getVideoChunkCached(safeId, 0).catch(() => null) : Promise.resolve(null),
    ]);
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

    if (rangeHeader && typeof rangeHeader === 'string' && fileSize > 0) {
      const parts = rangeHeader.replace(/bytes=/, '').split('-');
      const parsedStart = parseInt(parts[0], 10);
      if (!isNaN(parsedStart) && parsedStart >= 0 && parsedStart < fileSize) {
        start = parsedStart;
        const parsedEnd = parts[1] ? parseInt(parts[1], 10) : NaN;
        // Stream a smooth 6-chunk (~4.1 MB) progressive window so Chrome plays continuously without re-opening TCP/HTTP ranges mid-preview
        const openWindowBytes = CHUNK_RAW_BYTES * 6;
        const maxOpenEnd = Math.min(fileSize - 1, start + openWindowBytes - 1);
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
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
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

    // Only warm tail MOOV chunks if chunk 0 doesn't already start with ftyp+moov
    if (start === 0 && totalChunks > 1 && !hasEarlyMoovAtom(preloadedChunk0)) {
      getVideoChunkCached(safeId, totalChunks - 1).catch(() => {});
      if (totalChunks > 2) {
        getVideoChunkCached(safeId, totalChunks - 2).catch(() => {});
      }
    }

    // Keep tight +2 sliding lookahead ahead of the currently written chunk so byte 0 flushes immediately
    const aheadDelta = 2;
    for (let i = startChunk + 1; i <= Math.min(totalChunks - 1, startChunk + aheadDelta); i++) {
      getVideoChunkCached(safeId, i).catch(() => {});
    }

    for (let idx = startChunk; idx <= endChunk; idx++) {
      if (clientClosed) return;
      const slidingAhead = idx + aheadDelta;
      if (slidingAhead < totalChunks) {
        getVideoChunkCached(safeId, slidingAhead).catch(() => {});
      }
      const chunkBuf = idx === 0 && preloadedChunk0 ? preloadedChunk0 : await getVideoChunkCached(safeId, idx);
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

    // Defer gentle background full disk assembly only after startup playback has settled
    setTimeout(() => {
      if (!clientClosed || start > 0) {
        resolveOrAssembleCloudVideo(safeId, manifest.ext || cleanExt).catch(() => {});
      }
    }, start === 0 ? 4500 : 1200);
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
    aiRelayActive: smartChatRelayStarted,
    timestamp: new Date().toISOString(),
  });
});

const directAiInFlightPromises = new Map<string, Promise<{ reply: string; model: string }>>();
const directAiResultCache = new Map<string, { reply: string; model: string; ts: number }>();

// Server-side Gemini AI Auto-Reply for SUZIKA Official Smart Chat (deduplicated per msgId)
app.post('/api/smart-chat/ai-reply', async (req, res) => {
  const { msgId, message, userName, imageDataUrl, officialName, personaPrompt, history, appContext } = req.body || {};
  const cleanMsgId = typeof msgId === 'string' ? msgId.trim() : '';

  try {
    if (cleanMsgId) {
      const cached = directAiResultCache.get(cleanMsgId);
      if (cached && Date.now() - cached.ts < 120000) {
        return res.json({ reply: cached.reply, model: cached.model });
      }
      const existingPromise = directAiInFlightPromises.get(cleanMsgId);
      if (existingPromise) {
        const result = await existingPromise;
        return res.json(result);
      }
      relayInFlightMsgIds.add(cleanMsgId);
    }

    const workPromise = generateSuzikaAiReply({
      message: String(message || ''),
      userName: String(userName || ''),
      imageDataUrl: typeof imageDataUrl === 'string' ? imageDataUrl : undefined,
      officialName: typeof officialName === 'string' ? officialName : undefined,
      personaPrompt: typeof personaPrompt === 'string' ? personaPrompt : undefined,
      history: Array.isArray(history) ? history : [],
      appContext: appContext && typeof appContext === 'object' ? appContext : undefined,
    });

    if (cleanMsgId) {
      directAiInFlightPromises.set(cleanMsgId, workPromise);
    }

    const result = await workPromise;
    if (cleanMsgId) {
      relayHandledMsgIds.add(cleanMsgId);
      directAiResultCache.set(cleanMsgId, { ...result, ts: Date.now() });
      if (directAiResultCache.size > 300) {
        const oldestKey = directAiResultCache.keys().next().value;
        if (oldestKey) directAiResultCache.delete(oldestKey);
      }
    }
    return res.json(result);
  } catch (err: any) {
    const status = err instanceof SuzikaAiError ? err.statusCode : 500;
    if (cleanMsgId && (status === 429 || status === 503 || status === 400 || status === 403)) {
      relayHandledMsgIds.add(cleanMsgId);
    }
    return res.status(status).json({
      error: err?.message || 'AI reply failed',
      ...(err instanceof SuzikaAiError && err.detail ? { detail: err.detail } : {}),
    });
  } finally {
    if (cleanMsgId) {
      directAiInFlightPromises.delete(cleanMsgId);
      relayInFlightMsgIds.delete(cleanMsgId);
    }
  }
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
  const distPreview = path.join(__dirname, 'dist', 'link-preview-v5.jpg');
  const pubPreview = path.join(__dirname, 'public', 'link-preview-v5.jpg');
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
  const distPreview = path.join(__dirname, 'dist', 'link-preview-v5.jpg');
  const pubPreview = path.join(__dirname, 'public', 'link-preview-v5.jpg');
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

      fsOnSnapshot(query(collection(fbDb, 'photos'), orderBy('slotNumber', 'desc'), limit(25)), (snap) => {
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

      fsOnSnapshot(query(collection(fbDb, 'videos'), limit(30)), (snap) => {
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

      fsOnSnapshot(query(collection(fbDb, 'privateVideos'), orderBy('slotNumber', 'desc'), limit(25)), (snap) => {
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

// Server-Side Firestore AI Auto-Reply Relay Worker:
// Automatically answers user DMs sent from Firebase Hosting (*.web.app) or other origins when client cannot hit Express directly.
let smartChatRelayStarted = false;
const relayHandledMsgIds = new Set<string>();
const relayInFlightMsgIds = new Set<string>();
const relayBootAtMs = Date.now();

function encodeFirestoreRestValueServer(val: any): any {
  if (val === undefined) return undefined;
  if (val === null) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map(encodeFirestoreRestValueServer).filter(Boolean),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      const enc = encodeFirestoreRestValueServer(v);
      if (enc !== undefined) fields[k] = enc;
    }
    return { mapValue: { fields } };
  }
  return undefined;
}

async function saveFirestoreDocReliableServer(collectionName: string, docId: string, payload: Record<string, any>): Promise<boolean> {
  try {
    await setDoc(doc(fbDb, collectionName, docId), payload);
    return true;
  } catch {}
  try {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(payload)) {
      const enc = encodeFirestoreRestValueServer(v);
      if (enc !== undefined) fields[k] = enc;
    }
    const res = await fetch(`${FIRESTORE_REST_BASE}/${collectionName}/${encodeURIComponent(docId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function readRoomSmartChatMsgsRestServer(roomId: string, limitCount = 24): Promise<any[]> {
  if (!roomId) return [];
  try {
    const res = await fetch(`${FIRESTORE_REST_BASE}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'smartChatMessages' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'roomId' },
              op: 'EQUAL',
              value: { stringValue: roomId },
            },
          },
          limit: limitCount,
        },
      }),
    });
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    const out: any[] = [];
    for (const row of rows) {
      const fields = row?.document?.fields;
      if (!fields || typeof fields !== 'object') continue;
      const obj: Record<string, any> = {};
      for (const [k, v] of Object.entries<any>(fields)) {
        if (v && typeof v === 'object') {
          if ('stringValue' in v) obj[k] = v.stringValue;
          else if ('integerValue' in v) obj[k] = Number(v.integerValue);
          else if ('doubleValue' in v) obj[k] = Number(v.doubleValue);
          else if ('booleanValue' in v) obj[k] = Boolean(v.booleanValue);
        }
      }
      if (!obj.id && typeof row.document?.name === 'string') {
        obj.id = row.document.name.split('/').pop();
      }
      if (obj.id) out.push(obj);
    }
    return out;
  } catch {
    return [];
  }
}

async function readRecentSmartChatMsgsRestServer(limitCount = 30): Promise<any[]> {
  try {
    const res = await fetch(`${FIRESTORE_REST_BASE}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'smartChatMessages' }],
          orderBy: [{ field: { fieldPath: 'createdAtMs' }, direction: 'DESCENDING' }],
          limit: limitCount,
        },
      }),
    });
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    const out: any[] = [];
    for (const row of rows) {
      const fields = row?.document?.fields;
      if (!fields || typeof fields !== 'object') continue;
      const obj: Record<string, any> = {};
      for (const [k, v] of Object.entries<any>(fields)) {
        if (v && typeof v === 'object') {
          if ('stringValue' in v) obj[k] = v.stringValue;
          else if ('integerValue' in v) obj[k] = Number(v.integerValue);
          else if ('doubleValue' in v) obj[k] = Number(v.doubleValue);
          else if ('booleanValue' in v) obj[k] = Boolean(v.booleanValue);
        }
      }
      if (!obj.id && typeof row.document?.name === 'string') {
        obj.id = row.document.name.split('/').pop();
      }
      if (obj.id) out.push(obj);
    }
    return out;
  } catch {
    return [];
  }
}

async function processRelayAiCandidate(msg: any, recentMsgs: any[]): Promise<void> {
  const msgId = String(msg?.id || '').trim();
  const roomId = String(msg?.roomId || '').trim();
  if (!msgId || !roomId.startsWith('dm-')) return;
  if (msg.senderRole !== 'user') return;
  if (relayHandledMsgIds.has(msgId) || relayInFlightMsgIds.has(msgId)) return;

  const msgTs = Number(msg.createdAtMs) || 0;
  // Ignore ancient history prior to server boot unless flagged explicitly within 3 minutes
  const maxAgeMs = msg.needsServerAiReply ? 180000 : 75000;
  const lookbackMs = msg.needsServerAiReply ? 180000 : 90000;
  if (msgTs < relayBootAtMs - lookbackMs || Date.now() - msgTs > maxAgeMs) {
    relayHandledMsgIds.add(msgId);
    return;
  }

  const aiReplyDocId = `schat-ai-for-${msgId}`;
  const hasAdminReplyAlready = (msgs: any[]) =>
    msgs.some(
      (m) =>
        m &&
        m.roomId === roomId &&
        m.senderRole === 'admin' &&
        (m.id === aiReplyDocId ||
          m.replyToMsgId === msgId ||
          (!String(m.id || '').startsWith('schat-ai-for-') && (Number(m.createdAtMs) || 0) >= msgTs))
    );

  if (hasAdminReplyAlready(recentMsgs)) {
    relayHandledMsgIds.add(msgId);
    return;
  }

  const updateAdminRelayTypingStatus = async (
    typingRoomId: string | null,
    officialName = 'SUZIKA Official',
    officialAvatarUrl = ''
  ) => {
    try {
      await saveFirestoreDocReliableServer('smartChatStatus', 'admin-suzika', {
        id: 'admin-suzika',
        name: officialName,
        avatarUrl: officialAvatarUrl,
        avatarText: officialName.charAt(0).toUpperCase() || 'S',
        role: 'admin',
        isOnline: true,
        lastSeenAtMs: Date.now(),
        typingInRoom: typingRoomId || '',
        typingUpdatedAtMs: typingRoomId ? Date.now() : 0,
      });
    } catch {}
  };

  relayInFlightMsgIds.add(msgId);
  let activeOfficialName = 'SUZIKA Official';
  let activeOfficialAvatarUrl = '';
  let markedTyping = false;

  try {
    // Allow direct same-origin /api/smart-chat/ai-reply clients up to 4.5s to claim/reply first (skip delay if client flagged needsServerAiReply)
    const waitMs = msg.needsServerAiReply ? 200 : 4500;
    await new Promise((r) => setTimeout(r, waitMs));

    const roomMsgs = await readRoomSmartChatMsgsRestServer(roomId, 30);
    if (hasAdminReplyAlready(roomMsgs)) {
      relayHandledMsgIds.add(msgId);
      return;
    }

    const existingReplyDoc = await readFirestoreDocFastServer('smartChatMessages', aiReplyDocId);
    if (existingReplyDoc) {
      relayHandledMsgIds.add(msgId);
      return;
    }

    const freshBanner =
      (await readFirestoreDocFastServer('settings', 'bannerConfig')) ||
      (await getActiveBannerConfigForOg().catch(() => null)) ||
      {};

    if (freshBanner?.suzikaAiAutoReplyEnabled === false) {
      relayHandledMsgIds.add(msgId);
      return;
    }

    activeOfficialName = String(freshBanner?.suzikaOfficialName || '').trim() || 'SUZIKA Official';
    activeOfficialAvatarUrl =
      String(freshBanner?.suzikaOfficialAvatarUrl || '').trim() ||
      String(freshBanner?.linkPreviewImageUrl || '').trim() ||
      '';

    markedTyping = true;
    void updateAdminRelayTypingStatus(roomId, activeOfficialName, activeOfficialAvatarUrl);

    const priorHistory = roomMsgs
      .filter((m) => m && m.roomId === roomId && m.id !== msgId && (Number(m.createdAtMs) || 0) <= msgTs)
      .sort((a, b) => (Number(a.createdAtMs) || 0) - (Number(b.createdAtMs) || 0))
      .slice(-14)
      .filter((m) => typeof m.text === 'string' && m.text.trim())
      .map((m) => ({
        role: (m.senderRole === 'admin' ? 'model' : 'user') as 'model' | 'user',
        text: String(m.text).trim(),
      }));

    const result = await generateSuzikaAiReply({
      message: String(msg.text || ''),
      userName: String(msg.senderName || 'Friend'),
      imageDataUrl: typeof msg.imageUrl === 'string' ? msg.imageUrl : undefined,
      officialName: activeOfficialName,
      personaPrompt: String(freshBanner?.suzikaAiPersonaPrompt || ''),
      history: priorHistory,
      appContext: {
        defaultPrivateVideoCoins: Number(freshBanner?.defaultPrivateVideoCoins) || 50,
        coinPackagesText: '100 কয়েন = ৫০ টাকা, 250 কয়েন = ১০০ টাকা, 600 কয়েন = ২০০ টাকা, 1500 কয়েন = ৫০০ টাকা',
      },
    });

    const replyText = String(result?.reply || '').trim();
    if (!replyText) return;

    const targetDelayMs = computeHumanReplyDelayMs(String(msg.text || ''), replyText);
    const elapsedMs = Date.now() - msgTs;
    const remainingWaitMs = Math.min(8500, Math.max(900, targetDelayMs - elapsedMs));
    if (remainingWaitMs > 0) {
      await new Promise((r) => setTimeout(r, remainingWaitMs));
      const latestCheckMsgs = await readRecentSmartChatMsgsRestServer(25);
      if (hasAdminReplyAlready(latestCheckMsgs)) {
        relayHandledMsgIds.add(msgId);
        return;
      }
    }

    const aiReplyDoc = {
      id: aiReplyDocId,
      roomId,
      senderId: 'admin-suzika',
      senderName: activeOfficialName,
      senderAvatarUrl: activeOfficialAvatarUrl,
      senderAvatarText: activeOfficialName.charAt(0).toUpperCase() || 'S',
      senderRole: 'admin',
      text: replyText,
      replyToMsgId: msgId,
      createdAtMs: Math.max(Date.now(), msgTs + 1),
      readByAdmin: true,
      readByUser: false,
    };

    const saved = await saveFirestoreDocReliableServer('smartChatMessages', aiReplyDocId, aiReplyDoc);
    if (saved) {
      relayHandledMsgIds.add(msgId);
      if (relayHandledMsgIds.size > 500) {
        const first = relayHandledMsgIds.values().next().value;
        if (first) relayHandledMsgIds.delete(first);
      }
    }
  } catch (err) {
    console.warn('Firestore SmartChat AI relay skipped:', (err as any)?.message || err);
  } finally {
    relayInFlightMsgIds.delete(msgId);
    if (markedTyping) {
      void updateAdminRelayTypingStatus(null, activeOfficialName, activeOfficialAvatarUrl);
    }
  }
}

const relayRoomQueues = new Map<string, Promise<void>>();

function startSmartChatAiRelayWatcher() {
  if (smartChatRelayStarted) return;
  smartChatRelayStarted = true;

  const dispatchRelayOrdered = (list: any[]) => {
    const ordered = [...list].sort((a, b) => (Number(a?.createdAtMs) || 0) - (Number(b?.createdAtMs) || 0));
    for (const msg of ordered) {
      const roomId = String(msg?.roomId || '').trim();
      const msgId = String(msg?.id || '').trim();
      if (
        msg?.senderRole === 'user' &&
        roomId.startsWith('dm-') &&
        msgId &&
        !relayHandledMsgIds.has(msgId) &&
        !relayInFlightMsgIds.has(msgId)
      ) {
        const prevQueue = relayRoomQueues.get(roomId) || Promise.resolve();
        const nextQueue = prevQueue
          .catch(() => {})
          .then(() => processRelayAiCandidate(msg, ordered))
          .finally(() => {
            if (relayRoomQueues.get(roomId) === nextQueue) {
              relayRoomQueues.delete(roomId);
            }
          });
        relayRoomQueues.set(roomId, nextQueue);
      }
    }
  };

  let lastRelaySnapshotAt = 0;

  import('firebase/firestore')
    .then(({ onSnapshot: fsOnSnapshot }) => {
      const q = query(collection(fbDb, 'smartChatMessages'), orderBy('createdAtMs', 'desc'), limit(15));
      fsOnSnapshot(
        q,
        (snap) => {
          lastRelaySnapshotAt = Date.now();
          const list = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
          dispatchRelayOrdered(list);
        },
        () => {}
      );
    })
    .catch(() => {});

  // Quota-safe safety poll (only when Watch stream hasn't delivered an event in 45s)
  setInterval(async () => {
    if (Date.now() - lastRelaySnapshotAt < 45_000) return;
    const list = await readRecentSmartChatMsgsRestServer(5);
    dispatchRelayOrdered(list);
  }, 45_000);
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
    if (feedCache && now - feedCache.timestamp < 900_000) {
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

// SSRF protection helpers for Featured App / Profile Link metadata fetching
function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.split('%')[0].trim().toLowerCase();
  const kind = net.isIP(clean);
  if (kind === 4) {
    const parts = clean.split('.').map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a >= 224) return true; // multicast & reserved
    return false;
  }
  if (kind === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(clean.slice('::ffff:'.length));
    }
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // fc00::/7 ULA
    if (/^fe[89ab][0-9a-f]/i.test(clean)) return true; // fe80::/10 link-local
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS links are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local or internal hostnames are blocked.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or loopback IP addresses are blocked.');
    }
    return parsed;
  }
  const resolved = await dns.promises.lookup(host, { all: true });
  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error('Hostname could not be resolved.');
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Target resolves to a restricted private network IP.');
    }
  }
  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaAttribute(tag: string, attrName: string): string {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  const m = tag.match(re);
  return decodeHtmlEntities(m?.[1] ?? m?.[2] ?? m?.[3] ?? '');
}

function extractHtmlMetadata(html: string, baseUrl: URL) {
  const metaMap = new Map<string, string>();
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const key = (extractMetaAttribute(tag, 'property') || extractMetaAttribute(tag, 'name')).toLowerCase();
    const content = extractMetaAttribute(tag, 'content');
    if (key && content && !metaMap.has(key)) {
      metaMap.set(key, content);
    }
  }

  let titleTag = '';
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    titleTag = decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ''));
  }

  let iconHref = '';
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const rel = extractMetaAttribute(tag, 'rel').toLowerCase();
    if (rel === 'icon' || rel === 'shortcut icon' || rel === 'apple-touch-icon') {
      const href = extractMetaAttribute(tag, 'href');
      if (href) {
        iconHref = href;
        break;
      }
    }
  }

  const resolvePublicAssetUrl = (candidate: string): string => {
    const raw = (candidate || '').trim();
    if (!raw) return '';
    try {
      const resolved = new URL(raw, baseUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return '';
      if (resolved.hostname.toLowerCase() === 'localhost' || net.isIP(resolved.hostname) && isPrivateOrReservedIp(resolved.hostname)) {
        return '';
      }
      return resolved.toString();
    } catch {
      return '';
    }
  };

  const title =
    metaMap.get('og:title') ||
    metaMap.get('twitter:title') ||
    titleTag ||
    '';
  const description =
    metaMap.get('og:description') ||
    metaMap.get('twitter:description') ||
    metaMap.get('description') ||
    '';
  const rawImage =
    metaMap.get('og:image:secure_url') ||
    metaMap.get('og:image') ||
    metaMap.get('twitter:image') ||
    metaMap.get('twitter:image:src') ||
    iconHref ||
    '';
  const imageUrl = resolvePublicAssetUrl(rawImage);
  const siteName = metaMap.get('og:site_name') || '';

  return { title, description, imageUrl, siteName };
}

app.post('/api/featured-link/metadata', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawUrlInput = String(req.body?.url || '').trim();
  if (!rawUrlInput) {
    return res.status(400).json({ ok: false, error: 'Please provide an HTTP or HTTPS URL.' });
  }

  const normalized = /^https?:\/\//i.test(rawUrlInput)
    ? rawUrlInput
    : rawUrlInput.includes('.') && !rawUrlInput.includes(' ')
    ? `https://${rawUrlInput.replace(/^\/+/, '')}`
    : '';

  if (!normalized) {
    return res.status(400).json({ ok: false, error: 'Invalid URL format. Use https://...' });
  }

  let validatedUrl: URL;
  try {
    validatedUrl = await assertPublicHttpUrl(normalized);
  } catch (err: any) {
    return res.status(400).json({ ok: false, error: err?.message || 'Blocked or invalid URL.' });
  }

  const domain = validatedUrl.hostname.replace(/^www\./i, '');
  const prettyName = domain
    .split('.')[0]
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  const defaultTitle = prettyName ? `${prettyName} — Featured Link` : 'Featured Website';
  const defaultDesc = `Tap Visit Now to open ${domain} in a secure external browser.`;

  try {
    let currentUrl = validatedUrl;
    let response: Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9,bn;q=0.8',
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === 3) break;
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await assertPublicHttpUrl(nextUrl.toString());
        continue;
      }
      break;
    }

    if (!response || !response.ok) {
      return res.json({
        ok: true,
        url: validatedUrl.toString(),
        domain,
        title: defaultTitle,
        description: defaultDesc,
        imageUrl: '',
        siteName: prettyName || domain,
        usedFallback: true,
      });
    }

    const ct = (response.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('text/html') && !ct.includes('application/xhtml+xml')) {
      return res.json({
        ok: true,
        url: currentUrl.toString(),
        domain,
        title: defaultTitle,
        description: defaultDesc,
        imageUrl: '',
        siteName: prettyName || domain,
        usedFallback: true,
      });
    }

    const reader = response.body?.getReader();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder('utf-8');
      let totalBytes = 0;
      const MAX_HTML_BYTES = 512 * 1024;
      while (totalBytes < MAX_HTML_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        totalBytes += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (html.toLowerCase().includes('</head>')) break;
      }
      reader.cancel().catch(() => {});
    } else {
      html = (await response.text()).slice(0, 512 * 1024);
    }

    const extracted = extractHtmlMetadata(html, currentUrl);
    const hasMeta = Boolean(extracted.title || extracted.description || extracted.imageUrl);

    return res.json({
      ok: true,
      url: currentUrl.toString(),
      domain: currentUrl.hostname.replace(/^www\./i, ''),
      title: extracted.title.slice(0, 140) || defaultTitle,
      description: extracted.description.slice(0, 280) || defaultDesc,
      imageUrl: extracted.imageUrl,
      siteName: extracted.siteName || prettyName || domain,
      usedFallback: !hasMeta,
    });
  } catch {
    return res.json({
      ok: true,
      url: validatedUrl.toString(),
      domain,
      title: defaultTitle,
      description: defaultDesc,
      imageUrl: '',
      siteName: prettyName || domain,
      usedFallback: true,
    });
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

// Fast raw binary streaming upload endpoint (zero-RAM disk pipe for long/large MP4/WebM videos up to 1 GB+)
app.post('/api/upload-raw', (req, res) => {
  try {
    const rawFilename = (req.headers['x-filename'] as string) || `media_${Date.now()}.mp4`;
    const safeName = path.basename(rawFilename).replace(/[^a-zA-Z0-9._-]/g, '_') || `media_${Date.now()}.mp4`;
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    const targetPath = path.join(uploadsDir, safeName);
    const writeStream = fs.createWriteStream(targetPath);
    let receivedBytes = 0;

    req.on('data', (chunk: Buffer) => {
      receivedBytes += chunk.length;
    });

    req.on('error', (err) => {
      try { writeStream.destroy(); } catch {}
      try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch {}
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'Raw upload stream failed' });
      }
    });

    writeStream.on('error', (err) => {
      try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch {}
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'Disk write failed' });
      }
    });

    writeStream.on('finish', () => {
      if (receivedBytes === 0) {
        try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch {}
        if (!res.headersSent) {
          res.status(400).json({ error: 'Empty file payload' });
        }
        return;
      }

      try {
        const distPath = path.join(__dirname, 'dist');
        if (fs.existsSync(distPath)) {
          const distUploads = path.join(distPath, 'uploads');
          if (!fs.existsSync(distUploads)) fs.mkdirSync(distUploads, { recursive: true });
          fs.copyFileSync(targetPath, path.join(distUploads, safeName));
        }
      } catch {}

      feedCache = null;
      if (!res.headersSent) {
        res.json({ success: true, url: `/uploads/${safeName}`, sizeBytes: receivedBytes });
      }
    });

    req.pipe(writeStream);
  } catch (err: any) {
    console.error('Server raw upload error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || 'Raw upload failed' });
    }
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

// Dev Vite middleware or Production static assets serving
const isViteDev = process.env.VITE_DEV_SERVER === '1';
const distPath = path.join(__dirname, 'dist');

async function startServer() {
  if (isViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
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
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`) && /\.(js|css|woff2)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            filePath.endsWith('link-preview-v5.jpg') ||
            filePath.endsWith('link-preview-imo.jpg') ||
            filePath.endsWith('link-preview-v4.jpg') ||
            filePath.endsWith('og-image.png')
          ) {
            res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
          }
        },
      })
    );

    // Never serve SPA index.html for missing hashed /assets/*.js or *.css chunks
    app.use('/assets', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).send('Asset not found');
    });

    const distIndexPath = path.join(distPath, 'index.html');
    const escapeHtmlAttr = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const sendBrandedHtml = async (req: express.Request, res: express.Response) => {
      try {
        let html = fs.readFileSync(distIndexPath, 'utf-8');
        const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
        const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
        const envOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
        const rawOrigin = envOrigin || (rawHost ? `${rawProto}://${rawHost}` : '');
        const origin =
          !rawOrigin || rawOrigin.includes('ais-dev-') || rawOrigin.includes('ais-pre-')
            ? 'https://suzikacallpic-live.web.app'
            : rawOrigin;

        const isImoRoute = req.path === '/imo' || req.path === '/imo/';
        const sMatch = req.path.match(/^\/s\/([a-zA-Z0-9._-]+)/);
        const variantId = (sMatch?.[1] || String(req.query?.p || '')).trim();
        const variant = variantId ? await getPreviewLinkById(variantId).catch(() => null) : null;
        const banner = await getActiveBannerConfigForOg().catch(() => null);

        const customImg = isImoRoute
          ? ''
          : String(variant?.imageUrl || banner?.linkPreviewImageUrl || '').trim();
        const customTitle = String(variant?.title || banner?.linkPreviewTitle || '').trim();
        const customDesc = String(variant?.description || banner?.linkPreviewDescription || '').trim();
        const verNum = variant?.createdAtMs || banner?.linkPreviewUpdatedAt || '';
        const ver = verNum ? `?v=${verNum}` : '';

        if (origin) {
          const ogImageAbs = isImoRoute
            ? `${origin}/link-preview-imo.jpg`
            : customImg
            ? customImg.startsWith('data:')
              ? variant && variantId
                ? `${origin}/api/og-preview/${encodeURIComponent(variantId)}.jpg${ver}`
                : `${origin}/api/og-preview.jpg${ver}`
              : customImg
            : `${origin}/link-preview-v5.jpg${ver}`;
          const canonicalHref = isImoRoute
            ? `${origin}/imo`
            : variantId
            ? `${origin}/s/${encodeURIComponent(variantId)}`
            : `${origin}/`;
          html = html
            .replace(/<!-- CANONICAL_TAG -->|<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${escapeHtmlAttr(canonicalHref)}" />`)
            .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${escapeHtmlAttr(canonicalHref)}" />`)
            .replace(/<link rel="image_src" href="[^"]*" \/>/, `<link rel="image_src" href="${escapeHtmlAttr(ogImageAbs)}" />`)
            .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${escapeHtmlAttr(ogImageAbs)}" />`)
            .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${escapeHtmlAttr(ogImageAbs)}" />`)
            .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${escapeHtmlAttr(ogImageAbs)}" />`)
            .replace(/"image":\s*"[^"]*"/, `"image": "${escapeHtmlAttr(ogImageAbs)}"`);
          if (isImoRoute) {
            html = html
              .replace(/<meta property="og:image:width" content="[^"]*" \/>/, `<meta property="og:image:width" content="1200" />`)
              .replace(/<meta property="og:image:height" content="[^"]*" \/>/, `<meta property="og:image:height" content="630" />`);
          }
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
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.send(html);
      } catch {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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
    ensureServerFirestoreWatcher();
    startSmartChatAiRelayWatcher();
  });
}

void startServer();
