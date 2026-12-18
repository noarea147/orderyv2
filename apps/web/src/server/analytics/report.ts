/**
 * Venue analytics for the dashboard (spec §6.8): KPIs for a 7 / 30 / 90-day period (bounded by
 * the plan's `analyticsDays`) with the previous period for deltas, daily series, QR scans per
 * table, top viewed / ordered items, traffic sources and busiest hours.
 *
 * Everything is aggregated in PostgreSQL (`date_trunc` on `createdAt AT TIME ZONE 'Africa/Tunis'`)
 * in a handful of queries that hit the `(venueId, type, createdAt)` / `(venueId, createdAt)`
 * indexes, so a 90-day report on a busy venue stays well under 100 ms.
 */
import { prisma, Prisma, readTranslations } from '@ordery/db';
import {
  idSchema,
  TIME_ZONE,
  addDaysToLocalDate,
  clampAnalyticsDays,
  ctrPercent,
  localDayBounds,
  pickTranslation,
  toLocalDate,
  type Locale,
  type PlanLimits,
} from '@ordery/shared';
import type { ANALYTICS_PERIODS_DAYS } from '@ordery/shared';
import { z } from 'zod';

const DAY_MS = 86_400_000;

/** Query of `GET /biz/analytics` and its CSV export. */
export const analyticsQuery = z.object({
  venueId: idSchema,
  days: z.coerce
    .number()
    .int()
    .refine((d) => d === 7 || d === 30 || d === 90, { message: 'invalid_period' })
    .default(7),
});

export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS_DAYS)[number];

export interface AnalyticsKpis {
  venueViews: number;
  menuViews: number;
  qrScans: number;
  itemViews: number;
  calls: number;
  directions: number;
  whatsapp: number;
  orders: number;
  revenueMillimes: number;
  avgOrderMillimes: number;
  /** Average rating of the visible reviews written during the period (null: none). */
  periodRating: number | null;
  newReviews: number;
  newFollowers: number;
  boostImpressions: number;
  boostClicks: number;
  ctrPercent: number;
}

export interface DailyPoint {
  date: string;
  venueViews: number;
  menuViews: number;
  qrScans: number;
  orders: number;
  revenueMillimes: number;
}

export interface AnalyticsReport {
  venueId: string;
  /** Requested period. */
  days: number;
  /** Period actually returned after applying the plan limit. */
  effectiveDays: number;
  /** Max period of the plan (to explain the limit / upsell). */
  planAnalyticsDays: number;
  csvExport: boolean;
  range: { from: string; to: string; previousFrom: string; previousTo: string };
  kpis: AnalyticsKpis & { avgRating: number; reviewCount: number; followers: number };
  previous: AnalyticsKpis;
  series: DailyPoint[];
  scansByTable: { tableId: string | null; label: string; zone: string | null; scans: number }[];
  topViewedItems: { itemId: string; name: string; views: number }[];
  topOrderedItems: { itemId: string | null; name: string; qty: number; revenueMillimes: number }[];
  sources: { app: number; web: number; qr: number };
  /** Local hour (0–23) → venue/menu views + orders, over the period. */
  byHour: { hour: number; views: number; orders: number }[];
}

export interface AnalyticsWindow {
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
  /** Local dates (Africa/Tunis) of the current window, oldest first. */
  dates: string[];
}

/**
 * The window of the last `days` local days, today included: from local midnight `days - 1` days
 * ago up to `now`. The previous window is the same span shifted back by `days` days, so a
 * Wednesday-noon report compares with the previous period up to the same point in time.
 */
export function analyticsWindow(days: number, now: Date): AnalyticsWindow {
  const today = toLocalDate(now);
  const firstDate = addDaysToLocalDate(today, -(days - 1));
  const from = localDayBounds(firstDate).start;
  const to = now;
  const shift = days * DAY_MS;
  const dates: string[] = [];
  for (let i = 0; i < days; i += 1) dates.push(addDaysToLocalDate(firstDate, i));
  return { from, to, previousFrom: new Date(from.getTime() - shift), previousTo: new Date(to.getTime() - shift), dates };
}

