/**
 * Public events: nearby / this week (`GET /events`) and per venue (`GET /venues/:slug/events`).
 * Recurring events (RRULE) are expanded in the window; each event appears once, with its next
 * (or current) occurrence. Live `event_highlight` boosts for the area come first, flagged sponsored.
 */
import { type Prisma, prisma, readImage } from '@ordery/db';
import {
  boundingBox,
  expandOccurrences,
  haversineKm,
  localWeekBounds,
  type EventDto,
  type EventListQuery,
  type LatLng,
} from '@ordery/shared';
import { ApiError } from '../errors';
import { decodeOffset, paginateOffset } from '../pagination';
import { boostsForArea, liveBoosts, recordImpressions } from './boosts';
import { resolveArea, type AnalyticsSourceCode, type Area } from './context';

const DAY_MS = 86_400_000;

const EVENT_SELECT = {
  id: true,
  title: true,
  description: true,
  coverImage: true,
  startsAt: true,
  endsAt: true,
  rrule: true,
  category: true,
  priceMillimes: true,
  bookingUrl: true,
  status: true,
  venue: {
    select: {
      id: true,
      slug: true,
      name: true,
      neighborhood: true,
      governorate: true,
      lat: true,
      lng: true,
      logo: true,
    },
  },
} satisfies Prisma.EventSelect;

type EventRow = Prisma.EventGetPayload<{ select: typeof EVENT_SELECT }>;

/** "This week" window: now → end of the local week, at least 3 days ahead (so Sundays are not empty). */
export function thisWeekWindow(now: Date): { from: Date; to: Date } {
  const { end } = localWeekBounds(now);
  const min = new Date(now.getTime() + 3 * DAY_MS);
  return {
    from: now,
    to: end.getTime() < min.getTime() ? new Date(now.getTime() + 7 * DAY_MS) : end,
  };
}

function toEventDto(
  row: EventRow,
  occ: { startsAt: Date; endsAt: Date },
  boostId: string | null,
): EventDto {
  return {
    id: row.id,
    venue: {
      id: row.venue.id,
      slug: row.venue.slug,
      name: row.venue.name,
      neighborhood: row.venue.neighborhood,
      lat: row.venue.lat,
      lng: row.venue.lng,
      logo: readImage(row.venue.logo),
    },
    title: row.title,
    description: row.description,
    coverImage: readImage(row.coverImage),
    startsAt: occ.startsAt.toISOString(),
    endsAt: occ.endsAt.toISOString(),
    rrule: row.rrule,
    category: row.category,
    priceMillimes: row.priceMillimes,
    bookingUrl: row.bookingUrl,
    status: row.status,
    sponsored: Boolean(boostId),
    boostId,
  };
}

function nextOccurrenceIn(row: EventRow, from: Date, to: Date) {
  return (
    expandOccurrences(
      { startsAt: row.startsAt, endsAt: row.endsAt, rrule: row.rrule },
      from,
      to,
      1,
    )[0] ?? null
  );
}

export interface EventListOptions {
  now: Date;
  source: AnalyticsSourceCode;
  /** Max sponsored events pinned first. */
  maxPinned?: number;
}

