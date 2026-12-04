/**
 * Centralized configuration for ABSU Connect external destinations.
 *
 * Replace the placeholder strings below (or set VITE_ABSU_CONNECT_WEBSITE_URL
 * and VITE_ABSU_CONNECT_DOWNLOAD_URL in your environment) once the final URLs
 * are ready. Do not invent or hardcode unverified external URLs here.
 */
const env =
  typeof import.meta !== 'undefined' &&
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    : undefined;

export const ABSU_CONNECT_WEBSITE_PLACEHOLDER = 'ABSU_CONNECT_WEBSITE_URL';
export const ABSU_CONNECT_DOWNLOAD_PLACEHOLDER = 'ABSU_CONNECT_DOWNLOAD_URL';

export const ABSU_CONNECT_WEBSITE_URL: string =
  env?.VITE_ABSU_CONNECT_WEBSITE_URL?.trim() || ABSU_CONNECT_WEBSITE_PLACEHOLDER;

export const ABSU_CONNECT_DOWNLOAD_URL: string =
  env?.VITE_ABSU_CONNECT_DOWNLOAD_URL?.trim() || ABSU_CONNECT_DOWNLOAD_PLACEHOLDER;

export interface ResolvedExternalLink {
  configured: boolean;
  url: string | null;
}

export function resolveExternalActionUrl(
  rawUrl: string | undefined | null,
  placeholderValue: string
): ResolvedExternalLink {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed || trimmed === placeholderValue) {
    return { configured: false, url: null };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { configured: false, url: null };
    }
    return { configured: true, url: parsed.toString() };
  } catch {
    return { configured: false, url: null };
  }
}

export function getAbsuConnectLinks(
  websiteOverride?: string | null,
  downloadOverride?: string | null
): {
  website: ResolvedExternalLink;
  download: ResolvedExternalLink;
} {
  return {
    website: resolveExternalActionUrl(
      websiteOverride ?? ABSU_CONNECT_WEBSITE_URL,
      ABSU_CONNECT_WEBSITE_PLACEHOLDER
    ),
    download: resolveExternalActionUrl(
      downloadOverride ?? ABSU_CONNECT_DOWNLOAD_URL,
      ABSU_CONNECT_DOWNLOAD_PLACEHOLDER
    ),
  };
}