const n = (v: bigint | number | null | undefined): number => (v === null || v === undefined ? 0 : Number(v));

/** Statuses that never produced revenue. */
const LOST_ORDER_STATUSES = ['cancelled', 'rejected'];

/**
 * SQL twin of `ON_BOARD_WHERE`: cash orders, or online orders whose payment went through. An
 * abandoned Konnect checkout (payment still pending / failed) is not an order nor revenue.
 */
const COUNTED_ORDER = Prisma.sql`("paymentMethod"::text = 'cash' OR "paymentStatus"::text IN ('paid', 'refunded'))`;
const COUNTED_ORDER_O = Prisma.sql`(o."paymentMethod"::text = 'cash' OR o."paymentStatus"::text IN ('paid', 'refunded'))`;

async function eventCounts(venueId: string, w: AnalyticsWindow) {
  const rows = await prisma.$queryRaw<{ type: string; cur: bigint; prev: bigint }[]>`
    SELECT "type"::text AS type,
           count(*) FILTER (WHERE "createdAt" >= ${w.from} AND "createdAt" < ${w.to}) AS cur,
           count(*) FILTER (WHERE "createdAt" >= ${w.previousFrom} AND "createdAt" < ${w.previousTo}) AS prev
    FROM "AnalyticsEvent"
    WHERE "venueId" = ${venueId} AND "createdAt" >= ${w.previousFrom} AND "createdAt" < ${w.to}
    GROUP BY "type"`;
  const cur = new Map<string, number>();
  const prev = new Map<string, number>();
  for (const r of rows) {
    cur.set(r.type, n(r.cur));
    prev.set(r.type, n(r.prev));
  }
  return { cur, prev };
}

async function orderTotals(venueId: string, w: AnalyticsWindow) {
  const [row] = await prisma.$queryRaw<{ cur: bigint; prev: bigint; cur_rev: bigint | null; prev_rev: bigint | null }[]>`
    SELECT count(*) FILTER (WHERE "createdAt" >= ${w.from}) AS cur,
           count(*) FILTER (WHERE "createdAt" < ${w.previousTo}) AS prev,
           sum("totalMillimes") FILTER (WHERE "createdAt" >= ${w.from}) AS cur_rev,
           sum("totalMillimes") FILTER (WHERE "createdAt" < ${w.previousTo}) AS prev_rev
    FROM "Order"
    WHERE "venueId" = ${venueId}
      AND "status"::text NOT IN (${Prisma.join(LOST_ORDER_STATUSES)}) AND ${COUNTED_ORDER}
      AND (("createdAt" >= ${w.from} AND "createdAt" < ${w.to})
        OR ("createdAt" >= ${w.previousFrom} AND "createdAt" < ${w.previousTo}))`;
  return {
    cur: { orders: n(row?.cur), revenue: n(row?.cur_rev) },
    prev: { orders: n(row?.prev), revenue: n(row?.prev_rev) },
  };
}

async function reviewAndFollowerTotals(venueId: string, w: AnalyticsWindow) {
  const [reviews] = await prisma.$queryRaw<
    { cur: bigint; prev: bigint; cur_avg: number | null; prev_avg: number | null }[]
  >`
    SELECT count(*) FILTER (WHERE "createdAt" >= ${w.from}) AS cur,
           count(*) FILTER (WHERE "createdAt" < ${w.previousTo}) AS prev,
           avg("rating") FILTER (WHERE "createdAt" >= ${w.from})::float8 AS cur_avg,
           avg("rating") FILTER (WHERE "createdAt" < ${w.previousTo})::float8 AS prev_avg
    FROM "Review"
    WHERE "venueId" = ${venueId} AND "status" = 'visible'
      AND (("createdAt" >= ${w.from} AND "createdAt" < ${w.to})
        OR ("createdAt" >= ${w.previousFrom} AND "createdAt" < ${w.previousTo}))`;
  const [follows] = await prisma.$queryRaw<{ cur: bigint; prev: bigint }[]>`
    SELECT count(*) FILTER (WHERE "createdAt" >= ${w.from}) AS cur,
           count(*) FILTER (WHERE "createdAt" < ${w.previousTo}) AS prev
    FROM "Follow"
    WHERE "venueId" = ${venueId}
      AND (("createdAt" >= ${w.from} AND "createdAt" < ${w.to})
        OR ("createdAt" >= ${w.previousFrom} AND "createdAt" < ${w.previousTo}))`;
  const round1 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);
  return {
    cur: { reviews: n(reviews?.cur), rating: round1(reviews?.cur_avg), followers: n(follows?.cur) },
    prev: { reviews: n(reviews?.prev), rating: round1(reviews?.prev_avg), followers: n(follows?.prev) },
  };
}

