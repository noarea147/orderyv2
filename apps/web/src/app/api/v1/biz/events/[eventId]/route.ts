import { Prisma, prisma } from '@ordery/db';
import { eventUpdateSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, assertPlanFeature, audit, diffOf, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { notifyFollowersOfEvent, toBizEventDto } from '@/server/biz/events';
import { assertOwnImages } from '@/server/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ eventId: idSchema });

export const GET = route({
  summary: 'One event (dashboard)',
  tags: ['biz:events'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    await requireAccessTo(auth, 'event', params.eventId, 'venue:read_private');
    return toBizEventDto(
      await prisma.event.findUniqueOrThrow({ where: { id: params.eventId } }),
      now,
    );
  },
});

export const PATCH = route({
  summary:
    'Update an event; status: published (notifies followers the first time), cancelled, draft, archived',
  tags: ['biz:events'],
  auth: 'user',
  params,
  body: eventUpdateSchema,
  handler: async ({ auth, user, params, body, now }) => {
    const venue = await requireAccessTo(auth, 'event', params.eventId, 'event:write');
    await assertPlanFeature(venue.businessId, 'events');
    const before = await prisma.event.findUniqueOrThrow({ where: { id: params.eventId } });
    await assertOwnImages([body.coverImage], {
      userId: user.id,
      venueId: venue.id,
      previous: [before.coverImage],
      field: 'coverImage',
    });
    const startsAt = body.startsAt ?? before.startsAt;
    const endsAt = body.endsAt ?? before.endsAt;
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new ApiError('VALIDATION_ERROR', undefined, {
        details: { fieldErrors: { endsAt: ['ends_before_starts'] } },
      });
    }
    const event = await prisma.event.update({
      where: { id: params.eventId },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description ?? null } : {}),
        ...(body.coverImage !== undefined ? { coverImage: body.coverImage ?? Prisma.DbNull } : {}),
        ...(body.startsAt !== undefined ? { startsAt: body.startsAt } : {}),
        ...(body.endsAt !== undefined ? { endsAt: body.endsAt } : {}),
        ...(body.rrule !== undefined ? { rrule: body.rrule ?? null } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.priceMillimes !== undefined ? { priceMillimes: body.priceMillimes ?? null } : {}),
        ...(body.bookingUrl !== undefined ? { bookingUrl: body.bookingUrl ?? null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    });
    await audit(
      auth,
      'event.update',
      'event',
      event.id,
      diffOf(before as Record<string, unknown>, body as Record<string, unknown>),
    );
    if (event.status === 'published' && !event.notifiedAt)
      await notifyFollowersOfEvent(event.id, now);
    return toBizEventDto(await prisma.event.findUniqueOrThrow({ where: { id: event.id } }), now);
  },
});

export const DELETE = route({
  summary: 'Delete an event',
  tags: ['biz:events'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'event', params.eventId, 'event:write');
    await prisma.event.delete({ where: { id: params.eventId } });
    await audit(auth, 'event.delete', 'event', params.eventId);
    return undefined;
  },
});
