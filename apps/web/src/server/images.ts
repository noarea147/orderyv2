/**
 * Image pipeline (spec §2, §12): validate type + size, convert (HEIC included) and store three
 * WebP renditions — thumb 200, card 600, full 1400 px wide.
 */
import { randomBytes } from 'node:crypto';
import { IMAGE_MAX_BYTES, IMAGE_SIZES, type ImageVariants } from '@ordery/shared';
import { ApiError } from './errors';
import { getStorage, type Storage } from './storage';

export type ImageKind = 'jpeg' | 'png' | 'webp' | 'heic';

/** Detects the real format from the file signature (the client-supplied MIME type is not trusted). */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  return null;
}

/** Throws the API errors the upload endpoint returns (`imageTooLarge`, `imageType`). */
export function assertValidImage(bytes: Uint8Array): ImageKind {
  if (bytes.length === 0) throw new ApiError('VALIDATION_ERROR', 'Empty file', { details: { reason: 'empty_file' } });
  if (bytes.length > IMAGE_MAX_BYTES) {
    throw new ApiError('VALIDATION_ERROR', 'Image too large (8 MB max)', {
      status: 413,
      details: { reason: 'image_too_large', maxBytes: IMAGE_MAX_BYTES },
    });
  }
  const kind = sniffImage(bytes);
  if (!kind) {
    throw new ApiError('VALIDATION_ERROR', 'Use a JPG, PNG, WebP or HEIC image', {
      status: 415,
      details: { reason: 'image_type' },
    });
  }
  return kind;
}

export interface ProcessedImage {
  variants: Record<keyof typeof IMAGE_SIZES, Buffer>;
  /** Pixel size of the original (after EXIF rotation). */
  width: number;
  height: number;
}

/** Decodes (HEIC through `heic-convert`), auto-rotates and resizes to the three WebP sizes. */
export async function processImage(input: Uint8Array): Promise<ProcessedImage> {
  const kind = assertValidImage(input);
  const { default: sharp } = await import('sharp');
  let source: Buffer = Buffer.from(input);
  if (kind === 'heic') {
    const { default: convert } = await import('heic-convert');
    source = Buffer.from(await convert({ buffer: source, format: 'JPEG', quality: 0.92 }));
  }

  let meta: { width?: number; height?: number; orientation?: number };
  try {
    meta = await sharp(source, { failOn: 'error' }).metadata();
  } catch (error) {
    throw new ApiError('VALIDATION_ERROR', 'This image cannot be read', {
      status: 415,
      details: { reason: 'image_type' },
      cause: error,
    });
  }
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = (rotated ? meta.height : meta.width) ?? 0;
  const height = (rotated ? meta.width : meta.height) ?? 0;
  if (width < 1 || height < 1 || width * height > 80_000_000) {
    throw new ApiError('VALIDATION_ERROR', 'This image cannot be read', {
      status: 415,
      details: { reason: 'image_dimensions' },
    });
  }

  const render = (targetWidth: number, quality: number) =>
    sharp(source)
      .rotate()
      .resize({ width: targetWidth, withoutEnlargement: true })
      .webp({ quality, effort: 4 })
      .toBuffer();

  const [thumb, card, full] = await Promise.all([
    render(IMAGE_SIZES.thumb, 74),
    render(IMAGE_SIZES.card, 78),
    render(IMAGE_SIZES.full, 80),
  ]);
  return { variants: { thumb, card, full }, width, height };
}

const FOLDER_PATTERN = /^[a-z0-9_-]{1,40}$/;

/**
 * Validates, converts and stores an uploaded image. Returns the URLs of the three renditions,
 * ready to save in an image JSON column (`Venue.coverImage`, `MenuItem.photo`, `Photo.url`…), and
 * `keyBase`, the storage key without the size suffix (recorded with the uploader, see `uploads.ts`).
 *
 * @param folder storage folder, e.g. the upload kind (`cover`, `logo`, `item`, `review`)
 */
export async function saveImage(
  input: Uint8Array,
  folder: string,
  storage: Storage = getStorage(),
): Promise<ImageVariants & { width: number; height: number; keyBase: string }> {
  if (!FOLDER_PATTERN.test(folder)) throw new Error(`invalid image folder: ${folder}`);
  const processed = await processImage(input);
  const date = new Date();
  const prefix = `${folder}/${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  const id = randomBytes(12).toString('hex');
  const put = (size: keyof typeof IMAGE_SIZES) =>
    storage.put(`${prefix}/${id}-${size}.webp`, processed.variants[size], { contentType: 'image/webp' });
  const [thumb, card, full] = await Promise.all([put('thumb'), put('card'), put('full')]);
  return { thumb, card, full, width: processed.width, height: processed.height, keyBase: `${prefix}/${id}` };
}

/**
 * Stores any generated file (PDF proof, tile sheet, partner ZIP…) under a random name and returns
 * its public URL.
 */
export async function saveFile(
  body: Buffer | Uint8Array,
  options: { folder: string; extension: string; contentType: string; name?: string },
  storage: Storage = getStorage(),
): Promise<string> {
  if (!FOLDER_PATTERN.test(options.folder)) throw new Error(`invalid folder: ${options.folder}`);
  const ext = options.extension.replace(/^\./, '').toLowerCase();
  if (!/^[a-z0-9]{1,8}$/.test(ext)) throw new Error(`invalid extension: ${options.extension}`);
  const base = (options.name ?? 'file').replace(/[^\w-]+/g, '-').slice(0, 60) || 'file';
  const key = `${options.folder}/${randomBytes(10).toString('hex')}/${base}.${ext}`;
  return storage.put(key, body, { contentType: options.contentType });
}