function toKpis(
  events: Map<string, number>,
  orders: { orders: number; revenue: number },
  social: { reviews: number; rating: number | null; followers: number },
): AnalyticsKpis {
  const get = (type: string) => events.get(type) ?? 0;
  const impressions = get('boost_impression');
  const clicks = get('boost_click');
  return {
    venueViews: get('venue_view'),
    menuViews: get('menu_view'),
    qrScans: get('qr_scan'),
    itemViews: get('item_view'),
    calls: get('call_click'),
    directions: get('directions_click'),
    whatsapp: get('whatsapp_click'),
    orders: orders.orders,
    revenueMillimes: orders.revenue,
    avgOrderMillimes: orders.orders > 0 ? Math.round(orders.revenue / orders.orders) : 0,
    periodRating: social.rating,
    newReviews: social.reviews,
    newFollowers: social.followers,
    boostImpressions: impressions,
    boostClicks: clicks,
    ctrPercent: ctrPercent(clicks, impressions),
  };
}

async function dailySeries(venueId: string, w: AnalyticsWindow): Promise<DailyPoint[]> {
  const [events, orders] = await Promise.all([
    prisma.$queryRaw<{ d: string; type: string; c: bigint }[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TIME_ZONE}, 'YYYY-MM-DD') AS d,
             "type"::text AS type, count(*) AS c
      FROM "AnalyticsEvent"
      WHERE "venueId" = ${venueId} AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to}
        AND "type" IN ('venue_view', 'menu_view', 'qr_scan')
      GROUP BY 1, 2`,
    prisma.$queryRaw<{ d: string; c: bigint; rev: bigint | null }[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TIME_ZONE}, 'YYYY-MM-DD') AS d,
             count(*) AS c, sum("totalMillimes") AS rev
      FROM "Order"
      WHERE "venueId" = ${venueId} AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to}
        AND "status"::text NOT IN (${Prisma.join(LOST_ORDER_STATUSES)}) AND ${COUNTED_ORDER}
      GROUP BY 1`,
  ]);
  const byDate = new Map<string, DailyPoint>(
    w.dates.map((date) => [date, { date, venueViews: 0, menuViews: 0, qrScans: 0, orders: 0, revenueMillimes: 0 }]),
  );
  for (const r of events) {
    const point = byDate.get(r.d);
    if (!point) continue;
    if (r.type === 'venue_view') point.venueViews = n(r.c);
    else if (r.type === 'menu_view') point.menuViews = n(r.c);
    else if (r.type === 'qr_scan') point.qrScans = n(r.c);
  }
  for (const r of orders) {
    const point = byDate.get(r.d);
    if (!point) continue;
    point.orders = n(r.c);
    point.revenueMillimes = n(r.rev);
  }
  return [...byDate.values()];
}

async function scansByTable(venueId: string, w: AnalyticsWindow, generalLabel: string) {
  const rows = await prisma.$queryRaw<{ tableId: string | null; c: bigint }[]>`
    SELECT "tableId", count(*) AS c FROM "AnalyticsEvent"
    WHERE "venueId" = ${venueId} AND "type" = 'qr_scan' AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to}
    GROUP BY "tableId" ORDER BY c DESC`;
  const ids = rows.map((r) => r.tableId).filter((id): id is string => Boolean(id));
  const tables = ids.length
    ? await prisma.table.findMany({ where: { id: { in: ids } }, select: { id: true, label: true, zone: true } })
    : [];
  const byId = new Map(tables.map((t) => [t.id, t]));
  return rows.map((r) => {
    const table = r.tableId ? byId.get(r.tableId) : undefined;
    return {
      tableId: r.tableId,
      label: table?.label ?? generalLabel,
      zone: table?.zone ?? null,
      scans: n(r.c),
    };
  });
}

