import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

import fs from 'fs';
import {fileURLToPath} from 'url';

const rootDir = import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command }) => {
  const buildId = command === 'build' ? String(Date.now()) : 'dev';
  return {
    define: {
      __SUZIKA_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'upload-api-dev-middleware',
        configureServer(server) {
          if (process.env.VITE_DEV_SERVER === '1') {
            return;
          }
          const uploadsDir = path.resolve(rootDir, 'public/uploads');
          const dataDir = path.resolve(rootDir, 'data');
          const mediaDbPath = path.join(dataDir, 'media_db.json');

          const readLocalDb = () => {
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
            } catch {}
            return { photos: [], videos: [], bannerConfig: null, previewLinks: [], deletedPhotoIds: [], deletedVideoIds: [] };
          };

          const writeLocalDb = (dbData: {
            photos: any[];
            videos: any[];
            bannerConfig?: any;
            previewLinks?: any[];
            deletedPhotoIds?: string[];
            deletedVideoIds?: string[];
          }) => {
            try {
              if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
              fs.writeFileSync(mediaDbPath, JSON.stringify(dbData, null, 2), 'utf-8');
            } catch {}
          };

          const sseClients = new Set<any>();
          const broadcastSyncEvent = (eventType: string, payload: Record<string, any> = {}) => {
            const msg = `event: sync\ndata: ${JSON.stringify({ type: eventType, ts: Date.now(), ...payload })}\n\n`;
            sseClients.forEach((clientRes) => {
              try {
                clientRes.write(msg);
              } catch {
                sseClients.delete(clientRes);
              }
            });
          };

          let firestoreWatcherStarted = false;
          const ensureFirestoreBroadcastWatcher = () => {
            if (firestoreWatcherStarted) return;
            firestoreWatcherStarted = true;

            Promise.all([import('firebase/firestore'), import('./src/firebase.ts')])
              .then(([{ collection, doc, onSnapshot }, { db }]) => {
                let photosReady = false;
                let videosReady = false;
                let privateReady = false;
                let bannerReady = false;
                let syncMetaReady = false;

                onSnapshot(collection(db, 'photos'), (snap) => {
                  if (!photosReady) {
                    photosReady = true;
                    return;
                  }
                  const changes = snap.docChanges();
                  if (changes.length === 0) return;
                  const removed = changes.filter((c) => c.type === 'removed');
                  if (removed.length > 0 && removed.length === changes.length) {
                    removed.forEach((c) => broadcastSyncEvent('photo_deleted', { id: c.doc.id, source: 'firestore' }));
                  } else {
                    broadcastSyncEvent('photo_saved', { source: 'firestore' });
                  }
                }, () => {});

                onSnapshot(collection(db, 'videos'), (snap) => {
                  if (!videosReady) {
                    videosReady = true;
                    return;
                  }
                  const changes = snap.docChanges();
                  if (changes.length === 0) return;
                  const removed = changes.filter((c) => c.type === 'removed');
                  if (removed.length > 0 && removed.length === changes.length) {
                    removed.forEach((c) => broadcastSyncEvent('video_deleted', { id: c.doc.id, source: 'firestore' }));
                  } else {
                    broadcastSyncEvent('video_saved', { source: 'firestore' });
                  }
                }, () => {});

                onSnapshot(collection(db, 'privateVideos'), (snap) => {
                  if (!privateReady) {
                    privateReady = true;
                    return;
                  }
                  const changes = snap.docChanges();
                  if (changes.length === 0) return;
                  const removed = changes.filter((c) => c.type === 'removed');
                  if (removed.length > 0 && removed.length === changes.length) {
                    removed.forEach((c) => broadcastSyncEvent('private_video_deleted', { id: c.doc.id, source: 'firestore' }));
                  } else {
                    broadcastSyncEvent('private_video_saved', { source: 'firestore' });
                  }
                }, () => {});

                onSnapshot(doc(db, 'settings', 'bannerConfig'), (docSnap) => {
                  if (!bannerReady) {
                    bannerReady = true;
                    return;
                  }
                  if (docSnap.exists()) {
                    broadcastSyncEvent('banner_updated', { bannerConfig: docSnap.data(), source: 'firestore' });
                  }
                }, () => {});

                onSnapshot(doc(db, 'settings', 'syncMeta'), (docSnap) => {
                  if (!syncMetaReady) {
                    syncMetaReady = true;
                    return;
                  }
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
                firestoreWatcherStarted = false;
              });
          };

          server.middlewares.use('/api/events', (req, res) => {
            ensureFirestoreBroadcastWatcher();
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

          // Serve static uploaded files (/uploads/*) with HTTP Range streaming & correct MIME types
          const serveStaticMedia = (baseDir: string, defaultApkName: string) => (req: any, res: any) => {
            const cleanUrl = decodeURIComponent((req.url || '').split('?')[0]);
            const filePath = path.resolve(baseDir, cleanUrl.replace(/^\/+/, ''));
            if (!filePath.startsWith(baseDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'text/plain');
              res.end('File not found');
              return;
            }

            const stat = fs.statSync(filePath);
            const fileSize = stat.size;
            const ext = path.extname(filePath).toLowerCase();
            const mimeMap: Record<string, string> = {
              '.jpg': 'image/jpeg',
              '.jpeg': 'image/jpeg',
              '.png': 'image/png',
              '.webp': 'image/webp',
              '.gif': 'image/gif',
              '.mp4': 'video/mp4',
              '.webm': 'video/webm',
              '.mov': 'video/quicktime',
              '.m4v': 'video/mp4',
              '.apk': 'application/vnd.android.package-archive',
            };
            const contentType = mimeMap[ext] || 'application/octet-stream';

            res.setHeader('Content-Type', contentType);
            res.setHeader('Accept-Ranges', 'bytes');
            if (ext === '.apk') {
              res.setHeader('Content-Disposition', `attachment; filename="${defaultApkName}"`);
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.setHeader('Cache-Control', 'no-cache');
            } else {
              res.setHeader('Cache-Control', 'public, max-age=86400');
            }

            if (req.method === 'HEAD') {
              res.statusCode = 200;
              res.setHeader('Content-Length', fileSize);
              res.end();
              return;
            }

            const rangeHeader = req.headers?.range;
            if (rangeHeader && typeof rangeHeader === 'string' && fileSize > 0) {
              const parts = rangeHeader.replace(/bytes=/, '').split('-');
              const start = parseInt(parts[0], 10);
              const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
              if (!isNaN(start) && start < fileSize) {
                const safeEnd = Math.min(isNaN(end) ? fileSize - 1 : end, fileSize - 1);
                const chunkSize = safeEnd - start + 1;
                res.statusCode = 206;
                res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`);
                res.setHeader('Content-Length', chunkSize);
                fs.createReadStream(filePath, { start, end: safeEnd }).pipe(res);
                return;
              }
            }

            res.statusCode = 200;
            res.setHeader('Content-Length', fileSize);
            fs.createReadStream(filePath).pipe(res);
          };

          const apkDir = path.resolve(rootDir, 'public/apk');
          server.middlewares.use('/uploads', serveStaticMedia(uploadsDir, 'SUZIKA-Call-Pic.apk'));
          server.middlewares.use('/apk', serveStaticMedia(apkDir, 'SUZIKA-Call-Pic.apk'));

          // Ensure PWA manifests and service worker serve with proper MIME & scope headers in dev
          server.middlewares.use((req, res, next) => {
            const pathname = (req.url || '').split('?')[0];
            if (pathname === '/manifest.webmanifest' || pathname === '/manifest.json') {
              const manifestFile = path.resolve(rootDir, 'public', pathname.replace(/^\//, ''));
              if (fs.existsSync(manifestFile)) {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
                res.setHeader('Cache-Control', 'no-cache');
                res.end(fs.readFileSync(manifestFile, 'utf-8'));
                return;
              }
            } else if (pathname === '/sw.js') {
              const swFile = path.resolve(rootDir, 'public', 'sw.js');
              if (fs.existsSync(swFile)) {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
                res.setHeader('Service-Worker-Allowed', '/');
                res.setHeader('Cache-Control', 'no-cache');
                res.end(fs.readFileSync(swFile, 'utf-8'));
                return;
              }
            }
            next();
          });

          // Permanent Cloud Firestore chunked video streaming cache + HTTP Range endpoint
          const FIRESTORE_REST_BASE = 'https://firestore.googleapis.com/v1/projects/suzika-call-pic/databases/(default)/documents';
          const CHUNK_RAW_BYTES = 680 * 1024;
          const pendingVideoAssemblies = new Map<string, Promise<string | null>>();
          const videoManifestCache = new Map<string, { totalChunks: number; sizeBytes: number; mimeType: string; ext: string }>();
          const videoChunkCache = new Map<string, Buffer>();
          const inFlightVideoChunkReads = new Map<string, Promise<Buffer | null>>();

          const readFirestoreDocFastVite = async (collectionName: string, docId: string): Promise<Record<string, any> | null> => {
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
            const { getDoc, doc } = await import('firebase/firestore');
            const { db } = await import('./src/firebase.ts');
            const snap = await getDoc(doc(db, collectionName, docId));
            return snap.exists() ? (snap.data() as Record<string, any>) : null;
          };

          const getViteVideoManifest = async (safeId: string) => {
            const cached = videoManifestCache.get(safeId);
            if (cached) return cached;
            const manifest = await readFirestoreDocFastVite('videoFiles', safeId);
            if (!manifest) return null;
            const totalChunks = Number(manifest.totalChunks) || 0;
            if (totalChunks <= 0) return null;
            const parsed = {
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
          };

          const getViteVideoChunk = async (safeId: string, idx: number): Promise<Buffer | null> => {
            const cacheKey = `${safeId}_c_${idx}`;
            const cached = videoChunkCache.get(cacheKey);
            if (cached) {
              videoChunkCache.delete(cacheKey);
              videoChunkCache.set(cacheKey, cached);
              return cached;
            }
            const existing = inFlightVideoChunkReads.get(cacheKey);
            if (existing) return existing;

            const promise = (async () => {
              try {
                const chunkDoc = await readFirestoreDocFastVite('videoChunks', cacheKey);
                const b64 = chunkDoc?.data;
                if (typeof b64 !== 'string' || !b64) return null;
                const buf = Buffer.from(b64, 'base64');
                if (buf.length > 0) {
                  if (videoChunkCache.size >= 120) {
                    const oldest = videoChunkCache.keys().next().value;
                    if (oldest) videoChunkCache.delete(oldest);
                  }
                  videoChunkCache.set(cacheKey, buf);
                }
                return buf;
              } catch {
                return null;
              } finally {
                inFlightVideoChunkReads.delete(cacheKey);
              }
            })();

            inFlightVideoChunkReads.set(cacheKey, promise);
            return promise;
          };

          const findViteDiskCachedVideo = (safeId: string, cleanExt: string): string | null => {
            const primary = path.join(uploadsDir, `stream_${safeId}.${cleanExt}`);
            if (fs.existsSync(primary) && fs.statSync(primary).size > 0) return primary;
            for (const ext of ['mp4', 'webm', 'mov', 'm4v', 'ogg']) {
              if (ext === cleanExt) continue;
              const alt = path.join(uploadsDir, `stream_${safeId}.${ext}`);
              if (fs.existsSync(alt) && fs.statSync(alt).size > 0) return alt;
            }
            return null;
          };

          const resolveOrAssembleCloudVideo = async (videoId: string, requestedExt = 'mp4'): Promise<string | null> => {
            const safeId = path.basename(videoId).replace(/[^a-zA-Z0-9._-]/g, '');
            const cleanExt = requestedExt.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4';
            if (!safeId) return null;

            const existingDisk = findViteDiskCachedVideo(safeId, cleanExt);
            if (existingDisk) return existingDisk;

            if (pendingVideoAssemblies.has(safeId)) {
              return pendingVideoAssemblies.get(safeId)!;
            }

            const assemblyPromise = (async () => {
              try {
                const manifest = await getViteVideoManifest(safeId);
                if (!manifest) return null;

                const finalExt = manifest.ext || cleanExt || 'mp4';
                const targetPath = path.join(uploadsDir, `stream_${safeId}.${finalExt}`);
                if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
                  return targetPath;
                }

                const totalChunks = manifest.totalChunks;
                const buffers: Buffer[] = new Array(totalChunks);
                let nextIdx = 0;
                let missingChunk = false;
                const workers = Math.min(8, totalChunks);

                const runViteWorker = async () => {
                  while (!missingChunk) {
                    const idx = nextIdx++;
                    if (idx >= totalChunks) break;
                    const buf = await getViteVideoChunk(safeId, idx);
                    if (!buf) {
                      missingChunk = true;
                      return;
                    }
                    buffers[idx] = buf;
                  }
                };

                await Promise.all(Array.from({ length: workers }, () => runViteWorker()));
                if (missingChunk || buffers.some((b) => !b)) return null;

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
          };

          server.middlewares.use('/api/video-stream/', async (req, res) => {
            try {
              const rawName = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '');
              const safeName = path.basename(rawName);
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

              if (req.method === 'HEAD') {
                const cachePath = findViteDiskCachedVideo(safeId, cleanExt);
                if (cachePath) {
                  res.statusCode = 200;
                  res.setHeader('Content-Type', `video/${cleanExt === 'mov' ? 'quicktime' : cleanExt}`);
                  res.setHeader('Accept-Ranges', 'bytes');
                  res.setHeader('Content-Length', fs.statSync(cachePath).size);
                  res.end();
                  return;
                }
                const manifest = await getViteVideoManifest(safeId);
                if (!manifest) {
                  res.statusCode = 404;
                  res.end();
                  return;
                }
                getViteVideoChunk(safeId, 0).catch(() => {});
                if (manifest.totalChunks > 1) {
                  getViteVideoChunk(safeId, manifest.totalChunks - 1).catch(() => {});
                }
                res.statusCode = 200;
                res.setHeader('Content-Type', manifest.mimeType || 'video/mp4');
                res.setHeader('Accept-Ranges', 'bytes');
                if (manifest.sizeBytes) {
                  res.setHeader('Content-Length', manifest.sizeBytes);
                }
                res.end();
                return;
              }

              const diskPath = findViteDiskCachedVideo(safeId, cleanExt);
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
                    res.statusCode = 206;
                    res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`);
                    res.setHeader('Content-Length', safeEnd - start + 1);
                    fs.createReadStream(diskPath, { start, end: safeEnd }).pipe(res);
                    return;
                  }
                }

                res.statusCode = 200;
                res.setHeader('Content-Length', fileSize);
                fs.createReadStream(diskPath).pipe(res);
                return;
              }

              const manifest = await getViteVideoManifest(safeId);
              if (!manifest) {
                res.statusCode = 404;
                res.setHeader('Content-Type', 'text/plain');
                res.end('Video stream not found');
                return;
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
                  res.statusCode = 404;
                  res.setHeader('Content-Type', 'text/plain');
                  res.end('Video stream not found');
                  return;
                }
                const stat = fs.statSync(filePath);
                res.setHeader('Content-Type', manifest.mimeType || 'video/mp4');
                res.setHeader('Accept-Ranges', 'bytes');
                res.statusCode = 200;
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
                  const maxOpenEnd = Math.min(fileSize - 1, start + 2 * 1024 * 1024 - 1);
                  safeEnd = !isNaN(parsedEnd) ? Math.min(parsedEnd, fileSize - 1) : maxOpenEnd;
                  isRange = true;
                } else if (!isNaN(parsedStart) && parsedStart >= fileSize) {
                  res.statusCode = 416;
                  res.setHeader('Content-Range', `bytes */${fileSize}`);
                  res.end();
                  return;
                }
              }

              if (isRange) {
                res.statusCode = 206;
                res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`);
                res.setHeader('Content-Length', safeEnd - start + 1);
              } else {
                res.statusCode = 200;
                res.setHeader('Content-Length', fileSize);
              }

              let clientClosed = false;
              req.on('close', () => { clientClosed = true; });
              res.on('close', () => { clientClosed = true; });

              const startChunk = Math.floor(start / CHUNK_RAW_BYTES);
              const endChunk = Math.floor(safeEnd / CHUNK_RAW_BYTES);
              const lookaheadEnd = Math.min(totalChunks - 1, endChunk + 2);
              for (let i = startChunk; i <= lookaheadEnd; i++) {
                getViteVideoChunk(safeId, i).catch(() => {});
              }

              for (let idx = startChunk; idx <= endChunk; idx++) {
                if (clientClosed) return;
                const chunkBuf = await getViteVideoChunk(safeId, idx);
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
                      const onDrain = () => { res.off('close', onClose); resolve(); };
                      const onClose = () => { res.off('drain', onDrain); resolve(); };
                      res.once('drain', onDrain);
                      res.once('close', onClose);
                    });
                  }
                }
              }

              if (!clientClosed) {
                res.end();
              }

              setTimeout(() => {
                resolveOrAssembleCloudVideo(safeId, manifest.ext || cleanExt).catch(() => {});
              }, 100);
            } catch (err: any) {
              if (!res.headersSent) {
                res.statusCode = 500;
                res.end(err?.message || 'Video stream failed');
              } else {
                res.end();
              }
            }
          });

          // Permanent Cloud Firestore chunked APK download cache + HTTP Range endpoint
          const pendingApkAssemblies = new Map<string, Promise<string | null>>();

          const resolveOrAssembleCloudApk = async (apkId: string): Promise<string | null> => {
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
                const { getDoc, doc } = await import('firebase/firestore');
                const { db } = await import('./src/firebase.ts');
                const manifestSnap = await getDoc(doc(db, 'apkFiles', safeId));
                if (!manifestSnap.exists()) return null;

                const totalChunks = Number(manifestSnap.data()?.totalChunks) || 0;
                if (totalChunks <= 0) return null;

                if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
                  return cachePath;
                }

                const buffers: Buffer[] = new Array(totalChunks);
                const batchSize = 6;
                for (let start = 0; start < totalChunks; start += batchSize) {
                  const indices: number[] = [];
                  for (let idx = start; idx < Math.min(start + batchSize, totalChunks); idx++) {
                    indices.push(idx);
                  }
                  const snaps = await Promise.all(
                    indices.map((idx) => getDoc(doc(db, 'apkChunks', `${safeId}_c_${idx}`)))
                  );
                  for (let i = 0; i < snaps.length; i++) {
                    const snap = snaps[i];
                    if (!snap.exists()) return null;
                    const b64 = snap.data()?.data;
                    if (typeof b64 !== 'string' || !b64) return null;
                    buffers[indices[i]] = Buffer.from(b64, 'base64');
                  }
                }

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
          };

          server.middlewares.use('/api/apk-stream/', async (req, res) => {
            try {
              const rawName = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '');
              const safeName = path.basename(rawName);
              const apkId = safeName.replace(/\.apk$/i, '');

              const filePath = await resolveOrAssembleCloudApk(apkId);
              if (!filePath || !fs.existsSync(filePath)) {
                res.statusCode = 404;
                res.setHeader('Content-Type', 'text/plain');
                res.end('APK file not found');
                return;
              }

              const stat = fs.statSync(filePath);
              const fileSize = stat.size;
              res.setHeader('Content-Type', 'application/vnd.android.package-archive');
              res.setHeader('Content-Disposition', 'attachment; filename="SUZIKA-Call-Pic.apk"');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.setHeader('Accept-Ranges', 'bytes');
              res.setHeader('Cache-Control', 'no-cache');

              if (req.method === 'HEAD') {
                res.statusCode = 200;
                res.setHeader('Content-Length', fileSize);
                res.end();
                return;
              }

              const rangeHeader = req.headers?.range;
              if (rangeHeader && typeof rangeHeader === 'string' && fileSize > 0) {
                const parts = rangeHeader.replace(/bytes=/, '').split('-');
                const start = parseInt(parts[0], 10);
                const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
                if (!isNaN(start) && start < fileSize) {
                  const safeEnd = Math.min(isNaN(end) ? fileSize - 1 : end, fileSize - 1);
                  res.statusCode = 206;
                  res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`);
                  res.setHeader('Content-Length', safeEnd - start + 1);
                  fs.createReadStream(filePath, { start, end: safeEnd }).pipe(res);
                  return;
                }
              }

              res.statusCode = 200;
              res.setHeader('Content-Length', fileSize);
              fs.createReadStream(filePath).pipe(res);
            } catch (err: any) {
              res.statusCode = 500;
              res.end(err?.message || 'APK download failed');
            }
          });

          server.middlewares.use('/api/apk-status', async (req, res) => {
            try {
              const reqUrl = new URL(req.url || '', 'http://localhost');
              const target = decodeURIComponent(reqUrl.searchParams.get('url') || '').trim();
              const cleanTarget = target.split('?')[0];

              if (cleanTarget.startsWith('/api/apk-stream/')) {
                const safeName = path.basename(cleanTarget);
                const apkId = safeName.replace(/\.apk$/i, '').replace(/[^a-zA-Z0-9._-]/g, '');
                const cachePath = path.join(uploadsDir, `stream_apk_${apkId}.apk`);
                if (fs.existsSync(cachePath) && fs.statSync(cachePath).isFile()) {
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ exists: true, sizeBytes: fs.statSync(cachePath).size, url: target }));
                  return;
                }
                const { getDoc, doc } = await import('firebase/firestore');
                const { db } = await import('./src/firebase.ts');
                const manifestSnap = await getDoc(doc(db, 'apkFiles', apkId));
                if (manifestSnap.exists()) {
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ exists: true, sizeBytes: Number(manifestSnap.data()?.sizeBytes) || 0, url: target }));
                  return;
                }
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ exists: false, sizeBytes: 0, url: target }));
                return;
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
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ exists, sizeBytes, url: target }));
            } catch {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ exists: false, sizeBytes: 0, url: '' }));
            }
          });

          const mirrorToDistIfPresent = (safeName: string, buffer: Buffer) => {
            const distPath = path.resolve(rootDir, 'dist');
            if (fs.existsSync(distPath)) {
              const distUploads = path.join(distPath, 'uploads');
              if (!fs.existsSync(distUploads)) fs.mkdirSync(distUploads, { recursive: true });
              fs.writeFileSync(path.join(distUploads, safeName), buffer);
            }
          };

          server.middlewares.use('/api/upload-raw', (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            try {
              const rawFilename = String(req.headers['x-filename'] || `media_${Date.now()}.mp4`);
              const safeName = path.basename(rawFilename).replace(/[^a-zA-Z0-9._-]/g, '_') || `media_${Date.now()}.mp4`;
              if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
              const targetPath = path.join(uploadsDir, safeName);
              const writeStream = fs.createWriteStream(targetPath);
              let receivedBytes = 0;

              req.on('data', (chunk: Buffer) => {
                receivedBytes += chunk.length;
              });

              req.on('error', (e: any) => {
                try { writeStream.destroy(); } catch {}
                try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch {}
                if (!res.headersSent) {
                  res.statusCode = 500;
                  res.end(JSON.stringify({ error: e?.message || 'Raw upload stream failed' }));
                }
              });

              writeStream.on('error', (e: any) => {
                try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch {}
                if (!res.headersSent) {
                  res.statusCode = 500;
                  res.end(JSON.stringify({ error: e?.message || 'Disk write failed' }));
                }
              });

              writeStream.on('finish', () => {
                if (receivedBytes === 0) {
                  try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch {}
                  if (!res.headersSent) {
                    res.statusCode = 400;
                    res.end(JSON.stringify({ error: 'Empty file payload' }));
                  }
                  return;
                }
                try {
                  const distDir = path.resolve(rootDir, 'dist');
                  if (fs.existsSync(distDir)) {
                    const distUploads = path.join(distDir, 'uploads');
                    if (!fs.existsSync(distUploads)) fs.mkdirSync(distUploads, { recursive: true });
                    fs.copyFileSync(targetPath, path.join(distUploads, safeName));
                  }
                } catch {}
                if (!res.headersSent) {
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ success: true, url: `/uploads/${safeName}`, sizeBytes: receivedBytes }));
                }
              });

              req.pipe(writeStream);
            } catch (e: any) {
              if (!res.headersSent) {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: e?.message || 'Raw upload failed' }));
              }
            }
          });

          server.middlewares.use('/api/upload-media', (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            let body = '';
            req.on('data', (chunk) => {
              body += chunk;
            });
            req.on('end', () => {
              try {
                const { filename, dataUrl } = JSON.parse(body);
                const safeName = path.basename(filename);
                if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
                const matches = dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
                const buffer = matches ? Buffer.from(matches[2], 'base64') : Buffer.from(dataUrl, 'base64');
                fs.writeFileSync(path.join(uploadsDir, safeName), buffer);
                mirrorToDistIfPresent(safeName, buffer);
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, url: `/uploads/${safeName}` }));
              } catch (e: any) {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: e?.message || 'Upload failed' }));
              }
            });
          });

          let devFeedCache: { ts: number; data: any } | null = null;

          server.middlewares.use('/api/health', (_req, res) => {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify({
              status: 'ok',
              name: 'SUZIKA Call Pic',
              version: '1.0.0',
              timestamp: new Date().toISOString(),
            }));
          });

          server.middlewares.use('/api/smart-chat/ai-reply', (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Method Not Allowed' }));
              return;
            }
            const chunks: Buffer[] = [];
            let totalBytes = 0;
            let aborted = false;
            req.on('data', (chunk: Buffer) => {
              totalBytes += chunk.length;
              if (totalBytes > 5 * 1024 * 1024) {
                aborted = true;
                res.statusCode = 413;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: 'Payload too large' }));
                req.destroy();
                return;
              }
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            });
            req.on('end', async () => {
              if (aborted) return;
              try {
                const rawBody = Buffer.concat(chunks).toString('utf-8');
                const parsed = rawBody ? JSON.parse(rawBody) : {};
                const { generateSuzikaAiReply } = await import('./src/server/suzikaAiReply.ts');
                const result = await generateSuzikaAiReply({
                  message: String(parsed?.message || ''),
                  userName: String(parsed?.userName || ''),
                  imageDataUrl: typeof parsed?.imageDataUrl === 'string' ? parsed.imageDataUrl : undefined,
                  officialName: typeof parsed?.officialName === 'string' ? parsed.officialName : undefined,
                  personaPrompt: typeof parsed?.personaPrompt === 'string' ? parsed.personaPrompt : undefined,
                  history: Array.isArray(parsed?.history) ? parsed.history : [],
                  appContext: parsed?.appContext && typeof parsed.appContext === 'object' ? parsed.appContext : undefined,
                });
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.setHeader('Cache-Control', 'no-store');
                res.end(JSON.stringify(result));
              } catch (err: any) {
                const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
                res.statusCode = status;
                res.setHeader('Content-Type', 'application/json');
                res.setHeader('Cache-Control', 'no-store');
                res.end(JSON.stringify({ error: err?.message || 'AI reply failed' }));
              }
            });
          });

          server.middlewares.use('/api/proxy-image', async (req, res) => {
            try {
              const reqUrl = new URL(req.url || '', 'http://localhost');
              const rawUrl = String(reqUrl.searchParams.get('url') || '').trim();
              if (!rawUrl) {
                res.statusCode = 400;
                res.end('Missing url');
                return;
              }
              const parsed = new URL(rawUrl);
              if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                res.statusCode = 400;
                res.end('Unsupported protocol');
                return;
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
                res.statusCode = 403;
                res.end('Forbidden host');
                return;
              }
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 12000);
              const upstream = await fetch(parsed.toString(), { signal: controller.signal });
              clearTimeout(timer);
              if (!upstream.ok) {
                res.statusCode = upstream.status;
                res.end('Upstream error');
                return;
              }
              const ct = (upstream.headers.get('content-type') || '').toLowerCase();
              if (!ct.startsWith('image/')) {
                res.statusCode = 415;
                res.end('Not an image');
                return;
              }
              const ab = await upstream.arrayBuffer();
              if (ab.byteLength > 25 * 1024 * 1024) {
                res.statusCode = 413;
                res.end('Image too large');
                return;
              }
              res.statusCode = 200;
              res.setHeader('Content-Type', ct);
              res.setHeader('Cache-Control', 'public, max-age=3600');
              res.setHeader('Content-Length', ab.byteLength);
              res.end(Buffer.from(ab));
            } catch {
              res.statusCode = 502;
              res.end('Image proxy failed');
            }
          });

          server.middlewares.use('/api/og-preview/', async (req, res) => {
            try {
              const rawName = path.basename((req.url || '').split('?')[0]);
              const linkId = rawName.replace(/\.(jpg|jpeg|png|webp)$/i, '');
              const localList = readLocalDb().previewLinks || [];
              let variant = localList.find((x: any) => x && x.id === linkId);
              if (!variant && linkId) {
                try {
                  const fsRes = await fetch(
                    `https://firestore.googleapis.com/v1/projects/suzika-call-pic/databases/(default)/documents/linkPreviews/${encodeURIComponent(linkId)}`
                  );
                  if (fsRes.ok) {
                    const docJson: any = await fsRes.json();
                    const imgField = docJson?.fields?.imageUrl?.stringValue;
                    if (imgField) variant = { id: linkId, imageUrl: imgField };
                  }
                } catch {}
              }
              const rawUrl = String(variant?.imageUrl || '').trim();
              if (rawUrl.startsWith('data:image/')) {
                const m = rawUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
                if (m) {
                  const buf = Buffer.from(m[2], 'base64');
                  res.setHeader('Content-Type', m[1]);
                  res.setHeader('Cache-Control', 'no-cache');
                  res.end(buf);
                  return;
                }
              }
              if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
                res.statusCode = 302;
                res.setHeader('Location', rawUrl);
                res.end();
                return;
              }
            } catch {}
            const pubPreview = path.resolve(rootDir, 'public', 'link-preview-v4.jpg');
            if (fs.existsSync(pubPreview)) {
              res.setHeader('Content-Type', 'image/jpeg');
              res.setHeader('Cache-Control', 'no-cache');
              res.end(fs.readFileSync(pubPreview));
              return;
            }
            res.statusCode = 404;
            res.end('Not found');
          });

          server.middlewares.use('/api/og-preview.jpg', async (_req, res) => {
            try {
              const banner = readLocalDb().bannerConfig;
              const rawUrl = String(banner?.linkPreviewImageUrl || '').trim();
              if (rawUrl.startsWith('data:image/')) {
                const m = rawUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
                if (m) {
                  const buf = Buffer.from(m[2], 'base64');
                  res.setHeader('Content-Type', m[1]);
                  res.setHeader('Cache-Control', 'no-cache');
                  res.end(buf);
                  return;
                }
              }
              if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
                res.statusCode = 302;
                res.setHeader('Location', rawUrl);
                res.end();
                return;
              }
            } catch {}
            const pubPreview = path.resolve(rootDir, 'public', 'link-preview-v4.jpg');
            if (fs.existsSync(pubPreview)) {
              res.setHeader('Content-Type', 'image/jpeg');
              res.setHeader('Cache-Control', 'no-cache');
              res.end(fs.readFileSync(pubPreview));
              return;
            }
            res.statusCode = 404;
            res.end('Not found');
          });

          server.middlewares.use('/api/preview-links', async (_req, res) => {
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            const list = readLocalDb().previewLinks || [];
            res.end(JSON.stringify({ previewLinks: list, links: list }));
          });

          server.middlewares.use('/api/save-preview-link', (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => {
              try {
                const parsed = JSON.parse(body);
                const item = parsed?.link || parsed;
                if (!item || !item.id) {
                  res.statusCode = 400;
                  res.end(JSON.stringify({ error: 'Missing preview link id' }));
                  return;
                }
                const localDb = readLocalDb();
                const list = Array.isArray(localDb.previewLinks) ? localDb.previewLinks : [];
                const idx = list.findIndex((x: any) => x.id === item.id);
                if (idx >= 0) list[idx] = item;
                else list.unshift(item);
                localDb.previewLinks = list.slice(0, 100);
                writeLocalDb(localDb);
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, item }));
              } catch (e: any) {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: e?.message || 'Save preview link failed' }));
              }
            });
          });

          server.middlewares.use('/api/preview-link/', (req, res, next) => {
            if (req.method !== 'DELETE') return next();
            const id = decodeURIComponent((req.url || '').replace(/^\//, '').split('?')[0]);
            const localDb = readLocalDb();
            localDb.previewLinks = (localDb.previewLinks || []).filter((x: any) => x.id !== id);
            writeLocalDb(localDb);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, id }));
          });

          server.middlewares.use('/api/save-banner', (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => {
              try {
                const bannerConfig = JSON.parse(body);
                const localDb = readLocalDb();
                localDb.bannerConfig = bannerConfig;
                writeLocalDb(localDb);
                devFeedCache = null;
                broadcastSyncEvent('banner_updated', { bannerConfig });
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, bannerConfig }));
              } catch (e: any) {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: e?.message || 'Save banner failed' }));
              }
            });
          });

          server.middlewares.use('/api/save-photo', (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => {
              try {
                const photo = JSON.parse(body);
                if (!photo || !photo.id) {
                  res.statusCode = 400;
                  res.end(JSON.stringify({ error: 'Missing photo item' }));
                  return;
                }
                const localDb = readLocalDb();
                const idx = localDb.photos.findIndex((p: any) => p.id === photo.id);
                if (idx >= 0) localDb.photos[idx] = photo;
                else localDb.photos.unshift(photo);
                localDb.deletedPhotoIds = (localDb.deletedPhotoIds || []).filter((id: string) => id !== photo.id);
                writeLocalDb(localDb);
                devFeedCache = null;
                broadcastSyncEvent('photo_saved', { id: photo.id });
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, photo }));
              } catch (e: any) {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: e?.message || 'Save failed' }));
              }
            });
          });

          server.middlewares.use('/api/save-video', (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => {
              try {
                const video = JSON.parse(body);
                if (!video || !video.id) {
                  res.statusCode = 400;
                  res.end(JSON.stringify({ error: 'Missing video item' }));
                  return;
                }
                const localDb = readLocalDb();
                const idx = localDb.videos.findIndex((v: any) => v.id === video.id);
                if (idx >= 0) localDb.videos[idx] = video;
                else localDb.videos.unshift(video);
                localDb.deletedVideoIds = (localDb.deletedVideoIds || []).filter((id: string) => id !== video.id);
                writeLocalDb(localDb);
                devFeedCache = null;
                broadcastSyncEvent('video_saved', { id: video.id });
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, video }));
              } catch (e: any) {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: e?.message || 'Save failed' }));
              }
            });
          });

          server.middlewares.use('/api/photo/', (req, res, next) => {
            if (req.method !== 'DELETE') return next();
            const id = decodeURIComponent((req.url || '').replace(/^\//, '').split('?')[0]);
            const localDb = readLocalDb();
            localDb.photos = localDb.photos.filter((p: any) => p.id !== id);
            localDb.deletedPhotoIds = Array.from(new Set([...(localDb.deletedPhotoIds || []), id])).slice(-500);
            writeLocalDb(localDb);
            devFeedCache = null;
            broadcastSyncEvent('photo_deleted', { id });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, id }));
          });

          server.middlewares.use('/api/video/', (req, res, next) => {
            if (req.method !== 'DELETE') return next();
            const id = decodeURIComponent((req.url || '').replace(/^\//, '').split('?')[0]);
            const localDb = readLocalDb();
            localDb.videos = localDb.videos.filter((v: any) => v.id !== id);
            localDb.deletedVideoIds = Array.from(new Set([...(localDb.deletedVideoIds || []), id])).slice(-500);
            writeLocalDb(localDb);
            devFeedCache = null;
            try {
              const safeId = path.basename(id).replace(/[^a-zA-Z0-9._-]/g, '');
              ['mp4', 'webm', 'mov', 'm4v', 'ogg'].forEach((ext) => {
                const cachedFile = path.join(uploadsDir, `stream_${safeId}.${ext}`);
                if (fs.existsSync(cachedFile)) fs.unlinkSync(cachedFile);
              });
            } catch {}
            broadcastSyncEvent('video_deleted', { id });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, id }));
          });

          server.middlewares.use('/api/feed', async (req, res) => {
            if (req.method !== 'GET') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            ensureFirestoreBroadcastWatcher();
            try {
              const reqUrl = new URL(req.url || '', 'http://localhost');
              const limitParam = parseInt(reqUrl.searchParams.get('limit') || '0', 10);
              const hasLimit = Number.isFinite(limitParam) && limitParam > 0;
              const now = Date.now();
              if (devFeedCache && now - devFeedCache.ts < 60000) {
                const d = devFeedCache.data;
                res.setHeader('Content-Type', 'application/json');
                res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
                res.end(JSON.stringify({
                  ...d,
                  photos: hasLimit ? d.photos.slice(0, limitParam) : d.photos,
                  videos: hasLimit ? d.videos.slice(0, limitParam) : d.videos,
                  privateVideos: hasLimit ? [] : d.privateVideos,
                }));
                return;
              }
              const localDb = readLocalDb();
              let cloudPhotos: any[] = [];
              let cloudVideos: any[] = [];
              let cloudPrivateVideos: any[] = [];
              let cloudBannerConfig: any = null;
              let cloudDeletedPhotos: string[] = [];
              let cloudDeletedVideos: string[] = [];
              try {
                const { getDocs, getDoc, doc, collection } = await import('firebase/firestore');
                const { db } = await import('./src/firebase.ts');
                const [pSnap, vSnap, pvSnap, bSnap, syncSnap] = await Promise.all([
                  getDocs(collection(db, 'photos')),
                  getDocs(collection(db, 'videos')),
                  getDocs(collection(db, 'privateVideos')),
                  getDoc(doc(db, 'settings', 'bannerConfig')),
                  getDoc(doc(db, 'settings', 'syncMeta')),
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
              } catch {}

              const deletedPhotoIds = Array.from(new Set([...(localDb.deletedPhotoIds || []), ...cloudDeletedPhotos]));
              const deletedVideoIds = Array.from(new Set([...(localDb.deletedVideoIds || []), ...cloudDeletedVideos]));
              const deletedPhotoSet = new Set(deletedPhotoIds);
              const deletedVideoSet = new Set(deletedVideoIds);

              const photoMap = new Map<string, any>();
              localDb.photos.forEach((p: any) => {
                if (!deletedPhotoSet.has(p.id)) photoMap.set(p.id, p);
              });
              cloudPhotos.forEach((p: any) => {
                if (!deletedPhotoSet.has(p.id)) photoMap.set(p.id, p);
              });

              const videoMap = new Map<string, any>();
              localDb.videos.forEach((v: any) => {
                if (!deletedVideoSet.has(v.id)) videoMap.set(v.id, v);
              });
              cloudVideos.forEach((v: any) => {
                if (!deletedVideoSet.has(v.id)) videoMap.set(v.id, v);
              });

              const photos = Array.from(photoMap.values()).filter((p: any) => {
                if (!p || !p.id) return false;
                if (p.imageUrl && p.imageUrl.startsWith('/uploads/')) {
                  return fs.existsSync(path.join(uploadsDir, path.basename(p.imageUrl.split('?')[0])));
                }
                return Boolean(p.imageUrl && !String(p.imageUrl).startsWith('blob:'));
              });
              photos.sort((a: any, b: any) => ((b.slotNumber || 0) - (a.slotNumber || 0)) || ((b.createdAtMs || 0) - (a.createdAtMs || 0)));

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
              videos.sort((a: any, b: any) => ((b.slotNumber || 0) - (a.slotNumber || 0)) || ((b.createdAtMs || 0) - (a.createdAtMs || 0)));

              const privateVideos = cloudPrivateVideos
                .filter((pv: any) => pv && pv.id && !deletedVideoSet.has(pv.id))
                .map((pv: any) => ({
                  ...pv,
                  gallery: pv.gallery || 'Global Adult',
                  galleries: Array.isArray(pv.galleries) ? pv.galleries : undefined,
                  coinPrice: typeof pv.coinPrice === 'number' ? pv.coinPrice : 50,
                  slotNumber: typeof pv.slotNumber === 'number' ? pv.slotNumber : 1,
                }));
              privateVideos.sort((a: any, b: any) => ((b.slotNumber || 0) - (a.slotNumber || 0)) || ((b.createdAtMs || 0) - (a.createdAtMs || 0)));

              // Cloud Firestore bannerConfig takes precedence over any older localDb copy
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
              devFeedCache = { ts: now, data: payload };

              res.setHeader('Content-Type', 'application/json');
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.end(JSON.stringify({
                ...payload,
                photos: hasLimit ? photos.slice(0, limitParam) : photos,
                videos: hasLimit ? videos.slice(0, limitParam) : videos,
                privateVideos: hasLimit ? [] : privateVideos,
              }));
            } catch (err: any) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify({ error: err?.message, photos: [], videos: [], privateVideos: [] }));
            }
          });
        },
        transformIndexHtml(html, ctx) {
          const reqUrl = (ctx?.originalUrl || ctx?.path || '/').split('?')[0];
          const sMatch = reqUrl.match(/^\/s\/([a-zA-Z0-9._-]+)/);
          const escapeAttr = (s: string) =>
            s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const envOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
          const publicOrigin =
            !envOrigin || envOrigin.includes('ais-dev-') || envOrigin.includes('ais-pre-')
              ? 'https://suzikacallpic-live.web.app'
              : envOrigin;

          if (reqUrl === '/imo' || reqUrl === '/imo/') {
            const imoUrl = `${publicOrigin}/imo`;
            const imoImg = `${publicOrigin}/link-preview-imo.jpg`;
            return html
              .replace(/<!-- CANONICAL_TAG -->|<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${imoUrl}" />`)
              .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${imoUrl}" />`)
              .replace(/<link rel="image_src" href="[^"]*" \/>/, `<link rel="image_src" href="${imoImg}" />`)
              .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${imoImg}" />`)
              .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${imoImg}" />`)
              .replace(/<meta property="og:image:width" content="[^"]*" \/>/, `<meta property="og:image:width" content="1200" />`)
              .replace(/<meta property="og:image:height" content="[^"]*" \/>/, `<meta property="og:image:height" content="630" />`)
              .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${imoImg}" />`)
              .replace(/"image":\s*"[^"]*"/, `"image": "${imoImg}"`);
          }

          if (sMatch && sMatch[1]) {
            const safeId = decodeURIComponent(sMatch[1]);
            let localList: any[] = [];
            try {
              const dbFile = path.resolve(rootDir, 'data/media_db.json');
              if (fs.existsSync(dbFile)) {
                const parsed = JSON.parse(fs.readFileSync(dbFile, 'utf-8'));
                if (Array.isArray(parsed?.previewLinks)) localList = parsed.previewLinks;
              }
            } catch {}
            const variant = localList.find((x: any) => x && x.id === safeId);
            if (variant) {
              const originPrefix = envOrigin || '';
              const rawImg = String(variant.imageUrl || '').trim();
              const ver = variant.createdAtMs ? `?v=${variant.createdAtMs}` : '';
              const ogImg = rawImg.startsWith('http://') || rawImg.startsWith('https://')
                ? rawImg
                : `${originPrefix}/api/og-preview/${encodeURIComponent(safeId)}.jpg${ver}`;
              const safeImg = escapeAttr(ogImg);
              let out = html
                .replace(/<!-- CANONICAL_TAG -->|<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${escapeAttr(`${originPrefix}/s/${safeId}`)}" />`)
                .replace(/<link rel="image_src" href="[^"]*" \/>/, `<link rel="image_src" href="${safeImg}" />`)
                .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${safeImg}" />`)
                .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${safeImg}" />`)
                .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${safeImg}" />`)
                .replace(/"image":\s*"[^"]*"/, `"image": "${safeImg}"`);
              if (variant.title) {
                const safeT = escapeAttr(String(variant.title));
                out = out
                  .replace(/<title>[^<]*<\/title>/, `<title>${safeT}</title>`)
                  .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${safeT}" />`)
                  .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${safeT}" />`);
              }
              if (variant.description) {
                const safeD = escapeAttr(String(variant.description));
                out = out
                  .replace(/<meta property="og:description"[\s\S]*?content="[^"]*"\s*\/>/, `<meta property="og:description" content="${safeD}" />`)
                  .replace(/<meta name="twitter:description"[\s\S]*?content="[^"]*"\s*\/>/, `<meta name="twitter:description" content="${safeD}" />`);
              }
              return out;
            }
          }

          if (!envOrigin || envOrigin.includes('ais-dev-')) return html;
          const ogImageAbs = `${envOrigin}/link-preview-v5.jpg`;
          return html
            .replace('<!-- CANONICAL_TAG -->', `<link rel="canonical" href="${envOrigin}/" />`)
            .replace(/<link rel="image_src" href="[^"]*" \/>/, `<link rel="image_src" href="${ogImageAbs}" />`)
            .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${ogImageAbs}" />`)
            .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${ogImageAbs}" />`)
            .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${ogImageAbs}" />`)
            .replace(/"image":\s*"[^"]*"/, `"image": "${ogImageAbs}"`);
        },
      },
      {
        name: 'sw-cache-version-stamp',
        async closeBundle() {
          const distSwPath = path.resolve(rootDir, 'dist/sw.js');
          try {
            if (fs.existsSync(distSwPath)) {
              const swContent = fs.readFileSync(distSwPath, 'utf-8');
              const stamped = swContent.replace(
                /const CACHE_NAME = ['"][^'"]+['"];/,
                `const CACHE_NAME = 'suzika-pwa-v32-${Date.now()}';`
              );
              fs.writeFileSync(distSwPath, stamped, 'utf-8');
            }
          } catch {}

          // Sync Admin-configured Link Preview (from Firestore or data/media_db.json) into dist for static Firebase Hosting
          try {
            let banner: Record<string, any> | null = null;
            try {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 4500);
              const res = await fetch(
                'https://firestore.googleapis.com/v1/projects/suzika-call-pic/databases/(default)/documents/settings/bannerConfig',
                { signal: controller.signal }
              );
              clearTimeout(timer);
              if (res.ok) {
                const json: any = await res.json();
                const fields = json?.fields || {};
                const out: Record<string, any> = {};
                for (const [k, v] of Object.entries<any>(fields)) {
                  if (v && typeof v === 'object') {
                    if ('stringValue' in v) out[k] = v.stringValue;
                    else if ('integerValue' in v) out[k] = Number(v.integerValue);
                    else if ('doubleValue' in v) out[k] = Number(v.doubleValue);
                  }
                }
                banner = out;
              }
            } catch {}

            if (!banner) {
              try {
                const mediaDbFile = path.resolve(rootDir, 'data/media_db.json');
                if (fs.existsSync(mediaDbFile)) {
                  const local = JSON.parse(fs.readFileSync(mediaDbFile, 'utf-8'));
                  if (local?.bannerConfig) banner = local.bannerConfig;
                }
              } catch {}
            }

            if (banner) {
              const imgUrl = String(banner.linkPreviewImageUrl || '').trim();
              const title = String(banner.linkPreviewTitle || '').trim();
              const desc = String(banner.linkPreviewDescription || '').trim();
              const rawVer = banner.linkPreviewUpdatedAt ? Number(banner.linkPreviewUpdatedAt) : 0;
              const ver = rawVer > 0 ? String(rawVer) : String(Date.now());
              const updatedIso = new Date(rawVer > 0 ? rawVer : Date.now()).toISOString();

              let publicOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
              if (!publicOrigin || publicOrigin.includes('ais-dev-') || publicOrigin.includes('ais-pre-')) {
                const cfgShare = String(banner.customShareUrl || '').trim();
                try {
                  const parsedOrigin = new URL(cfgShare).origin;
                  if (parsedOrigin && !parsedOrigin.includes('ais-dev-') && !parsedOrigin.includes('ais-pre-')) {
                    publicOrigin = parsedOrigin;
                  }
                } catch {}
              }
              if (!publicOrigin || publicOrigin.includes('ais-dev-') || publicOrigin.includes('ais-pre-')) {
                publicOrigin = 'https://suzikacallpic-live.web.app';
              }

              const distPreviewPath = path.resolve(rootDir, 'dist/link-preview-v5.jpg');
              const distIndexPath = path.resolve(rootDir, 'dist/index.html');
              let finalOgImageUrl = `${publicOrigin}/link-preview-v5.jpg?v=${ver}`;

              if (imgUrl.startsWith('data:image/')) {
                const m = imgUrl.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
                if (m) {
                  const rawSubtype = m[1].toLowerCase();
                  const ext = rawSubtype === 'png' ? 'png' : rawSubtype === 'webp' ? 'webp' : 'jpg';
                  const imgBuf = Buffer.from(m[2], 'base64');
                  fs.writeFileSync(distPreviewPath, imgBuf);
                  const versionedFilename = `link-preview-${ver}.${ext}`;
                  fs.writeFileSync(path.resolve(rootDir, 'dist', versionedFilename), imgBuf);
                  finalOgImageUrl = `${publicOrigin}/${versionedFilename}`;
                }
              } else if (imgUrl && (imgUrl.startsWith('http://') || imgUrl.startsWith('https://'))) {
                finalOgImageUrl = imgUrl;
              }

              if (fs.existsSync(distIndexPath)) {
                let html = fs.readFileSync(distIndexPath, 'utf-8');
                const escapeAttr = (s: string) =>
                  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const safeImg = escapeAttr(finalOgImageUrl);
                html = html
                  .replace(/<!-- CANONICAL_TAG -->|<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${escapeAttr(`${publicOrigin}/`)}" />`)
                  .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${escapeAttr(`${publicOrigin}/`)}" />`)
                  .replace(/<meta property="og:updated_time" content="[^"]*" \/>/, `<meta property="og:updated_time" content="${updatedIso}" />`)
                  .replace(/<link rel="image_src" href="[^"]*" \/>/, `<link rel="image_src" href="${safeImg}" />`)
                  .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${safeImg}" />`)
                  .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${safeImg}" />`)
                  .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${safeImg}" />`)
                  .replace(/"image":\s*"[^"]*"/, `"image": "${safeImg}"`);

                if (title) {
                  const safeT = escapeAttr(title);
                  html = html
                    .replace(/<title>[^<]*<\/title>/, `<title>${safeT}</title>`)
                    .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${safeT}" />`)
                    .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${safeT}" />`);
                }
                if (desc) {
                  const safeD = escapeAttr(desc);
                  html = html
                    .replace(/<meta property="og:description"[\s\S]*?content="[^"]*"\s*\/>/, `<meta property="og:description" content="${safeD}" />`)
                    .replace(/<meta name="twitter:description"[\s\S]*?content="[^"]*"\s*\/>/, `<meta name="twitter:description" content="${safeD}" />`);
                }
                fs.writeFileSync(distIndexPath, html, 'utf-8');
                console.log(`[SUZIKA Build] Synced static OG preview image -> ${finalOgImageUrl}`);
              }
            }

            // Generate static IMO-optimized share HTML (dist/imo.html) with 1200x630 landscape preview & matching og:url
            const distIndexPath = path.resolve(rootDir, 'dist/index.html');
            if (fs.existsSync(distIndexPath)) {
              const baseHtml = fs.readFileSync(distIndexPath, 'utf-8');
              let imoOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
              if (!imoOrigin || imoOrigin.includes('ais-dev-') || imoOrigin.includes('ais-pre-')) {
                try {
                  if (banner?.customShareUrl) {
                    const u = new URL(String(banner.customShareUrl).trim());
                    if (u.origin && !u.origin.includes('ais-dev-') && !u.origin.includes('ais-pre-')) {
                      imoOrigin = u.origin;
                    }
                  }
                } catch {}
              }
              if (!imoOrigin || imoOrigin.includes('ais-dev-') || imoOrigin.includes('ais-pre-')) {
                imoOrigin = 'https://suzikacallpic-live.web.app';
              }
              const imoUrl = `${imoOrigin}/imo`;
              const imoImgUrl = `${imoOrigin}/link-preview-imo.jpg`;
              const imoHtml = baseHtml
                .replace(/<!-- CANONICAL_TAG -->|<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${imoUrl}" />`)
                .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${imoUrl}" />`)
                .replace(/<link rel="image_src" href="[^"]*" \/>/, `<link rel="image_src" href="${imoImgUrl}" />`)
                .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${imoImgUrl}" />`)
                .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${imoImgUrl}" />`)
                .replace(/<meta property="og:image:width" content="[^"]*" \/>/, `<meta property="og:image:width" content="1200" />`)
                .replace(/<meta property="og:image:height" content="[^"]*" \/>/, `<meta property="og:image:height" content="630" />`)
                .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${imoImgUrl}" />`)
                .replace(/"image":\s*"[^"]*"/, `"image": "${imoImgUrl}"`);
              fs.writeFileSync(path.resolve(rootDir, 'dist/imo.html'), imoHtml, 'utf-8');
              console.log(`[SUZIKA Build] Generated dedicated IMO preview page -> ${imoUrl} (${imoImgUrl})`);
            }

            // Generate per-link static HTML & OG images under dist/s/<id>/index.html for Firebase Hosting
            if (fs.existsSync(distIndexPath)) {
              const baseHtml = fs.readFileSync(distIndexPath, 'utf-8');
              const variantMap = new Map<string, any>();
              try {
                const mediaDbFile = path.resolve(rootDir, 'data/media_db.json');
                if (fs.existsSync(mediaDbFile)) {
                  const local = JSON.parse(fs.readFileSync(mediaDbFile, 'utf-8'));
                  if (Array.isArray(local?.previewLinks)) {
                    local.previewLinks.forEach((pv: any) => {
                      if (pv && pv.id) variantMap.set(pv.id, pv);
                    });
                  }
                }
              } catch {}
              try {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 4500);
                const res = await fetch(
                  'https://firestore.googleapis.com/v1/projects/suzika-call-pic/databases/(default)/documents/linkPreviews?pageSize=100',
                  { signal: controller.signal }
                );
                clearTimeout(timer);
                if (res.ok) {
                  const json: any = await res.json();
                  const docs = Array.isArray(json?.documents) ? json.documents : [];
                  for (const d of docs) {
                    const f = d?.fields || {};
                    const out: Record<string, any> = {};
                    for (const [k, v] of Object.entries<any>(f)) {
                      if (v && typeof v === 'object') {
                        if ('stringValue' in v) out[k] = v.stringValue;
                        else if ('integerValue' in v) out[k] = Number(v.integerValue);
                        else if ('doubleValue' in v) out[k] = Number(v.doubleValue);
                      }
                    }
                    if (!out.id && typeof d?.name === 'string') out.id = d.name.split('/').pop();
                    if (out.id) variantMap.set(out.id, out);
                  }
                }
              } catch {}

              let publicOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
              if (!publicOrigin || publicOrigin.includes('ais-dev-') || publicOrigin.includes('ais-pre-')) {
                try {
                  const mediaDbFile = path.resolve(rootDir, 'data/media_db.json');
                  if (fs.existsSync(mediaDbFile)) {
                    const local = JSON.parse(fs.readFileSync(mediaDbFile, 'utf-8'));
                    const cfgShare = String(local?.bannerConfig?.customShareUrl || '').trim();
                    const parsedOrigin = cfgShare ? new URL(cfgShare).origin : '';
                    if (parsedOrigin && !parsedOrigin.includes('ais-dev-') && !parsedOrigin.includes('ais-pre-')) {
                      publicOrigin = parsedOrigin;
                    }
                  }
                } catch {}
              }
              if (!publicOrigin || publicOrigin.includes('ais-dev-') || publicOrigin.includes('ais-pre-')) {
                publicOrigin = 'https://suzikacallpic-live.web.app';
              }
              const escapeAttr = (s: string) =>
                s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

              for (const [vid, v] of variantMap.entries()) {
                const safeId = String(vid).replace(/[^a-zA-Z0-9._-]/g, '');
                if (!safeId) continue;
                const vImg = String(v?.imageUrl || '').trim();
                let ogUrl = `${publicOrigin}/link-preview-v5.jpg`;
                if (vImg.startsWith('data:image/')) {
                  const m = vImg.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
                  if (m) {
                    const sub = m[1].toLowerCase();
                    const ext = sub === 'png' ? 'png' : sub === 'webp' ? 'webp' : 'jpg';
                    const filename = `og-p-${safeId}.${ext}`;
                    fs.writeFileSync(path.resolve(rootDir, 'dist', filename), Buffer.from(m[2], 'base64'));
                    ogUrl = `${publicOrigin}/${filename}`;
                  }
                } else if (vImg.startsWith('http://') || vImg.startsWith('https://')) {
                  ogUrl = vImg;
                }

                const safeImg = escapeAttr(ogUrl);
                let vHtml = baseHtml
                  .replace(/<!-- CANONICAL_TAG -->|<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${escapeAttr(`${publicOrigin}/s/${safeId}`)}" />`)
                  .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${escapeAttr(`${publicOrigin}/s/${safeId}`)}" />`)
                  .replace(/<link rel="image_src" href="[^"]*" \/>/, `<link rel="image_src" href="${safeImg}" />`)
                  .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${safeImg}" />`)
                  .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${safeImg}" />`)
                  .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${safeImg}" />`)
                  .replace(/"image":\s*"[^"]*"/, `"image": "${safeImg}"`);

                const vTitle = String(v?.title || '').trim();
                if (vTitle) {
                  const safeT = escapeAttr(vTitle);
                  vHtml = vHtml
                    .replace(/<title>[^<]*<\/title>/, `<title>${safeT}</title>`)
                    .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${safeT}" />`)
                    .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${safeT}" />`);
                }
                const vDesc = String(v?.description || '').trim();
                if (vDesc) {
                  const safeD = escapeAttr(vDesc);
                  vHtml = vHtml
                    .replace(/<meta property="og:description"[\s\S]*?content="[^"]*"\s*\/>/, `<meta property="og:description" content="${safeD}" />`)
                    .replace(/<meta name="twitter:description"[\s\S]*?content="[^"]*"\s*\/>/, `<meta name="twitter:description" content="${safeD}" />`);
                }

                const outDir = path.resolve(rootDir, 'dist/s', safeId);
                fs.mkdirSync(outDir, { recursive: true });
                fs.writeFileSync(path.join(outDir, 'index.html'), vHtml, 'utf-8');
              }
              if (variantMap.size > 0) {
                console.log(`[SUZIKA Build] Generated ${variantMap.size} static per-picture share pages under dist/s/<id>/`);
              }
            }
          } catch {}
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lucide-react') || id.includes('node_modules/motion')) {
              return 'vendor-ui';
            }
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
