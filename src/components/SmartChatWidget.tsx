import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Coins,
  Image as ImageIcon,
  Lock,
  LogIn,
  MessageCircle,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Users,
  X,
} from 'lucide-react';
import {
  SmartChatMessage,
  SmartChatParticipantStatus,
  UserAccount,
  UserProfile,
} from '../types';
import { compressImageFile } from '../utils/imageCompressor';
import { soundFX } from '../utils/audio';
import { ChatQuotaStatus } from '../utils/deviceAccountGuard';
import { AutoScrollSentinel } from './AutoScrollSentinel';
import { FormattedChatText } from './FormattedChatText';

interface SmartChatWidgetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  messages: SmartChatMessage[];
  participantStatuses: SmartChatParticipantStatus[];
  registeredUsers: UserAccount[];
  userProfile: UserProfile;
  isAdmin: boolean;
  myParticipantId: string;
  onSendMessage: (payload: {
    roomId: string;
    text: string;
    imageUrl?: string;
  }) => Promise<boolean>;
  onMarkRoomRead: (roomId: string) => void;
  onTypingChange: (roomId: string | null) => void;
  onOpenLogin: () => void;
  chatQuota?: ChatQuotaStatus;
  onOpenCoinRecharge?: () => void;
  hideFloatingButton?: boolean;
  officialName?: string;
  officialAvatarUrl?: string;
  aiAutoReplyEnabled?: boolean;
  onToggleAiAutoReply?: (enabled: boolean) => void;
  aiReplyingRoomId?: string | null;
  aiReplyError?: string | null;
  onClearAiReplyError?: () => void;
  requestedTarget?: {
    roomId: string;
    displayName?: string;
    avatarUrl?: string;
    avatarText?: string;
    phone?: string;
    seq: number;
  } | null;
}

const CHAT_EMOJIS = [
  '❤️',
  '🔥',
  '😍',
  '😘',
  '👋',
  '🎉',
  '👍',
  '😂',
  '🥰',
  '💕',
  '✨',
  '🎬',
  '📸',
  '🙏',
  '💯',
  '🌟',
];

