import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlobStorage, blobBaseUrl } from '../src/server/storage';

const TOKEN = 'vercel_blob_rw_AbC123xYz_secretpart';

vi.mock('@vercel/blob', () => ({
  put: vi.fn(async (pathname: string) => ({
    url: `https://abc123xyz.public.blob.vercel-storage.com/${pathname}`,
  })),
  del: vi.fn(async () => undefined),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('blobBaseUrl', () => {
  it('derives the public host from the read-write token', () => {
    expect(blobBaseUrl(TOKEN)).toBe('https://abc123xyz.public.blob.vercel-storage.com');
  });
  it('prefers an explicit public URL', () => {
    expect(blobBaseUrl('', 'https://media.example.com/')).toBe('https://media.example.com');
  });
  it('refuses a missing token', () => {
    expect(() => blobBaseUrl('')).toThrow(/BLOB_READ_WRITE_TOKEN/);
  });
});

describe('BlobStorage', () => {
  const storage = new BlobStorage({ token: TOKEN, publicUrl: '' });

  it('stores under the key without a random suffix and returns its public URL', async () => {
    const blob = await import('@vercel/blob');
    const url = await storage.put('venues/v1/logo.webp', Buffer.from('x'), {
      contentType: 'image/webp',
    });
    expect(url).toBe('https://abc123xyz.public.blob.vercel-storage.com/venues/v1/logo.webp');
    expect(blob.put).toHaveBeenCalledWith(
      'venues/v1/logo.webp',
      expect.any(Buffer),
      expect.objectContaining({
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        token: TOKEN,
      }),
    );
    expect(storage.url('venues/v1/logo.webp')).toBe(url);
  });

  it('reads an object back and maps 404 to null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('missing.pdf')
          ? new Response('nope', { status: 404 })
          : new Response('hello', { status: 200, headers: { 'content-type': 'application/pdf' } }),
      ),
    );
    const found = await storage.get('docs/a.pdf');
    expect(found?.body.toString()).toBe('hello');
    expect(found?.contentType).toBe('application/pdf');
    expect(await storage.get('docs/missing.pdf')).toBeNull();
    expect(await storage.get('../etc/passwd')).toBeNull();
  });

  it('rejects unsafe keys on write', async () => {
    await expect(
      storage.put('../x', Buffer.from('x'), { contentType: 'text/plain' }),
    ).rejects.toThrow(/unsafe/);
  });
});
