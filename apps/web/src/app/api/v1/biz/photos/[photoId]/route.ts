import { prisma } from '@ordery/db';
import { idSchema, photoUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { deleteVenueImageFiles, toPhotoDto } from '@/server/biz/photos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ photoId: idSchema });

export const PATCH = route({
  summary: 'Edit a photo caption',
  tags: ['biz:photos'],
  auth: 'user',
  params,
  body: photoUpdateSchema,
  handler: async ({ auth, params, body }) => {
    await requireAccessTo(auth, 'photo', params.photoId, 'photo:write');
    const photo = await prisma.photo.update({
      where: { id: params.photoId },
      data: { caption: body.caption ?? null },
    });
    await audit(auth, 'photo.update', 'photo', photo.id, body);
    return toPhotoDto(photo);
  },
});

export const DELETE = route({
  summary: 'Delete a photo (and its stored files)',
  tags: ['biz:photos'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'photo', params.photoId, 'photo:write');
    const photo = await prisma.photo.delete({ where: { id: params.photoId } });
    await deleteVenueImageFiles(photo.venueId, photo.url);
    await audit(auth, 'photo.delete', 'photo', photo.id);
    return undefined;
  },
});
