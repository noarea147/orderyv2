/**
 * Admin venues: list / search, verify, suspend / reinstate, edit core fields, and the read-only
 * "owner view" overview (impersonation without a session swap: the admin reads what the owner
 * sees, nothing on that page can mutate the venue).
 */
import { prisma, readImage, readTranslations, venueSearchText, type Prisma } from '@ordery/db';
import { createTranslator, toLocale, type VenueStatus } from '@ordery/shared';
import type { AuditActor } from '../audit';
import { audit, diffOf } from '../audit';
import { billingOverview, type BillingOverview } from '../billing/service';
import { displayStatus } from '../boosts/service';
import { env } from '../env';
import { ApiError } from '../errors';
import { log } from '../logger';
import { notify } from '../notifications';
import { decodeCursor, encodeCursor } from '../pagination';

export interface AdminVenueRow {
  id: string;
  slug: string;
  name: string;
  types: string[];
  governorate: string;
  city: string;
  neighborhood: string;
  status: VenueStatus;
  verified: boolean;
  avgRating: number;
  reviewCount: number;
  business: { id: string; displayName: string; planCode: string; owner: { id: string; name: string; email: string } };
  logo: string | null;
  createdAt: string;
  publishedAt: string | null;
  menuUpdatedAt: string | null;
}

export interface AdminVenueListQuery {
  q?: string;
  status?: VenueStatus;
  verified?: boolean;
  governorate?: string;
  cursor?: string;
  limit: number;
}

const ROW_SELECT = {
  id: true,
  slug: true,
  name: true,
  types: true,
  governorate: true,
  city: true,
  neighborhood: true,
  status: true,
  verified: true,
  avgRating: true,
  reviewCount: true,
  logo: true,
  createdAt: true,
  publishedAt: true,
  menuUpdatedAt: true,
  business: {
    select: {
      id: true,
      displayName: true,
      plan: { select: { code: true } },
      pendingOwnerEmail: true,
      owner: { select: { id: true, name: true, email: true } },
    },
  },
} satisfies Prisma.VenueSelect;

type Row = Prisma.VenueGetPayload<{ select: typeof ROW_SELECT }>;

function toRow(v: Row): AdminVenueRow {
  return {
    id: v.id,
    slug: v.slug,
    name: v.name,
    types: v.types,
    governorate: v.governorate,
    city: v.city,
    neighborhood: v.neighborhood,
    status: v.status,
    verified: v.verified,
    avgRating: v.avgRating,
    reviewCount: v.reviewCount,
    business: {
      id: v.business.id,
      displayName: v.business.displayName,
      planCode: v.business.plan.code,
      owner: { ...v.business.owner, email: v.business.pendingOwnerEmail ?? v.business.owner.email },
    },
    logo: readImage(v.logo)?.thumb ?? null,
    createdAt: v.createdAt.toISOString(),
    publishedAt: v.publishedAt?.toISOString() ?? null,
    menuUpdatedAt: v.menuUpdatedAt?.toISOString() ?? null,
  };
}

