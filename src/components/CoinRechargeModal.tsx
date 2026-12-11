import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Coins,
  Copy,
  Check,
  Send,
  Clock,
  CheckCircle2,
  XCircle,
  Smartphone,
  ImagePlus,
  Trash2,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import { AppBannerConfig, CoinPackage, CoinRechargeRequest, PaymentNumberRequest, UserProfile } from '../types';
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
  userNumberRequests?: PaymentNumberRequest[];
  onRequestPaymentNumber?: (payload: {
    name?: string;
    phone: string;
    method: 'bkash' | 'nagad' | 'rocket';
    pkg: CoinPackage;
  }) => Promise<PaymentNumberRequest> | void;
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
  userNumberRequests = [],
  onRequestPaymentNumber,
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
  const [isRequestingNumber, setIsRequestingNumber] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState('');
  const screenshotInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (userProfile.phone && !accountPhone) {
      setAccountPhone(userProfile.phone);
    }
  }, [userProfile.phone, accountPhone]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!isOpen) return null;

  const isNumberHidden = Boolean(bannerConfig?.hidePaymentNumbers);
  const configuredPublicNumber =
    method === 'bkash'
      ? (bannerConfig?.bkashNumber || '').trim()
      : method === 'nagad'
      ? (bannerConfig?.nagadNumber || '').trim()
      : (bannerConfig?.rocketNumber || '').trim();

  const methodNumberRequests = userNumberRequests
    .filter((r) => r.method === method)
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  const approvedMethodRequest = methodNumberRequests.find(
    (r) => r.status === 'approved' && Boolean((r.approvedNumber || '').trim())
  );
  const latestMethodRequest = methodNumberRequests[0];

  const targetNumber = isNumberHidden
    ? (approvedMethodRequest?.approvedNumber || '').trim()
    : configuredPublicNumber;

  const isPendingNumberApproval =
    isNumberHidden && !targetNumber && latestMethodRequest?.status === 'pending';

  const isLoggedInUser = Boolean(userProfile.isLoggedIn && userProfile.phone);
  const activeMethod = PAYMENT_METHODS.find((m) => m.id === method) || PAYMENT_METHODS[0];

  const handleMethodChange = (nextMethod: 'bkash' | 'nagad' | 'rocket') => {
    soundFX.playPop();
    setMethod(nextMethod);
    setCopiedNum(false);
    setErrorMsg('');
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  };

  const handleCopyNumber = async () => {
    if (!targetNumber) return;
    soundFX.playPop();
    await copyToClipboard(targetNumber);
    setCopiedNum(true);
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedNum(false);
      copyTimerRef.current = null;
    }, 8000);
  };

  const handleRequestNumber = async () => {
    if (!onRequestPaymentNumber) return;
    setErrorMsg('');
    setSubmittedNotice('');
    const finalPhone = (userProfile.phone || accountPhone).trim();
    if (finalPhone.length < 6) {
      setErrorMsg('নাম্বার রিকোয়েস্ট পাঠাতে আগে আপনার মোবাইল নম্বর দিন।');
      return;
    }

    try {
      setIsRequestingNumber(true);
      await onRequestPaymentNumber({
        name: userProfile.name || undefined,
        phone: finalPhone,
        method,
        pkg: selectedPackage,
      });
      soundFX.playSuccess();
    } catch (err: any) {
      setErrorMsg(err?.message || 'রিকোয়েস্ট পাঠানো যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setIsRequestingNumber(false);
    }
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
      setErrorMsg(
        isNumberHidden
          ? `আগে ${activeMethod.name} নাম্বার রিকোয়েস্ট পাঠিয়ে নিন।`
          : `অ্যাডমিন এখনো ${method.toUpperCase()} নম্বর সেট করেননি।`
      );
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
      setErrorMsg('TrxID / লাস্ট নম্বর দিন অথবা স্ক্রিনশট আপলোড করুন।');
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
        `রিকোয়েস্ট জমা হয়েছে! অ্যাডমিন চেক করে ${selectedPackage.coins} Coins যোগ করবেন।`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'রিকোয়েস্ট পাঠানো যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[370] bg-black/90 backdrop-blur-xl flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Coin Recharge"
    >
      <div className="relative w-full max-w-md bg-[#111522] border border-[#ff35bb]/40 rounded-3xl shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        {/* Compact Header */}
        <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#231036] via-[#151a2e] to-[#112238] border-b border-[#252a3d] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-400 to-[#ff35bb] flex items-center justify-center text-black shadow shrink-0">
              <Coins className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display font-bold text-sm sm:text-base text-white truncate">
                  Coin Recharge
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[10px] font-black shrink-0">
                  {userProfile.coins || 0} Coins
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundFX.playPop();
              onClose();
            }}
            className="min-h-[44px] min-w-[44px] -mr-1.5 rounded-full hover:bg-white/10 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Close recharge modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Scrollable Body */}
        <div className="p-3.5 space-y-2.5 overflow-y-auto">
          {/* 1. Compact Coin Packages (2x2 clean grid) */}
          <div className="grid grid-cols-2 gap-1.5">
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
                  className={`relative min-h-[44px] px-2.5 py-2 rounded-xl border flex items-center justify-between gap-1.5 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#ff35bb]/20 to-[#8b4dff]/20 border-[#ff35bb] shadow-md shadow-[#ff35bb]/15'
                      : 'bg-[#151a2d] border-[#252a3d] hover:border-[#3c4666]'
                  }`}
                >
                  {pkg.popular && (
                    <span className="absolute -top-1.5 right-2 px-1.5 py-px rounded bg-amber-400 text-black text-[8px] font-black uppercase leading-none">
                      Popular
                    </span>
                  )}
                  <span className="flex items-center gap-1 font-display font-black text-sm text-white">
                    <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>{pkg.coins}</span>
                  </span>
                  <span className="text-xs font-extrabold text-[#00d2ff] shrink-0">
                    ৳{pkg.priceBdt}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 2. Compact Payment Method Selector */}
          <div className="grid grid-cols-3 gap-1.5">
            {PAYMENT_METHODS.map((pm) => {
              const active = method === pm.id;
              return (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => handleMethodChange(pm.id)}
                  className={`min-h-[44px] py-2 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                    active
                      ? `${pm.bgActive} ${pm.borderActive} shadow-sm`
                      : 'bg-[#151a2d] border-[#252a3d] hover:border-[#3c4666]'
                  }`}
                >
                  <span className={`text-sm font-black ${pm.badgeColor}`}>{pm.name}</span>
                </button>
              );
            })}
          </div>

          {/* 3. Streamlined Payment Number / Request Card */}
          <div className="p-3 rounded-2xl bg-gradient-to-b from-[#0d1626] to-[#080a12] border border-emerald-500/45 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs sm:text-sm font-black text-emerald-300">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{activeMethod.name} (Personal)</span>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/35 text-amber-300 text-xs font-black shrink-0">
                ৳{selectedPackage.priceBdt} টাকা
              </span>
            </div>

            {targetNumber ? (
              copiedNum ? (
                <>
                  <div
                    onClick={handleCopyNumber}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleCopyNumber();
                      }
                    }}
                    className="suzika-rgb-copy-border p-[2px] rounded-xl cursor-pointer animate-in fade-in duration-150"
                  >
                    <div className="bg-[#090d18] rounded-[10px] px-3 py-2 text-center space-y-1">
                      <div className="suzika-rgb-copy-text text-lg sm:text-xl font-black leading-snug tracking-tight">
                        কপি হয়ে গেছে, এখন সেন্ড মানি করেন
                      </div>
                      <div className="flex items-center justify-center gap-1.5 text-[11px] font-mono font-bold text-emerald-300">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{targetNumber} · কপি হয়েছে</span>
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#b9c0d4] leading-snug">
                    ৳{selectedPackage.priceBdt} Send Money করে নিচে TrxID বা স্ক্রিনশট দিন।
                  </p>
                </>
              ) : (
                <>
                  <div
                    onClick={handleCopyNumber}
                    className="flex items-center justify-between gap-2 bg-[#111522] border border-emerald-500/35 rounded-xl px-3 py-1.5 cursor-pointer hover:border-emerald-400 transition-colors"
                  >
                    <span className="font-mono text-lg sm:text-xl font-black text-white tracking-wider select-all truncate">
                      {targetNumber}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopyNumber();
                      }}
                      className="min-h-[44px] px-3.5 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer shrink-0 shadow"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>কপি করুন</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-[#b9c0d4] leading-snug">
                    নাম্বার কপি করে ৳{selectedPackage.priceBdt} Send Money করুন, তারপর নিচে TrxID বা স্ক্রিনশট দিন।
                  </p>
                </>
              )
            ) : isPendingNumberApproval ? (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/35 space-y-1 text-center">
                <div className="flex items-center justify-center gap-1.5 text-xs font-black text-amber-300">
                  <Clock className="w-3.5 h-3.5 animate-pulse" />
                  <span>রিকোয়েস্ট পাঠানো হয়েছে</span>
                </div>
                <p className="text-[11px] text-[#d5cce7] leading-snug">
                  অ্যাডমিন অনুমোদন করলে এখানে {activeMethod.name} নাম্বার সাথে সাথে দেখাবে।
                </p>
              </div>
            ) : isNumberHidden ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[11px] text-[#c7cee0]">
                  <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>
                    নিরাপত্তার জন্য {activeMethod.name} নাম্বার লুকানো আছে — নাম্বার পেতে রিকোয়েস্ট পাঠান।
                  </span>
                </div>

                {!isLoggedInUser && (
                  <div className="relative">
                    <Smartphone className="w-4 h-4 text-[#9da4b8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={accountPhone}
                      onChange={(e) => setAccountPhone(e.target.value)}
                      placeholder="আপনার মোবাইল নম্বর (01XXXXXXXXX)"
                      className="w-full min-h-[44px] bg-[#080a12] border border-[#252a3d] focus:border-[#00d2ff] rounded-xl pl-9 pr-3 py-2 text-xs text-white font-mono focus:outline-none"
                    />
                  </div>
                )}

                {latestMethodRequest?.status === 'rejected' && (
                  <p className="text-[11px] text-red-300">
                    আগের রিকোয়েস্টটি বাতিল হয়েছে — আবার রিকোয়েস্ট পাঠাতে পারেন।
                  </p>
                )}

                <button
                  type="button"
                  disabled={isRequestingNumber}
                  onClick={handleRequestNumber}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-gradient-to-r from-[#00d2ff] via-[#3b82f6] to-[#8b4dff] text-white text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer disabled:opacity-60 shadow"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {isRequestingNumber
                      ? 'রিকোয়েস্ট পাঠানো হচ্ছে...'
                      : `${activeMethod.name} নাম্বার রিকোয়েস্ট পাঠান`}
                  </span>
                </button>
              </div>
            ) : (
              <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs text-center">
                {activeMethod.name} নম্বর এখনো সেট করা হয়নি।
              </div>
            )}
          </div>

          {errorMsg && !targetNumber && (
            <div className="p-2 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-[11px]">
              {errorMsg}
            </div>
          )}

          {/* 4. Compact TrxID / Screenshot Confirmation Form */}
          {targetNumber && (
            <form onSubmit={handleSubmit} className="space-y-2">
              {!isLoggedInUser && (
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-[#9da4b8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={accountPhone}
                    onChange={(e) => setAccountPhone(e.target.value)}
                    placeholder="আপনার মোবাইল নম্বর (01XXXXXXXXX)"
                    className="w-full min-h-[44px] bg-[#080a12] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl pl-9 pr-3 py-2 text-xs text-white font-mono focus:outline-none"
                  />
                </div>
              )}

              <input
                type="text"
                value={trxId}
                onChange={(e) => setTrxId(e.target.value)}
                placeholder="লাস্ট নম্বর অথবা TrxID লিখুন (যেমন: 4521 বা 9GH7K2M1)"
                className="w-full min-h-[44px] bg-[#080a12] border border-[#252a3d] focus:border-[#ff35bb] rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none"
              />

              <input
                ref={screenshotInputRef}
                type="file"
                accept="image/*"
                onChange={handleScreenshotChange}
                className="hidden"
              />

              {screenshotUrl ? (
                <div className="flex items-center justify-between gap-2 p-1.5 rounded-xl bg-[#080a12] border border-emerald-500/40">
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src={screenshotUrl}
                      alt="Payment screenshot"
                      className="w-10 h-10 rounded-lg object-cover border border-white/15 shrink-0"
                    />
                    <span className="text-[11px] font-bold text-emerald-300 truncate">
                      স্ক্রিনশট যুক্ত হয়েছে ✓
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScreenshotUrl('')}
                    className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/35 text-red-300 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
                    aria-label="Remove screenshot"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isCompressingShot}
                  onClick={() => screenshotInputRef.current?.click()}
                  className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-[#151a2d] hover:bg-[#1b223a] border border-dashed border-[#00d2ff]/45 text-[#00d2ff] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{isCompressingShot ? 'লোড হচ্ছে...' : 'পেমেন্ট স্ক্রিনশট দিন (Optional)'}</span>
                </button>
              )}

              {errorMsg && (
                <div className="p-2 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-[11px]">
                  {errorMsg}
                </div>
              )}

              {submittedNotice && (
                <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] leading-snug">
                  {submittedNotice}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || isCompressingShot}
                className="w-full min-h-[48px] py-2.5 rounded-2xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-[#ff35bb]/25 hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? 'জমা হচ্ছে...'
                    : `কনফার্ম করুন (${selectedPackage.coins} Coins · ৳${selectedPackage.priceBdt})`}
                </span>
              </button>
            </form>
          )}

          {/* Recent User Recharge History */}
          {userRequests.length > 0 && (
            <div className="pt-2 border-t border-[#252a3d] space-y-1 max-h-28 overflow-y-auto pr-0.5">
              {userRequests.slice(0, 4).map((req) => (
                <div
                  key={req.id}
                  className="px-2.5 py-1.5 rounded-xl bg-[#0b0e18] border border-[#252a3d] flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {req.screenshotUrl && (
                      <img
                        src={req.screenshotUrl}
                        alt="Proof"
                        className="w-7 h-7 rounded object-cover border border-white/10 shrink-0"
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
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 shrink-0 ${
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
          )}
        </div>
      </div>
    </div>
  );
};
