/**
 * Business side reads: the live board (active orders + recently served + service requests +
 * the ordering toggles) and the order history with filters and CSV export.
 */
import { prisma, readOrderOptions, readTranslations, type Prisma } from '@ordery/db';
import {
  orderItemName,
  orderOptionName,
  formatTND,
  ORDER_ACTIVE_STATUSES,
  localDayBounds,
  translate,
  type Locale,
  type OrderHistoryQuery,
} from '@ordery/shared';
import { encodeCursor, prismaCursor } from '../pagination';
import { planHasOrdering } from '../public/venue';
import { ON_BOARD_WHERE, ORDER_INCLUDE, toOrderDto, type OrderRow, type OrderView } from './dto';
import { listServiceRequests, type ServiceRequestDto } from './service-requests';

/** Settled orders stay visible this long. Uncollected cash stays on the register. */
export const SERVED_VISIBLE_MS = 3 * 3600_000;

export interface BoardSettings {
  acceptOrders: boolean;
  acceptDineIn: boolean;
  acceptPickup: boolean;
  pickupPrepMinutes: number;
  minOrderMillimes: number;
}

export interface BoardResponse {
  venueId: string;
  /** Plan includes ordering (otherwise the board shows the upgrade message). */
  orderingFeature: boolean;
  settings: BoardSettings;
  orders: OrderView[];
  serviceRequests: ServiceRequestDto[];
  /** Today's served revenue + order count (header KPIs). */
  today: { orders: number; revenueMillimes: number };
  at: string;
}

async function paymentIdsOf(orderIds: string[]): Promise<Map<string, string>> {
  if (orderIds.length === 0) return new Map();
  const payments = await prisma.payment.findMany({
    where: { purpose: 'order', refId: { in: orderIds } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, refId: true },
  });
  return new Map(payments.map((p) => [p.refId, p.id]));
}

export async function loadBoard(venueId: string, now: Date, today: { start: Date; end: Date }): Promise<BoardResponse> {
  const [venue, rows, serviceRequests, stats] = await Promise.all([
    prisma.venue.findUniqueOrThrow({
      where: { id: venueId },
      select: {
        acceptOrders: true,
        acceptDineIn: true,
        acceptPickup: true,
        pickupPrepMinutes: true,
        minOrderMillimes: true,
        business: { select: { plan: { select: { code: true, limits: true } } } },
      },
    }),
    prisma.order.findMany({
      where: {
        venueId,
        AND: [
          ON_BOARD_WHERE,
          {
            OR: [
              { status: { in: [...ORDER_ACTIVE_STATUSES] } },
              { status: 'served', OR: [
                { closedAt: { gte: new Date(now.getTime() - SERVED_VISIBLE_MS) } },
                { paymentStatus: 'pending', paymentMethod: 'cash' },
              ] },
            ],
          },
        ],
      },
      include: ORDER_INCLUDE,
      // Old served tickets must never crowd new orders out of a busy station.
      orderBy: { createdAt: 'asc' },
    }),
    listServiceRequests(venueId, now),
    prisma.order.aggregate({
      where: {
        venueId,
        status: { notIn: ['cancelled', 'rejected'] },
        createdAt: { gte: today.start, lt: today.end },
        ...ON_BOARD_WHERE,
      },
      _count: { _all: true },
      _sum: { totalMillimes: true },
    }),
  ]);
  const payments = await paymentIdsOf(rows.map((r) => r.id));
  return {
    venueId,
    orderingFeature: planHasOrdering(venue.business.plan),
    settings: {
      acceptOrders: venue.acceptOrders,
      acceptDineIn: venue.acceptDineIn,
      acceptPickup: venue.acceptPickup,
      pickupPrepMinutes: venue.pickupPrepMinutes,
      minOrderMillimes: venue.minOrderMillimes,
    },
    orders: rows.map((row) => toOrderDto(row, { staff: true, paymentId: payments.get(row.id) ?? null })),
    serviceRequests,
    today: { orders: stats._count._all, revenueMillimes: stats._sum.totalMillimes ?? 0 },
    at: now.toISOString(),
  };
}

