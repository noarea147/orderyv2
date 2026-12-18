/** Venue events (dashboard side): DTO, follower notification, archiving. */
import { prisma, readImage, type Event } from '@ordery/db';
import { isEventPast, nextOccurrence, translate } from '@ordery/shared';
import { notifyMany } from '../notifications';

export function toBizEventDto(event: Event, at: Date) {
  const next = nextOccurrence(
    { startsAt: event.startsAt, endsAt: event.endsAt, rrule: event.rrule },
    at,
  );
  return {
    id: event.id,
    venueId: event.venueId,
    title: event.title,
    description: event.description,
    coverImage: readImage(event.coverImage),
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    rrule: event.rrule,
    category: event.category,
    priceMillimes: event.priceMillimes,
    bookingUrl: event.bookingUrl,
    status: event.status,
    /** Next (or current) occurrence; null once the event is over. */
    nextOccurrence: next ? { startsAt: next.startsAt, endsAt: next.endsAt } : null,
    isPast: isEventPast({ startsAt: event.startsAt, endsAt: event.endsAt, rrule: event.rrule }, at),
    notifiedAt: event.notifiedAt,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
  };
}

/**
 * Tells the followers of the venue about a newly published event — once per event (`notifiedAt`
 * is claimed atomically, so publishing twice or concurrently never notifies twice). Only for
 * published venues and events that are not over.
 */
export async function notifyFollowersOfEvent(
  eventId: string,
  at: Date,
): Promise<{ notified: number }> {
  const claimed = await prisma.event.updateMany({
    where: { id: eventId, status: 'published', notifiedAt: null, venue: { status: 'published' } },
    data: { notifiedAt: at },
  });
  if (claimed.count === 0) return { notified: 0 };
  const event = await prisma.event.findUniqueOrThrow({
    where: { id: eventId },
    include: { venue: { select: { name: true, slug: true } } },
  });
  if (isEventPast({ startsAt: event.startsAt, endsAt: event.endsAt, rrule: event.rrule }, at))
    return { notified: 0 };
  const followers = await prisma.follow.findMany({
    where: { venueId: event.venueId },
    select: { user: { select: { id: true, locale: true } } },
  });
  const locales = new Map(followers.map((f) => [f.user.id, f.user.locale]));
  const params = { venue: event.venue.name, title: event.title };
  return notifyMany(
    [...locales.keys()],
    'event_new',
    (userId) => ({
      titleKey: 'notifications.eventNew',
      params,
      title: translate(locales.get(userId), 'notifications.eventNew', params),
      body: event.title,
      venueSlug: event.venue.slug,
      eventId: event.id,
      url: `ordery://venue/${event.venue.slug}?event=${event.id}`,
    }),
    { push: true },
  );
}

/** Archives published / cancelled events that are over (idempotent). Returns how many changed. */
export async function archivePastEvents(at: Date): Promise<number> {
  const candidates = await prisma.event.findMany({
    where: { status: { in: ['published', 'cancelled', 'draft'] }, startsAt: { lt: at } },
    select: { id: true, startsAt: true, endsAt: true, rrule: true, status: true },
  });
  const past = candidates.filter(
    (e) =>
      e.status !== 'draft' &&
      isEventPast({ startsAt: e.startsAt, endsAt: e.endsAt, rrule: e.rrule }, at),
  );
  if (past.length === 0) return 0;
  const result = await prisma.event.updateMany({
    where: { id: { in: past.map((e) => e.id) } },
    data: { status: 'archived' },
  });
  return result.count;
}
