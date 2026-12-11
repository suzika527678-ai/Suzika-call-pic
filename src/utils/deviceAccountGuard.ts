import { UserAccount } from '../types';

export const GUEST_FREE_SMS_LIMIT = 5;
export const ACCOUNT_FREE_SMS_LIMIT = 20;
export const COIN_COST_PER_SMS = 1;

const DEVICE_ID_KEY = 'suzika_device_id_v1';
const BOUND_ACCOUNT_KEY = 'suzika_device_bound_account_v1';
const GUEST_SMS_USED_KEY = 'suzika_guest_sms_used_v1';
const ACCOUNT_FREE_SMS_KEY = 'suzika_account_free_sms_v1';

export interface StoredDeviceBoundAccount {
  userId: string;
  phone: string;
  phoneDigits: string;
  name: string;
}

export interface DeviceChatQuotaDoc {
  deviceId: string;
  boundUserId?: string;
  boundPhone?: string;
  boundPhoneDigits?: string;
  boundName?: string;
  guestSmsUsed: number;
  accountFreeSmsUsed: number;
  updatedAtMs: number;
}

export type ChatQuotaStatus =
  | { tier: 'admin' }
  | { tier: 'guest_free'; used: number; limit: number; remaining: number }
  | {
      tier: 'guest_limit_reached';
      used: number;
      limit: number;
      remaining: 0;
      hasBoundAccount: boolean;
      boundPhone?: string;
    }
  | {
      tier: 'account_free';
      used: number;
      limit: number;
      remaining: number;
      coins: number;
      costPerSms: number;
    }
  | {
      tier: 'account_paid';
      used: number;
      limit: number;
      coins: number;
      costPerSms: number;
    }
  | {
      tier: 'account_no_coins';
      used: number;
      limit: number;
      coins: number;
      costPerSms: number;
    };

export interface UserLoginResult {
  ok: boolean;
  error?: string;
  boundAccount?: StoredDeviceBoundAccount;
}

export function normalizePhoneDigitsForDevice(raw: string): string {
  const bengaliMap: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  const converted = (raw || '').replace(/[০-৯]/g, (m) => bengaliMap[m] || m);
  return converted.replace(/[^0-9]/g, '');
}

function readCookie(name: string): string {
  try {
    if (typeof document === 'undefined') return '';
    const prefix = `${encodeURIComponent(name)}=`;
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
  } catch {}
  return '';
}

function writeCookie(name: string, value: string): void {
  try {
    if (typeof document === 'undefined') return;
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; max-age=315360000; path=/; SameSite=Lax`;
  } catch {}
}

export function getOrCreateDeviceId(): string {
  const validIdPattern = /^[a-zA-Z0-9_-]{6,120}$/;
  try {
    const fromStorage = typeof window !== 'undefined' ? (localStorage.getItem(DEVICE_ID_KEY) || '').trim() : '';
    const fromCookie = readCookie(DEVICE_ID_KEY).trim();
    const existing = validIdPattern.test(fromStorage)
      ? fromStorage
      : validIdPattern.test(fromCookie)
      ? fromCookie
      : '';
    if (existing) {
      if (fromStorage !== existing) {
        try {
          localStorage.setItem(DEVICE_ID_KEY, existing);
        } catch {}
      }
      if (fromCookie !== existing) {
        writeCookie(DEVICE_ID_KEY, existing);
      }
      return existing;
    }
  } catch {}

  const fresh = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    localStorage.setItem(DEVICE_ID_KEY, fresh);
  } catch {}
  writeCookie(DEVICE_ID_KEY, fresh);
  return fresh;
}

export function getStoredDeviceBoundAccount(): StoredDeviceBoundAccount | null {
  try {
    const rawStorage = typeof window !== 'undefined' ? localStorage.getItem(BOUND_ACCOUNT_KEY) : null;
    const rawCookie = readCookie(BOUND_ACCOUNT_KEY);
    const raw = rawStorage || rawCookie;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.userId === 'string' && typeof parsed.phone === 'string' && parsed.phone.trim()) {
      return {
        userId: parsed.userId,
        phone: parsed.phone.trim(),
        phoneDigits: parsed.phoneDigits || normalizePhoneDigitsForDevice(parsed.phone),
        name: typeof parsed.name === 'string' ? parsed.name : '',
      };
    }
  } catch {}
  return null;
}

export function saveStoredDeviceBoundAccount(bound: StoredDeviceBoundAccount): void {
  const payload = JSON.stringify(bound);
  try {
    localStorage.setItem(BOUND_ACCOUNT_KEY, payload);
  } catch {}
  writeCookie(BOUND_ACCOUNT_KEY, payload);
}

export function getStoredGuestSmsUsed(): number {
  try {
    const a = Number(localStorage.getItem(GUEST_SMS_USED_KEY) || 0);
    const b = Number(readCookie(GUEST_SMS_USED_KEY) || 0);
    return Math.max(0, Math.floor(Math.max(Number.isFinite(a) ? a : 0, Number.isFinite(b) ? b : 0)));
  } catch {
    return 0;
  }
}

export function saveStoredGuestSmsUsed(count: number): void {
  const clean = Math.max(0, Math.floor(count));
  try {
    localStorage.setItem(GUEST_SMS_USED_KEY, String(clean));
  } catch {}
  writeCookie(GUEST_SMS_USED_KEY, String(clean));
}

export function getStoredAccountFreeSmsUsed(userId?: string): number {
  try {
    const globalVal = Number(localStorage.getItem(ACCOUNT_FREE_SMS_KEY) || 0);
    const perUserVal = userId ? Number(localStorage.getItem(`${ACCOUNT_FREE_SMS_KEY}_${userId}`) || 0) : 0;
    const cookieVal = Number(readCookie(ACCOUNT_FREE_SMS_KEY) || 0);
    return Math.max(
      0,
      Math.floor(
        Math.max(
          Number.isFinite(globalVal) ? globalVal : 0,
          Number.isFinite(perUserVal) ? perUserVal : 0,
          Number.isFinite(cookieVal) ? cookieVal : 0
        )
      )
    );
  } catch {
    return 0;
  }
}

export function saveStoredAccountFreeSmsUsed(count: number, userId?: string): void {
  const clean = Math.max(0, Math.floor(count));
  try {
    localStorage.setItem(ACCOUNT_FREE_SMS_KEY, String(clean));
    if (userId) {
      localStorage.setItem(`${ACCOUNT_FREE_SMS_KEY}_${userId}`, String(clean));
    }
  } catch {}
  writeCookie(ACCOUNT_FREE_SMS_KEY, String(clean));
}

export function resolveDeviceBoundAccount(
  deviceId: string,
  cloudQuota: DeviceChatQuotaDoc | null,
  registeredUsers: UserAccount[]
): StoredDeviceBoundAccount | null {
  const localBound = getStoredDeviceBoundAccount();
  if (localBound) return localBound;

  if (cloudQuota?.boundUserId && cloudQuota?.boundPhone) {
    return {
      userId: cloudQuota.boundUserId,
      phone: cloudQuota.boundPhone,
      phoneDigits: cloudQuota.boundPhoneDigits || normalizePhoneDigitsForDevice(cloudQuota.boundPhone),
      name: cloudQuota.boundName || '',
    };
  }

  const matchedUser = registeredUsers.find((u) => u.deviceId && u.deviceId === deviceId);
  if (matchedUser && matchedUser.phone) {
    return {
      userId: matchedUser.id,
      phone: matchedUser.phone,
      phoneDigits: normalizePhoneDigitsForDevice(matchedUser.phone),
      name: matchedUser.name || '',
    };
  }

  return null;
}
