/**
 * Dashboard home ("today's snapshot") and small read models the dashboard UI needs that the
 * business API does not already expose: price history of an item and the physical-menu sync state.
 */
import { prisma } from '@ordery/db';
import {
  ORDER_ACTIVE_STATUSES,
  PHYSICAL_MENU_SYNC_STATUSES,
  hasFeature,
  localDayBounds,
  toLocalDate,
  type Actor,
} from '@ordery/shared';
import { can } from '@ordery/shared';
import { venueChecklist, type Checklist } from '@/server/biz/venues';
import { ON_BOARD_WHERE } from '@/server/orders/dto';
import { getBusinessPlan } from '@/server/plan';
import { loadHours, openStatusOf } from '@/server/public/hours';

/** Next best actions shown on the dashboard home, most valuable first (labels: `dashboard.home.actions.<key>`). */
export type NextActionKey =
  | 'publish'
  | 'pendingOrders'
  | 'outOfSync'
  | 'replyReviews'
  | 'soldOut'
  | 'checklist'
  | 'addTables'
  | 'addEvent'
  | 'translateMenu';

export interface NextAction {
  key: NextActionKey;
  href: string;
  count?: number;
  /** Checklist key when `key === 'checklist'` (label `bizApi.checklist.<item>`). */
  item?: string;
}

export interface PhysicalSyncState {
  /** Physical menus (paid → delivered) that no longer match the digital prices. */
  menusOutOfSync: number;
  /** Total price slots to swap across those menus. */
  pricesOutOfSync: number;
  /** At least one printed menu has items added / removed / renamed. */
  layoutChanged: boolean;
  /** Id of the first out-of-sync menu (deep link to its Swap Guide). */
  firstOrderId: string | null;
  /** Active physical menus of the venue (in production → delivered). */
  activeMenus: number;
}

export async function physicalSyncState(venueId: string): Promise<PhysicalSyncState> {
  const orders = await prisma.physicalMenuOrder.findMany({
    where: { venueId, kind: 'menu', status: { in: [...PHYSICAL_MENU_SYNC_STATUSES] } },
    select: { id: true, outOfSyncCount: true, layoutChanged: true },
    orderBy: { createdAt: 'desc' },
  });
  const stale = orders.filter((o) => o.outOfSyncCount > 0 || o.layoutChanged);
  return {
    menusOutOfSync: stale.length,
    pricesOutOfSync: stale.reduce((sum, o) => sum + o.outOfSyncCount, 0),
    layoutChanged: stale.some((o) => o.layoutChanged),
    firstOrderId: stale[0]?.id ?? null,
    activeMenus: orders.length,
  };
}

export interface DashboardOverview {
  venue: { id: string; name: string; slug: string; status: string; acceptOrders: boolean };
  openStatus: {
    isOpen: boolean;
    closesAt: string | null;
    opensAt: string | null;
    reason: string;
    note: string | null;
  };
  today: {
    date: string;
    orders: number;
    pending: number;
    active: number;
    revenueMillimes: number;
    qrScans: number;
  };
  reviews: { unreplied: number; last7Days: number; avgRating: number; reviewCount: number };
  views7d: number;
  followers: number;
  soldOutItems: number;
  tables: number;
  upcomingEvents: number;
  physical: PhysicalSyncState;
  checklist: Checklist;
  nextActions: NextAction[];
  features: { ordering: boolean; events: boolean };
  plan: string;
}

