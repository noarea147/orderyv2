import { prisma, type Prisma } from '@ordery/db';
import {
  eventCreateSchema,
  eventStatusSchema,
  idSchema,
  paginationQuerySchema,
} from '@ordery/shared';
import { z } from 'zod';
import {
  assertPlanFeature,
  audit,
  paginate,
  prismaCursor,
  requireVenueAccess,
  route,
} from '@/server/api';
import { notifyFollowersOfEvent, toBizEventDto } from '@/server/biz/events';
import { assertOwnImages } from '@/server/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'Events of the venue. scope=upcoming (default: not archived) | past (archived) | all',
  tags: ['biz:events'],
  auth: 'user',
  params,
  query: paginationQuerySchema.extend({
    scope: z.enum(['upcoming', 'past', 'all']).default('upcoming'),
    status: eventStatusSchema.optional(),
  }),
  handler: async ({ auth, params, query, now }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    const where: Prisma.EventWhereInput = {
      venueId: params.venueId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.scope === 'upcoming' ? { status: query.status ?? { not: 'archived' } } : {}),
      ...(query.scope === 'past' ? { status: 'archived' } : {}),
    };
    const rows = await prisma.event.findMany({
      where,
      orderBy: [{ startsAt: query.scope === 'past' ? 'desc' : 'asc' }, { id: 'asc' }],
      take: query.limit + 1,
      ...prismaCursor(query.cursor),
    });
    const page = paginate(rows, query.limit, (r) => r.id);
    return { items: page.items.map((e) => toBizEventDto(e, now)), nextCursor: page.nextCursor };
  },
});

export const POST = route({
  summary:
    'Create an event (RRULE recurrence, category, price, booking URL, cover). status=published notifies followers once',
  tags: ['biz:events'],
  auth: 'user',
  params,
  body: eventCreateSchema,
  status: 201,
  handler: async ({ auth, user, params, body, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'event:write');
    await assertPlanFeature(venue.businessId, 'events');
    await assertOwnImages([body.coverImage], { userId: user.id, venueId: venue.id, field: 'coverImage' });
    const event = await prisma.event.create({
      data: {
        venueId: venue.id,
        title: body.title,
        description: body.description ?? null,
        coverImage: body.coverImage ?? undefined,
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        rrule: body.rrule ?? null,
        category: body.category,
        priceMillimes: body.priceMillimes ?? null,
        bookingUrl: body.bookingUrl ?? null,
        status: body.status,
        createdAt: now,
      },
    });
    await audit(auth, 'event.create', 'event', event.id, {
      title: body.title,
      status: body.status,
    });
    if (event.status === 'published') await notifyFollowersOfEvent(event.id, now);
    const fresh = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    return toBizEventDto(fresh, now);
  },
});
