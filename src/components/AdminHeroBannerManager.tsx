import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit3,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Megaphone,
  Pause,
  Play,
  Plus,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AppBannerConfig,
  HeroPromoKind,
  HeroPromoSlide,
  HeroPromoTargetType,
} from '../types';
import { HeroDynamicBanner } from './HeroDynamicBanner';
import { compressImageFile } from '../utils/imageCompressor';
import { soundFX } from '../utils/audio';

interface AdminHeroBannerManagerProps {
  tempBanner: AppBannerConfig;
  setTempBanner: React.Dispatch<React.SetStateAction<AppBannerConfig>>;
  onUpdateBannerConfig: (config: AppBannerConfig) => void;
  photosCount: number;
  onNotifySaved?: () => void;
}

export const AdminHeroBannerManager: React.FC<AdminHeroBannerManagerProps> = ({
  tempBanner,
  setTempBanner,
  onUpdateBannerConfig,
  photosCount,
  onNotifySaved,
}) => {
  const slides: HeroPromoSlide[] = Array.isArray(tempBanner.heroPromotions)
    ? tempBanner.heroPromotions
    : [];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [kind, setKind] = useState<HeroPromoKind>('app_promotion');
  const [targetType, setTargetType] = useState<HeroPromoTargetType>('android_app');
  const [imageUrl, setImageUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [destinationUrl, setDestinationUrl] = useState('');
  const [buttonText, setButtonText] = useState('Download App');
  const [enabled, setEnabled] = useState(true);
  const [isUploadingImg, setIsUploadingImg] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const commitBannerUpdate = (nextConfig: AppBannerConfig, message?: string) => {
    const stamped: AppBannerConfig = {
      ...nextConfig,
      updatedAtMs: Date.now(),
    };
    setTempBanner(stamped);
    onUpdateBannerConfig(stamped);
    onNotifySaved?.();
    if (message) {
      setFormMsg({ type: 'ok', text: message });
      window.setTimeout(() => setFormMsg(null), 3200);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setKind('app_promotion');
    setTargetType('android_app');
    setImageUrl('');
    setTitle('');
    setDescription('');
    setDestinationUrl('');
    setButtonText('Download App');
    setEnabled(true);
  };

  const handleSelectEdit = (slide: HeroPromoSlide) => {
    soundFX.playPop();
    setEditingId(slide.id);
    setKind(slide.kind || 'app_promotion');
    setTargetType(slide.targetType || 'android_app');
    setImageUrl(slide.imageUrl || '');
    setTitle(slide.title || '');
    setDescription(slide.description || '');
    setDestinationUrl(slide.destinationUrl || '');
    setButtonText(slide.buttonText || '');
    setEnabled(slide.enabled !== false);
    setFormMsg(null);
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingImg(true);
    setFormMsg(null);
    try {
      const compactDataUrl = await compressImageFile(file, 720, 0.78);
      setImageUrl(compactDataUrl);
      soundFX.playSuccess();
    } catch {
      setFormMsg({ type: 'err', text: 'Failed to process image — please provide a valid image file or URL.' });
    } finally {
      setIsUploadingImg(false);
    }
  };

  const handleSaveSlide = () => {
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const cleanImg = imageUrl.trim();
    const cleanUrl = destinationUrl.trim();
    const cleanBtn =
      buttonText.trim() ||
      (kind === 'advertisement'
        ? 'Learn More'
        : targetType === 'android_app'
        ? 'Install from Play Store'
        : 'Visit Website');

    if (!cleanTitle && !cleanImg) {
      setFormMsg({ type: 'err', text: 'Please enter at least a Title or an Image.' });
      return;
    }

    soundFX.playSuccess();

    if (editingId) {
      const updatedSlides = slides.map((s) =>
        s.id === editingId
          ? {
              ...s,
              kind,
              targetType,
              imageUrl: cleanImg,
              title: cleanTitle,
              description: cleanDesc,
              destinationUrl: cleanUrl,
              buttonText: cleanBtn,
              enabled,
            }
          : s
      );
      commitBannerUpdate(
        { ...tempBanner, heroPromotions: updatedSlides },
        '✓ Slide updated and live synced!'
      );
      resetForm();
      return;
    }

    const newSlide: HeroPromoSlide = {
      id: `hero-slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      targetType,
      imageUrl: cleanImg,
      title: cleanTitle,
      description: cleanDesc,
      destinationUrl: cleanUrl,
      buttonText: cleanBtn,
      enabled,
      createdAtMs: Date.now(),
    };

    commitBannerUpdate(
      { ...tempBanner, heroPromotions: [...slides, newSlide] },
      '✓ New Ad / Promotion added to Home Hero Banner!'
    );
    resetForm();
  };

  const handleToggleSlideEnabled = (id: string) => {
    soundFX.playPop();
    const updatedSlides = slides.map((s) =>
      s.id === id ? { ...s, enabled: s.enabled === false ? true : false } : s
    );
    commitBannerUpdate(
      { ...tempBanner, heroPromotions: updatedSlides },
      '✓ Slide status updated.'
    );
  };

  const handleMoveSlide = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= slides.length) return;
    soundFX.playPop();
    const next = [...slides];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    commitBannerUpdate({ ...tempBanner, heroPromotions: next });
  };

  const handleDeleteSlide = (id: string) => {
    soundFX.playPop();
    const updatedSlides = slides.filter((s) => s.id !== id);
    if (editingId === id) resetForm();
    commitBannerUpdate(
      { ...tempBanner, heroPromotions: updatedSlides },
      '✓ Slide deleted.'
    );
  };

  return (
    <div className="p-4 sm:p-5 rounded-3xl bg-[#111522] border border-[#ff35bb]/35 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#ff35bb]" />
            <h2 className="font-display font-bold text-base text-white">
              Home Hero Dynamic Ad &amp; App Promotion Manager
            </h2>
          </div>
          <p className="text-[11px] text-[#9da4b8] mt-0.5">
            Run your own advertisements, promote an Android App (Play Store) or Website, or connect an Ad Network slot inside the Home Hero Banner. Multiple active slides automatically run as a carousel.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            soundFX.playSuccess();
            commitBannerUpdate(tempBanner, '✓ Hero Banner settings saved live!');
          }}
          className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md hover:opacity-95 transition-opacity"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save Live</span>
        </button>
      </div>

      {/* Live Preview */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[#9da4b8]">
          <span className="font-bold text-[#00d2ff]">Live Home Hero Banner Preview (Exact Width &amp; Height):</span>
          <span>Active Slides: {slides.filter((s) => s.enabled !== false).length}</span>
        </div>
        <HeroDynamicBanner
          bannerConfig={tempBanner}
          photosCount={photosCount}
          onNavigateTab={() => {}}
          isAdminPreview
        />
      </div>

      {/* Priority Mode & Slider Speed */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[#0b0e18] border border-[#252a3d]">
        <div>
          <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
            Banner Display Priority Mode
          </label>
          <select
            value={tempBanner.heroBannerMode || 'auto'}
            onChange={(e) =>
              setTempBanner({
                ...tempBanner,
                heroBannerMode: e.target.value as AppBannerConfig['heroBannerMode'],
              })
            }
            className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#00d2ff]"
          >
            <option value="auto">Auto: Ad → App Promotion → Default Banner (Recommended)</option>
            <option value="promo_only">Show Admin App Promotions Only</option>
            <option value="ad_only">Show Advertisement Slots / Slides Only</option>
            <option value="fallback_banner">Show Default Welcome Banner</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
            Carousel Auto-Slide Speed (When Multiple Slides Exist)
          </label>
          <select
            value={tempBanner.heroSliderIntervalMs ?? 5000}
            onChange={(e) =>
              setTempBanner({
                ...tempBanner,
                heroSliderIntervalMs: Number(e.target.value),
              })
            }
            className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#00d2ff]"
          >
            <option value={3500}>Every 3.5 seconds</option>
            <option value={5000}>Every 5 seconds (Recommended)</option>
            <option value={7000}>Every 7 seconds</option>
            <option value={10000}>Every 10 seconds</option>
          </select>
        </div>
      </div>

      {/* Add / Edit Promotion or Advertisement Form */}
      <div className="p-4 rounded-2xl bg-[#0b0e18] border border-[#00d2ff]/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold text-white flex items-center gap-1.5">
            {editingId ? (
              <>
                <Edit3 className="w-3.5 h-3.5 text-amber-300" />
                <span>Edit Existing Ad / App Promotion</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5 text-[#00d2ff]" />
                <span>Add New Advertisement or App / Website Promotion</span>
              </>
            )}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white flex items-center gap-1"
            >
              <X className="w-3 h-3" />
              <span>Add New Mode</span>
            </button>
          )}
        </div>

        {/* Kind & Target Type Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-[#9da4b8] mb-1">
              Label Type (Badge to Display)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setKind('advertisement');
                  if (!editingId && buttonText === 'Download App') setButtonText('Visit Now');
                }}
                className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1.5 transition-all ${
                  kind === 'advertisement'
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/60 shadow'
                    : 'bg-[#111522] text-[#9da4b8] border-[#252a3d]'
                }`}
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>Advertisement</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setKind('app_promotion');
                  if (!editingId && buttonText === 'Visit Now') {
                    setButtonText(targetType === 'android_app' ? 'Download App' : 'Visit Website');
                  }
                }}
                className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1.5 transition-all ${
                  kind === 'app_promotion'
                    ? 'bg-[#00d2ff]/20 text-[#7ce8ff] border-[#00d2ff]/60 shadow'
                    : 'bg-[#111522] text-[#9da4b8] border-[#252a3d]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Sponsored App Promo</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#9da4b8] mb-1">
              Promotion Target (Play Store App or Website?)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTargetType('android_app');
                  if (!editingId && buttonText === 'Visit Website') setButtonText('Install App');
                }}
                className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1.5 transition-all ${
                  targetType === 'android_app'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                    : 'bg-[#111522] text-[#9da4b8] border-[#252a3d]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Android App (Play Store)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setTargetType('website');
                  if (!editingId && (buttonText === 'Download App' || buttonText === 'Install App')) {
                    setButtonText('Visit Website');
                  }
                }}
                className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1.5 transition-all ${
                  targetType === 'website'
                    ? 'bg-[#8b4dff]/20 text-[#d8b4fe] border-[#8b4dff]/50'
                    : 'bg-[#111522] text-[#9da4b8] border-[#252a3d]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Website Link</span>
              </button>
            </div>
          </div>
        </div>

        {/* Image URL + File Upload */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
              Banner Image URL or Upload Image Directly
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://example.com/banner.jpg or select a file using the upload button"
                className="flex-1 min-w-[200px] bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
              <label className="cursor-pointer px-3 py-2 rounded-xl bg-[#161c30] hover:bg-[#1f2845] border border-[#00d2ff]/40 text-[#00d2ff] text-xs font-bold flex items-center gap-1.5 shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>{isUploadingImg ? 'Loading...' : 'Upload Image'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageFileChange}
                  className="hidden"
                />
              </label>
              {imageUrl && (
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="p-2 rounded-xl bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25"
                  title="Remove image"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
              Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={targetType === 'android_app' ? 'e.g., My New Android App' : 'e.g., Special Partner Offer'}
              className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
              Button Text
            </label>
            <input
              type="text"
              value={buttonText}
              onChange={(e) => setButtonText(e.target.value)}
              placeholder="Install Now / Visit Website / Download"
              className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
              Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write a short description for this app or advertisement..."
              className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
              Destination URL (Play Store Link or Website URL)
            </label>
            <input
              type="url"
              value={destinationUrl}
              onChange={(e) => setDestinationUrl(e.target.value)}
              placeholder={
                targetType === 'android_app'
                  ? 'https://play.google.com/store/apps/details?id=com.example.app'
                  : 'https://your-website.com'
              }
              className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setEnabled((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
              enabled
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-800 text-slate-300 border-slate-600'
            }`}
          >
            {enabled ? '✓ Show on Home Page Now (Active)' : '⏸ Draft (Paused)'}
          </button>

          <button
            type="button"
            onClick={handleSaveSlide}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#00d2ff] to-[#8b4dff] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md hover:brightness-110 active:scale-95 transition-all"
          >
            {editingId ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{editingId ? 'Update & Save Slide' : 'Add Ad / Promotion'}</span>
          </button>
        </div>

        {formMsg && (
          <div
            className={`p-2.5 rounded-xl text-xs font-semibold border ${
              formMsg.type === 'ok'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-red-500/15 text-red-300 border-red-500/40'
            }`}
          >
            {formMsg.text}
          </div>
        )}
      </div>

      {/* Saved Carousel Slides List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-white">
            Added Ads &amp; App Promotions ({slides.length})
          </h3>
          <span className="text-[11px] text-[#9da4b8]">
            Runs as an auto-carousel when multiple slides are active
          </span>
        </div>

        {slides.length === 0 ? (
          <div className="p-4 rounded-2xl bg-[#0b0e18] border border-dashed border-[#2d3450] text-center text-xs text-[#9da4b8]">
            No Dynamic Ad or App Promotion added yet — showing the default Welcome Banner on the Home page.
          </div>
        ) : (
          <div className="space-y-2">
            {slides.map((slide, idx) => (
              <div
                key={slide.id}
                className={`p-3 rounded-2xl bg-[#0b0e18] border flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 ${
                  slide.enabled !== false ? 'border-[#2d3755]' : 'border-[#252a3d] opacity-65'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#151a2e] border border-white/10 flex items-center justify-center shrink-0">
                    {slide.imageUrl ? (
                      <img
                        src={slide.imageUrl}
                        alt={slide.title || 'Promo'}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="w-5 h-5 text-[#9da4b8]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase border ${
                          slide.kind === 'advertisement'
                            ? 'bg-amber-500/20 text-amber-200 border-amber-400/45'
                            : 'bg-[#00d2ff]/15 text-[#7ce8ff] border-[#00d2ff]/45'
                        }`}
                      >
                        {slide.kind === 'advertisement' ? 'Advertisement' : 'Sponsored App Promotion'}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-white/5 text-[9px] text-[#9da4b8] border border-white/10">
                        {slide.targetType === 'website' ? 'Website' : 'Android · Play Store'}
                      </span>
                      {slide.enabled === false && (
                        <span className="px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 text-[9px] font-bold">
                          Paused
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-white truncate">
                      {slide.title || '(Untitled)'}
                    </div>
                    {slide.destinationUrl && (
                      <div className="text-[10px] text-[#00d2ff] font-mono truncate flex items-center gap-1">
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{slide.destinationUrl}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveSlide(idx, -1)}
                    className="p-1.5 rounded-lg bg-[#161b2e] text-[#9da4b8] hover:text-white disabled:opacity-30"
                    title="Move up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === slides.length - 1}
                    onClick={() => handleMoveSlide(idx, 1)}
                    className="p-1.5 rounded-lg bg-[#161b2e] text-[#9da4b8] hover:text-white disabled:opacity-30"
                    title="Move down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleSlideEnabled(slide.id)}
                    className={`p-1.5 rounded-lg border ${
                      slide.enabled !== false
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    }`}
                    title={slide.enabled !== false ? 'Pause slide' : 'Activate slide'}
                  >
                    {slide.enabled !== false ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectEdit(slide)}
                    className="p-1.5 rounded-lg bg-[#00d2ff]/15 text-[#00d2ff] border border-[#00d2ff]/35 hover:bg-[#00d2ff]/25"
                    title="Edit slide"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSlide(slide.id)}
                    className="p-1.5 rounded-lg bg-red-500/15 text-red-400 border border-red-500/30 hover:bg-red-500/25"
                    title="Delete slide"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Future Google AdMob / AdSense / Approved Ad Network Slot (Req 9 & 10) */}
      <div className="p-4 rounded-2xl bg-[#0b0e18] border border-amber-500/35 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold text-amber-200 flex items-center gap-1.5">
              <Megaphone className="w-3.5 h-3.5 text-amber-300" />
              <span>Hero Ad Network Slot (Google AdMob / AdSense / Approved Network)</span>
            </h3>
            <p className="text-[11px] text-[#9da4b8] mt-0.5">
              When Google AdMob or an approved Ad Network is enabled, ads render in this exact banner container. Otherwise, Admin App Promotions display automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              setTempBanner({
                ...tempBanner,
                heroNetworkAdEnabled: !tempBanner.heroNetworkAdEnabled,
              });
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
              tempBanner.heroNetworkAdEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-[#161a2b] text-[#9da4b8] border-[#2d3755]'
            }`}
          >
            {tempBanner.heroNetworkAdEnabled ? '✓ Ad Network Slot ON' : '○ Ad Network Slot OFF'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-[#9da4b8] mb-1">Ad Network Source</label>
            <select
              value={tempBanner.heroNetworkAdType || 'adsense'}
              onChange={(e) =>
                setTempBanner({
                  ...tempBanner,
                  heroNetworkAdType: e.target.value as AppBannerConfig['heroNetworkAdType'],
                })
              }
              className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
            >
              <option value="adsense">Google AdSense (Web Responsive Banner)</option>
              <option value="admob">Google AdMob (Android APK Native Banner)</option>
              <option value="adsterra">Adsterra / Approved Network Tag</option>
            </select>
          </div>

          {(!tempBanner.heroNetworkAdType || tempBanner.heroNetworkAdType === 'adsense') && (
            <div>
              <label className="block text-[11px] text-[#9da4b8] mb-1">Google AdSense Hero Slot ID</label>
              <input
                type="text"
                value={tempBanner.heroAdSenseSlotId || ''}
                onChange={(e) => setTempBanner({ ...tempBanner, heroAdSenseSlotId: e.target.value })}
                placeholder="e.g., 3707200236"
                className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
            </div>
          )}

          {tempBanner.heroNetworkAdType === 'admob' && (
            <div>
              <label className="block text-[11px] text-[#9da4b8] mb-1">Google AdMob Hero Banner Unit ID</label>
              <input
                type="text"
                value={tempBanner.heroAdMobBannerUnitId || ''}
                onChange={(e) => setTempBanner({ ...tempBanner, heroAdMobBannerUnitId: e.target.value })}
                placeholder="ca-app-pub-8091473961803972/3707200236"
                className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
            </div>
          )}

          {(tempBanner.heroNetworkAdType === 'adsterra' || tempBanner.heroNetworkAdType === 'custom_tag') && (
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-[#9da4b8] mb-1">
                Approved Ad Network Script Tag / Direct URL
              </label>
              <textarea
                rows={2}
                value={tempBanner.heroCustomAdTag || ''}
                onChange={(e) => setTempBanner({ ...tempBanner, heroCustomAdTag: e.target.value })}
                placeholder="<script>...</script> or approved Ad Network URL"
                className="w-full bg-[#111522] border border-[#252a3d] rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