/** Everything the dashboard home shows, filtered by what the actor may see. */
export async function dashboardOverview(
  venueId: string,
  actor: Actor,
  now: Date,
): Promise<DashboardOverview> {
  const venue = await prisma.venue.findUniqueOrThrow({ where: { id: venueId } });
  const resource = { venueId, businessId: venue.businessId };
  const { start, end } = localDayBounds(toLocalDate(now));
  const weekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

  const [plan, hours, ordersToday, unreplied, recentReviews, views7d, scans, soldOut, tables, events, physical, checklist] =
    await Promise.all([
      getBusinessPlan(venue.businessId),
      loadHours([venueId], now),
      prisma.order.findMany({
        // Abandoned online checkouts (never paid, never on the board) are not orders.
        where: { venueId, createdAt: { gte: start, lt: end }, ...ON_BOARD_WHERE },
        select: { status: true, totalMillimes: true },
      }),
      prisma.review.count({ where: { venueId, status: 'visible', reply: null } }),
      prisma.review.count({ where: { venueId, createdAt: { gte: weekAgo } } }),
      prisma.analyticsEvent.count({
        where: { venueId, type: 'venue_view', createdAt: { gte: weekAgo } },
      }),
      prisma.analyticsEvent.count({
        where: { venueId, type: 'qr_scan', createdAt: { gte: start, lt: end } },
      }),
      prisma.menuItem.count({ where: { section: { menu: { venueId } }, available: false } }),
      prisma.table.count({ where: { venueId } }),
      prisma.event.count({
        where: {
          venueId,
          status: { in: ['draft', 'published'] },
          OR: [{ endsAt: { gte: now } }, { rrule: { not: null } }],
        },
      }),
      physicalSyncState(venueId),
      venueChecklist(venueId),
    ]);

  const status = openStatusOf(venueId, hours);
  const active = new Set<string>(ORDER_ACTIVE_STATUSES);
  const counted = ordersToday.filter((o) => o.status !== 'cancelled' && o.status !== 'rejected');
  const pending = ordersToday.filter((o) => o.status === 'pending').length;
  const features = {
    ordering: hasFeature(plan.limits, 'ordering'),
    events: hasFeature(plan.limits, 'events'),
  };

  const allowed = (action: Parameters<typeof can>[1]) => can(actor, action, resource);
  const actions: NextAction[] = [];
  if (venue.status === 'draft' && checklist.ready && allowed('venue:publish')) {
    actions.push({ key: 'publish', href: '/dashboard/settings#publish' });
  }
  if (pending > 0 && allowed('order:board')) {
    actions.push({ key: 'pendingOrders', href: '/dashboard/orders', count: pending });
  }
  if (physical.menusOutOfSync > 0 && allowed('physical_menu:swap_guide')) {
    actions.push({
      key: 'outOfSync',
      href: physical.firstOrderId
        ? `/dashboard/physical-menu/${physical.firstOrderId}/swap-guide`
        : '/dashboard/physical-menu',
      count: physical.pricesOutOfSync,
    });
  }
  if (unreplied > 0 && allowed('review:reply')) {
    actions.push({ key: 'replyReviews', href: '/dashboard/reviews?replied=false', count: unreplied });
  }
  if (soldOut > 0 && allowed('menu:availability')) {
    actions.push({ key: 'soldOut', href: '/dashboard/menu', count: soldOut });
  }
  if (allowed('venue:update')) {
    for (const item of checklist.items) {
      if (!item.done) actions.push({ key: 'checklist', href: item.href, item: item.key });
    }
  }
  if (tables === 0 && allowed('table:write')) {
    actions.push({ key: 'addTables', href: '/dashboard/tables' });
  }
  if (features.events && events === 0 && allowed('event:write')) {
    actions.push({ key: 'addEvent', href: '/dashboard/events' });
  }

  return {
    venue: {
      id: venue.id,
      name: venue.name,
      slug: venue.slug,
      status: venue.status,
      acceptOrders: venue.acceptOrders,
    },
    openStatus: {
      isOpen: status.isOpen,
      closesAt: status.closesAt?.toISOString() ?? null,
      opensAt: status.opensAt?.toISOString() ?? null,
      reason: status.reason,
      note: status.note ?? null,
    },
    today: {
      date: toLocalDate(now),
      orders: counted.length,
      pending,
      active: ordersToday.filter((o) => active.has(o.status)).length,
      revenueMillimes: counted.reduce((sum, o) => sum + o.totalMillimes, 0),
      qrScans: scans,
    },
    reviews: {
      unreplied,
      last7Days: recentReviews,
      avgRating: venue.avgRating,
      reviewCount: venue.reviewCount,
    },
    views7d: allowed('analytics:read') ? views7d : 0,
    followers: venue.followerCount,
    soldOutItems: soldOut,
    tables,
    upcomingEvents: events,
    physical,
    checklist,
    nextActions: actions.slice(0, 6),
    features,
    plan: plan.code,
  };
}

export interface PriceHistoryRow {
  id: string;
  variantId: string | null;
  variantName: string | null;
  oldMillimes: number;
  newMillimes: number;
  changedAt: string;
  changedBy: string | null;
}

/** Price changes of an item and its variants, newest first. */
export async function itemPriceHistory(itemId: string, limit = 50): Promise<PriceHistoryRow[]> {
  const rows = await prisma.priceChange.findMany({
    where: { OR: [{ itemId }, { variant: { itemId } }] },
    orderBy: { changedAt: 'desc' },
    take: limit,
    include: {
      variant: { select: { name: true } },
      changedBy: { select: { name: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    variantId: row.variantId,
    variantName: row.variant?.name ?? null,
    oldMillimes: row.oldMillimes,
    newMillimes: row.newMillimes,
    changedAt: row.changedAt.toISOString(),
    changedBy: row.changedBy?.name ?? null,
  }));
}
