import { buildDefaultFeaturedPreview, extractDomainLabel, normalizeSafeHttpUrl } from './safeUrl';
import { isBackendStreamAvailable } from './cloudMediaStore';

export interface FetchedLinkMetadata {
  ok: boolean;
  url: string;
  domain: string;
  title: string;
  description: string;
  imageUrl: string;
  siteName?: string;
  usedFallback?: boolean;
  error?: string;
}

function resolveMetadataApiUrl(configuredBackendOrigin?: string): string | null {
  if (typeof window === 'undefined') return '/api/featured-link/metadata';
  const host = window.location.hostname.toLowerCase();
  const isStaticFirebase = host.endsWith('.web.app') || host.endsWith('.firebaseapp.com');
  if (!isStaticFirebase) {
    return '/api/featured-link/metadata';
  }

  const candidates = [
    String((import.meta as any).env?.VITE_BACKEND_API_URL || '').trim(),
    String(configuredBackendOrigin || '').trim(),
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      const h = parsed.hostname.toLowerCase();
      if (
        h.endsWith('.web.app') ||
        h.endsWith('.firebaseapp.com') ||
        h.startsWith('ais-pre-') ||
        h.startsWith('ais-dev-')
      ) {
        continue;
      }
      return `${parsed.origin}/api/featured-link/metadata`;
    } catch {}
  }

  return null;
}

export async function fetchFeaturedLinkMetadata(
  rawUrl: string,
  configuredBackendOrigin?: string
): Promise<FetchedLinkMetadata> {
  const safeUrl = normalizeSafeHttpUrl(rawUrl);
  if (!safeUrl) {
    return {
      ok: false,
      url: '',
      domain: '',
      title: '',
      description: '',
      imageUrl: '',
      error: 'সঠিক HTTP বা HTTPS ওয়েবসাইট লিংক দিন (যেমন: https://example.com)।',
    };
  }

  const fallback = buildDefaultFeaturedPreview(safeUrl);
  const domain = extractDomainLabel(safeUrl) || fallback.domain;
  const endpoint = resolveMetadataApiUrl(configuredBackendOrigin);

  if (!endpoint) {
    return {
      ok: true,
      url: safeUrl,
      domain,
      title: fallback.title,
      description: fallback.description,
      imageUrl: '',
      usedFallback: true,
    };
  }

  if (endpoint.startsWith('/')) {
    const backendUp = await isBackendStreamAvailable().catch(() => false);
    if (!backendUp) {
      return {
        ok: true,
        url: safeUrl,
        domain,
        title: fallback.title,
        description: fallback.description,
        imageUrl: '',
        usedFallback: true,
      };
    }
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(7000) : undefined,
      body: JSON.stringify({ url: safeUrl }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 400 && data?.error) {
        return {
          ok: false,
          url: safeUrl,
          domain,
          title: '',
          description: '',
          imageUrl: '',
          error: String(data.error),
        };
      }
      return {
        ok: true,
        url: safeUrl,
        domain,
        title: fallback.title,
        description: fallback.description,
        imageUrl: '',
        usedFallback: true,
      };
    }

    if (data && data.ok) {
      return {
        ok: true,
        url: normalizeSafeHttpUrl(data.url) || safeUrl,
        domain: String(data.domain || domain),
        title: String(data.title || fallback.title),
        description: String(data.description || fallback.description),
        imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
        siteName: typeof data.siteName === 'string' ? data.siteName : undefined,
        usedFallback: Boolean(data.usedFallback),
      };
    }
  } catch {}

  return {
    ok: true,
    url: safeUrl,
    domain,
    title: fallback.title,
    description: fallback.description,
    imageUrl: '',
    usedFallback: true,
  };
}
