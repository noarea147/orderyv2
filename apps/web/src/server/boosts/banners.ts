/**
 * Sponsored banner campaigns (spec §6.9): the owner submits (image + target + placement + area +
 * dates) → `pending_review` → the admin approves with a final price (`approved` = awaiting
 * payment; a free / admin promo goes straight to `active`) or rejects with a reason → the owner
 * pays through Konnect → `active` (payment hook). Banners are shown only while `active` and inside
 * their dates; impressions / clicks are counted by the public feed and `POST /analytics`.
 *
 * Admin UI (admin area) uses: `listBannersForReview`, `approveBanner`, `rejectBanner`,
 * `reviewBanner`, `cancelBanner`.
 */
import { prisma, getBannerPricing, readImage, type Banner, type BannerPlacement, type Prisma } from '@ordery/db';
import { areaScopeKey, formatTND, type AreaScope } from '@ordery/shared';
import { audit } from '../audit';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { createPayment, settlePayment, toPaymentDto } from '../payments';
import { notifyOwner } from '../billing/notify';
import { requireVenueAccess } from '../rbac';

const DAY_MS = 86_400_000;
export const BANNER_MAX_DAYS = 60;

type Actor = AuthContext | { id: string; label: string } | null;

export interface BannerQuoteInput {
  placement: BannerPlacement;
  scopeKind: 'governorate' | 'neighborhood';
  startsAt: Date;
  endsAt: Date;
}

/** Suggested price (the admin confirms the final price on approval). */
export async function quoteBanner(input: BannerQuoteInput): Promise<{ days: number; perDayMillimes: number; priceMillimes: number }> {
  const pricing = await getBannerPricing(prisma);
  const days = Math.max(1, Math.ceil((input.endsAt.getTime() - input.startsAt.getTime()) / DAY_MS));
  const base = pricing.perDayMillimes[input.placement] ?? 0;
  const perDay =
    input.scopeKind === 'governorate' ? Math.round((base * pricing.governorateMultiplierPercent) / 100) : base;
  return { days, perDayMillimes: perDay, priceMillimes: perDay * days };
}

export interface BannerView {
  id: string;
  venueId: string | null;
  venueName: string | null;
  businessId: string | null;
  title: string | null;
  image: { thumb: string; card: string; full: string } | null;
  targetUrl: string | null;
  targetVenueId: string | null;
  targetVenueSlug: string | null;
  placement: BannerPlacement;
  scope: { kind: string; governorate: string; neighborhood: string | null };
  startsAt: string;
  endsAt: string;
  days: number;
  priceMillimes: number;
  status: Banner['status'];
  /** `active` banners outside their dates show as `scheduled` / `ended`. */
  displayStatus: Banner['status'] | 'scheduled' | 'live';
  rejectionReason: string | null;
  impressions: number;
  clicks: number;
  ctrPercent: number;
  paymentId: string | null;
  sponsored: true;
  createdAt: string;
}

type BannerRow = Banner & {
  venue: { name: string } | null;
  targetVenue: { slug: string } | null;
};

const BANNER_INCLUDE = { venue: { select: { name: true } }, targetVenue: { select: { slug: true } } } as const;

function bannerDisplayStatus(b: Banner, now: Date): BannerView['displayStatus'] {
  if (b.status === 'active') {
    if (b.endsAt.getTime() <= now.getTime()) return 'ended';
    return b.startsAt.getTime() > now.getTime() ? 'scheduled' : 'live';
  }
  return b.status;
}

