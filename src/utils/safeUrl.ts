import { FeaturedAppLinkConfig } from '../types';

const DANGEROUS_SCHEME_RE = /^(javascript|data|vbscript|file|blob|about|filesystem):/i;

/**
 * Strictly validates and normalizes an external URL to safe HTTP/HTTPS only.
 * Rejects javascript:, data:, file:, vbscript:, malformed URLs, or empty values.
 */
export function normalizeSafeHttpUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || DANGEROUS_SCHEME_RE.test(trimmed)) return '';

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes('.') && !trimmed.includes(' ')
    ? `https://${trimmed.replace(/^\/+/, '')}`
    : '';

  if (!withProtocol) return '';

  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || parsed.hostname.length > 253) return '';
    // Prevent embedded username:password phishing URLs
    if (parsed.username || parsed.password) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isSafeHttpUrl(raw?: string | null): boolean {
  return normalizeSafeHttpUrl(raw) !== '';
}

/**
 * Validates thumbnail image URL or safe uploaded data URL (no SVG/script payloads).
 */
export function isSafeImageSource(raw?: string | null): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= 950_000;
  }
  return isSafeHttpUrl(trimmed);
}

export function extractDomainLabel(rawUrl?: string | null): string {
  const safe = normalizeSafeHttpUrl(rawUrl);
  if (!safe) return '';
  try {
    return new URL(safe).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function buildDefaultFeaturedPreview(rawUrl: string): {
  url: string;
  domain: string;
  title: string;
  description: string;
} {
  const safeUrl = normalizeSafeHttpUrl(rawUrl);
  const domain = extractDomainLabel(safeUrl) || 'Official Link';
  const prettyName = domain
    .split('.')[0]
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return {
    url: safeUrl,
    domain,
    title: prettyName ? `${prettyName} — Featured Link` : 'Featured Website',
    description: `Tap Visit Now to open ${domain} directly in a secure new tab.`,
  };
}

export const DEFAULT_FEATURED_APP_LINK: FeaturedAppLinkConfig = {
  url: 'https://suzikacallpic-live.web.app',
  title: 'SUZIKA Official App & Creator Profile',
  description:
    'Explore exclusive HD photo galleries, full-screen video reels, and connect directly with SUZIKA anytime.',
  imageUrl: '/link-preview-imo.jpg',
  buttonText: 'Visit Now',
  enabled: true,
  autoFetchedDomain: 'suzikacallpic-live.web.app',
  updatedAtMs: 0,
};

export function normalizeFeaturedAppLinkConfig(
  raw?: Partial<FeaturedAppLinkConfig> | null,
  prev?: FeaturedAppLinkConfig,
  isAuthoritativeServer = false
): FeaturedAppLinkConfig {
  if (!raw || typeof raw !== 'object') {
    return prev || DEFAULT_FEATURED_APP_LINK;
  }
  if (
    !isAuthoritativeServer &&
    prev &&
    typeof prev.updatedAtMs === 'number' &&
    typeof raw.updatedAtMs === 'number' &&
    raw.updatedAtMs < prev.updatedAtMs
  ) {
    return prev;
  }

  const safeUrl =
    normalizeSafeHttpUrl(raw.url) ||
    normalizeSafeHttpUrl(prev?.url) ||
    DEFAULT_FEATURED_APP_LINK.url;
  const domain = extractDomainLabel(safeUrl) || raw.autoFetchedDomain || '';
  const fallback = buildDefaultFeaturedPreview(safeUrl);

  const customImg = typeof raw.imageUrl === 'string' && isSafeImageSource(raw.imageUrl) ? raw.imageUrl.trim() : '';
  const autoImg =
    typeof raw.autoFetchedImageUrl === 'string' && isSafeImageSource(raw.autoFetchedImageUrl)
      ? raw.autoFetchedImageUrl.trim()
      : '';

  return {
    url: safeUrl,
    title:
      (typeof raw.title === 'string' && raw.title.trim()) ||
      (typeof raw.autoFetchedTitle === 'string' && raw.autoFetchedTitle.trim()) ||
      fallback.title,
    description:
      (typeof raw.description === 'string' && raw.description.trim()) ||
      (typeof raw.autoFetchedDescription === 'string' && raw.autoFetchedDescription.trim()) ||
      fallback.description,
    imageUrl: customImg || autoImg || (raw.imageUrl === '' ? '' : prev?.imageUrl || DEFAULT_FEATURED_APP_LINK.imageUrl),
    buttonText: (typeof raw.buttonText === 'string' && raw.buttonText.trim()) || 'Visit Now',
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    autoFetchedTitle: typeof raw.autoFetchedTitle === 'string' ? raw.autoFetchedTitle.trim() : prev?.autoFetchedTitle,
    autoFetchedDescription:
      typeof raw.autoFetchedDescription === 'string'
        ? raw.autoFetchedDescription.trim()
        : prev?.autoFetchedDescription,
    autoFetchedImageUrl:
      typeof raw.autoFetchedImageUrl === 'string' ? raw.autoFetchedImageUrl.trim() : prev?.autoFetchedImageUrl,
    autoFetchedDomain: domain || prev?.autoFetchedDomain,
    updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : prev?.updatedAtMs || Date.now(),
    updatedByEmail: typeof raw.updatedByEmail === 'string' ? raw.updatedByEmail : prev?.updatedByEmail,
  };
}
