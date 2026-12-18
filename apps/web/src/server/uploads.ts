/**
 * Ownership of uploaded images. `POST /uploads` records who stored each image (`Upload`); image
 * fields sent by clients are only accepted when they point at such an image, and stored files are
 * only deleted on behalf of the people who own them. URLs are never trusted on their own.
 */
import { prisma, readImage, type Prisma } from '@ordery/db';
import type { ImageVariants } from '@ordery/shared';
import { ApiError } from './errors';
import { log } from './logger';
import { getStorage, keyFromUrl } from './storage';

type Db = Prisma.TransactionClient | typeof prisma;

const SIZES = ['thumb', 'card', 'full'] as const;

/** `cover/2026/12/<id>` for a URL of one rendition we store (`…/<id>-card.webp`), else null. */
export function imageKeyBase(url: string, size?: (typeof SIZES)[number]): string | null {
  const key = keyFromUrl(url);
  const match = key ? /^(.+)-(thumb|card|full)\.webp$/.exec(key) : null;
  if (!match?.[1] || (size && match[2] !== size)) return null;
  return match[1];
}

/** The key base shared by the three renditions of an uploaded image, else null. */
export function uploadKeyBase(image: ImageVariants): string | null {
  const bases = SIZES.map((size) => imageKeyBase(image[size], size));
  return bases[0] && bases.every((base) => base === bases[0]) ? bases[0] : null;
}

export async function recordUpload(keyBase: string, userId: string, db: Db = prisma): Promise<void> {
  await db.upload.create({ data: { keyBase, userId } });
}

/** Owner and staff of a venue: the people whose uploads belong to it. */
export async function venueMemberIds(venueId: string, db: Db = prisma): Promise<string[]> {
  const venue = await db.venue.findUnique({
    where: { id: venueId },
    select: { business: { select: { ownerId: true } }, staff: { select: { userId: true } } },
  });
  return venue ? [venue.business.ownerId, ...venue.staff.map((s) => s.userId)] : [];
}

function sameImage(a: ImageVariants, b: ImageVariants | null): boolean {
  return !!b && a.thumb === b.thumb && a.card === b.card && a.full === b.full;
}

export interface OwnImageOptions {
  /** Who is saving the image. */
  userId: string;
  /** The venue the record belongs to: uploads of its owner and staff are accepted too. */
  venueId?: string | null;
  /** Values already stored in the field (JSON columns): sending one back unchanged is fine. */
  previous?: unknown[];
  /** Name of the body field, for the validation error. */
  field: string;
  /** Error code under `fieldErrors[field]` (default `image_not_uploaded`). */
  reason?: string;
}

/**
 * Throws 422 unless every image came out of `POST /uploads` and was uploaded by the caller (or by
 * a member of the venue). Values that are already stored in the field pass unchanged.
 */
export async function assertOwnImages(
  images: (ImageVariants | null | undefined)[],
  options: OwnImageOptions,
  db: Db = prisma,
): Promise<void> {
  const previous = (options.previous ?? []).map((json) => readImage(json));
  const fresh = images.filter(
    (image): image is ImageVariants => !!image && !previous.some((old) => sameImage(image, old)),
  );
  if (fresh.length === 0) return;
  const refuse = () =>
    new ApiError('VALIDATION_ERROR', 'Images must be uploaded through /uploads', {
      details: { fieldErrors: { [options.field]: [options.reason ?? 'image_not_uploaded'] } },
    });
  const bases = fresh.map((image) => uploadKeyBase(image));
  if (bases.some((base) => !base)) throw refuse();
  const allowed = new Set([options.userId]);
  if (options.venueId) for (const id of await venueMemberIds(options.venueId, db)) allowed.add(id);
  const rows = await db.upload.findMany({
    where: { keyBase: { in: bases as string[] }, userId: { in: [...allowed] } },
    select: { keyBase: true },
  });
  const known = new Set(rows.map((row) => row.keyBase));
  if (bases.some((base) => !known.has(base as string))) throw refuse();
}

/**
 * Best-effort removal of the stored renditions of images, limited to files uploaded by one of
 * `ownerIds`. Anything else (external URLs, files of other people, files with no upload record) is
 * left alone.
 */
export async function deleteOwnedImageFiles(jsons: unknown[], ownerIds: string[], db: Db = prisma): Promise<void> {
  const bases = new Set<string>();
  for (const json of jsons) {
    const image = typeof json === 'string' ? { thumb: json, card: json, full: json } : readImage(json);
    if (!image) continue;
    for (const url of [image.thumb, image.card, image.full]) {
      const base = imageKeyBase(url);
      if (base) bases.add(base);
    }
  }
  if (bases.size === 0 || ownerIds.length === 0) return;
  const rows = await db.upload.findMany({
    where: { keyBase: { in: [...bases] }, userId: { in: ownerIds } },
    select: { id: true, keyBase: true },
  });
  const storage = getStorage();
  for (const row of rows) {
    for (const size of SIZES) {
      const key = `${row.keyBase}-${size}.webp`;
      try {
        await storage.delete(key);
      } catch (err) {
        log().warn({ err, key }, 'image delete failed');
      }
    }
  }
  if (rows.length > 0) await db.upload.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
}
