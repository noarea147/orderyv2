/**
 * Favorites and follows of the signed-in customer. Following keeps `Venue.followerCount` exact
 * (incremented / decremented in the same transaction, only when a row is really added / removed).
 */
import { prisma } from '@ordery/db';
import {
  latSchema,
  lngSchema,
  paginationQuerySchema,
  queryNumber,
  type LatLng,
  type VenueCard,
} from '@ordery/shared';
import { ApiError } from '../errors';
import { decodeOffset, encodeCursor } from '../pagination';
import { cardsFor } from './cards';

async function assertPublishedVenue(venueId: string) {
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { id: true, status: true, followerCount: true },
  });
  if (!venue || venue.status !== 'published') throw new ApiError('NOT_FOUND', 'Venue not found');
  return venue;
}

/** Query of `GET /favorites`, `GET /follows`: pagination + optional coarse location for distances. */
export const savedQuerySchema = paginationQuerySchema.extend({
  lat: queryNumber(latSchema),
  lng: queryNumber(lngSchema),
});

type Kind = 'favorite' | 'follow';

export async function listSaved(
  kind: Kind,
  userId: string,
  query: { cursor?: string; limit: number },
  opts: { now: Date; origin?: LatLng | null },
): Promise<{ items: (VenueCard & { savedAt: string })[]; nextCursor: string | null }> {
  const offset = decodeOffset(query.cursor);
  const where = { userId, venue: { status: 'published' as const } };
  const args = {
    where,
    orderBy: [{ createdAt: 'desc' as const }, { venueId: 'asc' as const }],
    skip: offset,
    take: query.limit + 1,
    select: { venueId: true, createdAt: true },
  };
  const rows =
    kind === 'favorite' ? await prisma.favorite.findMany(args) : await prisma.follow.findMany(args);
  const hasMore = rows.length > query.limit;
  const page = rows.slice(0, query.limit);
  const savedAt = new Map(page.map((r) => [r.venueId, r.createdAt.toISOString()]));
  const cards = await cardsFor(
    page.map((r) => r.venueId),
    opts,
  );
  return {
    items: cards.map((c) => ({ ...c, savedAt: savedAt.get(c.id) ?? '' })),
    nextCursor: hasMore ? encodeCursor({ o: offset + query.limit }) : null,
  };
}

export async function addFavorite(userId: string, venueId: string, now: Date) {
  await assertPublishedVenue(venueId);
  await prisma.favorite.upsert({
    where: { userId_venueId: { userId, venueId } },
    create: { userId, venueId, createdAt: now },
    update: {},
  });
  return { venueId, favorited: true };
}

export async function removeFavorite(userId: string, venueId: string) {
  await prisma.favorite.deleteMany({ where: { userId, venueId } });
  return { venueId, favorited: false };
}

export async function follow(userId: string, venueId: string, now: Date) {
  await assertPublishedVenue(venueId);
  return prisma.$transaction(async (tx) => {
    const created = await tx.follow.createMany({
      data: [{ userId, venueId, createdAt: now }],
      skipDuplicates: true,
    });
    const venue =
      created.count > 0
        ? await tx.venue.update({
            where: { id: venueId },
            data: { followerCount: { increment: 1 } },
            select: { followerCount: true },
          })
        : await tx.venue.findUniqueOrThrow({
            where: { id: venueId },
            select: { followerCount: true },
          });
    return { venueId, following: true, followerCount: venue.followerCount };
  });
}

export async function unfollow(userId: string, venueId: string) {
  return prisma.$transaction(async (tx) => {
    const removed = await tx.follow.deleteMany({ where: { userId, venueId } });
    if (removed.count > 0) {
      await tx.venue.updateMany({
        where: { id: venueId, followerCount: { gt: 0 } },
        data: { followerCount: { decrement: 1 } },
      });
    }
    const venue = await tx.venue.findUnique({
      where: { id: venueId },
      select: { followerCount: true },
    });
    if (!venue) throw new ApiError('NOT_FOUND', 'Venue not found');
    return { venueId, following: false, followerCount: venue.followerCount };
  });
}
