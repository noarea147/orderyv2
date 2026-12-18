import { prisma } from '@ordery/db';
import { idSchema, photoCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { MAX_PHOTOS, toPhotoDto } from '@/server/biz/photos';
import { assertOwnImages } from '@/server/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'Photos of the venue gallery, in display order',
  tags: ['biz:photos'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    const photos = await prisma.photo.findMany({
      where: { venueId: params.venueId },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
    return { items: photos.map(toPhotoDto) };
  },
});

export const POST = route({
  summary:
    'Add a photo (upload it first with POST /uploads kind=photo, then send the variants here)',
  tags: ['biz:photos'],
  auth: 'user',
  params,
  body: photoCreateSchema,
  status: 201,
  handler: async ({ auth, user, params, body, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'photo:write');
    await assertOwnImages([body.image], { userId: user.id, venueId: venue.id, field: 'image' });
    const count = await prisma.photo.count({ where: { venueId: venue.id } });
    if (count >= MAX_PHOTOS) {
      throw new ApiError('CONFLICT', `A venue can have up to ${MAX_PHOTOS} photos`, {
        details: { limit: MAX_PHOTOS },
      });
    }
    const photo = await prisma.photo.create({
      data: {
        venueId: venue.id,
        url: body.image,
        caption: body.caption ?? null,
        order: count,
        createdAt: now,
      },
    });
    await audit(auth, 'photo.create', 'photo', photo.id, { venueId: venue.id });
    return toPhotoDto(photo);
  },
});
