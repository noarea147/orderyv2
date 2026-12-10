/** Venue photo gallery helpers. */
import { readImage, type Photo } from '@tawla/db';
import { log } from '../logger';
import { getStorage, keyFromUrl } from '../storage';

export const MAX_PHOTOS = 30;

export function toPhotoDto(photo: Photo) {
  return {
    id: photo.id,
    image: readImage(photo.url),
    caption: photo.caption,
    order: photo.order,
    createdAt: photo.createdAt,
  };
}

/** Best-effort removal of the stored variants of an image we host (external URLs are ignored). */
export async function deleteImageFiles(json: unknown): Promise<void> {
  const image = readImage(json);
  if (!image) return;
  const storage = getStorage();
  for (const url of new Set([image.thumb, image.card, image.full])) {
    const key = keyFromUrl(url);
    if (!key) continue;
    try {
      await storage.delete(key);
    } catch (err) {
      log().warn({ err, key }, 'image delete failed');
    }
  }
}
