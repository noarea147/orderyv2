/**
 * Admin view of boosts: list with filters, active boosts per placement and area against the cap,
 * and admin cancel / refund (any boost that has not ended, live ones included).
 */
import { prisma, type Prisma } from '@ordery/db';
import { BOOST_TYPES, type BoostType } from '@ordery/shared';
import type { AuditActor } from '../audit';
import { audit } from '../audit';
import { boostPricing, displayStatus, type BoostDisplayStatus } from '../boosts/service';
import { ApiError } from '../errors';
import { settlePayment } from '../payments';
import { refundPayment, type RefundOutcome } from './refunds';

export interface AdminBoostRow {
  id: string;
  type: BoostType;
  venue: { id: string; name: string; slug: string };
  businessName: string | null;
  scopeKind: string;
  governorate: string;
  neighborhood: string | null;
  scopeKey: string;
  startsAt: string;
  endsAt: string;
  durationDays: number;
  priceMillimes: number;
  freePlanPerk: boolean;
  status: string;
  displayStatus: BoostDisplayStatus;
  impressions: number;
  clicks: number;
  ctrPercent: number;
  payment: { id: string; status: string; provider: string; amountMillimes: number } | null;
}

export interface CapUsageRow {
  type: BoostType;
  scopeKey: string;
  scopeKind: string;
  governorate: string;
  neighborhood: string | null;
  live: number;
  scheduled: number;
  cap: number;
  full: boolean;
}

const BOOST_INCLUDE = {
  venue: { select: { id: true, name: true, slug: true, business: { select: { displayName: true } } } },
} satisfies Prisma.BoostInclude;

export async function listAdminBoosts(
  filters: { status?: BoostDisplayStatus; type?: BoostType; q?: string; limit: number },
  now: Date,
): Promise<AdminBoostRow[]> {
  const where: Prisma.BoostWhereInput = {
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.q
      ? {
          OR: [
            { venue: { name: { contains: filters.q, mode: 'insensitive' } } },
            { neighborhood: { contains: filters.q, mode: 'insensitive' } },
            { governorate: { contains: filters.q, mode: 'insensitive' } },
          ],
        }
      : {}),
    ...statusWhere(filters.status, now),
  };
  const rows = await prisma.boost.findMany({
    where,
    include: BOOST_INCLUDE,
    orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
    take: filters.limit,
  });
  const payments = await prisma.payment.findMany({
    where: { purpose: 'boost', refId: { in: rows.map((r) => r.id) } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, refId: true, status: true, provider: true, amountMillimes: true },
  });
  return rows.map((b) => {
    const payment = payments.find((p) => p.refId === b.id && p.status === 'paid') ??
      payments.find((p) => p.refId === b.id) ?? null;
    return {
      id: b.id,
      type: b.type as BoostType,
      venue: { id: b.venue.id, name: b.venue.name, slug: b.venue.slug },
      businessName: b.venue.business?.displayName ?? null,
      scopeKind: b.scopeKind,
      governorate: b.governorate,
      neighborhood: b.neighborhood,
      scopeKey: b.scopeKey,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      durationDays: b.durationDays,
      priceMillimes: b.priceMillimes,
      freePlanPerk: b.freePlanPerk,
      status: b.status,
      displayStatus: displayStatus(b, now),
      impressions: b.impressions,
      clicks: b.clicks,
      ctrPercent: b.impressions > 0 ? Math.round((b.clicks / b.impressions) * 1000) / 10 : 0,
      payment: payment ? { id: payment.id, status: payment.status, provider: payment.provider, amountMillimes: payment.amountMillimes } : null,
    };
  });
}

function statusWhere(status: BoostDisplayStatus | undefined, now: Date): Prisma.BoostWhereInput {
  switch (status) {
    case 'pending_payment':
      return { status: 'pending_payment' };
    case 'cancelled':
      return { status: 'cancelled' };
    case 'live':
      return { status: 'active', startsAt: { lte: now }, endsAt: { gt: now } };
    case 'scheduled':
      return { status: 'active', startsAt: { gt: now } };
    case 'ended':
      return { OR: [{ status: 'ended' }, { status: 'active', endsAt: { lte: now } }] };
    default:
      return {};
  }
}

