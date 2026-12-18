import { env } from './env';

/**
 * Public origin a request was addressed to (`https://ordery.app`), honouring reverse-proxy headers.
 * Falls back to `NEXT_PUBLIC_APP_URL`. Use it to build absolute URLs that must work on whatever
 * host the user is on (LAN IP in dev, preview deployments).
 */
export function requestOrigin(source: Request | Headers): string {
  const headers = source instanceof Headers ? source : source.headers;
  const host = headers.get('x-forwarded-host')?.split(',')[0]?.trim() ?? headers.get('host');
  if (!host || !/^[\w.-]+(:\d+)?$/.test(host)) return env.appUrl;
  const forwardedProto = headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const proto =
    forwardedProto === 'https' || forwardedProto === 'http'
      ? forwardedProto
      : /^(localhost|127\.|10\.|192\.168\.|\[::1\])/.test(host) || !env.isProduction
        ? 'http'
        : 'https';
  return `${proto}://${host}`;
}
