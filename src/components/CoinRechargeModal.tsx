import React, { useRef, useState } from 'react';
import { X, Coins, Copy, Check, Send, Clock, CheckCircle2, XCircle, Smartphone, ImagePlus, Trash2, ShieldCheck } from 'lucide-react';
import { AppBannerConfig, CoinPackage, CoinRechargeRequest, UserProfile } from '../types';
import { COIN_PACKAGES } from '../data/initialData';
import { soundFX } from '../utils/audio';
import { copyToClipboard } from '../utils/clipboard';
import { compressImageFile } from '../utils/imageCompressor';

interface CoinRechargeModalProps {
  isOpen: boolean;
  onClose: () => void;
  bannerConfig?: AppBannerConfig;
  userProfile: UserProfile;
  userRequests: CoinRechargeRequest[];
  onSubmitRechargeRequest: (payload: {
    name: string;
    phone: string;
    method: 'bkash' | 'nagad' | 'rocket';
    pkg: CoinPackage;
    trxId: string;
    screenshotUrl?: string;
    targetNumber: string;
  }) => Promise<void> | void;
}

const PAYMENT_METHODS: Array<{
  id: 'bkash' | 'nagad' | 'rocket';
  name: string;
  badgeColor: string;
  borderActive: string;
  bgActive: string;
}> = [
  {
    id: 'bkash',
    name: 'bKash',
    badgeColor: 'text-[#ff4da6]',
    borderActive: 'border-[#e2136e]',
    bgActive: 'bg-[#e2136e]/15',
  },
  {
    id: 'nagad',
    name: 'Nagad',
    badgeColor: 'text-[#fb923c]',
    borderActive: 'border-[#f6921e]',
    bgActive: 'bg-[#f6921e]/15',
  },
  {
    id: 'rocket',
    name: 'Rocket',
    badgeColor: 'text-[#c084fc]',
    borderActive: 'border-[#8c3494]',
    bgActive: 'bg-[#8c3494]/20',
  },
];

