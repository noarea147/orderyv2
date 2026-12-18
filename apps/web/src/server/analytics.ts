/**
 * Analytics ingestion (write-only, batched — spec §5 `AnalyticsEvent`). No user id is ever stored.
 * `trackEvents()` backs `POST /api/v1/analytics`; `trackEvent()` is for server-side events
 * (`order_placed`, `boost_impression` counted while rendering a feed…).
 */
import { prisma, type AnalyticsEventType, type AnalyticsSource, type Prisma } from '@ordery/db';
import { ANALYTICS_MAX_BATCH } from '@ordery/shared';
import { now as clockNow } from './clock';
import { log } from './logger';

export interface TrackedEvent {
  venueId: string;
  type: AnalyticsEventType;
  source: AnalyticsSource;
  tableId?: string | null;
  /** Small context, e.g. `{ itemId }`, `{ boostId }`, `{ orderId }`. */
  meta?: Record<string, string | number | boolean | null>;
  /** Client timestamp; ignored when more than 48 h away from the server clock. */
  at?: Date;
}

const MAX_SKEW_MS = 48 * 60 * 60 * 1000;

/**
 * Stores a batch of events. Unknown venues / tables are dropped silently (clients may hold stale
 * ids), boost counters are incremented for `boost_impression` / `boost_click` events that carry
 * `meta.boostId`. Never throws; returns how many rows were written.
 */
export async function trackEvents(events: TrackedEvent[], at: Date = clockNow()): Promise<{ accepted: number }> {
  const batch = events.slice(0, ANALYTICS_MAX_BATCH);
  if (batch.length === 0) return { accepted: 0 };
  try {
    const venueIds = [...new Set(batch.map((e) => e.venueId))];
    const tableIds = [...new Set(batch.map((e) => e.tableId).filter((id): id is string => Boolean(id)))];
    const [venues, tables] = await Promise.all([
      prisma.venue.findMany({ where: { id: { in: venueIds } }, select: { id: true } }),
      tableIds.length > 0
        ? prisma.table.findMany({ where: { id: { in: tableIds } }, select: { id: true, venueId: true } })
        : Promise.resolve([]),
    ]);
    const knownVenues = new Set(venues.map((v) => v.id));
    const tableVenue = new Map(tables.map((t) => [t.id, t.venueId]));

    const rows: Prisma.AnalyticsEventCreateManyInput[] = [];
    const boostImpressions = new Map<string, number>();
    const boostClicks = new Map<string, number>();
    for (const event of batch) {
      if (!knownVenues.has(event.venueId)) continue;
      const tableId = event.tableId && tableVenue.get(event.tableId) === event.venueId ? event.tableId : null;
      const createdAt =
        event.at && Math.abs(event.at.getTime() - at.getTime()) <= MAX_SKEW_MS ? event.at : at;
      rows.push({
        venueId: event.venueId,
        type: event.type,
        source: event.source,
        tableId,
        meta: event.meta ? (event.meta as Prisma.InputJsonValue) : undefined,
        createdAt,
      });
      const boostId = typeof event.meta?.boostId === 'string' ? event.meta.boostId : null;
      if (boostId && event.type === 'boost_impression') {
        boostImpressions.set(boostId, (boostImpressions.get(boostId) ?? 0) + 1);
      } else if (boostId && event.type === 'boost_click') {
        boostClicks.set(boostId, (boostClicks.get(boostId) ?? 0) + 1);
      }
    }
    if (rows.length === 0) return { accepted: 0 };

    await prisma.analyticsEvent.createMany({ data: rows });
    const counterUpdates = [
      ...[...boostImpressions].map(([id, n]) =>
        prisma.boost.updateMany({ where: { id }, data: { impressions: { increment: n } } }),
      ),
      ...[...boostClicks].map(([id, n]) =>
        prisma.boost.updateMany({ where: { id }, data: { clicks: { increment: n } } }),
      ),
    ];
    if (counterUpdates.length > 0) await Promise.all(counterUpdates);
    return { accepted: rows.length };
  } catch (error) {
    log().error({ err: error, count: batch.length }, 'analytics ingestion failed');
    return { accepted: 0 };
  }
}

/** Fire-and-forget single event for server code. */
export function trackEvent(event: TrackedEvent): void {
  void trackEvents([event]);
}
