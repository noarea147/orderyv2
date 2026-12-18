/**
 * Admin dashboard numbers (spec §10): platform counts, the work queues an admin must clear, and
 * revenue by purpose from settled `Payment` rows (paid minus refunded), with a monthly series.
 */
import { prisma } from '@ordery/db';
import { countRefundsDue } from './refunds';
import { PAYMENT_PURPOSES, getZonedParts, zonedTimeToUtc, type PaymentPurpose } from '@ordery/shared';

export interface AdminDashboard {
  venues: { total: number; published: number; draft: number; suspended: number; verified: number; unverifiedPublished: number };
  users: { total: number; customers: number; admins: number; banned: number; owners: number; newLast30Days: number };
  orders: { total: number; last30Days: number };
  activeBoosts: number;
  activeBanners: number;
  physicalOrdersByStatus: Record<string, number>;
  /** Paid amounts, in millimes, per purpose (all time). */
  revenueByPurpose: Record<PaymentPurpose, number>;
  refundedByPurpose: Record<PaymentPurpose, number>;
  /** Paid amounts of the last 30 days per purpose. */
  revenueLast30Days: Record<PaymentPurpose, number>;
  /** Last 6 months (Africa/Tunis calendar months), oldest first. */
  monthly: ({ month: string } & Record<PaymentPurpose, number>)[];
  queues: {
    pendingBanners: number;
    reportedReviews: number;
    flaggedReviews: number;
    physicalToFulfil: number;
    pendingCashPayments: number;
    /** Money received for purchases that were already closed. */
    refundsDue: number;
  };
}

const emptyByPurpose = (): Record<PaymentPurpose, number> =>
  Object.fromEntries(PAYMENT_PURPOSES.map((p) => [p, 0])) as Record<PaymentPurpose, number>;

/** First instant (UTC) of the Tunis calendar month `offset` months before the one of `now`. */
function monthStart(now: Date, offset: number): { start: Date; key: string } {
  const parts = getZonedParts(now);
  let year = parts.year;
  let month = parts.month - offset;
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  const key = `${year}-${String(month).padStart(2, '0')}`;
  return { start: zonedTimeToUtc(year, month, 1), key };
}

export async function adminDashboard(now: Date): Promise<AdminDashboard> {
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const firstMonth = monthStart(now, 5);
  const [
    venueGroups,
    verified,
    unverifiedPublished,
    userTotal,
    admins,
    banned,
    owners,
    newUsers,
    ordersTotal,
    orders30,
    activeBoosts,
    activeBanners,
    physical,
    paidGroups,
    refundedGroups,
    paid30Groups,
    recentPayments,
    pendingBanners,
    reportedReviews,
    flaggedReviews,
    pendingCash,
    refundsDue,
  ] = await Promise.all([
    prisma.venue.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.venue.count({ where: { verified: true } }),
    prisma.venue.count({ where: { verified: false, status: 'published' } }),
    prisma.user.count(),
    prisma.user.count({ where: { role: 'admin' } }),
    prisma.user.count({ where: { banned: true } }),
    prisma.user.count({ where: { businesses: { some: {} } } }),
    prisma.user.count({ where: { createdAt: { gte: since30 } } }),
    prisma.order.count(),
    prisma.order.count({ where: { createdAt: { gte: since30 } } }),
    prisma.boost.count({ where: { status: 'active', startsAt: { lte: now }, endsAt: { gt: now } } }),
    prisma.banner.count({ where: { status: 'active', startsAt: { lte: now }, endsAt: { gt: now } } }),
    prisma.physicalMenuOrder.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.payment.groupBy({
      by: ['purpose'],
      where: { status: 'paid' },
      _sum: { amountMillimes: true, refundedMillimes: true },
    }),
    prisma.payment.groupBy({ by: ['purpose'], where: { status: 'refunded' }, _sum: { amountMillimes: true } }),
    prisma.payment.groupBy({
      by: ['purpose'],
      where: { status: 'paid', paidAt: { gte: since30 } },
      _sum: { amountMillimes: true, refundedMillimes: true },
    }),
    prisma.payment.findMany({
      where: { status: 'paid', paidAt: { gte: firstMonth.start } },
      select: { purpose: true, amountMillimes: true, refundedMillimes: true, paidAt: true },
    }),
    prisma.banner.count({ where: { status: 'pending_review' } }),
    prisma.review.count({ where: { reports: { some: { resolvedAt: null } } } }),
    prisma.review.count({ where: { status: 'flagged' } }),
    prisma.payment.count({ where: { provider: 'cash', status: 'pending', purpose: { not: 'order' } } }),
    countRefundsDue(),
  ]);

  const byStatus = Object.fromEntries(venueGroups.map((g) => [g.status, g._count._all])) as Record<string, number>;
  // Paid payments count net of their partial refunds (lines dropped after payment).
  const sumBy = (groups: { purpose: string; _sum: { amountMillimes: number | null; refundedMillimes?: number | null } }[]) => {
    const out = emptyByPurpose();
    for (const g of groups) {
      out[g.purpose as PaymentPurpose] = (g._sum.amountMillimes ?? 0) - (g._sum.refundedMillimes ?? 0);
    }
    return out;
  };
  const partialRefunds = (groups: { purpose: string; _sum: { refundedMillimes: number | null } }[]) => {
    const out = emptyByPurpose();
    for (const g of groups) out[g.purpose as PaymentPurpose] = g._sum.refundedMillimes ?? 0;
    return out;
  };

  const months = Array.from({ length: 6 }, (_, i) => monthStart(now, 5 - i).key);
  const monthly = months.map((month) => ({ month, ...emptyByPurpose() }));
  for (const p of recentPayments) {
    if (!p.paidAt) continue;
    const parts = getZonedParts(p.paidAt);
    const key = `${parts.year}-${String(parts.month).padStart(2, '0')}`;
    const row = monthly.find((m) => m.month === key);
    if (row) row[p.purpose as PaymentPurpose] += p.amountMillimes - p.refundedMillimes;
  }

  const physicalOrdersByStatus = Object.fromEntries(physical.map((g) => [g.status, g._count._all]));
  const physicalToFulfil = (physicalOrdersByStatus.paid ?? 0) + (physicalOrdersByStatus.in_production ?? 0) +
    (physicalOrdersByStatus.approved ?? 0);

  return {
    venues: {
      total: venueGroups.reduce((s, g) => s + g._count._all, 0),
      published: byStatus.published ?? 0,
      draft: byStatus.draft ?? 0,
      suspended: byStatus.suspended ?? 0,
      verified,
      unverifiedPublished,
    },
    users: {
      total: userTotal,
      customers: userTotal - admins,
      admins,
      banned,
      owners,
      newLast30Days: newUsers,
    },
    orders: { total: ordersTotal, last30Days: orders30 },
    activeBoosts,
    activeBanners,
    physicalOrdersByStatus,
    revenueByPurpose: sumBy(paidGroups),
    refundedByPurpose: (() => {
      const out = sumBy(refundedGroups);
      const partial = partialRefunds(paidGroups);
      for (const key of Object.keys(out) as PaymentPurpose[]) out[key] += partial[key];
      return out;
    })(),
    revenueLast30Days: sumBy(paid30Groups),
    monthly,
    queues: {
      pendingBanners,
      reportedReviews,
      flaggedReviews,
      physicalToFulfil,
      pendingCashPayments: pendingCash,
      refundsDue,
    },
  };
}