/** Live + scheduled boosts per (placement, area) against the configured cap. */
export async function boostCapUsage(now: Date): Promise<CapUsageRow[]> {
  const [pricing, rows] = await Promise.all([
    boostPricing(),
    prisma.boost.findMany({
      where: { status: { in: ['active', 'pending_payment'] }, endsAt: { gt: now } },
      select: { type: true, scopeKey: true, scopeKind: true, governorate: true, neighborhood: true, status: true, startsAt: true, endsAt: true },
    }),
  ]);
  const map = new Map<string, CapUsageRow>();
  for (const b of rows) {
    const type = b.type as BoostType;
    const key = `${type}|${b.scopeKey}`;
    let row = map.get(key);
    if (!row) {
      row = {
        type,
        scopeKey: b.scopeKey,
        scopeKind: b.scopeKind,
        governorate: b.governorate,
        neighborhood: b.neighborhood,
        live: 0,
        scheduled: 0,
        cap: pricing.caps[type],
        full: false,
      };
      map.set(key, row);
    }
    const s = displayStatus(b, now);
    if (s === 'live') row.live += 1;
    else if (s === 'scheduled' || s === 'pending_payment') row.scheduled += 1;
  }
  const out = [...map.values()].filter((r) => r.live + r.scheduled > 0);
  for (const r of out) r.full = r.live >= r.cap;
  return out.sort(
    (a, b) => BOOST_TYPES.indexOf(a.type) - BOOST_TYPES.indexOf(b.type) || b.live - a.live || a.scopeKey.localeCompare(b.scopeKey),
  );
}

/**
 * Admin action on a boost.
 * - `cancel`: stops it (live ones included). Unpaid payments are cancelled; paid ones are kept.
 * - `refund`: cancels it if it has not ended and refunds its paid payment(s).
 */
export async function adminBoostAction(
  boostId: string,
  input: { action: 'cancel' | 'refund'; reason?: string | null },
  options: { actor: AuditActor; now: Date },
): Promise<{ boostId: string; status: string; refunds: RefundOutcome[] }> {
  const boost = await prisma.boost.findUnique({ where: { id: boostId } });
  if (!boost) throw new ApiError('NOT_FOUND', 'Boost not found');
  const before = displayStatus(boost, options.now);
  if (input.action === 'cancel' && (before === 'ended' || before === 'cancelled')) {
    throw new ApiError('CONFLICT', 'This boost is already over', { details: { status: before } });
  }
  if (before !== 'ended' && before !== 'cancelled') {
    // A live boost ends now (keeps its real window for the results page).
    await prisma.boost.update({
      where: { id: boost.id },
      data: {
        status: 'cancelled',
        ...(before === 'live' ? { endsAt: options.now } : {}),
      },
    });
    const pending = await prisma.payment.findMany({ where: { purpose: 'boost', refId: boost.id, status: 'pending' }, select: { id: true } });
    for (const p of pending) await settlePayment(p.id, 'cancelled', { reason: 'admin_cancelled' });
  }
  const refunds: RefundOutcome[] = [];
  if (input.action === 'refund') {
    const paid = await prisma.payment.findMany({ where: { purpose: 'boost', refId: boost.id, status: 'paid' }, select: { id: true } });
    if (paid.length === 0 && before !== 'live' && before !== 'scheduled') {
      throw new ApiError('CONFLICT', 'Nothing to refund on this boost', { details: { status: before } });
    }
    for (const p of paid) refunds.push(await refundPayment(p.id, { actor: options.actor, reason: input.reason, now: options.now }));
  }
  await audit(options.actor, `boost.admin_${input.action}`, 'boost', boost.id, {
    from: before,
    reason: input.reason ?? null,
    refundedMillimes: refunds.reduce((s, r) => s + r.amountMillimes, 0),
  });
  const fresh = await prisma.boost.findUniqueOrThrow({ where: { id: boost.id } });
  return { boostId: boost.id, status: displayStatus(fresh, options.now), refunds };
}

/** Banner payments refund (after an admin cancel of a paid banner). */
export async function refundBannerPayments(
  bannerId: string,
  options: { actor: AuditActor; reason?: string | null; now: Date },
): Promise<RefundOutcome[]> {
  const paid = await prisma.payment.findMany({ where: { purpose: 'banner', refId: bannerId, status: 'paid' }, select: { id: true } });
  const out: RefundOutcome[] = [];
  for (const p of paid) out.push(await refundPayment(p.id, options));
  return out;
}
