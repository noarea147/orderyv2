import Constants from 'expo-constants';

type Extra = { apiUrl?: string; appUrl?: string; googleWebClientId?: string };
const extra = (Constants.expoConfig?.extra ?? {}) as Extra;

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Origin of the Ordery web server (the REST API lives under `/api/v1`). Use the LAN IP on a device. */
export const API_ORIGIN = trimSlash(
  process.env.EXPO_PUBLIC_API_URL || extra.apiUrl || 'http://localhost:3000',
);
export const API_BASE = `${API_ORIGIN}/api/v1`;
/** Public web origin (shared links, "List your café" onboarding). */
export const APP_URL = trimSlash(process.env.EXPO_PUBLIC_APP_URL || extra.appUrl || API_ORIGIN);
export const APP_SCHEME = process.env.EXPO_PUBLIC_APP_SCHEME || 'ordery';
/** Public OAuth audience for Google ID tokens sent to Ordery's auth server. */
export const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || extra.googleWebClientId || '';
export const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';

/** Make server-relative URLs (local storage driver: `/api/files/...`) absolute. */
export function absoluteUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url) || url.startsWith('data:') || url.startsWith('file:')) return url;
  return `${API_ORIGIN}${url.startsWith('/') ? '' : '/'}${url}`;
}