export async function listAdminVenues(query: AdminVenueListQuery) {
  const q = query.q?.trim();
  const where: Prisma.VenueWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.verified !== undefined ? { verified: query.verified } : {}),
    ...(query.governorate ? { governorate: query.governorate } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { slug: { contains: q.toLowerCase() } },
            { neighborhood: { contains: q, mode: 'insensitive' } },
            { city: { contains: q, mode: 'insensitive' } },
            { business: { displayName: { contains: q, mode: 'insensitive' } } },
            { business: { pendingOwnerEmail: { contains: q, mode: 'insensitive' } } },
            { business: { owner: { email: { contains: q, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };
  // Newest first; cursor = last (createdAt, id).
  const after = query.cursor ? decodeCursor<{ c: string; id: string }>(query.cursor) : null;
  const cursorWhere: Prisma.VenueWhereInput = after
    ? { OR: [{ createdAt: { lt: new Date(after.c) } }, { createdAt: new Date(after.c), id: { lt: after.id } }] }
    : {};
  const [rows, total, counts] = await Promise.all([
    prisma.venue.findMany({
      where: { AND: [where, cursorWhere] },
      select: ROW_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    }),
    prisma.venue.count({ where }),
    prisma.venue.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const hasMore = rows.length > query.limit;
  const items = rows.slice(0, query.limit);
  const last = items.at(-1);
  return {
    items: items.map(toRow),
    nextCursor: hasMore && last ? encodeCursor({ c: last.createdAt.toISOString(), id: last.id }) : null,
    total,
    countsByStatus: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Record<string, number>,
  };
}

export interface AdminVenueUpdateInput {
  verified?: boolean;
  status?: VenueStatus;
  reason?: string | null;
  name?: string;
  types?: string[];
  governorate?: string;
  city?: string;
  neighborhood?: string;
  address?: string;
  lat?: number;
  lng?: number;
  phone?: string | null;
  whatsapp?: string | null;
  instagram?: string | null;
  facebook?: string | null;
  amenities?: string[];
  priceLevelOverride?: number | null;
}

const EDITABLE = [
  'name',
  'types',
  'governorate',
  'city',
  'neighborhood',
  'address',
  'lat',
  'lng',
  'phone',
  'whatsapp',
  'instagram',
  'facebook',
  'amenities',
  'priceLevelOverride',
] as const;

export async function updateAdminVenue(
  venueId: string,
  input: AdminVenueUpdateInput,
  options: { actor: AuditActor; now: Date },
): Promise<AdminVenueRow> {
  const venue = await prisma.venue.findUnique({ where: { id: venueId } });
  if (!venue) throw new ApiError('NOT_FOUND', 'Venue not found');
  if (input.status === 'suspended' && !input.reason?.trim()) {
    throw new ApiError('VALIDATION_ERROR', 'A reason is required to suspend a venue', {
      details: { fieldErrors: { reason: ['required'] } },
    });
  }

  const data: Prisma.VenueUpdateInput = {};
  for (const key of EDITABLE) {
    const value = input[key];
    if (value !== undefined) (data as Record<string, unknown>)[key] = value;
  }
  if (input.verified !== undefined) data.verified = input.verified;
  if (input.status !== undefined && input.status !== venue.status) {
    data.status = input.status;
    if (input.status === 'published' && !venue.publishedAt) data.publishedAt = options.now;
  }
  if (input.name !== undefined || input.neighborhood !== undefined || input.city !== undefined) {
    data.searchText = venueSearchText({
      name: input.name ?? venue.name,
      neighborhood: input.neighborhood ?? venue.neighborhood,
      city: input.city ?? venue.city,
    });
  }
  const before: Record<string, unknown> = { ...venue };
  const after: Record<string, unknown> = { ...data };
  delete after.searchText;
  const diff = diffOf(before, after);
  if (Object.keys(diff).length === 0) {
    return toRow(await prisma.venue.findUniqueOrThrow({ where: { id: venueId }, select: ROW_SELECT }));
  }

  const updated = await prisma.venue.update({ where: { id: venueId }, data, select: ROW_SELECT });

  if (diff.verified) {
    await audit(options.actor, input.verified ? 'venue.verify' : 'venue.unverify', 'venue', venueId, { reason: input.reason ?? null });
    if (input.verified) await notifyVenueOwner(venueId, 'venue_verified', 'verified', {}, options.now);
  }
  if (diff.status) {
    const action = input.status === 'suspended' ? 'venue.suspend' : venue.status === 'suspended' ? 'venue.unsuspend' : 'venue.status';
    await audit(options.actor, action, 'venue', venueId, { status: diff.status, reason: input.reason ?? null });
    if (input.status === 'suspended') {
      await notifyVenueOwner(venueId, 'system', 'suspended', { reason: input.reason ?? '' }, options.now);
    } else if (venue.status === 'suspended') {
      await notifyVenueOwner(venueId, 'system', 'reinstated', {}, options.now);
    }
  }
  const coreDiff = Object.fromEntries(Object.entries(diff).filter(([k]) => k !== 'verified' && k !== 'status' && k !== 'publishedAt'));
  if (Object.keys(coreDiff).length > 0) await audit(options.actor, 'venue.admin_edit', 'venue', venueId, coreDiff);
  return toRow(updated);
}

/** Owner notification in the owner's locale (`admin.notify.<key>` + `<key>Body`). Never throws. */
async function notifyVenueOwner(
  venueId: string,
  type: 'venue_verified' | 'system',
  key: 'verified' | 'suspended' | 'reinstated',
  params: Record<string, string>,
  now: Date,
): Promise<void> {
  try {
    const venue = await prisma.venue.findUnique({
      where: { id: venueId },
      select: { name: true, slug: true, business: { select: { owner: { select: { id: true, locale: true } } } } },
    });
    if (!venue) return;
    const owner = venue.business.owner;
    const t = createTranslator(toLocale(owner.locale));
    const all = { ...params, venue: venue.name };
    const title = t(`admin.notify.${key}`, all);
    const body = t(`admin.notify.${key}Body`, all);
    await notify(
      owner.id,
      type,
      { titleKey: `admin.notify.${key}`, params: all, title, body, venueSlug: venue.slug, url: '/dashboard' },
      {
        email: {
          subject: title,
          title,
          body: [body],
          cta: { label: t('admin.notify.cta'), url: `${env.appUrl}/dashboard` },
        },
      },
    );
  } catch (err) {
    log().warn({ err, venueId, key, at: now.toISOString() }, 'admin venue notification failed');
  }
}

// ── Read-only owner view ────────────────────────────────────────────────────

export interface AdminVenueOverview {
  venue: AdminVenueRow & {
    description: { fr?: string | null; ar?: string | null; en?: string | null };
    address: string;
    lat: number;
    lng: number;
    phone: string | null;
    whatsapp: string | null;
    instagram: string | null;
    facebook: string | null;
    amenities: string[];
    priceLevel: number | null;
    priceLevelOverride: number | null;
    cover: string | null;
    followerCount: number;
    settings: { acceptOrders: boolean; acceptDineIn: boolean; acceptPickup: boolean; minOrderMillimes: number; pickupPrepMinutes: number; themeColor: string; languages: string[] };
  };
  counts: { menus: number; items: number; unavailableItems: number; tables: number; staff: number; photos: number; upcomingEvents: number; orders30d: number; revenue30dMillimes: number; openReports: number };
  menus: { id: string; name: string; isDefault: boolean; activeFrom: string | null; activeTo: string | null; sections: { id: string; name: string; items: { id: string; name: string; priceMillimes: number; available: boolean; variants: { name: string; priceMillimes: number }[] }[] }[] }[];
  hours: { weekday: number; opens: string; closes: string; closesNextDay: boolean }[];
  staff: { userId: string; name: string; email: string; role: string }[];
  recentOrders: { id: string; number: string | null; status: string; type: string; totalMillimes: number; createdAt: string }[];
  recentReviews: { id: string; rating: number; text: string | null; status: string; author: string | null; replied: boolean; createdAt: string }[];
  boosts: { id: string; type: string; displayStatus: string; startsAt: string; endsAt: string; priceMillimes: number; impressions: number; clicks: number }[];
  physicalOrders: { id: string; kind: string; status: string; quantity: number; outOfSyncCount: number; priceMillimes: number; createdAt: string }[];
  billing: BillingOverview | null;
  recentAudit: { id: string; action: string; actor: string; createdAt: string }[];
}

export async function adminVenueOverview(venueId: string, now: Date): Promise<AdminVenueOverview> {
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      ...ROW_SELECT,
      description: true,
      address: true,
      lat: true,
      lng: true,
      phone: true,
      whatsapp: true,
      instagram: true,
      facebook: true,
      amenities: true,
      priceLevel: true,
      priceLevelOverride: true,
      coverImage: true,
      followerCount: true,
      acceptOrders: true,
      acceptDineIn: true,
      acceptPickup: true,
      minOrderMillimes: true,
      pickupPrepMinutes: true,
      themeColor: true,
      languages: true,
    },
  });
  if (!venue) throw new ApiError('NOT_FOUND', 'Venue not found');
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const [menus, hours, staff, tables, photos, events, orders30, revenue, reports, recentOrders, reviews, boosts, physical, auditRows] =
    await Promise.all([
      prisma.menu.findMany({
        where: { venueId },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        include: {
          sections: {
            orderBy: { order: 'asc' },
            include: {
              items: {
                orderBy: { order: 'asc' },
                select: { id: true, name: true, priceMillimes: true, available: true, variants: { select: { name: true, priceMillimes: true } } },
              },
            },
          },
        },
      }),
      prisma.openingHours.findMany({ where: { venueId }, orderBy: [{ weekday: 'asc' }, { opens: 'asc' }] }),
      prisma.venueStaff.findMany({ where: { venueId }, include: { user: { select: { id: true, name: true, email: true } } } }),
      prisma.table.count({ where: { venueId } }),
      prisma.photo.count({ where: { venueId } }),
      prisma.event.count({ where: { venueId, status: 'published', endsAt: { gt: now } } }),
      prisma.order.count({ where: { venueId, createdAt: { gte: since30 } } }),
      prisma.order.aggregate({
        where: { venueId, createdAt: { gte: since30 }, status: { notIn: ['cancelled', 'rejected'] } },
        _sum: { totalMillimes: true },
      }),
      prisma.reviewReport.count({ where: { resolvedAt: null, review: { venueId } } }),
      prisma.order.findMany({
        where: { venueId },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { id: true, number: true, status: true, type: true, totalMillimes: true, createdAt: true },
      }),
      prisma.review.findMany({
        where: { venueId },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { id: true, rating: true, text: true, status: true, createdAt: true, user: { select: { name: true } }, reply: { select: { id: true } } },
      }),
      prisma.boost.findMany({ where: { venueId }, orderBy: { startsAt: 'desc' }, take: 10 }),
      prisma.physicalMenuOrder.findMany({
        where: { venueId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, kind: true, status: true, quantity: true, outOfSyncCount: true, priceMillimes: true, createdAt: true },
      }),
      prisma.auditLog.findMany({ where: { entity: 'venue', entityId: venueId }, orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);
  const billing = await billingOverview(venue.business.id, now).catch((err: unknown) => {
    log().warn({ err, venueId }, 'billing overview failed in admin view');
    return null;
  });
  const fr = (json: unknown) => {
    const tr = readTranslations(json);
    return tr.fr || tr.en || tr.ar || '';
  };
  const items = menus.flatMap((m) => m.sections.flatMap((s) => s.items));
  return {
    venue: {
      ...toRow(venue),
      description: readTranslations(venue.description),
      address: venue.address,
      lat: venue.lat,
      lng: venue.lng,
      phone: venue.phone,
      whatsapp: venue.whatsapp,
      instagram: venue.instagram,
      facebook: venue.facebook,
      amenities: venue.amenities,
      priceLevel: venue.priceLevel,
      priceLevelOverride: venue.priceLevelOverride,
      cover: readImage(venue.coverImage)?.card ?? null,
      followerCount: venue.followerCount,
      settings: {
        acceptOrders: venue.acceptOrders,
        acceptDineIn: venue.acceptDineIn,
        acceptPickup: venue.acceptPickup,
        minOrderMillimes: venue.minOrderMillimes,
        pickupPrepMinutes: venue.pickupPrepMinutes,
        themeColor: venue.themeColor,
        languages: venue.languages,
      },
    },
    counts: {
      menus: menus.length,
      items: items.length,
      unavailableItems: items.filter((i) => !i.available).length,
      tables,
      staff: staff.length,
      photos,
      upcomingEvents: events,
      orders30d: orders30,
      revenue30dMillimes: revenue._sum.totalMillimes ?? 0,
      openReports: reports,
    },
    menus: menus.map((m) => ({
      id: m.id,
      name: m.name,
      isDefault: m.isDefault,
      activeFrom: m.activeFrom,
      activeTo: m.activeTo,
      sections: m.sections.map((s) => ({
        id: s.id,
        name: fr(s.name),
        items: s.items.map((i) => ({
          id: i.id,
          name: fr(i.name),
          priceMillimes: i.priceMillimes,
          available: i.available,
          variants: i.variants,
        })),
      })),
    })),
    hours: hours.map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes, closesNextDay: h.closesNextDay })),
    staff: staff.map((s) => ({ userId: s.user.id, name: s.user.name, email: s.user.email, role: s.role })),
    recentOrders: recentOrders.map((o) => ({ ...o, createdAt: o.createdAt.toISOString() })),
    recentReviews: reviews.map((r) => ({
      id: r.id,
      rating: r.rating,
      text: r.text,
      status: r.status,
      author: r.user?.name ?? null,
      replied: r.reply !== null,
      createdAt: r.createdAt.toISOString(),
    })),
    boosts: boosts.map((b) => ({
      id: b.id,
      type: b.type,
      displayStatus: displayStatus(b, now),
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      priceMillimes: b.priceMillimes,
      impressions: b.impressions,
      clicks: b.clicks,
    })),
    physicalOrders: physical.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() })),
    billing,
    recentAudit: auditRows.map((a) => ({ id: a.id, action: a.action, actor: a.actorLabel ?? 'system', createdAt: a.createdAt.toISOString() })),
  };
}