export function historyWhere(venueId: string, query: Omit<OrderHistoryQuery, 'cursor' | 'limit'>): Prisma.OrderWhereInput {
  const createdAt: Prisma.DateTimeFilter = {};
  if (query.from) createdAt.gte = localDayBounds(query.from).start;
  if (query.to) createdAt.lt = localDayBounds(query.to).end;
  return {
    venueId,
    // Like the board: an online order whose payment never went through is not an order.
    AND: [ON_BOARD_WHERE],
    ...(query.status && query.status.length > 0 ? { status: { in: query.status } } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.tableId ? { tableId: query.tableId } : {}),
    ...(query.from || query.to ? { createdAt } : {}),
  };
}

export async function loadHistory(
  venueId: string,
  query: OrderHistoryQuery,
): Promise<{ items: OrderView[]; nextCursor: string | null; summary: { count: number; revenueMillimes: number } }> {
  const where = historyWhere(venueId, query);
  const [rows, summary] = await Promise.all([
    prisma.order.findMany({
      where,
      include: ORDER_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...prismaCursor(query.cursor),
    }),
    prisma.order.aggregate({
      where: { ...where, status: { notIn: ['cancelled', 'rejected'], ...(query.status?.length ? { in: query.status } : {}) } },
      _count: { _all: true },
      _sum: { totalMillimes: true },
    }),
  ]);
  const page = rows.slice(0, query.limit);
  const payments = await paymentIdsOf(page.map((r) => r.id));
  return {
    items: page.map((row) => toOrderDto(row, { staff: true, paymentId: payments.get(row.id) ?? null })),
    nextCursor: rows.length > query.limit && page.length > 0 ? encodeCursor(page[page.length - 1]!.id) : null,
    summary: { count: summary._count._all, revenueMillimes: summary._sum.totalMillimes ?? 0 },
  };
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  // Neutralise spreadsheet formulas and quote everything that needs it.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const TZ_FORMAT = new Intl.DateTimeFormat('fr-TN', {
  timeZone: 'Africa/Tunis',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function itemsText(order: OrderRow, locale: Locale): string {
  return order.items
    .filter((i) => !i.unavailable)
    .map((i) => {
      const options = readOrderOptions(i.options).map((o) => orderOptionName(o, locale)).join(', ');
      const name = orderItemName({ nameSnapshot: i.nameSnapshot, nameTranslations: readTranslations(i.nameTranslations) }, locale);
      return `${i.qty}× ${name}${options ? ` (${options})` : ''}`;
    })
    .join(' | ');
}

/** CSV (UTF-8 with BOM, comma separated) of the filtered history, newest first, max 10 000 rows. */
export async function exportHistoryCsv(
  venueId: string,
  query: Omit<OrderHistoryQuery, 'cursor' | 'limit'>,
  locale: Locale,
): Promise<string> {
  const rows = await prisma.order.findMany({
    where: historyWhere(venueId, query),
    include: ORDER_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 10_000,
  });
  const t = (key: string) => translate(locale, `ordering.csv.${key}`);
  const header = ['number', 'date', 'type', 'table', 'status', 'customer', 'phone', 'items', 'total', 'totalMillimes', 'payment', 'paymentStatus', 'note'].map(t);
  const lines = rows.map((o) =>
    [
      o.number,
      TZ_FORMAT.format(o.createdAt),
      translate(locale, `order.type.${o.type}`),
      o.table?.label ?? '',
      translate(locale, `order.status.${o.status}`),
      o.guestName ?? o.user?.name ?? '',
      o.guestPhone ?? o.user?.phoneNumber ?? '',
      itemsText(o, locale),
      formatTND(o.totalMillimes, locale),
      o.totalMillimes,
      o.paymentMethod,
      o.paymentStatus,
      o.note ?? '',
    ]
      .map(csvCell)
      .join(','),
  );
  return `\uFEFF${[header.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`;
}
