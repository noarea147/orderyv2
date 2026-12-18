/**
 * File storage behind an interface. `STORAGE_DRIVER=local` (default, zero setup: files under
 * `STORAGE_LOCAL_DIR`, served by `GET /api/files/<key>`) or `s3` (Cloudflare R2 / MinIO / AWS) or
 * `blob` (Vercel Blob, the zero-setup choice on Vercel: `BLOB_READ_WRITE_TOKEN`).
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import type { S3Client } from '@aws-sdk/client-s3';
import { env } from '../env';

export interface StoredObject {
  body: Buffer;
  contentType: string;
  size: number;
}

export interface PutOptions {
  contentType: string;
  /** `Cache-Control` stored with the object (S3) — keys are content-unique, so default immutable. */
  cacheControl?: string;
}

export interface Storage {
  readonly driver: 'local' | 's3' | 'blob' | 'memory';
  /** Stores an object and returns its public URL. */
  put(key: string, body: Buffer | Uint8Array, options: PutOptions): Promise<string>;
  get(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
  /** Public URL of a key (no existence check). */
  url(key: string): string;
}

const CONTENT_TYPES: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  json: 'application/json',
  zip: 'application/zip',
  csv: 'text/csv; charset=utf-8',
};

export function contentTypeOf(key: string): string {
  const ext = key.split('.').pop()?.toLowerCase() ?? '';
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

/** Keys are `folder/sub/name.ext`: no traversal, no absolute paths, a safe character set. */
export function isSafeKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.length <= 300 &&
    /^[\w.-]+(\/[\w.-]+)*$/.test(key) &&
    !key.split('/').some((part) => part === '.' || part === '..')
  );
}

function assertSafeKey(key: string): void {
  if (!isSafeKey(key)) throw new Error(`unsafe storage key: ${key}`);
}