export async function listEvents(
  query: EventListQuery,
  opts: EventListOptions,
): Promise<{ items: EventDto[]; nextCursor: string | null; area: Area; from: string; to: string }> {
  const { now } = opts;
  const offset = decodeOffset(query.cursor);
  const week = thisWeekWindow(now);
  const from = query.from ?? week.from;
  const to =
    query.to && query.to.getTime() > from.getTime()
      ? query.to
      : query.from
        ? new Date(from.getTime() + 7 * DAY_MS)
        : week.to;
  // Cap the window at 92 days to keep the expansion cheap.
  const windowEnd = new Date(Math.min(to.getTime(), from.getTime() + 92 * DAY_MS));
  const origin: LatLng | null =
    query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : null;
  const area = resolveArea(query);

  const venueWhere: Prisma.VenueWhereInput = { status: 'published' };
  if (query.governorate) venueWhere.governorate = query.governorate;
  if (query.neighborhood && area.neighborhood)
    venueWhere.neighborhood = { equals: area.neighborhood, mode: 'insensitive' };
  const radius = query.radius ?? 15;
  if (origin && !query.governorate && !query.neighborhood) {
    const box = boundingBox(origin, radius);
    venueWhere.lat = { gte: box.minLat, lte: box.maxLat };
    venueWhere.lng = { gte: box.minLng, lte: box.maxLng };
  }
  const rows = await prisma.event.findMany({
    where: {
      status: 'published',
      venue: venueWhere,
      startsAt: { lt: windowEnd },
      ...(query.category?.length ? { category: { in: query.category } } : {}),
      // One-off events must still be running; recurring ones are expanded below.
      OR: [{ rrule: { not: null } }, { endsAt: { gt: from } }],
    },
    select: EVENT_SELECT,
    orderBy: { startsAt: 'asc' },
    take: 1000,
  });

  const occurrences: { row: EventRow; occ: { startsAt: Date; endsAt: Date } }[] = [];
  for (const row of rows) {
    if (
      origin &&
      !query.governorate &&
      !query.neighborhood &&
      haversineKm(origin, row.venue) > radius
    )
      continue;
    const occ = nextOccurrenceIn(row, from, windowEnd);
    if (occ) occurrences.push({ row, occ });
  }
  occurrences.sort(
    (a, b) => a.occ.startsAt.getTime() - b.occ.startsAt.getTime() || (a.row.id < b.row.id ? -1 : 1),
  );

  const boosts = boostsForArea(
    await liveBoosts('event_highlight', now, { eventIds: occurrences.map((o) => o.row.id) }),
    area,
    true,
  );
  const boostOf = new Map<string, string>();
  for (const b of boosts) if (b.eventId && !boostOf.has(b.eventId)) boostOf.set(b.eventId, b.id);
  // Every highlight sold for the area is pinned (bounded by the placement cap); 5 when it is unknown.
  const maxPinned = opts.maxPinned ?? (area.governorate ? boostOf.size : 5);
  const pinned = occurrences.filter((o) => boostOf.has(o.row.id)).slice(0, maxPinned);
  const pinnedIds = new Set(pinned.map((o) => o.row.id));
  const ordered = [
    ...pinned.map((o) => toEventDto(o.row, o.occ, boostOf.get(o.row.id) ?? null)),
    ...occurrences
      .filter((o) => !pinnedIds.has(o.row.id))
      .map((o) => toEventDto(o.row, o.occ, null)),
  ];
  const page = paginateOffset(ordered, offset, query.limit);
  recordImpressions(
    page.items.filter((e) => e.sponsored).map((e) => ({ venueId: e.venue.id, boostId: e.boostId })),
    opts.source,
    now,
  );
  return { ...page, area, from: from.toISOString(), to: windowEnd.toISOString() };
}

/** Upcoming events of one venue (next 90 days) and the latest past ones. */
export async function listVenueEvents(
  venueId: string,
  now: Date,
): Promise<{ upcoming: EventDto[]; past: EventDto[] }> {
  const horizon = new Date(now.getTime() + 90 * DAY_MS);
  const rows = await prisma.event.findMany({
    where: { venueId, status: { in: ['published', 'archived'] } },
    select: EVENT_SELECT,
    orderBy: { startsAt: 'asc' },
  });
  const boosts = await liveBoosts('event_highlight', now, { eventIds: rows.map((r) => r.id) });
  const boostOf = new Map(boosts.filter((b) => b.eventId).map((b) => [b.eventId!, b.id]));
  const upcoming: EventDto[] = [];
  const past: { dto: EventDto; at: number }[] = [];
  for (const row of rows) {
    const occ = row.status === 'published' ? nextOccurrenceIn(row, now, horizon) : null;
    if (occ) upcoming.push(toEventDto(row, occ, boostOf.get(row.id) ?? null));
    else if (row.endsAt.getTime() <= now.getTime() && !row.rrule) {
      past.push({
        dto: toEventDto(row, { startsAt: row.startsAt, endsAt: row.endsAt }, null),
        at: row.startsAt.getTime(),
      });
    }
  }
  upcoming.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  past.sort((a, b) => b.at - a.at);
  return { upcoming, past: past.slice(0, 5).map((p) => p.dto) };
}

export async function getEvent(eventId: string, now: Date): Promise<EventDto> {
  const row = await prisma.event.findFirst({
    where: {
      id: eventId,
      status: { in: ['published', 'archived'] },
      venue: { status: 'published' },
    },
    select: EVENT_SELECT,
  });
  if (!row) throw new ApiError('NOT_FOUND', 'Event not found');
  const occ = nextOccurrenceIn(row, now, new Date(now.getTime() + 370 * DAY_MS)) ?? {
    startsAt: row.startsAt,
    endsAt: row.endsAt,
  };
  const boost = (await liveBoosts('event_highlight', now, { eventIds: [row.id] }))[0];
  return toEventDto(row, occ, boost?.id ?? null);
}