async function topViewedItems(venueId: string, w: AnalyticsWindow, locale: Locale, limit: number) {
  const rows = await prisma.$queryRaw<{ itemId: string; c: bigint }[]>`
    SELECT "meta"->>'itemId' AS "itemId", count(*) AS c FROM "AnalyticsEvent"
    WHERE "venueId" = ${venueId} AND "type" = 'item_view' AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to}
      AND "meta"->>'itemId' IS NOT NULL
    GROUP BY 1 ORDER BY c DESC LIMIT ${limit * 2}`;
  const items = rows.length
    ? await prisma.menuItem.findMany({
        where: { id: { in: rows.map((r) => r.itemId) }, section: { menu: { venueId } } },
        select: { id: true, name: true },
      })
    : [];
  const names = new Map(items.map((i) => [i.id, pickTranslation(readTranslations(i.name), locale)]));
  return rows
    .filter((r) => names.has(r.itemId))
    .slice(0, limit)
    .map((r) => ({ itemId: r.itemId, name: names.get(r.itemId) ?? '', views: n(r.c) }));
}

async function topOrderedItems(venueId: string, w: AnalyticsWindow, limit: number) {
  const rows = await prisma.$queryRaw<{ itemId: string | null; name: string; qty: bigint; rev: bigint | null }[]>`
    SELECT oi."itemId", min(oi."nameSnapshot") AS name, sum(oi."qty") AS qty,
           sum(oi."qty" * oi."unitMillimes") AS rev
    FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId"
    WHERE o."venueId" = ${venueId} AND o."createdAt" >= ${w.from} AND o."createdAt" < ${w.to}
      AND o."status"::text NOT IN (${Prisma.join(LOST_ORDER_STATUSES)}) AND ${COUNTED_ORDER_O} AND NOT oi."unavailable"
    GROUP BY oi."itemId", CASE WHEN oi."itemId" IS NULL THEN oi."nameSnapshot" END
    ORDER BY qty DESC, rev DESC LIMIT ${limit}`;
  return rows.map((r) => ({ itemId: r.itemId, name: r.name, qty: n(r.qty), revenueMillimes: n(r.rev) }));
}

async function sourcesAndHours(venueId: string, w: AnalyticsWindow) {
  const [sources, hours, orderHours] = await Promise.all([
    prisma.$queryRaw<{ source: string; c: bigint }[]>`
      SELECT "source"::text AS source, count(*) AS c FROM "AnalyticsEvent"
      WHERE "venueId" = ${venueId} AND "type" IN ('venue_view', 'menu_view', 'qr_scan')
        AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to}
      GROUP BY 1`,
    prisma.$queryRaw<{ h: number; c: bigint }[]>`
      SELECT extract(hour FROM ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TIME_ZONE})::int AS h, count(*) AS c
      FROM "AnalyticsEvent"
      WHERE "venueId" = ${venueId} AND "type" IN ('venue_view', 'menu_view')
        AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to}
      GROUP BY 1`,
    prisma.$queryRaw<{ h: number; c: bigint }[]>`
      SELECT extract(hour FROM ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TIME_ZONE})::int AS h, count(*) AS c
      FROM "Order"
      WHERE "venueId" = ${venueId} AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to}
        AND "status"::text NOT IN (${Prisma.join(LOST_ORDER_STATUSES)}) AND ${COUNTED_ORDER}
      GROUP BY 1`,
  ]);
  const src = { app: 0, web: 0, qr: 0 };
  for (const r of sources) if (r.source in src) src[r.source as keyof typeof src] = n(r.c);
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, views: 0, orders: 0 }));
  for (const r of hours) if (byHour[r.h]) byHour[r.h]!.views = n(r.c);
  for (const r of orderHours) if (byHour[r.h]) byHour[r.h]!.orders = n(r.c);
  return { sources: src, byHour };
}