/** Nearest ancestor of the working directory that holds `pnpm-workspace.yaml` (else the cwd). */
export function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export class LocalStorage implements Storage {
  readonly driver = 'local' as const;
  private readonly root: string;

  constructor(
    dir: string = env.storageLocalDir,
    private readonly baseUrl: string = `${env.appUrl}/api/files`,
  ) {
    this.root = isAbsolute(dir) ? dir : resolve(repoRoot(), dir);
  }

  private pathOf(key: string): string {
    assertSafeKey(key);
    const full = resolve(this.root, ...key.split('/'));
    if (!full.startsWith(this.root + sep)) throw new Error(`unsafe storage key: ${key}`);
    return full;
  }

  async put(key: string, body: Buffer | Uint8Array): Promise<string> {
    const file = this.pathOf(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
    return this.url(key);
  }

  async get(key: string): Promise<StoredObject | null> {
    if (!isSafeKey(key)) return null;
    const file = this.pathOf(key);
    try {
      const info = await stat(file);
      if (!info.isFile()) return null;
      return { body: await readFile(file), contentType: contentTypeOf(key), size: info.size };
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  url(key: string): string {
    return `${this.baseUrl}/${key}`;
  }
}

export class S3Storage implements Storage {
  readonly driver = 's3' as const;
  private clientPromise: Promise<S3Client> | null = null;

  constructor(private readonly config = env.s3) {}

  private client() {
    this.clientPromise ??= import('@aws-sdk/client-s3').then(
      ({ S3Client }) =>
        new S3Client({
          region: this.config.region,
          endpoint: this.config.endpoint || undefined,
          forcePathStyle: this.config.forcePathStyle,
          credentials: { accessKeyId: this.config.accessKeyId, secretAccessKey: this.config.secretAccessKey },
        }),
    );
    return this.clientPromise;
  }

  async put(key: string, body: Buffer | Uint8Array, options: PutOptions): Promise<string> {
    assertSafeKey(key);
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    await (await this.client()).send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Body: body,
        ContentType: options.contentType,
        CacheControl: options.cacheControl ?? 'public, max-age=31536000, immutable',
      }),
    );
    return this.url(key);
  }

  async get(key: string): Promise<StoredObject | null> {
    if (!isSafeKey(key)) return null;
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    try {
      const res = await (await this.client()).send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
      if (!res.Body) return null;
      const body = Buffer.from(await res.Body.transformToByteArray());
      return { body, contentType: res.ContentType ?? contentTypeOf(key), size: body.length };
    } catch (error) {
      const name = (error as { name?: string }).name;
      if (name === 'NoSuchKey' || name === 'NotFound') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
    await (await this.client()).send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }

  url(key: string): string {
    if (this.config.publicUrl) return `${this.config.publicUrl}/${key}`;
    return `${this.config.endpoint.replace(/\/+$/, '')}/${this.config.bucket}/${key}`;
  }
}

/**
 * Public base URL of a Vercel Blob store. `BLOB_PUBLIC_URL` wins; else it is read from the token
 * (`vercel_blob_rw_<storeId>_<secret>` → `https://<storeid>.public.blob.vercel-storage.com`).
 */
export function blobBaseUrl(token: string, override = ''): string {
  if (override) return override.replace(/\/+$/, '');
  const storeId = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(token)?.[1];
  if (!storeId) throw new Error('BLOB_READ_WRITE_TOKEN is missing or malformed (or set BLOB_PUBLIC_URL)');
  return `https://${storeId.toLowerCase()}.public.blob.vercel-storage.com`;
}

/** Vercel Blob (public store). Keys are kept as pathnames, so URLs stay predictable. */
export class BlobStorage implements Storage {
  readonly driver = 'blob' as const;

  constructor(private readonly config = env.blob) {}

  async put(key: string, body: Buffer | Uint8Array, options: PutOptions): Promise<string> {
    assertSafeKey(key);
    const { put } = await import('@vercel/blob');
    const result = await put(key, Buffer.from(body), {
      access: 'public',
      token: this.config.token,
      contentType: options.contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 31536000,
    });
    return result.url;
  }

  async get(key: string): Promise<StoredObject | null> {
    if (!isSafeKey(key)) return null;
    const res = await fetch(this.url(key), { cache: 'no-store' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`blob get ${key}: HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    return { body, contentType: res.headers.get('content-type') ?? contentTypeOf(key), size: body.length };
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    const { del } = await import('@vercel/blob');
    await del(this.url(key), { token: this.config.token });
  }

  url(key: string): string {
    return `${blobBaseUrl(this.config.token, this.config.publicUrl)}/${key}`;
  }
}

/** Keeps objects in memory (unit tests). */
export class MemoryStorage implements Storage {
  readonly driver = 'memory' as const;
  readonly objects = new Map<string, StoredObject>();

  async put(key: string, body: Buffer | Uint8Array, options: PutOptions): Promise<string> {
    assertSafeKey(key);
    const buffer = Buffer.from(body);
    this.objects.set(key, { body: buffer, contentType: options.contentType, size: buffer.length });
    return this.url(key);
  }
  async get(key: string): Promise<StoredObject | null> {
    return this.objects.get(key) ?? null;
  }
  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
  url(key: string): string {
    return `memory://${key}`;
  }
}

const globalForStorage = globalThis as typeof globalThis & { __orderyStorage?: Storage };

/** The configured storage (one instance per process). */
export function getStorage(): Storage {
  globalForStorage.__orderyStorage ??=
    env.storageDriver === 's3' ? new S3Storage() : env.storageDriver === 'blob' ? new BlobStorage() : new LocalStorage();
  return globalForStorage.__orderyStorage;
}

/** Replaces the storage (tests). Pass `null` to go back to the configured driver. */
export function setStorage(storage: Storage | null): void {
  globalForStorage.__orderyStorage = storage ?? undefined;
}

/**
 * The storage key behind a public URL produced by `getStorage().url()` (to delete or re-read a
 * stored file, e.g. converting a WebP logo to PNG for a PDF). `null` for foreign URLs: only our
 * own origin (or a root-relative `/api/files/…` path), the configured S3 public URL / endpoint and
 * the configured Blob store are recognised, never another host that happens to use the same path.
 */
export function keyFromUrl(url: string): string | null {
  const bases = [`${env.appUrl}/api/files/`, '/api/files/'];
  if (env.s3.publicUrl) bases.push(`${env.s3.publicUrl}/`);
  if (env.storageDriver === 'blob' && (env.blob.token || env.blob.publicUrl)) {
    try {
      bases.push(`${blobBaseUrl(env.blob.token, env.blob.publicUrl)}/`);
    } catch {
      // no usable token: no blob URLs to recognise
    }
  }
  if (env.s3.endpoint) bases.push(`${env.s3.endpoint.replace(/\/+$/, '')}/${env.s3.bucket}/`);
  for (const base of bases) {
    if (url.startsWith(base)) {
      const key = url.slice(base.length).split(/[?#]/)[0] ?? '';
      return isSafeKey(key) ? key : null;
    }
  }
  return null;
}

/** External hosts the server may read images from: the placeholders of the demo seed, nothing else. */
const EXTERNAL_IMAGE_HOSTS = new Set(['picsum.photos', 'fastly.picsum.photos']);
const EXTERNAL_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Bytes of an image referenced by a stored URL, for server-side rendering (PDF logos, Open Graph
 * covers). Files of ours are read through the storage driver; the only other URLs ever requested
 * are https ones on `EXTERNAL_IMAGE_HOSTS` (redirects are followed by hand and must stay on those
 * hosts). Any other URL gives `null`: the server never requests an address chosen by a client.
 */
export async function readImageBytes(
  url: string,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<Buffer | null> {
  const key = keyFromUrl(url);
  if (key) return (await getStorage().get(key))?.body ?? null;
  const fetchImpl = options.fetchImpl ?? fetch;
  const signal = AbortSignal.timeout(options.timeoutMs ?? 4000);
  let target = url;
  for (let hop = 0; hop < 3; hop += 1) {
    let parsed: URL;
    try {
      parsed = new URL(target);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'https:' || parsed.port !== '' || !EXTERNAL_IMAGE_HOSTS.has(parsed.hostname)) return null;
    const response = await fetchImpl(parsed.href, { signal, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return null;
      target = new URL(location, parsed).href;
      continue;
    }
    if (!response.ok) return null;
    const body = Buffer.from(await response.arrayBuffer());
    return body.length <= EXTERNAL_IMAGE_MAX_BYTES ? body : null;
  }
  return null;
}