function formatChatTime(ms: number): string {
  if (!ms || Number.isNaN(ms)) return '';
  try {
    const d = new Date(ms);
    return d.toLocaleTimeString('bn-BD', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

function formatLastSeen(ms?: number): string {
  if (!ms || ms <= 0) return 'অফলাইন';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'এইমাত্র সক্রিয় ছিলেন';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} মিনিট আগে সক্রিয়`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} ঘণ্টা আগে সক্রিয়`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} দিন আগে সক্রিয়`;
}

export const SmartChatWidget: React.FC<SmartChatWidgetProps> = ({
  isOpen,
  onOpenChange,
  messages,
  participantStatuses,
  registeredUsers,
  userProfile,
  isAdmin,
  myParticipantId,
  onSendMessage,
  onMarkRoomRead,
  onTypingChange,
  onOpenLogin,
  chatQuota,
  onOpenCoinRecharge,
  hideFloatingButton = false,
  officialName = 'SUZIKA Official',
  officialAvatarUrl = '/pwa-192x192.png',
  aiAutoReplyEnabled = true,
  onToggleAiAutoReply,
  aiReplyingRoomId = null,
  aiReplyError = null,
  onClearAiReplyError,
  requestedTarget = null,
}) => {
  const resolvedOfficialName = (officialName || '').trim() || 'SUZIKA Official';
  const resolvedOfficialAvatar = (officialAvatarUrl || '').trim() || '/pwa-192x192.png';
  const defaultDmRoomId = `dm-${myParticipantId}`;
  const [activeRoomId, setActiveRoomId] = useState<string>(() =>
    isAdmin ? 'community' : defaultDmRoomId
  );
  const [mobilePanel, setMobilePanel] = useState<'chat' | 'rooms'>('chat');
  const [railSearch, setRailSearch] = useState('');
  const [railFilter, setRailFilter] = useState<'all' | 'unread'>('all');
  const [visibleThreadsLimit, setVisibleThreadsLimit] = useState(40);
  const [visibleOnlineLimit, setVisibleOnlineLimit] = useState(30);
  const [inputText, setInputText] = useState('');
  const [attachedImage, setAttachedImage] = useState<string>('');
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const sidebarScrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingThrottleRef = useRef<number>(0);
  const typingStopTimerRef = useRef<number | null>(null);
  const submitLockRef = useRef<boolean>(false);
  const lastSubmittedSigRef = useRef<{ sig: string; ts: number }>({ sig: '', ts: 0 });

  // Refresh clock while open so online/typing cutoffs update cleanly
  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const t = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, [isOpen]);

  // Switch directly into requested user's DM room when clicked from Admin Users list
  useEffect(() => {
    if (isAdmin && requestedTarget?.roomId) {
      setActiveRoomId(requestedTarget.roomId);
      setMobilePanel('chat');
    }
  }, [isAdmin, requestedTarget?.roomId, requestedTarget?.seq]);

  // Keep activeRoomId valid across guest/user/admin transitions
  useEffect(() => {
    if (isAdmin) {
      const targetExistsAsUserOrStatus =
        activeRoomId === requestedTarget?.roomId ||
        registeredUsers.some((u) => `dm-${u.id}` === activeRoomId) ||
        participantStatuses.some((s) => `dm-${s.id}` === activeRoomId);

      if (
        activeRoomId === 'dm-admin-suzika' ||
        (activeRoomId.startsWith('dm-') &&
          !targetExistsAsUserOrStatus &&
          !messages.some((m) => m.roomId === activeRoomId))
      ) {
        const unreadDm = messages.find(
          (m) => m.roomId.startsWith('dm-') && m.senderRole !== 'admin' && m.readByAdmin !== true
        );
        const latestDm = [...messages]
          .reverse()
          .find((m) => m.roomId.startsWith('dm-') && m.roomId !== 'dm-admin-suzika');
        setActiveRoomId(unreadDm?.roomId || latestDm?.roomId || 'community');
      }
      return;
    }
    if (activeRoomId !== 'community' && activeRoomId !== defaultDmRoomId) {
      setActiveRoomId(defaultDmRoomId);
    }
  }, [isAdmin, activeRoomId, defaultDmRoomId, messages, requestedTarget?.roomId, registeredUsers, participantStatuses]);

  // Mark active room messages read when open
  useEffect(() => {
    if (isOpen && activeRoomId) {
      onMarkRoomRead(activeRoomId);
    }
  }, [isOpen, activeRoomId, messages.length, onMarkRoomRead]);

  // Clear typing status on close/unmount
  useEffect(() => {
    if (!isOpen) {
      onTypingChange(null);
      setShowEmojiPicker(false);
    }
  }, [isOpen, onTypingChange]);

  // Build real DM threads list for Admin, or personal DM thread for normal user
  const dmThreads = useMemo(() => {
    if (!isAdmin) {
      const dmMsgs = messages.filter((m) => m.roomId === defaultDmRoomId);
      const lastMsg = dmMsgs[dmMsgs.length - 1];
      const unread = dmMsgs.filter(
        (m) => m.senderRole === 'admin' && m.readByUser !== true
      ).length;
      return [
        {
          roomId: defaultDmRoomId,
          title: resolvedOfficialName,
          subtitle: lastMsg
            ? lastMsg.text || '📷 ছবি পাঠানো হয়েছে'
            : 'সরাসরি মেসেজ পাঠান',
          avatarUrl: resolvedOfficialAvatar,
          avatarText: resolvedOfficialName.charAt(0).toUpperCase() || 'S',
          unread,
          lastAtMs: lastMsg?.createdAtMs || 0,
        },
      ];
    }

    const threadMap = new Map<
      string,
      {
        roomId: string;
        title: string;
        subtitle: string;
        avatarUrl: string;
        avatarText: string;
        unread: number;
        lastAtMs: number;
      }
    >();

    messages.forEach((m) => {
      if (!m.roomId.startsWith('dm-')) return;
      const existing = threadMap.get(m.roomId);
      const isUnreadForAdmin = m.senderRole !== 'admin' && m.readByAdmin !== true;
      const preview = m.text || (m.imageUrl ? '📷 ছবি পাঠানো হয়েছে' : '');

      if (!existing) {
        threadMap.set(m.roomId, {
          roomId: m.roomId,
          title: m.senderRole === 'user' ? m.senderName : m.roomId.replace('dm-', ''),
          subtitle: preview,
          avatarUrl: m.senderRole === 'user' ? m.senderAvatarUrl || '' : '',
          avatarText:
            m.senderRole === 'user'
              ? m.senderAvatarText || m.senderName.charAt(0).toUpperCase() || 'U'
              : 'U',
          unread: isUnreadForAdmin ? 1 : 0,
          lastAtMs: m.createdAtMs,
        });
      } else {
        if (m.senderRole === 'user' && m.senderName) {
          existing.title = m.senderName;
          if (m.senderAvatarUrl) existing.avatarUrl = m.senderAvatarUrl;
          if (m.senderAvatarText) existing.avatarText = m.senderAvatarText;
        }
        if (m.createdAtMs >= existing.lastAtMs) {
          existing.lastAtMs = m.createdAtMs;
          existing.subtitle = preview;
        }
        if (isUnreadForAdmin) existing.unread += 1;
      }
    });

    if (requestedTarget?.roomId && !threadMap.has(requestedTarget.roomId)) {
      const targetUserId = requestedTarget.roomId.replace(/^dm-/, '');
      const reg = registeredUsers.find((u) => u.id === targetUserId);
      const displayName = requestedTarget.displayName || reg?.name || targetUserId;
      threadMap.set(requestedTarget.roomId, {
        roomId: requestedTarget.roomId,
        title: displayName,
        subtitle: requestedTarget.phone ? `📞 ${requestedTarget.phone} · নতুন চ্যাট` : 'সরাসরি SMS পাঠান',
        avatarUrl: requestedTarget.avatarUrl || reg?.avatarUrl || '',
        avatarText:
          requestedTarget.avatarText ||
          reg?.avatarText ||
          displayName.charAt(0).toUpperCase() ||
          'U',
        unread: 0,
        lastAtMs: Date.now(),
      });
    }

    return Array.from(threadMap.values()).sort((a, b) => b.lastAtMs - a.lastAtMs);
  }, [isAdmin, messages, defaultDmRoomId, resolvedOfficialName, resolvedOfficialAvatar, requestedTarget, registeredUsers]);

  const communityMessages = useMemo(
    () => messages.filter((m) => m.roomId === 'community'),
    [messages]
  );

  // Real unread count badge (zero fake numbers)
  const totalUnreadCount = useMemo(() => {
    if (isAdmin) {
      return messages.filter(
        (m) => m.senderRole !== 'admin' && m.readByAdmin !== true
      ).length;
    }
    return messages.filter(
      (m) =>
        m.roomId === defaultDmRoomId &&
        m.senderRole === 'admin' &&
        m.readByUser !== true
    ).length;
  }, [isAdmin, messages, defaultDmRoomId]);

  // Real online status for Admin & Registered Users (NO fake online users)
  const adminStatusDoc = useMemo(
    () => participantStatuses.find((s) => s.id === 'admin-suzika'),
    [participantStatuses]
  );
  const isAdminOnline = Boolean(
    adminStatusDoc?.isOnline && nowMs - (adminStatusDoc.lastSeenAtMs || 0) <= 150_000
  );

  const realOnlineParticipants = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        avatarUrl?: string;
        avatarText: string;
        role: 'user' | 'admin';
        isOnline: boolean;
        lastSeenAtMs: number;
      }
    >();

    participantStatuses.forEach((st) => {
      const online = Boolean(
        st.isOnline && nowMs - (st.lastSeenAtMs || 0) <= 150_000
      );
      if (online) {
        const isOfficialAdmin = st.role === 'admin' || st.id === 'admin-suzika';
        if (isAdmin && isOfficialAdmin) return;
        map.set(st.id, {
          id: st.id,
          name: isOfficialAdmin ? resolvedOfficialName : st.name || 'SUZIKA User',
          avatarUrl: isOfficialAdmin ? (st.avatarUrl || resolvedOfficialAvatar) : st.avatarUrl,
          avatarText: st.avatarText || (st.name?.charAt(0).toUpperCase() || 'U'),
          role: st.role,
          isOnline: true,
          lastSeenAtMs: st.lastSeenAtMs,
        });
      }
    });

    registeredUsers.forEach((u) => {
      const online = Boolean(
        u.isActive !== false &&
          typeof u.lastActiveAtMs === 'number' &&
          nowMs - u.lastActiveAtMs <= 3.5 * 60 * 1000
      );
      if (online && !map.has(u.id)) {
        map.set(u.id, {
          id: u.id,
          name: u.name || 'Member',
          avatarUrl: u.avatarUrl,
          avatarText: u.avatarText || (u.name?.charAt(0).toUpperCase() || 'M'),
          role: 'user',
          isOnline: true,
          lastSeenAtMs: u.lastActiveAtMs || nowMs,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.role === 'admin' && b.role !== 'admin') return -1;
      if (b.role === 'admin' && a.role !== 'admin') return 1;
      return b.lastSeenAtMs - a.lastSeenAtMs;
    });
  }, [participantStatuses, registeredUsers, nowMs, resolvedOfficialName, resolvedOfficialAvatar, isAdmin]);

  const filteredDmThreads = useMemo(() => {
    const q = railSearch.trim().toLowerCase();
    return dmThreads.filter((t) => {
      if (isAdmin && railFilter === 'unread' && t.unread <= 0) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q) ||
        t.roomId.toLowerCase().includes(q)
      );
    });
  }, [dmThreads, railSearch, railFilter, isAdmin]);

  const filteredOnlineParticipants = useMemo(() => {
    const q = railSearch.trim().toLowerCase();
    if (!q) return realOnlineParticipants;
    return realOnlineParticipants.filter((p) => p.name.toLowerCase().includes(q));
  }, [realOnlineParticipants, railSearch]);

  const activeMessages = useMemo(
    () =>
      messages
        .filter((m) => m.roomId === activeRoomId)
        .sort((a, b) => a.createdAtMs - b.createdAtMs),
    [messages, activeRoomId]
  );

  // Scroll cleanly to newest message or active AI typing indicator
  const isOfficialTypingInActiveRoom = useMemo(() => {
    if (isAdmin || !activeRoomId.startsWith('dm-')) return false;
    if (aiReplyingRoomId === activeRoomId) return true;
    return Boolean(
      adminStatusDoc?.typingInRoom === activeRoomId &&
        nowMs - (adminStatusDoc?.typingUpdatedAtMs || 0) < 15000
    );
  }, [isAdmin, activeRoomId, aiReplyingRoomId, adminStatusDoc?.typingInRoom, adminStatusDoc?.typingUpdatedAtMs, nowMs]);

  useEffect(() => {
    if (!isOpen) return;
    const t = window.setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [isOpen, activeRoomId, activeMessages.length, isOfficialTypingInActiveRoom]);

  const activeThreadMeta = useMemo(() => {
    if (activeRoomId === 'community') {
      return {
        title: 'SUZIKA Community Live',
        subtitle:
          realOnlineParticipants.length > 0
            ? `${realOnlineParticipants.length} জন এখন অনলাইনে আছেন`
            : 'সবাই মিলে রিয়েল-টাইম লাইভ চ্যাট',
        avatarText: 'C',
        avatarUrl: '',
        isOnline: realOnlineParticipants.length > 0,
        isCommunity: true,
      };
    }

    if (!isAdmin) {
      const isTypingNow = isOfficialTypingInActiveRoom;
      const isEffectivelyOnline = isAdminOnline || aiAutoReplyEnabled;
      const statusSubtitle = isTypingNow
        ? 'Typing...'
        : isAdminOnline
        ? 'অনলাইনে আছেন · সরাসরি চ্যাট'
        : aiAutoReplyEnabled
        ? 'সক্রিয় আছেন · সরাসরি চ্যাট'
        : formatLastSeen(adminStatusDoc?.lastSeenAtMs);

      return {
        title: resolvedOfficialName,
        subtitle: statusSubtitle,
        avatarText: resolvedOfficialName.charAt(0).toUpperCase() || 'S',
        avatarUrl: resolvedOfficialAvatar,
        isOnline: isEffectivelyOnline,
        isTyping: isTypingNow,
        isCommunity: false,
        aiEnabled: aiAutoReplyEnabled,
      };
    }

    const thread = dmThreads.find((t) => t.roomId === activeRoomId);
    const targetId = activeRoomId.replace(/^dm-/, '');
    const st = participantStatuses.find((p) => p.id === targetId);
    const regUser = registeredUsers.find((u) => u.id === targetId);
    const matchedTarget = requestedTarget?.roomId === activeRoomId ? requestedTarget : null;
    const targetOnline = Boolean(
      (st?.isOnline && nowMs - (st.lastSeenAtMs || 0) <= 150_000) ||
        (regUser?.isActive !== false &&
          typeof regUser?.lastActiveAtMs === 'number' &&
          nowMs - regUser.lastActiveAtMs <= 3.5 * 60 * 1000)
    );
    const lastSeen = st?.lastSeenAtMs || regUser?.lastActiveAtMs;
    const phoneSuffix = (matchedTarget?.phone || regUser?.phone)
      ? ` · ${matchedTarget?.phone || regUser?.phone}`
      : '';

    return {
      title: matchedTarget?.displayName || thread?.title || regUser?.name || st?.name || 'User Chat',
      subtitle: `${targetOnline ? 'অনলাইনে আছেন' : formatLastSeen(lastSeen)}${phoneSuffix}`,
      avatarText: matchedTarget?.avatarText || thread?.avatarText || regUser?.avatarText || 'U',
      avatarUrl: matchedTarget?.avatarUrl || thread?.avatarUrl || regUser?.avatarUrl || '',
      isOnline: targetOnline,
      isCommunity: false,
    };
  }, [
    activeRoomId,
    isAdmin,
    isAdminOnline,
    adminStatusDoc?.lastSeenAtMs,
    dmThreads,
    participantStatuses,
    registeredUsers,
    realOnlineParticipants.length,
    nowMs,
    resolvedOfficialName,
    resolvedOfficialAvatar,
    aiAutoReplyEnabled,
    isOfficialTypingInActiveRoom,
    requestedTarget,
  ]);

  const handleInputTextChange = (val: string) => {
    setInputText(val);
    setSendError(null);
    const now = Date.now();
    if (val.trim().length > 0) {
      if (now - typingThrottleRef.current > 2200) {
        typingThrottleRef.current = now;
        onTypingChange(activeRoomId);
      }
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = window.setTimeout(() => {
        onTypingChange(null);
      }, 4000);
    } else {
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      onTypingChange(null);
    }
  };

  const handleSelectImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsProcessingImage(true);
    setSendError(null);
    try {
      let dataUrl = await compressImageFile(file, 720, 0.72);
      if (dataUrl.length > 360_000) {
        dataUrl = await compressImageFile(file, 520, 0.58);
      }
      setAttachedImage(dataUrl);
      soundFX.playPop();
    } catch {
      setSendError('ছবি প্রসেস করা যায়নি — অনুগ্রহ করে সঠিক ছবি বেছে নিন।');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const isComposerLocked =
    !isAdmin &&
    (chatQuota?.tier === 'guest_limit_reached' || chatQuota?.tier === 'account_no_coins');

  const handleSubmitMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isAdmin && chatQuota?.tier === 'guest_limit_reached') {
      soundFX.playPop();
      onOpenLogin();
      return;
    }
    if (!isAdmin && chatQuota?.tier === 'account_no_coins') {
      soundFX.playPop();
      onOpenCoinRecharge?.();
      return;
    }

    const cleanText = inputText.trim();
    if ((!cleanText && !attachedImage) || isSending || submitLockRef.current) return;

    const sig = `${activeRoomId}::${cleanText}::${attachedImage ? attachedImage.slice(0, 48) : ''}`;
    const now = Date.now();
    if (lastSubmittedSigRef.current.sig === sig && now - lastSubmittedSigRef.current.ts < 2000) {
      return;
    }

    submitLockRef.current = true;
    lastSubmittedSigRef.current = { sig, ts: now };
    setIsSending(true);
    setSendError(null);
    if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
    onTypingChange(null);

    try {
      const ok = await onSendMessage({
        roomId: activeRoomId,
        text: cleanText,
        imageUrl: attachedImage || undefined,
      });
      if (ok) {
        soundFX.playPop();
        setInputText('');
        setAttachedImage('');
        setShowEmojiPicker(false);
      } else {
        setSendError(
          chatQuota?.tier === 'guest_limit_reached'
            ? 'আপনার ৫টি ফ্রি গেস্ট SMS শেষ — চ্যাট চালিয়ে যেতে অ্যাকাউন্ট খুলুন।'
            : chatQuota?.tier === 'account_no_coins'
            ? 'ব্যালেন্স ০ Coin — প্রতি SMS ১ কয়েন দিয়ে চ্যাট করতে রিচার্জ করুন।'
            : 'মেসেজ পাঠানো যায়নি — আবার চেষ্টা করুন।'
        );
      }
    } catch {
      setSendError('নেটওয়ার্ক সমস্যার কারণে মেসেজ পাঠানো যায়নি।');
    } finally {
      submitLockRef.current = false;
      setIsSending(false);
    }
  };

  return (
    <>
      {/* 1. Enlarged Premium Floating Chat Button (~72x72) with Animated RGB Neon Border (Cyan, Blue, Purple, Pink) */}
      {!hideFloatingButton && !isOpen && (
        <div className="fixed bottom-[82px] right-3.5 sm:bottom-[88px] sm:right-6 z-40 group">
          {/* Smooth Multi-color RGB Aura Glow & Subtle Pulse */}
          <div
            aria-hidden="true"
            className="suzika-chat-fab-aura absolute -inset-2.5 rounded-full pointer-events-none opacity-85 group-hover:opacity-100 group-hover:scale-115 transition-all duration-300"
          />

          {/* Rotating RGB Neon Border Ring (Cyan, Blue, Purple, Pink) */}
          <div className="relative w-[68px] h-[68px] sm:w-[72px] sm:h-[72px] rounded-full p-[3.5px] overflow-hidden shadow-[0_10px_34px_rgba(0,0,0,0.72)] group-hover:scale-[1.08] group-hover:shadow-[0_12px_40px_rgba(0,210,255,0.42)] active:scale-95 transition-all duration-200 ease-out">
            <div
              aria-hidden="true"
              className="suzika-chat-fab-ring absolute -inset-[55%] pointer-events-none"
            />

            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                onOpenChange(true);
              }}
              aria-label="Open Smart Live Chat"
              title="স্মার্ট চ্যাট ওপেন করুন"
              className="relative z-10 w-full h-full rounded-full bg-gradient-to-b from-[#131932] to-[#090d1a] hover:from-[#1b2345] hover:to-[#0f1529] text-white flex items-center justify-center transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00d2ff]"
            >
              {/* Luminous White Glowing Chat Bubble Logo (~42px) */}
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="w-[38px] h-[38px] sm:w-[42px] sm:h-[42px] shrink-0 drop-shadow-[0_0_10px_rgba(255,255,255,0.9)] group-hover:scale-110 group-hover:-rotate-3 group-hover:drop-shadow-[0_0_16px_rgba(255,255,255,1)] transition-all duration-200 ease-out"
              >
                <path
                  d="M12 2.75C6.615 2.75 2.25 6.53 2.25 11.2c0 2.09.88 4 2.34 5.47-.22 1.38-.82 2.65-1.56 3.55a.65.65 0 0 0 .56 1.06c1.66-.14 3.4-.69 4.72-1.46 1.15.37 2.4.58 3.69.58 5.385 0 9.75-3.78 9.75-8.45S17.385 2.75 12 2.75Z"
                  fill="#ffffff"
                />
                <circle cx="8.25" cy="11.35" r="1.35" fill="#0b0f1e" />
                <circle cx="12" cy="11.35" r="1.35" fill="#0b0f1e" />
                <circle cx="15.75" cy="11.35" r="1.35" fill="#0b0f1e" />
              </svg>
            </button>
          </div>

          {/* Real Unread Badge */}
          {totalUnreadCount > 0 && (
            <span
              aria-label={`${totalUnreadCount} unread messages`}
              className="absolute -top-1 -right-1 z-20 min-w-[24px] h-[24px] px-1.5 rounded-full bg-gradient-to-r from-[#ff2a5f] to-[#ff35bb] border-2 border-[#080a12] text-white text-[11px] font-mono-numbers font-extrabold flex items-center justify-center shadow-lg pointer-events-none"
            >
              {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
            </span>
          )}

          {/* Subtle Hover Label on Desktop */}
          <span className="hidden sm:block pointer-events-none opacity-0 group-hover:opacity-100 group-hover:-translate-x-1 transition-all duration-200 absolute right-full mr-3 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-xl bg-[#0e1324]/95 border border-[#2b3456] text-xs font-semibold text-white whitespace-nowrap shadow-xl">
            লাইভ চ্যাট
          </span>
        </div>
      )}

      {/* 2. Large, Modern, Responsive Real-Time Messaging Window */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="SUZIKA Real-Time Messaging"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
        >
          <div className="relative w-full h-[100dvh] sm:h-[min(660px,86vh)] sm:max-w-4xl bg-[#0c101d] sm:rounded-3xl border-0 sm:border sm:border-[#2a3352] shadow-[0_24px_80px_rgba(0,0,0,0.8)] overflow-hidden flex flex-col md:grid md:grid-cols-[268px_1fr]">
            {/* Subtle top RGB accent hairline */}
            <div
              aria-hidden="true"
              className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-[#ff2a5f] via-[#2979ff] via-[#00e676] via-[#8b4dff] to-[#00d2ff] z-30 pointer-events-none"
            />

            {/* Mobile Top Switcher Bar (Always Visible on <768px) */}
            <div className="md:hidden px-3 pt-2.5 pb-2 bg-[#090c17] border-b border-[#1f263d] flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMobilePanel('chat')}
                className={`flex-1 min-h-[40px] rounded-xl text-xs font-bold transition-colors ${
                  mobilePanel === 'chat'
                    ? 'bg-[#1a223d] text-white border border-[#8b4dff]/50'
                    : 'text-[#9da4b8] hover:text-white'
                }`}
              >
                চ্যাট
              </button>
              <button
                type="button"
                onClick={() => setMobilePanel('rooms')}
                className={`flex-1 min-h-[40px] rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                  mobilePanel === 'rooms'
                    ? 'bg-[#1a223d] text-white border border-[#00d2ff]/50'
                    : 'text-[#9da4b8] hover:text-white'
                }`}
              >
                <span>রুম ও অনলাইন</span>
                <span className="font-mono-numbers text-emerald-400">
                  ({realOnlineParticipants.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Close chat window"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[#141a2e] text-[#9da4b8] hover:text-white flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* LEFT RAIL: Channels, User Threads & Real Online Users */}
            <aside
              className={`${
                mobilePanel === 'rooms' ? 'flex' : 'hidden md:flex'
              } flex-col flex-1 min-h-0 h-full bg-[#090c17] border-r border-[#1f263d] overflow-hidden`}
            >
              {/* Rail Header (Desktop) */}
              <div className="hidden md:flex px-4 py-3.5 border-b border-[#1f263d] items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-sm text-white truncate">
                    মেসেজ ও চ্যাট
                  </h2>
                  <p className="text-[11px] text-[#9da4b8] truncate">
                    রিয়েল-টাইম Firebase মেসেঞ্জার
                  </p>
                </div>
              </div>

              {/* Scrollable Rooms & Real Online Participants */}
              <div ref={sidebarScrollRef} className="flex-1 overflow-y-auto p-3 space-y-4">
                {isAdmin && (
                  <div className="space-y-2 pb-1">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#9da4b8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={railSearch}
                        onChange={(e) => {
                          setRailSearch(e.target.value);
                          setVisibleThreadsLimit(40);
                          setVisibleOnlineLimit(30);
                        }}
                        placeholder="ইউজার খুঁজুন..."
                        className="w-full bg-[#111629] border border-[#232c4a] focus:border-[#00d2ff] rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#9da4b8]/60 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRailFilter('all')}
                        className={`py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                          railFilter === 'all'
                            ? 'bg-[#1a223d] text-white border-[#8b4dff]/50'
                            : 'bg-[#101526] text-[#9da4b8] border-[#1f263d]'
                        }`}
                      >
                        সব ({dmThreads.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRailFilter('unread')}
                        className={`py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                          railFilter === 'unread'
                            ? 'bg-[#ff2a5f]/20 text-[#ff8cb0] border-[#ff2a5f]/50'
                            : 'bg-[#101526] text-[#9da4b8] border-[#1f263d]'
                        }`}
                      >
                        Unread ({dmThreads.filter((t) => t.unread > 0).length})
                      </button>
                    </div>
                  </div>
                )}

                {/* Direct Conversations */}
                <div className="space-y-1.5">
                  <div className="px-1.5 text-[11px] font-semibold text-[#9da4b8]">
                    {isAdmin ? `ইউজার ইনবক্স (${filteredDmThreads.length})` : 'সরাসরি চ্যাট'}
                  </div>

                  {filteredDmThreads.length === 0 ? (
                    <div className="px-3 py-2.5 rounded-xl bg-[#111629] border border-[#1f263d] text-xs text-[#9da4b8]">
                      {railSearch || railFilter === 'unread'
                        ? 'এই ফিল্টারে কোনো চ্যাট পাওয়া যায়নি।'
                        : 'এখনো কোনো ইউজার সরাসরি মেসেজ পাঠায়নি।'}
                    </div>
                  ) : (
                    <>
                      {filteredDmThreads.slice(0, visibleThreadsLimit).map((thread) => {
                        const selected = activeRoomId === thread.roomId;
                        return (
                          <button
                            key={thread.roomId}
                            type="button"
                            onClick={() => {
                              soundFX.playPop();
                              setActiveRoomId(thread.roomId);
                              setMobilePanel('chat');
                            }}
                            className={`w-full min-h-[54px] px-2.5 py-2 rounded-2xl flex items-center gap-2.5 text-left transition-all ${
                              selected
                                ? 'bg-[#1a223d] border border-[#8b4dff]/55 shadow-md'
                                : 'bg-transparent hover:bg-[#13192c] border border-transparent'
                            }`}
                          >
                            <div className="relative w-10 h-10 rounded-full shrink-0 bg-gradient-to-br from-[#ff35bb] to-[#8b4dff] flex items-center justify-center text-white font-bold text-sm overflow-hidden">
                              {thread.avatarUrl ? (
                                <img
                                  src={thread.avatarUrl}
                                  alt={thread.title}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).src = '/pwa-192x192.png';
                                  }}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span>{thread.avatarText}</span>
                              )}
                              {!isAdmin && isAdminOnline && (
                                <span
                                  aria-label="Online"
                                  className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#090c17]"
                                />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-bold text-white truncate">
                                  {thread.title}
                                </span>
                                {thread.lastAtMs > 0 && (
                                  <span className="text-[10px] text-[#9da4b8] font-mono-numbers shrink-0">
                                    {formatChatTime(thread.lastAtMs)}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-1 mt-0.5">
                                <span className="text-[11px] text-[#9da4b8] truncate">
                                  {thread.subtitle}
                                </span>
                                {thread.unread > 0 && (
                                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#ff2a5f] text-white text-[10px] font-mono-numbers font-bold flex items-center justify-center shrink-0">
                                    {thread.unread}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                      <AutoScrollSentinel
                        hasMore={filteredDmThreads.length > visibleThreadsLimit}
                        onLoadMore={() => setVisibleThreadsLimit((c) => Math.min(filteredDmThreads.length, c + 40))}
                        label="আরও চ্যাট লোড হচ্ছে..."
                        remainingCount={Math.max(0, filteredDmThreads.length - visibleThreadsLimit)}
                        rootMargin="240px 0px"
                        scrollContainerRef={sidebarScrollRef}
                        className="py-2"
                      />
                    </>
                  )}
                </div>

                {/* Community Live Chat Room */}
                <div className="space-y-1.5">
                  <div className="px-1.5 text-[11px] font-semibold text-[#9da4b8]">
                    কমিউনিটি রুম
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setActiveRoomId('community');
                      setMobilePanel('chat');
                    }}
                    className={`w-full min-h-[54px] px-2.5 py-2 rounded-2xl flex items-center gap-2.5 text-left transition-all ${
                      activeRoomId === 'community'
                        ? 'bg-[#1a223d] border border-[#00d2ff]/55 shadow-md'
                        : 'bg-transparent hover:bg-[#13192c] border border-transparent'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full shrink-0 bg-gradient-to-br from-[#00d2ff] to-[#2979ff] flex items-center justify-center text-white">
                      <Users className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-white truncate">
                          SUZIKA Community Live
                        </span>
                        <span className="text-[10px] text-[#9da4b8] font-mono-numbers shrink-0">
                          {communityMessages.length}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#9da4b8] truncate mt-0.5">
                        {communityMessages[communityMessages.length - 1]?.text ||
                          'সবার সাথে রিয়েল-টাইম চ্যাট'}
                      </p>
                    </div>
                  </button>
                </div>

                {/* Real Online Users (Zero Fake Users, Paginated for 2k-5k scale) */}
                <div className="space-y-2 pt-2 border-t border-[#1f263d]">
                  <div className="px-1.5 flex items-center justify-between text-[11px] font-semibold text-[#9da4b8]">
                    <span>এখন অনলাইনে আছেন</span>
                    <span className="font-mono-numbers text-emerald-400">
                      {filteredOnlineParticipants.length}
                    </span>
                  </div>

                  {filteredOnlineParticipants.length === 0 ? (
                    <p className="px-2 py-2 text-[11px] text-[#9da4b8]/80">
                      এই মুহূর্তে অন্য কোনো সক্রিয় ইউজার অনলাইনে নেই।
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {filteredOnlineParticipants.slice(0, visibleOnlineLimit).map((person) => (
                        <button
                          key={person.id}
                          type="button"
                          onClick={() => {
                            if (isAdmin && person.role !== 'admin') {
                              soundFX.playPop();
                              setActiveRoomId(`dm-${person.id}`);
                              setMobilePanel('chat');
                            }
                          }}
                          className={`w-full px-2 py-1.5 rounded-xl bg-[#111629]/80 flex items-center gap-2.5 text-left ${
                            isAdmin && person.role !== 'admin' ? 'hover:bg-[#1a223d] cursor-pointer' : ''
                          }`}
                        >
                          <div className="relative w-8 h-8 rounded-full shrink-0 bg-gradient-to-br from-[#8b4dff] to-[#00d2ff] flex items-center justify-center text-white text-xs font-bold overflow-hidden">
                            {person.avatarUrl ? (
                              <img
                                src={person.avatarUrl}
                                alt={person.name}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).src = '/pwa-192x192.png';
                                }}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span>{person.avatarText}</span>
                            )}
                            <span
                              aria-label="Online"
                              className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#090c17]"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                              <span className="truncate">{person.name}</span>
                              {person.role === 'admin' && (
                                <ShieldCheck className="w-3.5 h-3.5 text-[#ff35bb] shrink-0" />
                              )}
                            </div>
                            <div className="text-[10px] text-emerald-400 truncate">
                              অনলাইনে আছেন
                            </div>
                          </div>
                        </button>
                      ))}
                      <AutoScrollSentinel
                        hasMore={filteredOnlineParticipants.length > visibleOnlineLimit}
                        onLoadMore={() => setVisibleOnlineLimit((c) => Math.min(filteredOnlineParticipants.length, c + 30))}
                        label="আরও অনলাইন ইউজার লোড হচ্ছে..."
                        remainingCount={Math.max(0, filteredOnlineParticipants.length - visibleOnlineLimit)}
                        rootMargin="240px 0px"
                        scrollContainerRef={sidebarScrollRef}
                        className="py-2"
                      />
                    </div>
                  )}
                </div>
              </div>
            </aside>

            {/* RIGHT PANE: Active Chat Header, Messages, Typing Indicator & Composer */}
            <section
              className={`${
                mobilePanel === 'chat' ? 'flex' : 'hidden md:flex'
              } flex-col flex-1 h-full min-h-0 bg-[#0c101d] overflow-hidden`}
            >

              {/* Conversation Header */}
              <header className="px-4 py-3 border-b border-[#1f263d] bg-[#101526]/90 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative w-10 h-10 rounded-full shrink-0 bg-gradient-to-br from-[#ff35bb] to-[#8b4dff] flex items-center justify-center text-white font-bold text-sm overflow-hidden">
                    {activeThreadMeta.avatarUrl ? (
                      <img
                        src={activeThreadMeta.avatarUrl}
                        alt={activeThreadMeta.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = '/pwa-192x192.png';
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : activeThreadMeta.isCommunity ? (
                      <Users className="w-5 h-5" />
                    ) : (
                      <span>{activeThreadMeta.avatarText}</span>
                    )}
                    {activeThreadMeta.isOnline && (
                      <span
                        aria-label="Online"
                        className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#101526]"
                      />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="font-display font-bold text-sm sm:text-base text-white truncate">
                        {activeThreadMeta.title}
                      </h3>
                      {activeRoomId !== 'community' && !isAdmin && (
                        <ShieldCheck className="w-4 h-4 text-[#00d2ff] shrink-0" />
                      )}
                    </div>
                    <p
                      className={`text-[11px] truncate ${
                        (activeThreadMeta as any).isTyping
                          ? 'text-[#00e676] font-semibold animate-pulse'
                          : activeThreadMeta.isOnline
                          ? 'text-emerald-400'
                          : 'text-[#9da4b8]'
                      }`}
                    >
                      {activeThreadMeta.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isAdmin && onToggleAiAutoReply && (
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        onToggleAiAutoReply(!aiAutoReplyEnabled);
                      }}
                      title="AI অটো-রিপ্লাই চালু বা বন্ধ করুন"
                      className={`min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 border transition-all ${
                        aiAutoReplyEnabled
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45 hover:bg-emerald-500/30'
                          : 'bg-[#161c32] text-[#9da4b8] border-[#273050] hover:text-white'
                      }`}
                    >
                      <Bot className="w-3.5 h-3.5 shrink-0" />
                      <span>{aiAutoReplyEnabled ? 'AI: ON' : 'AI: OFF'}</span>
                    </button>
                  )}

                  {!userProfile.isLoggedIn && !isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        onOpenLogin();
                      }}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#18203a] hover:bg-[#222c4f] border border-[#2f3b66] text-xs font-semibold text-[#00d2ff] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>প্রোফাইল লগইন</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    aria-label="Close chat window"
                    className="hidden md:flex min-w-[44px] min-h-[44px] rounded-xl bg-[#161c32] hover:bg-[#232b4a] border border-[#273050] text-[#9da4b8] hover:text-white items-center justify-center transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </header>

              {/* Scrollable Messages Area */}
              <div className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-3.5">
                {activeMessages.length === 0 ? (
                  <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4">
                    <div className="w-14 h-14 rounded-2xl bg-[#151b30] border border-[#263052] flex items-center justify-center text-[#00d2ff] mb-3">
                      <MessageCircle className="w-7 h-7" />
                    </div>
                    <h4 className="font-display font-bold text-sm text-white mb-1">
                      রিয়েল-টাইম চ্যাট শুরু করুন
                    </h4>
                    <p className="text-xs text-[#9da4b8] max-w-xs leading-relaxed">
                      এখনো এই কথোপকথনে কোনো মেসেজ নেই। নিচের বক্সে লিখে বা ছবি যুক্ত করে সরাসরি মেসেজ পাঠান।
                    </p>
                  </div>
                ) : (
                  activeMessages.map((msg) => {
                    const isMine =
                      msg.senderId === myParticipantId ||
                      (isAdmin && msg.senderRole === 'admin');
                    const isRead =
                      msg.senderRole === 'admin'
                        ? msg.readByUser === true
                        : msg.readByAdmin === true;

                    return (
                      <div
                        key={msg.id}
                        className={`flex items-end gap-2 animate-in fade-in duration-300 ${
                          isMine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {!isMine && (() => {
                          const hasCustomMsgAvatar =
                            Boolean(msg.senderAvatarUrl) &&
                            msg.senderAvatarUrl !== '/pwa-192x192.png';
                          const avatarSrc =
                            msg.senderRole === 'admin'
                              ? hasCustomMsgAvatar
                                ? msg.senderAvatarUrl
                                : resolvedOfficialAvatar
                              : msg.senderAvatarUrl;
                          return (
                            <div className="w-8 h-8 rounded-full shrink-0 bg-gradient-to-br from-[#8b4dff] to-[#00d2ff] flex items-center justify-center text-white text-xs font-bold overflow-hidden mb-1 border border-white/10">
                              {avatarSrc ? (
                                <img
                                  src={avatarSrc}
                                  alt={msg.senderName}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).src = '/pwa-192x192.png';
                                  }}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span>
                                  {msg.senderAvatarText ||
                                    msg.senderName.charAt(0).toUpperCase() ||
                                    'U'}
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        <div
                          className={`min-w-0 max-w-[85%] sm:max-w-[74%] flex flex-col ${
                            isMine ? 'items-end' : 'items-start'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-[#9da4b8]">
                            <span className="font-medium text-white/90">
                              {isMine ? 'আপনি' : msg.senderName}
                            </span>
                            {msg.senderRole === 'admin' && (
                              <ShieldCheck className="w-3 h-3 text-[#ff35bb] shrink-0" />
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-numbers text-[10px]">
                              {formatChatTime(msg.createdAtMs)}
                            </span>
                            {isMine && isRead && (
                              <Check className="w-3 h-3 text-[#00d2ff]" />
                            )}
                          </div>

                          <div
                            className={`max-w-full overflow-hidden rounded-2xl px-3.5 py-2.5 shadow-sm ${
                              isMine
                                ? 'bg-gradient-to-br from-[#ff35bb]/90 to-[#8b4dff]/90 text-white rounded-br-md'
                                : 'bg-[#151b30] border border-[#252f4d] text-[#f7f7fb] rounded-bl-md'
                            }`}
                          >
                            {msg.imageUrl && (
                              <button
                                type="button"
                                onClick={() => setLightboxImageUrl(msg.imageUrl!)}
                                className="block mb-2 rounded-xl overflow-hidden border border-white/15 max-w-[240px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00d2ff]"
                              >
                                <img
                                  src={msg.imageUrl}
                                  alt="Chat attachment"
                                  referrerPolicy="no-referrer"
                                  className="w-full max-h-56 object-cover"
                                />
                              </button>
                            )}
                            {msg.text && (
                              <FormattedChatText text={msg.text} isMine={isMine} />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {/* Live AI Typing Indicator while SUZIKA is replying */}
                {isOfficialTypingInActiveRoom && !isAdmin && (
                  <div className="flex items-end gap-2 justify-start animate-in fade-in duration-200">
                    <div className="relative w-8 h-8 rounded-full shrink-0 bg-gradient-to-br from-[#ff35bb] to-[#8b4dff] p-[1.5px] mb-1 shadow-md">
                      <img
                        src={resolvedOfficialAvatar}
                        alt={resolvedOfficialName}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = '/pwa-192x192.png';
                        }}
                        className="w-full h-full rounded-full object-cover"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#00e676] border-2 border-[#0c101d]"
                      />
                    </div>
                    <div className="flex flex-col items-start">
                      <div className="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-[#9da4b8]">
                        <span className="font-medium text-white/90">{resolvedOfficialName}</span>
                        <ShieldCheck className="w-3 h-3 text-[#ff35bb] shrink-0" />
                      </div>
                      <div className="rounded-2xl rounded-bl-md px-4 py-2.5 bg-[#151b30] border border-[#2a365b] shadow-[0_6px_20px_rgba(0,0,0,0.35)] flex items-center gap-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="suzika-typing-dot w-2 h-2 rounded-full bg-[#00d2ff]" />
                          <span
                            className="suzika-typing-dot w-2 h-2 rounded-full bg-[#8b4dff]"
                            style={{ animationDelay: '0.18s' }}
                          />
                          <span
                            className="suzika-typing-dot w-2 h-2 rounded-full bg-[#ff35bb]"
                            style={{ animationDelay: '0.36s' }}
                          />
                        </div>
                        <span className="text-xs text-[#c7d0ea] font-medium tracking-wide">
                          Typing...
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Image Attachment Preview & Composer */}
              <footer className="relative p-3 sm:p-3.5 border-t border-[#1f263d] bg-[#090c17] shrink-0">
                {showEmojiPicker && (
                  <div className="absolute bottom-full left-3 mb-2 p-2.5 rounded-2xl bg-[#141a2e] border border-[#2b3556] shadow-2xl grid grid-cols-8 gap-1 z-30">
                    {CHAT_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          handleInputTextChange(`${inputText}${emoji}`);
                          setShowEmojiPicker(false);
                        }}
                        className="w-9 h-9 rounded-xl hover:bg-white/10 text-lg flex items-center justify-center transition-colors"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                {attachedImage && (
                  <div className="mb-2.5 flex items-center gap-2.5 p-2 rounded-2xl bg-[#13192d] border border-[#283254]">
                    <img
                      src={attachedImage}
                      alt="Attached preview"
                      className="w-14 h-14 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">
                        ছবি যুক্ত করা হয়েছে
                      </div>
                      <div className="text-[11px] text-[#9da4b8]">
                        Send চাপলে মেসেজের সাথে যাবে
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachedImage('')}
                      aria-label="Remove attached image"
                      className="min-w-[40px] min-h-[40px] rounded-xl bg-black/40 hover:bg-red-500/20 text-[#9da4b8] hover:text-red-300 flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {aiReplyError &&
                  activeRoomId.startsWith('dm-') &&
                  !isAdmin &&
                  !isOfficialTypingInActiveRoom &&
                  activeMessages[activeMessages.length - 1]?.senderRole !== 'admin' && (
                  <div className="mb-2 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/35 text-[11px] text-amber-200">
                    <span className="leading-relaxed">{aiReplyError}</span>
                    {onClearAiReplyError && (
                      <button
                        type="button"
                        onClick={onClearAiReplyError}
                        aria-label="Dismiss AI notice"
                        className="text-amber-300 hover:text-white shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {sendError && (
                  <div className="mb-2 text-xs text-red-300 px-1">{sendError}</div>
                )}

                {!isAdmin && chatQuota?.tier === 'guest_limit_reached' && (
                  <div className="mb-2.5 p-2.5 rounded-2xl bg-gradient-to-r from-[#ff35bb]/18 via-[#8b4dff]/15 to-[#00d2ff]/15 border border-[#ff35bb]/45 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <Lock className="w-4 h-4 text-[#ff66cf] shrink-0 mt-0.5" />
                      <div className="text-[11px] leading-snug text-white">
                        <span className="font-bold text-[#ff8ce0]">আপনার ৫টি ফ্রি SMS লিমিট শেষ!</span>{' '}
                        <span className="text-[#d6dcf0]">
                          {chatQuota.hasBoundAccount && chatQuota.boundPhone
                            ? `এই ডিভাইসের অ্যাকাউন্ট (${chatQuota.boundPhone}) দিয়ে লগইন করুন।`
                            : 'চ্যাট চালিয়ে যেতে অ্যাকাউন্ট খুলুন (২০টি ফ্রি SMS পাবেন)।'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playPop();
                        onOpenLogin();
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#ff35bb] to-[#8b4dff] hover:brightness-110 active:scale-95 text-white text-xs font-black shrink-0 flex items-center justify-center gap-1.5 shadow-lg shadow-[#ff35bb]/25"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>অ্যাকাউন্ট খুলুন</span>
                    </button>
                  </div>
                )}

                {!isAdmin && chatQuota?.tier === 'account_no_coins' && (
                  <div className="mb-2.5 p-2.5 rounded-2xl bg-gradient-to-r from-amber-500/18 via-rose-500/15 to-[#ff35bb]/15 border border-amber-400/45 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <Coins className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <div className="text-[11px] leading-snug text-white">
                        <span className="font-bold text-amber-300">লিমিট শেষ! প্লিজ রিচার্জ করুন</span>{' '}
                        <span className="text-[#d6dcf0]">
                          (২০টি ফ্রি SMS শেষ হয়েছে — প্রতি SMS ১ কয়েন দিয়ে চ্যাট চালু রাখতে রিচার্জ করুন)
                        </span>
                      </div>
                    </div>
                    {onOpenCoinRecharge && (
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          onOpenCoinRecharge();
                        }}
                        className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-amber-500 via-[#ff35bb] to-[#8b4dff] hover:brightness-110 active:scale-95 text-white text-xs font-black shrink-0 flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/20"
                      >
                        <Coins className="w-4 h-4" />
                        <span>রিচার্জ করুন</span>
                      </button>
                    )}
                  </div>
                )}

                <form
                  onSubmit={handleSubmitMessage}
                  className="flex items-center gap-2"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleSelectImageFile}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isProcessingImage || isComposerLocked}
                    aria-label="Attach image"
                    title="ছবি যুক্ত করুন"
                    className="min-w-[44px] min-h-[44px] rounded-2xl bg-[#141a2e] hover:bg-[#1e2644] border border-[#273050] text-[#00d2ff] flex items-center justify-center shrink-0 transition-colors disabled:opacity-45"
                  >
                    <ImageIcon className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    disabled={isComposerLocked}
                    aria-label="Insert emoji"
                    title="ইমোজি"
                    className="min-w-[44px] min-h-[44px] rounded-2xl bg-[#141a2e] hover:bg-[#1e2644] border border-[#273050] text-amber-300 flex items-center justify-center shrink-0 transition-colors disabled:opacity-45"
                  >
                    <Smile className="w-5 h-5" />
                  </button>

                  <input
                    type="text"
                    value={inputText}
                    onChange={(e) => handleInputTextChange(e.target.value)}
                    onBlur={() => onTypingChange(null)}
                    disabled={isComposerLocked}
                    placeholder={
                      chatQuota?.tier === 'guest_limit_reached'
                        ? 'অ্যাকাউন্ট খুলে চ্যাট চালু করুন...'
                        : chatQuota?.tier === 'account_no_coins'
                        ? 'কয়েন রিচার্জ করে চ্যাট চালু করুন...'
                        : activeRoomId === 'community'
                        ? 'কমিউনিটি চ্যাটে মেসেজ লিখুন...'
                        : 'এখানে মেসেজ লিখুন...'
                    }
                    className="flex-1 min-w-0 min-h-[44px] bg-[#141a2e] border border-[#273050] focus:border-[#00d2ff] rounded-2xl px-3.5 py-2 text-xs sm:text-sm text-white placeholder-[#9da4b8]/60 focus:outline-none disabled:opacity-50"
                  />

                  <button
                    type="submit"
                    disabled={isSending || isProcessingImage || isComposerLocked || (!inputText.trim() && !attachedImage)}
                    aria-label="Send message"
                    className="min-w-[48px] min-h-[44px] px-4 rounded-2xl bg-gradient-to-r from-[#ff35bb] via-[#8b4dff] to-[#00d2ff] hover:brightness-110 active:scale-95 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 transition-all disabled:opacity-45 disabled:pointer-events-none shadow-lg"
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </form>
              </footer>
            </section>
          </div>

          {/* Full-Size Image Attachment Preview Overlay */}
          {lightboxImageUrl && (
            <div
              onClick={() => setLightboxImageUrl(null)}
              className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
            >
              <button
                type="button"
                onClick={() => setLightboxImageUrl(null)}
                aria-label="Close image preview"
                className="absolute top-4 right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/10 text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={lightboxImageUrl}
                alt="Full attachment"
                className="max-w-full max-h-[85vh] rounded-2xl object-contain"
              />
            </div>
          )}
        </div>
      )}
    </>
  );
};