export function toBannerView(b: BannerRow, now: Date, paymentId: string | null = null): BannerView {
  return {
    id: b.id,
    venueId: b.venueId,
    venueName: b.venue?.name ?? null,
    businessId: b.businessId,
    title: b.title,
    image: readImage(b.image),
    targetUrl: b.targetUrl,
    targetVenueId: b.targetVenueId,
    targetVenueSlug: b.targetVenue?.slug ?? null,
    placement: b.placement,
    scope: { kind: b.scopeKind, governorate: b.governorate, neighborhood: b.neighborhood },
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    days: Math.max(1, Math.ceil((b.endsAt.getTime() - b.startsAt.getTime()) / DAY_MS)),
    priceMillimes: b.priceMillimes,
    status: b.status,
    displayStatus: bannerDisplayStatus(b, now),
    rejectionReason: b.rejectionReason,
    impressions: b.impressions,
    clicks: b.clicks,
    ctrPercent: b.impressions > 0 ? Math.round((b.clicks / b.impressions) * 1000) / 10 : 0,
    paymentId,
    sponsored: true,
    createdAt: b.createdAt.toISOString(),
  };
}

async function pendingPayments(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.payment.findMany({
    where: { purpose: 'banner', refId: { in: ids }, status: 'pending' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, refId: true },
  });
  const map = new Map<string, string>();
  for (const r of rows) if (!map.has(r.refId)) map.set(r.refId, r.id);
  return map;
}

export async function getBanner(id: string, now: Date): Promise<BannerView> {
  const row = await prisma.banner.findUnique({ where: { id }, include: BANNER_INCLUDE });
  if (!row) throw new ApiError('NOT_FOUND', 'Banner not found');
  const pending = await pendingPayments(row.status === 'approved' ? [row.id] : []);
  return toBannerView(row, now, pending.get(row.id) ?? null);
}

