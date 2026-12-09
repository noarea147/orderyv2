import { getStorage, isSafeKey } from '@/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Serves files of the local storage driver (`STORAGE_DRIVER=local`). Keys contain a random part
 * and never change, so responses are immutable. With the S3 driver objects are served by the
 * bucket's public URL; this route then proxies as a fallback for old local URLs.
 */
export async function GET(_request: Request, segment: { params: Promise<{ key: string[] }> }): Promise<Response> {
  const { key: parts } = await segment.params;
  const key = parts.map((part) => decodeURIComponent(part)).join('/');
  if (!isSafeKey(key)) return new Response('Not found', { status: 404 });
  const object = await getStorage().get(key);
  if (!object) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(object.body), {
    status: 200,
    headers: {
      'content-type': object.contentType,
      'content-length': String(object.size),
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      // Uploaded SVG / HTML must never run scripts in our origin.
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      ...(object.contentType === 'application/pdf' || object.contentType.startsWith('image/')
        ? {}
        : { 'content-disposition': 'attachment' }),
    },
  });
}
