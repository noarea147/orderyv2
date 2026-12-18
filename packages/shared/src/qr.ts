/** QR tokens: random 22-char URL-safe strings (128 bits of entropy), never sequential (spec §12). */
import { APP_SCHEME, QR_TOKEN_LENGTH } from './constants/domain';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const QR_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

interface CryptoLike {
  getRandomValues<T extends Uint8Array>(array: T): T;
}

function getCrypto(): CryptoLike {
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new Error(
      'crypto.getRandomValues is not available. On React Native import "react-native-get-random-values" (or expo-crypto polyfill) first.',
    );
  }
  return c;
}

/** Base64url (no padding) of raw bytes, without relying on Buffer / btoa. */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += ALPHABET.charAt(b0 >> 2);
    out += ALPHABET.charAt(((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4));
    if (b1 === undefined) break;
    out += ALPHABET.charAt(((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6));
    if (b2 === undefined) break;
    out += ALPHABET.charAt(b2 & 0x3f);
  }
  return out;
}

/** Random URL-safe token of `byteLength` random bytes (16 bytes → 22 chars). */
export function randomToken(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  getCrypto().getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/** New table / venue QR token: 22 URL-safe characters from 16 cryptographically random bytes. */
export function generateQrToken(): string {
  const token = randomToken(16);
  if (token.length !== QR_TOKEN_LENGTH) throw new Error('unexpected QR token length');
  return token;
}

export function isQrToken(value: unknown): value is string {
  return typeof value === 'string' && QR_TOKEN_RE.test(value);
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

/** `https://<domain>/q/<qrToken>` — the URL encoded in printed QR codes. */
export function qrUrl(baseUrl: string, qrToken: string): string {
  return `${trimBase(baseUrl)}/q/${qrToken}`;
}

/** Public venue page URL: `https://<domain>/v/<slug>`. */
export function venueUrl(baseUrl: string, slug: string): string {
  return `${trimBase(baseUrl)}/v/${slug}`;
}

export const deepLinks = {
  venue: (slug: string): string => `${APP_SCHEME}://venue/${slug}`,
  qr: (qrToken: string): string => `${APP_SCHEME}://q/${qrToken}`,
} as const;

export type ParsedLink = { kind: 'qr'; qrToken: string } | { kind: 'venue'; slug: string };

/**
 * Recognizes Ordery links scanned by the in-app QR scanner or received as deep/universal links:
 * `ordery://q/<token>`, `ordery://venue/<slug>`, `https://<any-host>/q/<token>`, `https://<any-host>/v/<slug>`.
 * Returns null for anything else (the scanner then shows "not a Ordery QR code").
 */
export function parseOrderyLink(input: string): ParsedLink | null {
  const text = input.trim();
  const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?([^/?#]*)\/?([^?#]*)/i.exec(text);
  if (!m) return null;
  const scheme = (m[1] ?? '').toLowerCase();
  const host = m[2] ?? '';
  const path = m[3] ?? '';
  let segments: string[];
  if (scheme === APP_SCHEME) segments = [host, ...path.split('/')];
  else if (scheme === 'https' || scheme === 'http') segments = path.split('/');
  else return null;
  segments = segments.filter((s) => s.length > 0);
  // tolerate a locale prefix: /fr/q/<token>
  if (segments.length === 3 && /^(fr|ar|en)$/.test(segments[0] ?? '')) segments = segments.slice(1);
  const [head, value] = segments;
  if (segments.length !== 2 || !head || !value) return null;
  if (head === 'q' && isQrToken(value)) return { kind: 'qr', qrToken: value };
  if ((head === 'v' || head === 'venue') && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    return { kind: 'venue', slug: value };
  }
  return null;
}