export interface ReportOptions {
  now: Date;
  locale?: Locale;
  /** Label of scans of the general venue QR (no table). */
  generalQrLabel?: string;
  topLimit?: number;
}

/** Full analytics report of a venue. `limits` = the plan limits of its business. */
export async function venueAnalytics(
  venueId: string,
  requestedDays: number,
  limits: PlanLimits,
  options: ReportOptions,
): Promise<AnalyticsReport> {
  const effectiveDays = clampAnalyticsDays(limits, requestedDays);
  const w = analyticsWindow(effectiveDays, options.now);
  const locale = options.locale ?? 'fr';
  const topLimit = options.topLimit ?? 10;
  const [venue, events, orders, social, series, scans, viewed, ordered, extra] = await Promise.all([
    prisma.venue.findUniqueOrThrow({
      where: { id: venueId },
      select: { avgRating: true, reviewCount: true, followerCount: true },
    }),
    eventCounts(venueId, w),
    orderTotals(venueId, w),
    reviewAndFollowerTotals(venueId, w),
    dailySeries(venueId, w),
    scansByTable(venueId, w, options.generalQrLabel ?? 'QR'),
    topViewedItems(venueId, w, locale, topLimit),
    topOrderedItems(venueId, w, topLimit),
    sourcesAndHours(venueId, w),
  ]);
  return {
    venueId,
    days: requestedDays,
    effectiveDays,
    planAnalyticsDays: limits.analyticsDays,
    csvExport: limits.features.csvExport === true,
    range: {
      from: w.from.toISOString(),
      to: w.to.toISOString(),
      previousFrom: w.previousFrom.toISOString(),
      previousTo: w.previousTo.toISOString(),
    },
    kpis: {
      ...toKpis(events.cur, orders.cur, social.cur),
      avgRating: Math.round(venue.avgRating * 10) / 10,
      reviewCount: venue.reviewCount,
      followers: venue.followerCount,
    },
    previous: toKpis(events.prev, orders.prev, social.prev),
    series,
    scansByTable: scans,
    topViewedItems: viewed,
    topOrderedItems: ordered,
    sources: extra.sources,
    byHour: extra.byHour,
  };
}

/** Millimes → `"4.500"` (dot, 3 decimals: what spreadsheets parse), integer maths only. */
export function millimesToDecimal(millimes: number): string {
  const sign = millimes < 0 ? '-' : '';
  const abs = Math.abs(millimes);
  return `${sign}${Math.floor(abs / 1000)}.${String(abs % 1000).padStart(3, '0')}`;
}

const csvCell = (v: string | number): string => {
  const s = String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Daily CSV (one row per local date) + a blank line + the top items. */
export function analyticsCsv(report: AnalyticsReport): string {
  const lines: string[] = [];
  lines.push(['date', 'venue_views', 'menu_views', 'qr_scans', 'orders', 'revenue_tnd'].join(','));
  for (const p of report.series) {
    lines.push(
      [p.date, p.venueViews, p.menuViews, p.qrScans, p.orders, millimesToDecimal(p.revenueMillimes)]
        .map(csvCell)
        .join(','),
    );
  }
  lines.push('');
  lines.push(['table', 'zone', 'qr_scans'].join(','));
  for (const s of report.scansByTable) lines.push([s.label, s.zone ?? '', s.scans].map(csvCell).join(','));
  lines.push('');
  lines.push(['top_ordered_item', 'qty', 'revenue_tnd'].join(','));
  for (const i of report.topOrderedItems) {
    lines.push([i.name, i.qty, millimesToDecimal(i.revenueMillimes)].map(csvCell).join(','));
  }
  lines.push('');
  lines.push(['top_viewed_item', 'views'].join(','));
  for (const i of report.topViewedItems) lines.push([i.name, i.views].map(csvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
