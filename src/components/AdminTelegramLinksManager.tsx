import React, { useRef, useState } from 'react';
import {
  Send,
  Plus,
  Trash2,
  Edit3,
  Upload,
  Check,
  X,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  ExternalLink,
  Users,
  Radio,
  Link2,
  Image as ImageIcon,
} from 'lucide-react';
import { AppBannerConfig, TelegramLinkItem } from '../types';
import { compressImageFile } from '../utils/imageCompressor';
import { soundFX } from '../utils/audio';

interface AdminTelegramLinksManagerProps {
  tempBanner: AppBannerConfig;
  setTempBanner: React.Dispatch<React.SetStateAction<AppBannerConfig>>;
  onUpdateBannerConfig: (config: AppBannerConfig) => void;
}

export function normalizeTelegramOrWebUrl(raw: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  if (val.startsWith('@')) return `https://t.me/${val.slice(1)}`;
  if (/^(t\.me|telegram\.me)\//i.test(val)) return `https://${val}`;
  return `https://${val}`;
}

export const AdminTelegramLinksManager: React.FC<AdminTelegramLinksManagerProps> = ({
  tempBanner,
  setTempBanner,
  onUpdateBannerConfig,
}) => {
  const links = Array.isArray(tempBanner.telegramLinks) ? tempBanner.telegramLinks : [];

  const [sectionTitle, setSectionTitle] = useState(
    tempBanner.telegramSectionTitle ?? 'অফিশিয়াল টেলিগ্রাম গ্রুপ ও চ্যানেল'
  );
  const [sectionSubtitle, setSectionSubtitle] = useState(
    tempBanner.telegramSectionSubtitle ?? 'আমাদের অফিসিয়াল গ্রুপ, চ্যানেল ও স্পেশাল লিংকে যুক্ত থাকুন'
  );

  // Add / Edit item form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [kindInput, setKindInput] = useState<'group' | 'channel' | 'link'>('group');
  const [urlInput, setUrlInput] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [badgeInput, setBadgeInput] = useState('');
  const [buttonTextInput, setButtonTextInput] = useState('');
  const [isProcessingImg, setIsProcessingImg] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const persistBanner = (nextBanner: AppBannerConfig, msg: string) => {
    const stamped: AppBannerConfig = {
      ...nextBanner,
      updatedAtMs: Date.now(),
    };
    setTempBanner(stamped);
    onUpdateBannerConfig(stamped);
    setSaveFeedback(msg);
    window.setTimeout(() => setSaveFeedback(null), 3000);
  };

  const resetForm = () => {
    setEditingId(null);
    setNameInput('');
    setKindInput('group');
    setUrlInput('');
    setImageUrlInput('');
    setDescInput('');
    setBadgeInput('');
    setButtonTextInput('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsProcessingImg(true);
      const compressed = await compressImageFile(file, 360, 0.85);
      setImageUrlInput(compressed);
      soundFX.playSuccess();
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') setImageUrlInput(reader.result);
      };
      reader.readAsDataURL(file);
    } finally {
      setIsProcessingImg(false);
    }
  };

  const handleSubmitItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameInput.trim();
    const cleanUrl = normalizeTelegramOrWebUrl(urlInput);
    if (!cleanName || !cleanUrl) return;

    const itemPayload: TelegramLinkItem = {
      id: editingId || `tg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      kind: kindInput,
      url: cleanUrl,
      imageUrl: imageUrlInput.trim() || undefined,
      description: descInput.trim() || undefined,
      badgeText: badgeInput.trim() || undefined,
      buttonText: buttonTextInput.trim() || undefined,
      isActive: editingId
        ? links.find((l) => l.id === editingId)?.isActive !== false
        : true,
    };

    const nextLinks = editingId
      ? links.map((l) => (l.id === editingId ? itemPayload : l))
      : [...links, itemPayload];

    soundFX.playSuccess();
    persistBanner(
      {
        ...tempBanner,
        telegramSectionTitle: sectionTitle.trim() || 'অফিশিয়াল টেলিগ্রাম গ্রুপ ও চ্যানেল',
        telegramSectionSubtitle: sectionSubtitle.trim(),
        telegramLinks: nextLinks,
      },
      editingId
        ? 'Group / channel updated and live across all user apps!'
        : 'New Telegram group / channel added and saved!'
    );
    resetForm();
  };

  const handleEditItem = (item: TelegramLinkItem) => {
    soundFX.playPop();
    setEditingId(item.id);
    setNameInput(item.name || '');
    setKindInput(item.kind || 'group');
    setUrlInput(item.url || '');
    setImageUrlInput(item.imageUrl || '');
    setDescInput(item.description || '');
    setBadgeInput(item.badgeText || '');
    setButtonTextInput(item.buttonText || '');
  };

  const handleDeleteItem = (id: string) => {
    soundFX.playPop();
    const nextLinks = links.filter((l) => l.id !== id);
    if (editingId === id) resetForm();
    persistBanner(
      { ...tempBanner, telegramLinks: nextLinks },
      'Group / channel deleted.'
    );
  };

  const handleToggleActive = (id: string) => {
    soundFX.playPop();
    const nextLinks = links.map((l) =>
      l.id === id ? { ...l, isActive: l.isActive === false ? true : false } : l
    );
    persistBanner({ ...tempBanner, telegramLinks: nextLinks }, 'Visibility status updated.');
  };

  const handleMoveItem = (index: number, dir: -1 | 1) => {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= links.length) return;
    soundFX.playPop();
    const copy = [...links];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    persistBanner({ ...tempBanner, telegramLinks: copy }, 'Display order updated.');
  };

  const handleSaveSectionHeader = () => {
    soundFX.playSuccess();
    persistBanner(
      {
        ...tempBanner,
        telegramSectionTitle: sectionTitle.trim() || 'অফিশিয়াল টেলিগ্রাম গ্রুপ ও চ্যানেল',
        telegramSectionSubtitle: sectionSubtitle.trim(),
      },
      'Section header saved!'
    );
  };

  return (
    <div className="space-y-4 animate-in fade-in">
      {/* Header Banner */}
      <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-[#0c1e35] via-[#111524] to-[#0f1323] border border-[#0088cc]/45 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#0088cc] to-[#00d2ff] flex items-center justify-center text-white shadow-lg shadow-[#0088cc]/30 shrink-0">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base text-white">
                Telegram Groups, Channels &amp; Links Setup
              </h2>
              <p className="text-xs text-[#9da4b8]">
                Add multiple groups, channels, or special links with thumbnails or avatars — updates immediately on the user Profile page.
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#0088cc]/20 border border-[#0088cc]/40 text-[#7ce8ff] text-xs font-bold font-mono-numbers">
            Total {links.length} Links
          </span>
        </div>

        {/* Section Heading Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#1e2c44]">
          <div>
            <label className="block text-[11px] font-bold text-[#9da4b8] mb-1">
              Section Heading (Shown on Profile Page)
            </label>
            <input
              type="text"
              value={sectionTitle}
              onChange={(e) => setSectionTitle(e.target.value)}
              placeholder="Official Telegram Groups & Channels"
              className="w-full bg-[#090d19] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
            />
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-bold text-[#9da4b8] mb-1">
                Short Subtitle
              </label>
              <input
                type="text"
                value={sectionSubtitle}
                onChange={(e) => setSectionSubtitle(e.target.value)}
                placeholder="Join our official groups and channels"
                className="w-full bg-[#090d19] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleSaveSectionHeader}
              className="px-3.5 py-2 rounded-xl bg-[#0088cc] hover:bg-[#009ce8] text-white text-xs font-bold shrink-0"
            >
              Save
            </button>
          </div>
        </div>
      </div>

      {saveFeedback && (
        <div className="p-3 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 shrink-0" />
          <span>{saveFeedback}</span>
        </div>
      )}

      {/* Add / Edit Form */}
      <form
        onSubmit={handleSubmitItem}
        className="p-4 sm:p-5 rounded-3xl bg-[#111522] border border-[#252a3d] space-y-3.5 shadow-lg"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold text-sm text-white flex items-center gap-1.5">
            {editingId ? <Edit3 className="w-4 h-4 text-amber-400" /> : <Plus className="w-4 h-4 text-[#00d2ff]" />}
            <span>{editingId ? 'Edit Group / Channel' : 'Add New Telegram Group / Channel / Link'}</span>
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-[#9da4b8] hover:text-white flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          )}
        </div>

        {/* Kind Selector */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { id: 'group' as const, label: 'Telegram Group', icon: <Users className="w-3.5 h-3.5" /> },
            { id: 'channel' as const, label: 'Telegram Channel', icon: <Radio className="w-3.5 h-3.5" /> },
            { id: 'link' as const, label: 'Special Link / Ad', icon: <Link2 className="w-3.5 h-3.5" /> },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setKindInput(opt.id)}
              className={`py-2 px-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all ${
                kindInput === opt.id
                  ? 'bg-gradient-to-r from-[#0088cc] to-[#00b4ff] text-white border-transparent shadow-md'
                  : 'bg-[#0b0e18] text-[#9da4b8] border-[#252a3d] hover:text-white'
              }`}
            >
              {opt.icon}
              <span className="truncate">{opt.label}</span>
            </button>
          ))}
        </div>

        {/* Thumbnail / Profile Picture Upload + Preview */}
        <div className="p-3 rounded-2xl bg-[#0b0e18] border border-[#252a3d] flex flex-col sm:flex-row items-center gap-3">
          <div className="w-16 h-16 rounded-2xl bg-[#161c30] border border-[#0088cc]/50 overflow-hidden flex items-center justify-center shrink-0">
            {imageUrlInput ? (
              <img
                src={imageUrlInput}
                alt="Preview"
                className="w-full h-full object-cover"
              />
            ) : (
              <ImageIcon className="w-6 h-6 text-[#00d2ff]/60" />
            )}
          </div>

          <div className="flex-1 w-full space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={isProcessingImg}
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-[#0088cc]/20 hover:bg-[#0088cc]/35 border border-[#0088cc]/50 text-[#7ce8ff] text-xs font-bold flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isProcessingImg ? 'Processing...' : 'Upload Thumbnail / Profile Image'}</span>
              </button>
              {imageUrlInput && (
                <button
                  type="button"
                  onClick={() => setImageUrlInput('')}
                  className="px-2.5 py-1.5 rounded-xl bg-red-500/15 text-red-300 text-[11px] font-bold"
                >
                  Remove Image
                </button>
              )}
            </div>

            <input
              type="text"
              value={imageUrlInput}
              onChange={(e) => setImageUrlInput(e.target.value)}
              placeholder="Or paste image URL (https://...)"
              className="w-full bg-[#111522] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-1.5 text-xs text-white placeholder-[#9da4b8]/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Name + URL */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
              Group / Channel / Link Name *
            </label>
            <input
              type="text"
              required
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g., SUZIKA Official VIP Group"
              className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#d5cce7] mb-1">
              Telegram Link or @Username *
            </label>
            <input
              type="text"
              required
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="e.g., https://t.me/suzika_official or @username"
              className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>
        </div>

        {/* Description + Badge + Button Label */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-1">
            <label className="block text-[11px] font-bold text-[#9da4b8] mb-1">
              Badge (Optional)
            </label>
            <input
              type="text"
              value={badgeInput}
              onChange={(e) => setBadgeInput(e.target.value)}
              placeholder="e.g., Official / VIP"
              className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
            />
          </div>

          <div className="sm:col-span-1">
            <label className="block text-[11px] font-bold text-[#9da4b8] mb-1">
              Button Text (Optional)
            </label>
            <input
              type="text"
              value={buttonTextInput}
              onChange={(e) => setButtonTextInput(e.target.value)}
              placeholder="e.g., Join Now"
              className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
            />
          </div>

          <div className="sm:col-span-1">
            <label className="block text-[11px] font-bold text-[#9da4b8] mb-1">
              Short Description (Optional)
            </label>
            <input
              type="text"
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              placeholder="Daily updates and direct call links"
              className="w-full bg-[#0b0e18] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-[#0088cc] via-[#00b4ff] to-[#8b4dff] hover:brightness-110 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-[#0088cc]/25 transition-all"
        >
          {editingId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{editingId ? 'Save Changes & Publish Live' : 'Add & Publish to All User Apps'}</span>
        </button>
      </form>

      {/* Existing Telegram Groups / Channels List */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold text-[#9da4b8] uppercase tracking-wider px-1">
          Added Telegram Groups &amp; Channels ({links.length})
        </h3>

        {links.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#111522] border border-[#252a3d] text-center space-y-1.5">
            <Send className="w-8 h-8 text-[#00d2ff] mx-auto opacity-40" />
            <p className="text-xs font-bold text-white">No Telegram groups or channels added yet</p>
            <p className="text-[11px] text-[#9da4b8]">
              Add a group, channel, or link above with an image and URL to display it as a card on the user Profile page.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {links.map((item, idx) => (
              <div
                key={item.id}
                className={`p-3 rounded-2xl bg-[#111522] border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  item.isActive === false ? 'border-slate-700/60 opacity-60' : 'border-[#0088cc]/40'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#0088cc] to-[#00d2ff] overflow-hidden flex items-center justify-center text-white font-bold shrink-0 border border-[#00d2ff]/40">
                    {item.imageUrl ? (
                      <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-sm text-white truncate">{item.name}</span>
                      <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-[#0088cc]/20 text-[#7ce8ff] border border-[#0088cc]/40">
                        {item.kind === 'channel' ? 'Channel' : item.kind === 'group' ? 'Group' : 'Link'}
                      </span>
                      {item.badgeText && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-[#ff35bb]/20 text-[#ff8ce4] border border-[#ff35bb]/40">
                          {item.badgeText}
                        </span>
                      )}
                    </div>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-[#00d2ff] font-mono truncate block hover:underline"
                    >
                      {item.url}
                    </a>
                    {item.description && (
                      <p className="text-[11px] text-[#9da4b8] truncate">{item.description}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveItem(idx, -1)}
                    className="p-1.5 rounded-lg bg-[#161a2b] text-[#9da4b8] hover:text-white disabled:opacity-30"
                    title="Move up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === links.length - 1}
                    onClick={() => handleMoveItem(idx, 1)}
                    className="p-1.5 rounded-lg bg-[#161a2b] text-[#9da4b8] hover:text-white disabled:opacity-30"
                    title="Move down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(item.id)}
                    className={`p-1.5 rounded-lg border ${
                      item.isActive === false
                        ? 'bg-slate-800 text-slate-400 border-slate-700'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    }`}
                    title={item.isActive === false ? 'Hidden (Show)' : 'Visible (Hide)'}
                  >
                    {item.isActive === false ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEditItem(item)}
                    className="p-1.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/35 hover:bg-amber-500/25"
                    title="Edit"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteItem(item.id)}
                    className="p-1.5 rounded-lg bg-red-500/15 text-red-400 border border-red-500/35 hover:bg-red-500/25"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg bg-[#0088cc]/20 text-[#7ce8ff] border border-[#0088cc]/40"
                    title="Test link"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