export async function listVenueBanners(venueId: string, now: Date): Promise<BannerView[]> {
  const rows = await prisma.banner.findMany({
    where: { venueId },
    include: BANNER_INCLUDE,
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const pending = await pendingPayments(rows.filter((r) => r.status === 'approved').map((r) => r.id));
  return rows.map((r) => toBannerView(r, now, pending.get(r.id) ?? null));
}

/** Admin review queue (oldest first), or every banner of a status. */
export async function listBannersForReview(
  now: Date,
  status: Banner['status'] = 'pending_review',
): Promise<BannerView[]> {
  const rows = await prisma.banner.findMany({
    where: { status },
    include: BANNER_INCLUDE,
    orderBy: { createdAt: 'asc' },
    take: 200,
  });
  return rows.map((r) => toBannerView(r, now));
}

export interface BannerSubmitInput {
  venueId: string;
  title?: string | null;
  image: { thumb: string; card: string; full: string };
  targetUrl?: string | null;
  targetVenueId?: string | null;
  placement: BannerPlacement;
  scope: { kind: 'governorate' | 'neighborhood'; governorate: string; neighborhood?: string | null };
  startsAt: Date;
  endsAt: Date;
}

/** Owner submission → `pending_review` with the suggested price. */
export async function submitBanner(
  input: BannerSubmitInput,
  venue: { id: string; businessId: string },
  auth: AuthContext,
  now: Date,
): Promise<BannerView> {
  if (input.startsAt.getTime() < now.getTime() - DAY_MS) {
    throw new ApiError('VALIDATION_ERROR', 'The campaign cannot start in the past', {
      details: { fieldErrors: { startsAt: ['in_the_past'] } },
    });
  }
  if (input.endsAt.getTime() - input.startsAt.getTime() > BANNER_MAX_DAYS * DAY_MS) {
    throw new ApiError('VALIDATION_ERROR', `A campaign lasts at most ${BANNER_MAX_DAYS} days`, {
      details: { fieldErrors: { endsAt: ['too_long'] } },
    });
  }
  const targetVenueId = input.targetVenueId ?? (input.targetUrl ? null : venue.id);
  if (targetVenueId && targetVenueId !== venue.id) {
    const target = await prisma.venue.findFirst({ where: { id: targetVenueId, businessId: venue.businessId } });
    if (!target) throw new ApiError('VALIDATION_ERROR', 'The target venue must be one of yours', { details: { fieldErrors: { targetVenueId: ['not_yours'] } } });
  }
  const scope: AreaScope =
    input.scope.kind === 'neighborhood'
      ? { kind: 'neighborhood', governorate: input.scope.governorate, neighborhood: (input.scope.neighborhood ?? '').trim() }
      : { kind: 'governorate', governorate: input.scope.governorate };
  const quote = await quoteBanner({ placement: input.placement, scopeKind: scope.kind, startsAt: input.startsAt, endsAt: input.endsAt });
  const banner = await prisma.banner.create({
    data: {
      venueId: venue.id,
      businessId: venue.businessId,
      title: input.title?.trim() || null,
      image: input.image as Prisma.InputJsonValue,
      targetUrl: input.targetUrl ?? null,
      targetVenueId,
      placement: input.placement,
      scopeKind: scope.kind,
      governorate: scope.governorate,
      neighborhood: scope.kind === 'neighborhood' ? (scope.neighborhood ?? null) : null,
      scopeKey: areaScopeKey(scope),
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      priceMillimes: quote.priceMillimes,
      status: 'pending_review',
      createdAt: now,
    },
    include: BANNER_INCLUDE,
  });
  await audit(auth, 'banner.submit', 'banner', banner.id, { placement: input.placement, scope: banner.scopeKey });
  return toBannerView(banner, now);
}

async function bannerForReview(bannerId: string) {
  const banner = await prisma.banner.findUnique({
    where: { id: bannerId },
    include: { ...BANNER_INCLUDE, venue: { select: { name: true, slug: true } } },
  });
  if (!banner) throw new ApiError('NOT_FOUND', 'Banner not found');
  if (banner.status !== 'pending_review') {
    throw new ApiError('INVALID_TRANSITION', 'This banner was already reviewed', { details: { status: banner.status } });
  }
  return banner;
}

/**
 * Admin approval. `priceMillimes` (default: the suggested price) > 0 → `approved` + a pending
 * Konnect payment for the owner; 0 (or an admin promo without business) → `active` at once.
 */
export async function approveBanner(
  bannerId: string,
  options: { priceMillimes?: number; actor: Actor; now: Date },
): Promise<BannerView> {
  const banner = await bannerForReview(bannerId);
  const price = options.priceMillimes ?? banner.priceMillimes;
  if (!Number.isInteger(price) || price < 0) throw new ApiError('VALIDATION_ERROR', 'Invalid price');
  const needsPayment = price > 0 && banner.businessId !== null;
  await prisma.banner.update({
    where: { id: banner.id },
    data: { status: needsPayment ? 'approved' : 'active', priceMillimes: price, rejectionReason: null },
  });
  if (needsPayment) {
    await createPayment({
      purpose: 'banner',
      refId: banner.id,
      amountMillimes: price,
      provider: 'konnect',
      businessId: banner.businessId,
      meta: { placement: banner.placement, scopeKey: banner.scopeKey },
    });
  }
  await audit(options.actor, 'banner.approve', 'banner', banner.id, { priceMillimes: price });
  if (banner.businessId) {
    await notifyOwner({
      businessId: banner.businessId,
      type: 'banner_reviewed',
      key: needsPayment ? 'bannerApproved' : 'bannerLive',
      params: { price: formatTND(price) },
      url: '/dashboard/boosts?tab=banners',
      ...(banner.venue?.slug ? { venueSlug: banner.venue.slug } : {}),
      email: true,
    });
  }
  return getBanner(banner.id, options.now);
}

export async function rejectBanner(
  bannerId: string,
  options: { reason: string; actor: Actor; now: Date },
): Promise<BannerView> {
  const banner = await bannerForReview(bannerId);
  await prisma.banner.update({ where: { id: banner.id }, data: { status: 'rejected', rejectionReason: options.reason } });
  await audit(options.actor, 'banner.reject', 'banner', banner.id, { reason: options.reason });
  if (banner.businessId) {
    await notifyOwner({
      businessId: banner.businessId,
      type: 'banner_reviewed',
      key: 'bannerRejected',
      params: { reason: options.reason },
      url: '/dashboard/boosts?tab=banners',
      email: true,
    });
  }
  return getBanner(banner.id, options.now);
}

/** `bannerReviewSchema` body → approve / reject. */
export async function reviewBanner(
  bannerId: string,
  input: { decision: 'approve' | 'reject'; reason?: string | null; priceMillimes?: number },
  actor: Actor,
  now: Date,
): Promise<BannerView> {
  return input.decision === 'approve'
    ? approveBanner(bannerId, { priceMillimes: input.priceMillimes, actor, now })
    : rejectBanner(bannerId, { reason: input.reason ?? '', actor, now });
}

/** Payment of an approved banner (reuses the pending one). */
export async function bannerPayment(bannerId: string, userId: string | null) {
  const banner = await prisma.banner.findUnique({ where: { id: bannerId } });
  if (!banner) throw new ApiError('NOT_FOUND', 'Banner not found');
  if (banner.status !== 'approved' || banner.priceMillimes <= 0) {
    throw new ApiError('CONFLICT', 'This banner does not need a payment', { details: { status: banner.status } });
  }
  const payment = await createPayment({
    purpose: 'banner',
    refId: banner.id,
    amountMillimes: banner.priceMillimes,
    provider: 'konnect',
    userId,
    businessId: banner.businessId,
    meta: { placement: banner.placement, scopeKey: banner.scopeKey },
  });
  return toPaymentDto(payment);
}

/** Payment hook: approved → active (idempotent). */
export async function activatePaidBanner(bannerId: string): Promise<void> {
  const res = await prisma.banner.updateMany({ where: { id: bannerId, status: 'approved' }, data: { status: 'active' } });
  if (res.count === 0) return;
  const banner = await prisma.banner.findUnique({ where: { id: bannerId }, select: { businessId: true, priceMillimes: true } });
  if (banner?.businessId) {
    await notifyOwner({
      businessId: banner.businessId,
      type: 'banner_reviewed',
      key: 'bannerLive',
      params: { price: formatTND(banner.priceMillimes) },
      url: '/dashboard/boosts?tab=banners',
    });
  }
}

/** Owner / admin cancellation of a banner that is not running yet (or admin: any). */
export async function cancelBanner(bannerId: string, actor: Actor, now: Date, { admin = false } = {}): Promise<BannerView> {
  const banner = await prisma.banner.findUnique({ where: { id: bannerId } });
  if (!banner) throw new ApiError('NOT_FOUND', 'Banner not found');
  const cancellable = admin
    ? ['pending_review', 'approved', 'active']
    : ['pending_review', 'approved'];
  if (!cancellable.includes(banner.status)) {
    throw new ApiError('INVALID_TRANSITION', 'This banner can no longer be cancelled', { details: { status: banner.status } });
  }
  const pending = await prisma.payment.findMany({ where: { purpose: 'banner', refId: banner.id, status: 'pending' }, select: { id: true } });
  for (const p of pending) await settlePayment(p.id, 'cancelled', { reason: 'banner_cancelled' });
  await prisma.banner.update({ where: { id: banner.id }, data: { status: 'cancelled' } });
  await audit(actor, 'banner.cancel', 'banner', banner.id, { from: banner.status });
  return getBanner(banner.id, now);
}

/** Daily job: active banners past their end → `ended`. */
export async function expireBanners(now: Date): Promise<number> {
  const res = await prisma.banner.updateMany({ where: { status: 'active', endsAt: { lte: now } }, data: { status: 'ended' } });
  return res.count;
}

/** Loads a banner of a venue and checks the caller's access to that venue. */
export async function requireBanner(auth: AuthContext, bannerId: string, action: 'banner:read' | 'banner:submit') {
  const banner = await prisma.banner.findUnique({ where: { id: bannerId }, select: { id: true, venueId: true } });
  if (!banner?.venueId) throw new ApiError('NOT_FOUND', 'Banner not found');
  const venue = await requireVenueAccess(auth, banner.venueId, action);
  return { bannerId: banner.id, venue };
}
