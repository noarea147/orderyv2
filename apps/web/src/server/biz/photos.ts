/** Venue photo gallery helpers. */
import { prisma, readImage, type Photo } from '@ordery/db';
import { deleteOwnedImageFiles, venueMemberIds } from '../uploads';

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

/**
 * Best-effort removal of the stored files of a gallery photo that was just deleted. Only files
 * uploaded by the venue's own people are removed, and not while the venue still shows the same
 * image elsewhere (cover, logo, another gallery photo).
 */
export async function deleteVenueImageFiles(venueId: string, json: unknown): Promise<void> {
  const image = readImage(json);
  if (!image) return;
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { coverImage: true, logo: true, photos: { select: { url: true } } },
  });
  const stillUsed = [venue?.coverImage, venue?.logo, ...(venue?.photos ?? []).map((p) => p.url)].some(
    (other) => readImage(other)?.full === image.full,
  );
  if (stillUsed) return;
  await deleteOwnedImageFiles([image], await venueMemberIds(venueId));
}
