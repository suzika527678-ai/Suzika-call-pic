import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { FeaturedAppLinkConfig, PhotoItem } from '../types';
import {
  ADMIN_AUTHORIZED_EMAIL,
  auth,
  googleProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from '../firebase';
import { compressImageFile } from '../utils/imageCompressor';
import { soundFX } from '../utils/audio';
import {
  DEFAULT_FEATURED_APP_LINK,
  buildDefaultFeaturedPreview,
  extractDomainLabel,
  isSafeImageSource,
  normalizeSafeHttpUrl,
} from '../utils/safeUrl';
import { fetchFeaturedLinkMetadata } from '../utils/featuredLinkPreview';
import { FeaturedAppLinkCard } from './FeaturedAppLinkCard';

interface AdminFeaturedAppLinkManagerProps {
  featuredAppLink: FeaturedAppLinkConfig;
  onUpdateFeaturedAppLink: (
    next: FeaturedAppLinkConfig
  ) => Promise<{ ok: boolean; error?: string }>;
  photos?: PhotoItem[];
  backendApiOrigin?: string;
}

export const AdminFeaturedAppLinkManager: React.FC<AdminFeaturedAppLinkManagerProps> = ({
  featuredAppLink,
  onUpdateFeaturedAppLink,
  photos = [],
  backendApiOrigin,
}) => {
  const [urlInput, setUrlInput] = useState(featuredAppLink.url || '');
  const [titleInput, setTitleInput] = useState(featuredAppLink.title || '');
  const [descInput, setDescInput] = useState(featuredAppLink.description || '');
  const [imageUrlInput, setImageUrlInput] = useState(featuredAppLink.imageUrl || '');
  const [buttonTextInput, setButtonTextInput] = useState(
    featuredAppLink.buttonText || 'Visit Now'
  );
  const [enabled, setEnabled] = useState<boolean>(featuredAppLink.enabled !== false);
  const [autoMeta, setAutoMeta] = useState<{
    title?: string;
    description?: string;
    imageUrl?: string;
    domain?: string;
  }>({
    title: featuredAppLink.autoFetchedTitle,
    description: featuredAppLink.autoFetchedDescription,
    imageUrl: featuredAppLink.autoFetchedImageUrl,
    domain: featuredAppLink.autoFetchedDomain,
  });

  const [isFetchingMeta, setIsFetchingMeta] = useState(false);
  const [isUploadingImg, setIsUploadingImg] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );
  const [fbUser, setFbUser] = useState<User | null>(() => auth.currentUser);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
    });
    return () => unsub();
  }, []);

  // Sync local draft when authoritative server snapshot updates updatedAtMs
  const lastSyncedTsRef = useRef<number>(featuredAppLink.updatedAtMs || 0);
  useEffect(() => {
    const incomingTs = featuredAppLink.updatedAtMs || 0;
    if (incomingTs > lastSyncedTsRef.current) {
      lastSyncedTsRef.current = incomingTs;
      setUrlInput(featuredAppLink.url || '');
      setTitleInput(featuredAppLink.title || '');
      setDescInput(featuredAppLink.description || '');
      setImageUrlInput(featuredAppLink.imageUrl || '');
      setButtonTextInput(featuredAppLink.buttonText || 'Visit Now');
      setEnabled(featuredAppLink.enabled !== false);
      setAutoMeta({
        title: featuredAppLink.autoFetchedTitle,
        description: featuredAppLink.autoFetchedDescription,
        imageUrl: featuredAppLink.autoFetchedImageUrl,
        domain: featuredAppLink.autoFetchedDomain,
      });
    }
  }, [featuredAppLink]);

  const showNotice = (type: 'success' | 'error' | 'info', text: string) => {
    setNotice({ type, text });
    if (type !== 'error') {
      window.setTimeout(() => {
        setNotice((curr) => (curr?.text === text ? null : curr));
      }, 4500);
    }
  };

  const handleGoogleAdminAuth = async () => {
    soundFX.playPop();
    try {
      setIsSigningIn(true);
      const res = await signInWithPopup(auth, googleProvider);
      const signedEmail = (res.user?.email || '').toLowerCase();
      if (signedEmail !== ADMIN_AUTHORIZED_EMAIL.toLowerCase()) {
        showNotice(
          'error',
          `Warning: Please sign in with the authorized Admin email (${ADMIN_AUTHORIZED_EMAIL}). Current account: ${signedEmail || 'Unknown'}`
        );
      } else {
        soundFX.playSuccess();
        showNotice('success', `✓ Firebase Admin verified (${res.user.email})`);
      }
    } catch (err: any) {
      showNotice(
        'error',
        err?.message || 'Google Sign-In could not be completed (allow popups and try again).'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    soundFX.playPop();
    await signOut(auth).catch(() => {});
    showNotice('info', 'Signed out from Firebase Admin Google session.');
  };

  const handleFetchMetadata = async () => {
    const normalized = normalizeSafeHttpUrl(urlInput);
    if (!normalized) {
      showNotice('error', 'Please enter a valid HTTP or HTTPS website URL (e.g., https://example.com).');
      return;
    }

    soundFX.playPop();
    setIsFetchingMeta(true);
    try {
      const meta = await fetchFeaturedLinkMetadata(normalized, backendApiOrigin);
      if (!meta.ok) {
        showNotice('error', meta.error || 'Could not fetch link preview metadata.');
        return;
      }

      setUrlInput(meta.url);
      setAutoMeta({
        title: meta.title,
        description: meta.description,
        imageUrl: meta.imageUrl,
        domain: meta.domain,
      });

      const prevAutoTitle = autoMeta.title || DEFAULT_FEATURED_APP_LINK.title;
      const prevAutoDesc = autoMeta.description || DEFAULT_FEATURED_APP_LINK.description;
      const prevAutoImg = autoMeta.imageUrl || DEFAULT_FEATURED_APP_LINK.imageUrl;

      if (!titleInput.trim() || titleInput.trim() === prevAutoTitle) {
        setTitleInput(meta.title);
      }
      if (!descInput.trim() || descInput.trim() === prevAutoDesc) {
        setDescInput(meta.description);
      }
      if (!imageUrlInput.trim() || imageUrlInput.trim() === prevAutoImg) {
        if (meta.imageUrl) setImageUrlInput(meta.imageUrl);
      }

      soundFX.playSuccess();
      if (meta.usedFallback) {
        showNotice(
          'info',
          `No Open Graph metadata found on this site — generated a clean default preview (${meta.domain}). You can customize the title, description, or thumbnail below.`
        );
      } else {
        showNotice('success', `✓ Auto-fetched title, description, and preview image from "${meta.domain}"!`);
      }
    } finally {
      setIsFetchingMeta(false);
    }
  };

  const handleThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploadingImg(true);
      const compressed = await compressImageFile(file, 480, 0.86);
      if (!isSafeImageSource(compressed)) {
        showNotice('error', 'Unsupported image format. Please use PNG, JPG, or WebP.');
        return;
      }
      setImageUrlInput(compressed);
      soundFX.playSuccess();
      showNotice('success', '✓ Thumbnail image uploaded and optimized. Click Save to publish.');
    } catch {
      showNotice('error', 'Could not process this image. Please try another file.');
    } finally {
      setIsUploadingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const buildDraftPayload = (overrideEnabled?: boolean): FeaturedAppLinkConfig | null => {
    const safeUrl = normalizeSafeHttpUrl(urlInput);
    if (!safeUrl) {
      showNotice('error', 'Only safe HTTP or HTTPS links are allowed (e.g., https://example.com).');
      return null;
    }

    const trimmedImg = imageUrlInput.trim();
    if (trimmedImg && !isSafeImageSource(trimmedImg)) {
      showNotice('error', 'Invalid thumbnail URL. Please enter a valid HTTPS image URL or upload an image.');
      return null;
    }

    const domain = extractDomainLabel(safeUrl);
    const fallback = buildDefaultFeaturedPreview(safeUrl);
    const finalTitle = titleInput.trim() || autoMeta.title || fallback.title;
    const finalDesc = descInput.trim() || autoMeta.description || fallback.description;
    const finalImg = trimmedImg || autoMeta.imageUrl || '';

    return {
      url: safeUrl,
      title: finalTitle.slice(0, 140),
      description: finalDesc.slice(0, 300),
      imageUrl: finalImg,
      buttonText: (buttonTextInput.trim() || 'Visit Now').slice(0, 32),
      enabled: overrideEnabled !== undefined ? overrideEnabled : enabled,
      autoFetchedTitle: autoMeta.title,
      autoFetchedDescription: autoMeta.description,
      autoFetchedImageUrl: autoMeta.imageUrl,
      autoFetchedDomain: domain,
      updatedAtMs: Date.now(),
      updatedByEmail: fbUser?.email || ADMIN_AUTHORIZED_EMAIL,
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = buildDraftPayload();
    if (!payload) return;

    setIsSaving(true);
    try {
      const res = await onUpdateFeaturedAppLink(payload);
      if (res.ok) {
        lastSyncedTsRef.current = payload.updatedAtMs || Date.now();
        setUrlInput(payload.url);
        setTitleInput(payload.title);
        setDescInput(payload.description);
        setImageUrlInput(payload.imageUrl);
        soundFX.playSuccess();
        showNotice(
          'success',
          '✓ Featured App / Profile Link saved! All users will see this update live on their Profile page.'
        );
      } else {
        const errText = String(res.error || '');
        if (errText.toLowerCase().includes('permission') || errText.includes('403')) {
          showNotice(
            'error',
            `Firestore Permission Denied: Please click "Verify Admin Google Account" above and sign in with ${ADMIN_AUTHORIZED_EMAIL}.`
          );
        } else {
          showNotice('error', errText || 'Failed to save settings. Please try again.');
        }
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleEnabled = async () => {
    const nextEnabled = !enabled;
    setEnabled(nextEnabled);
    soundFX.playPop();
    const payload = buildDraftPayload(nextEnabled);
    if (!payload) return;
    const res = await onUpdateFeaturedAppLink(payload);
    if (res.ok) {
      lastSyncedTsRef.current = payload.updatedAtMs || Date.now();
      showNotice(
        'success',
        nextEnabled
          ? '✓ Featured Card enabled and visible to all users.'
          : '✓ Featured Card disabled (hidden from users).'
      );
    } else if (res.error) {
      showNotice('error', res.error);
    }
  };

  const handleResetDefault = async () => {
    soundFX.playPop();
    const resetPayload: FeaturedAppLinkConfig = {
      ...DEFAULT_FEATURED_APP_LINK,
      updatedAtMs: Date.now(),
      updatedByEmail: fbUser?.email || ADMIN_AUTHORIZED_EMAIL,
    };
    setUrlInput(resetPayload.url);
    setTitleInput(resetPayload.title);
    setDescInput(resetPayload.description);
    setImageUrlInput(resetPayload.imageUrl);
    setButtonTextInput(resetPayload.buttonText);
    setEnabled(true);
    setAutoMeta({ domain: resetPayload.autoFetchedDomain });
    const res = await onUpdateFeaturedAppLink(resetPayload);
    if (res.ok) {
      lastSyncedTsRef.current = resetPayload.updatedAtMs || Date.now();
      soundFX.playSuccess();
      showNotice('success', '✓ Default Featured Link restored and saved.');
    }
  };

  const previewDraft: FeaturedAppLinkConfig = {
    url: normalizeSafeHttpUrl(urlInput) || DEFAULT_FEATURED_APP_LINK.url,
    title: titleInput.trim() || autoMeta.title || buildDefaultFeaturedPreview(urlInput || DEFAULT_FEATURED_APP_LINK.url).title,
    description:
      descInput.trim() ||
      autoMeta.description ||
      buildDefaultFeaturedPreview(urlInput || DEFAULT_FEATURED_APP_LINK.url).description,
    imageUrl: isSafeImageSource(imageUrlInput) ? imageUrlInput.trim() : autoMeta.imageUrl || '',
    buttonText: buttonTextInput.trim() || 'Visit Now',
    enabled,
    autoFetchedDomain: extractDomainLabel(urlInput) || autoMeta.domain,
  };

  const isVerifiedAdminEmail =
    Boolean(fbUser?.email) &&
    fbUser!.email!.toLowerCase() === ADMIN_AUTHORIZED_EMAIL.toLowerCase();

  return (
    <div className="space-y-5 animate-in fade-in">
      {/* Header Card */}
      <div className="p-5 sm:p-6 rounded-3xl bg-[#111522] border border-[#ff35bb]/35 shadow-2xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#252a3d]">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] flex items-center justify-center text-white shadow-lg shadow-[#ff35bb]/25 shrink-0">
              <ExternalLink className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-black text-lg text-white">
                Featured App / Profile Link Settings
              </h2>
              <p className="text-xs text-[#9da4b8]">
                Control the Featured Link Card on the Profile page. Saving updates live for all users without redeploying.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleEnabled}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition-all shrink-0 self-start sm:self-auto ${
              enabled
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30'
                : 'bg-rose-500/15 border-rose-500/35 text-rose-300 hover:bg-rose-500/25'
            }`}
          >
            {enabled ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            <span>{enabled ? 'Card Visible (ON)' : 'Card Hidden (OFF)'}</span>
          </button>
        </div>

        {/* Firebase Admin Auth Verification Strip */}
        <div className="p-3.5 rounded-2xl bg-[#0b0e18] border border-[#252a3d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            {isVerifiedAdminEmail ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            )}
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                {isVerifiedAdminEmail
                  ? `Firebase Admin Verified: ${fbUser?.email}`
                  : fbUser?.email
                  ? `Signed in as ${fbUser.email} (Not Admin)`
                  : 'Firebase Admin Auth (Firestore Rules Security)'}
              </div>
              <p className="text-[11px] text-[#9da4b8]">
                {isVerifiedAdminEmail
                  ? 'Admin-only write permissions are active and verified.'
                  : `Verify with ${ADMIN_AUTHORIZED_EMAIL} to save changes under protected Firestore rules.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {fbUser ? (
              <button
                type="button"
                onClick={handleGoogleSignOut}
                className="px-3 py-1.5 rounded-xl bg-[#181e34] hover:bg-[#232b49] border border-[#2f3859] text-xs font-semibold text-[#d5cce7] flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGoogleAdminAuth}
                disabled={isSigningIn}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#00d2ff]/20 to-[#8b4dff]/25 hover:brightness-110 border border-[#00d2ff]/45 text-xs font-bold text-[#7ce8ff] flex items-center gap-1.5 disabled:opacity-60"
              >
                {isSigningIn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>Verify Admin Google Account</span>
              </button>
            )}
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSave} className="space-y-4">
          {/* External URL + Auto Fetch */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#d5cce7]">
              External Website, App, or Profile URL (HTTP / HTTPS Only) *
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <Globe className="w-4 h-4 text-[#00d2ff] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  required
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com or profile/app URL..."
                  className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl pl-9 pr-3 py-2.5 text-xs text-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleFetchMetadata}
                disabled={isFetchingMeta || !urlInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-[#181f38] hover:bg-[#232c4d] border border-[#00d2ff]/40 text-xs font-bold text-[#7ce8ff] flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {isFetchingMeta ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{isFetchingMeta ? 'Fetching...' : 'Fetch Preview'}</span>
              </button>
            </div>
            {autoMeta.domain && (
              <p className="text-[11px] text-[#9da4b8]">
                Auto metadata domain: <span className="text-[#00d2ff]">{autoMeta.domain}</span>
                {autoMeta.title ? ` · "${autoMeta.title}"` : ''}
              </p>
            )}
          </div>

          {/* Custom Title & Button Label */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-bold text-[#d5cce7]">
                Custom App / Profile Title
              </label>
              <input
                type="text"
                maxLength={140}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder={autoMeta.title || 'Enter app or profile title...'}
                className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#d5cce7]">
                Button Label
              </label>
              <input
                type="text"
                maxLength={32}
                value={buttonTextInput}
                onChange={(e) => setButtonTextInput(e.target.value)}
                placeholder="Visit Now"
                className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none"
              />
            </div>
          </div>

          {/* Short Description */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#d5cce7]">
              Short Description
            </label>
            <textarea
              rows={2}
              maxLength={300}
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              placeholder={autoMeta.description || 'Write a short, engaging description...'}
              className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl p-3 text-xs text-white focus:outline-none"
            />
          </div>

          {/* Thumbnail Image URL or Upload */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#d5cce7]">
              Thumbnail Image URL or Upload Image
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <ImageIcon className="w-4 h-4 text-[#ff70cf] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={imageUrlInput}
                  onChange={(e) => setImageUrlInput(e.target.value)}
                  placeholder="https://... (Thumbnail image URL)"
                  className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl pl-9 pr-3 py-2.5 text-xs text-white focus:outline-none"
                />
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleThumbnailUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingImg}
                className="px-4 py-2.5 rounded-xl bg-[#181f38] hover:bg-[#232c4d] border border-[#ff35bb]/40 text-xs font-bold text-[#ff8ce4] flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {isUploadingImg ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{isUploadingImg ? 'Uploading...' : 'Upload Image'}</span>
              </button>
              {imageUrlInput && (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    setImageUrlInput('');
                  }}
                  className="px-3 py-2.5 rounded-xl bg-[#151929] hover:bg-[#1f253d] border border-[#252a3d] text-xs font-semibold text-[#9da4b8]"
                >
                  Clear
                </button>
              )}
            </div>

            {photos.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pt-1 pb-1">
                <span className="text-[11px] text-[#9da4b8] shrink-0">Choose from Gallery:</span>
                {photos.slice(0, 8).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setImageUrlInput(p.imageUrl);
                    }}
                    className={`w-10 h-10 rounded-xl overflow-hidden border-2 shrink-0 transition-transform hover:scale-105 ${
                      imageUrlInput === p.imageUrl ? 'border-[#ff35bb]' : 'border-[#252a3d]'
                    }`}
                    title={p.title}
                  >
                    <img
                      src={p.imageUrl}
                      alt={p.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Live Preview Box */}
          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#ff35bb]" />
                <span>Live User Profile Preview</span>
              </span>
              <span className="text-[11px] text-[#9da4b8]">
                {enabled ? 'Visible to Users' : 'Currently Hidden'}
              </span>
            </div>
            <div className={!enabled ? 'opacity-50' : ''}>
              <FeaturedAppLinkCard config={previewDraft} previewMode />
            </div>
          </div>

          {/* Notice */}
          {notice && (
            <div
              className={`p-3 rounded-xl text-xs border ${
                notice.type === 'success'
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : notice.type === 'error'
                  ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                  : 'bg-[#00d2ff]/12 border-[#00d2ff]/35 text-[#8ceaff]'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleResetDefault}
              className="px-4 py-2.5 rounded-xl bg-[#151a2d] hover:bg-[#1e253f] border border-[#252a3d] text-xs font-semibold text-[#9da4b8] hover:text-white flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>

            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] text-white text-xs sm:text-sm font-black shadow-lg shadow-[#ff35bb]/25 hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{isSaving ? 'Saving...' : 'Save & Publish Featured Link'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