export const CoinRechargeModal: React.FC<CoinRechargeModalProps> = ({
  isOpen,
  onClose,
  bannerConfig,
  userProfile,
  userRequests,
  onSubmitRechargeRequest,
}) => {
  const [selectedPackage, setSelectedPackage] = useState<CoinPackage>(COIN_PACKAGES[1]);
  const [method, setMethod] = useState<'bkash' | 'nagad' | 'rocket'>('bkash');
  const [accountPhone, setAccountPhone] = useState(userProfile.phone || '');
  const [trxId, setTrxId] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [isCompressingShot, setIsCompressingShot] = useState(false);
  const [copiedNum, setCopiedNum] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState('');
  const screenshotInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const targetNumber =
    method === 'bkash'
      ? (bannerConfig?.bkashNumber || '').trim()
      : method === 'nagad'
      ? (bannerConfig?.nagadNumber || '').trim()
      : (bannerConfig?.rocketNumber || '').trim();

  const isLoggedInUser = Boolean(userProfile.isLoggedIn && userProfile.phone);

  const handleCopyNumber = async () => {
    if (!targetNumber) return;
    soundFX.playPop();
    await copyToClipboard(targetNumber);
    setCopiedNum(true);
    setTimeout(() => setCopiedNum(false), 2000);
  };

  const handleScreenshotChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      setIsCompressingShot(true);
      const compressed = await compressImageFile(file, 720, 0.72);
      setScreenshotUrl(compressed);
      soundFX.playPop();
    } catch {
      setErrorMsg('স্ক্রিনশটটি পড়া যায়নি। অন্য ছবি দিন।');
    } finally {
      setIsCompressingShot(false);
      if (screenshotInputRef.current) {
        screenshotInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmittedNotice('');

    if (!targetNumber) {
      setErrorMsg(`অ্যাডমিন এখনো ${method.toUpperCase()} নম্বর সেট করেননি।`);
      return;
    }

    const finalPhone = (userProfile.phone || accountPhone).trim();
    const finalName = (userProfile.name || `User ${finalPhone.slice(-4) || 'VIP'}`).trim();
    const cleanProof = trxId.trim().toUpperCase();

    if (finalPhone.length < 6) {
      setErrorMsg('আপনার মোবাইল নম্বর দিন।');
      return;
    }
    if (cleanProof.length < 2 && !screenshotUrl) {
      setErrorMsg('টাকা পাঠানোর লাস্ট নম্বর / TrxID দিন অথবা স্ক্রিনশট আপলোড করুন।');
      return;
    }

    const finalTrxLabel = cleanProof || 'Screenshot';

    try {
      setIsSubmitting(true);
      await onSubmitRechargeRequest({
        name: finalName,
        phone: finalPhone,
        method,
        pkg: selectedPackage,
        trxId: finalTrxLabel,
        ...(screenshotUrl ? { screenshotUrl } : {}),
        targetNumber,
      });
      soundFX.playSuccess();
      setTrxId('');
      setScreenshotUrl('');
      setSubmittedNotice(
        `রিকোয়েস্ট জমা হয়েছে! অ্যাডমিন চেক করে ${selectedPackage.coins} Coins যোগ করে দেবেন।`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'রিকোয়েস্ট পাঠানো যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[370] bg-black/90 backdrop-blur-xl flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Coin Recharge"
    >
      <div className="relative w-full max-w-lg bg-[#111522] border border-[#ff35bb]/40 rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Top Bar */}
        <div className="px-4 py-3 bg-gradient-to-r from-[#231036] via-[#151a2e] to-[#112238] border-b border-[#252a3d] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-amber-400 to-[#ff35bb] flex items-center justify-center text-black shadow-lg">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base text-white">Coin Recharge</h2>
              <p className="text-[11px] text-[#9da4b8]">
                ব্যালেন্স: <span className="text-amber-300 font-bold">{userProfile.coins || 0} Coins</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              onClose();
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            aria-label="Close recharge modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* 1. Coin Packages */}
          <div className="grid grid-cols-2 gap-2">
            {COIN_PACKAGES.map((pkg) => {
              const isSelected = selectedPackage.id === pkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    setSelectedPackage(pkg);
                  }}
                  className={`relative p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-br from-[#ff35bb]/20 to-[#8b4dff]/20 border-[#ff35bb] shadow-lg shadow-[#ff35bb]/15'
                      : 'bg-[#151a2d] border-[#252a3d] hover:border-[#3c4666]'
                  }`}
                >
                  {pkg.popular && (
                    <span className="absolute -top-2 right-2 px-2 py-0.5 rounded-full bg-amber-400 text-black text-[9px] font-black uppercase">
                      Popular
                    </span>
                  )}
                  <div className="flex items-center gap-1.5 font-display font-black text-base text-white">
                    <Coins className="w-4 h-4 text-amber-400" />
                    <span>{pkg.coins}</span>
                  </div>
                  <div className="text-xs font-bold text-[#00d2ff] mt-0.5">
                    ৳{pkg.priceBdt} টাকা
                  </div>
                </button>
              );
            })}
          </div>

          {/* 2. Payment Method Tabs */}
          <div className="space-y-2">
            <h3 className="text-base sm:text-lg font-black text-white tracking-tight">
              পেমেন্ট অপশন
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_METHODS.map((pm) => {
                const active = method === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setMethod(pm.id);
                    }}
                    className={`py-2.5 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                      active
                        ? `${pm.bgActive} ${pm.borderActive} shadow-md`
                        : 'bg-[#151a2d] border-[#252a3d] hover:border-[#3c4666]'
                    }`}
                  >
                    <div className={`text-base sm:text-lg font-black ${pm.badgeColor}`}>{pm.name}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Prominent Payment Information Card */}
          {(() => {
            const activeMethod = PAYMENT_METHODS.find((m) => m.id === method) || PAYMENT_METHODS[0];
            return (
              <div className="p-4 rounded-2xl bg-gradient-to-b from-[#0d1626] to-[#080a12] border-2 border-emerald-500/55 shadow-lg shadow-emerald-500/10 space-y-3">
                {/* Card Header: Method & Payable Amount */}
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-500/20">
                  <div className="flex items-center gap-1.5 text-sm sm:text-base font-black text-emerald-300">
                    <ShieldCheck className="w-5 h-5 shrink-0" />
                    <span>{activeMethod.name} পেমেন্ট নাম্বার (Personal)</span>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-300 text-xs sm:text-sm font-black shrink-0">
                    ৳{selectedPackage.priceBdt} টাকা
                  </span>
                </div>

                {/* Big Prominent Copy & Send Money Instruction */}
                <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/35 px-3 py-2 text-center">
                  <p className="text-base sm:text-lg font-black text-white leading-snug">
                    এই নাম্বার কপি করে টাকা পাঠিয়ে দাও
                  </p>
                </div>

                {/* Big Copyable Number */}
                {targetNumber ? (
                  <div
                    onClick={handleCopyNumber}
                    className="flex flex-col sm:flex-row items-center justify-between gap-2.5 bg-[#111522] border border-emerald-500/40 rounded-2xl px-3.5 py-3 cursor-pointer hover:border-emerald-400 transition-colors"
                  >
                    <span className="font-mono text-2xl sm:text-3xl font-black text-white tracking-widest select-all">
                      {targetNumber}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopyNumber();
                      }}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-sm font-extrabold flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer shrink-0 shadow-md"
                    >
                      {copiedNum ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedNum ? 'কপি হয়েছে ✓' : 'কপি করুন'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs sm:text-sm text-center">
                    {activeMethod.name} নম্বর এখনো সেট করা হয়নি।
                  </div>
                )}

                {/* Clear Payment Rules & TrxID Submission Guide */}
                <div className="rounded-xl bg-[#111522]/85 border border-[#252a3d] p-3 space-y-2 text-xs sm:text-sm text-[#d5cce7]">
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-md bg-emerald-500/20 text-emerald-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      ১
                    </span>
                    <p className="leading-snug">
                      <strong className="text-white">টাকা পাঠানোর নিয়ম:</strong> এই নাম্বার কপি করে আপনার {activeMethod.name} থেকে <strong className="text-amber-300">৳{selectedPackage.priceBdt} টাকা Send Money</strong> বা <strong className="text-amber-300">Cash In</strong> করুন।
                    </p>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-md bg-[#00d2ff]/20 text-[#00d2ff] font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      ২
                    </span>
                    <p className="leading-snug">
                      <strong className="text-white">TrxID জমা দিন:</strong> টাকা পাঠানো হলে নিচে আপনার <strong className="text-[#00d2ff]">Transaction ID (TrxID)</strong> / লাস্ট নম্বর লিখুন অথবা <strong className="text-[#ff8ce4]">পেমেন্ট স্ক্রিনশট</strong> দিন।
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 4. Minimal Confirmation Form: Last Number / TrxID OR Screenshot */}
          <form onSubmit={handleSubmit} className="space-y-2.5">
            {!isLoggedInUser && (
              <div className="relative">
                <Smartphone className="w-4 h-4 text-[#9da4b8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={accountPhone}
                  onChange={(e) => setAccountPhone(e.target.value)}
                  placeholder="আপনার মোবাইল নম্বর (01XXXXXXXXX)"
                  className="w-full bg-[#080a12] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl pl-9 pr-3 py-2.5 text-xs sm:text-sm text-white font-mono focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-2">
              <input
                type="text"
                value={trxId}
                onChange={(e) => setTrxId(e.target.value)}
                placeholder="লাস্ট নম্বর অথবা TrxID দিন (যেমন: 4521 বা 9GH7K2M1)"
                className="w-full bg-[#080a12] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2.5 text-xs sm:text-sm text-white font-mono focus:outline-none"
              />

              <input
                ref={screenshotInputRef}
                type="file"
                accept="image/*"
                onChange={handleScreenshotChange}
                className="hidden"
              />

              {screenshotUrl ? (
                <div className="flex items-center justify-between gap-3 p-2 rounded-xl bg-[#080a12] border border-emerald-500/40">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={screenshotUrl}
                      alt="Payment screenshot"
                      className="w-12 h-12 rounded-lg object-cover border border-white/15 shrink-0"
                    />
                    <span className="text-xs font-bold text-emerald-300 truncate">
                      স্ক্রিনশট যুক্ত হয়েছে ✓
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScreenshotUrl('')}
                    className="p-2 rounded-lg bg-red-500/20 hover:bg-red-500/35 text-red-300 transition-colors cursor-pointer shrink-0"
                    aria-label="Remove screenshot"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isCompressingShot}
                  onClick={() => screenshotInputRef.current?.click()}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#151a2d] hover:bg-[#1b223a] border border-dashed border-[#00d2ff]/50 text-[#00d2ff] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>{isCompressingShot ? 'লোড হচ্ছে...' : 'অথবা পেমেন্ট স্ক্রিনশট দিন (Screenshot)'}</span>
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs">
                {errorMsg}
              </div>
            )}

            {submittedNotice && (
              <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs leading-relaxed">
                {submittedNotice}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || isCompressingShot || !targetNumber}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-[#ff35bb]/25 hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? 'জমা হচ্ছে...'
                  : `কনফার্ম করুন (${selectedPackage.coins} Coins - ৳${selectedPackage.priceBdt})`}
              </span>
            </button>
          </form>

          {/* Recent User Recharge History */}
          {userRequests.length > 0 && (
            <div className="pt-2 border-t border-[#252a3d] space-y-1.5">
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                {userRequests.slice(0, 5).map((req) => (
                  <div
                    key={req.id}
                    className="p-2 rounded-xl bg-[#0b0e18] border border-[#252a3d] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {req.screenshotUrl && (
                        <img
                          src={req.screenshotUrl}
                          alt="Proof"
                          className="w-8 h-8 rounded object-cover border border-white/10 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {req.coins} Coins · ৳{req.amountBdt} ({req.method.toUpperCase()})
                        </div>
                        <div className="text-[10px] text-[#9da4b8] font-mono truncate">
                          {req.trxId} · {req.createdAt}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 shrink-0 ${
                        req.status === 'approved'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : req.status === 'rejected'
                          ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {req.status === 'approved' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : req.status === 'rejected' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      <span>
                        {req.status === 'approved' ? 'Approved' : req.status === 'rejected' ? 'Rejected' : 'Pending'}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
