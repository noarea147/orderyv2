/** Hosts `next/image` may load from (used by next.config.mjs; its own file so tests can import it). */

/**
 * Host of this project's own Vercel Blob store: `BLOB_PUBLIC_URL`, else derived from the store id
 * inside `BLOB_READ_WRITE_TOKEN` (`vercel_blob_rw_<storeId>_…`), like `blobBaseUrl()` in
 * src/server/storage. Null when no store is configured.
 * @param {Record<string, string | undefined>} env
 * @returns {string | null}
 */
export function blobStoreHost(env = process.env) {
  if (env.BLOB_PUBLIC_URL) {
    try {
      return new URL(env.BLOB_PUBLIC_URL).hostname;
    } catch {
      return null;
    }
  }
  const storeId = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(env.BLOB_READ_WRITE_TOKEN ?? '')?.[1];
  return storeId ? `${storeId.toLowerCase()}.public.blob.vercel-storage.com` : null;
}

/**
 * Hosts images may be served from: seed placeholders, our own Blob store, S3/R2/MinIO public URL, local dev.
 * @param {Record<string, string | undefined>} env
 */
export function remotePatterns(env = process.env) {
  /** @type {{ protocol: string; hostname: string; port?: string }[]} */
  const patterns = [
    // The demo seed (packages/db/prisma/seed) uses picsum placeholders for venues, items and
    // avatars, so these two hosts stay allowed; uploads never point there.
    { protocol: 'https', hostname: 'picsum.photos' },
    { protocol: 'https', hostname: 'fastly.picsum.photos' },
  ];
  // Only this project's Blob store (STORAGE_DRIVER=blob), never every store on Vercel: the image
  // optimizer must not be usable as a proxy for other people's files.
  const blobHost = blobStoreHost(env);
  if (blobHost) patterns.push({ protocol: 'https', hostname: blobHost });
  // Any local port, but only for development and the e2e build: in production these would let
  // `/_next/image` fetch arbitrary loopback services (blind SSRF).
  if (env.NODE_ENV !== 'production' || env.E2E === '1') {
    patterns.push({ protocol: 'http', hostname: 'localhost' }, { protocol: 'http', hostname: '127.0.0.1' });
  }
  for (const value of [env.S3_PUBLIC_URL, env.NEXT_PUBLIC_APP_URL]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      // Pinned to the configured port (Next matches any port when `port` is left out).
      patterns.push({ protocol: url.protocol.replace(':', ''), hostname: url.hostname, port: url.port });
    } catch {
      // ignore malformed URLs
    }
  }
  return patterns;
}
