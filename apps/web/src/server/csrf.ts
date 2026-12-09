/**
 * CSRF protection for cookie sessions: a mutating request that carries cookies must come from one
 * of our own origins (`Origin`, else `Referer`). Requests authenticated with a bearer token (the
 * mobile app) and requests without any cookie (webhooks, server-to-server) cannot be forged by a
 * browser on another site, so they are exempt.
 */
import { env } from './env';
import { ApiError } from './errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function originOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** Origins allowed to send cookie-authenticated mutations for this request. */
export function allowedOrigins(request: Request): Set<string> {
  const allowed = new Set<string>();
  for (const candidate of [env.appUrl, env.authUrl, ...env.trustedOrigins]) {
    const origin = originOf(candidate);
    if (origin) allowed.add(origin);
  }
  // The origin the request was addressed to (covers LAN IPs, preview deployments, port changes).
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (host) {
    const proto =
      request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ??
      (originOf(request.url)?.startsWith('https') ? 'https' : 'http');
    allowed.add(`${proto}://${host}`);
    // TLS-terminating proxies may not forward the protocol: accept both for the same host.
    allowed.add(`https://${host}`);
    if (!env.isProduction) allowed.add(`http://${host}`);
  }
  return allowed;
}

export type CsrfVerdict =
  | { ok: true; reason: 'safe_method' | 'bearer' | 'no_cookies' | 'same_origin' }
  | { ok: false; reason: 'missing_origin' | 'cross_origin'; origin: string | null };

/** Pure check (no throw): see the module comment for the rules. */
export function checkCsrf(request: Request): CsrfVerdict {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return { ok: true, reason: 'safe_method' };
  const authorization = request.headers.get('authorization');
  if (authorization && /^bearer\s+\S+/i.test(authorization)) return { ok: true, reason: 'bearer' };
  if (!request.headers.get('cookie')) return { ok: true, reason: 'no_cookies' };

  const origin = originOf(request.headers.get('origin')) ?? originOf(request.headers.get('referer'));
  if (!origin) return { ok: false, reason: 'missing_origin', origin: null };
  if (allowedOrigins(request).has(origin)) return { ok: true, reason: 'same_origin' };
  return { ok: false, reason: 'cross_origin', origin };
}

/** Throws `ApiError('FORBIDDEN')` when the request fails the CSRF check. */
export function assertCsrf(request: Request): void {
  const verdict = checkCsrf(request);
  if (!verdict.ok) {
    throw new ApiError('FORBIDDEN', 'Cross-site request blocked', {
      details: { reason: `csrf_${verdict.reason}` },
    });
  }
}
