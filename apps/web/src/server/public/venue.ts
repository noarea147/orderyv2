/**
 * Public venue profile (`GET /venues/:slug`) and menu (`GET /venues/:slug/menu`).
 * Draft / suspended venues are visible only to their owner, staff and admins (dashboard preview).
 */
import { prisma, readImage, readTranslations, type Prisma } from '@ordery/db';
import {
  hasFeature,
  isMenuActive,
  resolvePlanLimits,
  pickTranslation,
  type Locale,
  type MenuDto,
  type PlanCode,
  type VenueDetail,
  type VenueMenuResponse,
} from '@ordery/shared';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { CARD_SELECT, showBrandingOf, toCard } from './cards';
import { loadHours, openStatusOf } from './hours';

const DETAIL_SELECT = {
  ...CARD_SELECT,
  status: true,
  businessId: true,
  description: true,
  address: true,
  phone: true,
  whatsapp: true,
  instagram: true,
  facebook: true,
  amenities: true,
  followerCount: true,
  acceptOrders: true,
  acceptDineIn: true,
  acceptPickup: true,
  minOrderMillimes: true,
  pickupPrepMinutes: true,
  taxServiceNote: true,
  languages: true,
  themeColor: true,
  photos: {
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, url: true, caption: true },
  },
  openingHours: {
    orderBy: [{ weekday: 'asc' }, { opens: 'asc' }],
    select: { weekday: true, opens: true, closes: true, closesNextDay: true },
  },
} satisfies Prisma.VenueSelect;

type DetailRow = Prisma.VenueGetPayload<{ select: typeof DETAIL_SELECT }>;

/** Can this caller see a venue that is not published? */
export function canPreview(
  auth: AuthContext | null | undefined,
  venue: { id: string; businessId: string },
): boolean {
  if (!auth?.user) return false;
  if (auth.isAdmin) return true;
  return (
    auth.memberships.venues.some((v) => v.id === venue.id) ||
    auth.memberships.businesses.some((b) => b.id === venue.businessId)
  );
}

/** Resolves a public venue by slug (404 for unknown or hidden venues). */
export async function findPublicVenue(slug: string, auth?: AuthContext | null) {
  const venue = await prisma.venue.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      businessId: true,
      menuUpdatedAt: true,
    },
  });
  if (!venue || (venue.status !== 'published' && !canPreview(auth, venue))) {
    throw new ApiError('NOT_FOUND', 'Venue not found');
  }
  return venue;
}

export function planHasOrdering(plan: { code: string; limits: unknown }): boolean {
  return hasFeature(resolvePlanLimits(plan.code as PlanCode, plan.limits), 'ordering');
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export async function getVenueDetail(
  slug: string,
  opts: { auth: AuthContext | null; now: Date },
): Promise<VenueDetail> {
  const row: DetailRow | null = await prisma.venue.findUnique({
    where: { slug },
    select: DETAIL_SELECT,
  });
  if (!row || (row.status !== 'published' && !canPreview(opts.auth, row))) {
    throw new ApiError('NOT_FOUND', 'Venue not found');
  }
  const { now } = opts;
  const today = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const userId = opts.auth?.user?.id ?? null;
  const [hours, specialHours, ramadanRows, viewer] = await Promise.all([
    loadHours([row.id], now),
    prisma.specialHours.findMany({
      where: { venueId: row.id, date: { gte: new Date(today.getTime() - 86_400_000) } },
      orderBy: { date: 'asc' },
      take: 30,
    }),
    prisma.ramadanSchedule.findMany({ where: { venueId: row.id }, orderBy: { year: 'asc' } }),
    userId
      ? Promise.all([
          prisma.favorite.findUnique({
            where: { userId_venueId: { userId, venueId: row.id } },
            select: { userId: true },
          }),
          prisma.follow.findUnique({
            where: { userId_venueId: { userId, venueId: row.id } },
            select: { userId: true },
          }),
          prisma.review.findUnique({
            where: { venueId_userId: { venueId: row.id, userId } },
            select: { id: true },
          }),
        ])
      : Promise.resolve(null),
  ]);
  const status = openStatusOf(row.id, hours);
  const plan = row.business.plan;
  const orderingFeature = planHasOrdering(plan);
  const ramadanSchedule = hours.period
    ? ramadanRows.find((r) => r.year === hours.period!.year)
    : undefined;
  const card = toCard(row, { status, now });
  return {
    ...card,
    description: row.description ? readTranslations(row.description) : null,
    address: row.address,
    phone: row.phone,
    whatsapp: row.whatsapp,
    instagram: row.instagram,
    facebook: row.facebook,
    amenities: row.amenities as VenueDetail['amenities'],
    photos: row.photos
      .map((p) => ({ id: p.id, image: readImage(p.url), caption: p.caption }))
      .filter(
        (p): p is { id: string; image: NonNullable<typeof p.image>; caption: string | null } =>
          p.image !== null,
      ),
    hours: row.openingHours,
    specialHours: specialHours.map((s) => ({
      date: isoDay(s.date),
      closed: s.closed,
      opens: s.opens,
      closes: s.closes,
      note: s.note,
    })),
    ramadan:
      ramadanSchedule && hours.period
        ? {
            opens: ramadanSchedule.opens,
            closes: ramadanSchedule.closes,
            note: ramadanSchedule.note,
            start: hours.period.start,
            end: hours.period.end,
          }
        : null,
    menuUpdatedAt: row.menuUpdatedAt ? row.menuUpdatedAt.toISOString() : null,
    followerCount: row.followerCount,
    ordering: {
      enabled: row.acceptOrders && orderingFeature && row.status === 'published',
      dineIn: row.acceptDineIn,
      pickup: row.acceptPickup,
      minOrderMillimes: row.minOrderMillimes,
      pickupPrepMinutes: row.pickupPrepMinutes,
      taxServiceNote: row.taxServiceNote,
    },
    languages: row.languages.filter((l): l is Locale => l === 'fr' || l === 'ar' || l === 'en'),
    themeColor: row.themeColor,
    showBranding: showBrandingOf(plan),
    status: row.status,
    ...(viewer
      ? {
          viewer: {
            favorited: Boolean(viewer[0]),
            following: Boolean(viewer[1]),
            hasReviewed: Boolean(viewer[2]),
          },
        }
      : {}),
  };
}

/** Is ordering possible at this venue right now (venue toggle + plan feature)? */
export async function orderingAvailability(venueId: string) {
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      status: true,
      acceptOrders: true,
      acceptDineIn: true,
      acceptPickup: true,
      business: { select: { plan: { select: { code: true, limits: true } } } },
    },
  });
  if (!venue) return { enabled: false, dineIn: false, pickup: false, showBranding: true };
  const plan = venue.business.plan;
  const feature = planHasOrdering(plan);
  const enabled = venue.status === 'published' && venue.acceptOrders && feature;
  return {
    enabled,
    dineIn: enabled && venue.acceptDineIn,
    pickup: enabled && venue.acceptPickup,
    showBranding: showBrandingOf(plan),
  };
}

export async function getVenueMenu(
  venueId: string,
  opts: { now: Date; locale: Locale; menuUpdatedAt: Date | null },
): Promise<VenueMenuResponse> {
  const menus = await prisma.menu.findMany({
    where: { venueId },
    orderBy: [{ isDefault: 'desc' }, { order: 'asc' }, { createdAt: 'asc' }],
    include: {
      sections: {
        orderBy: { order: 'asc' },
        include: {
          items: {
            orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
            include: {
              variants: { orderBy: { order: 'asc' } },
              options: { orderBy: [{ group: 'asc' }, { order: 'asc' }] },
            },
          },
        },
      },
    },
  });
  const withFallback = (json: unknown) => {
    const t = readTranslations(json);
    return { ...t, fr: t.fr || pickTranslation(json, opts.locale) };
  };
  const dtos: MenuDto[] = menus.map((menu) => ({
    id: menu.id,
    name: menu.name,
    isDefault: menu.isDefault,
    activeFrom: menu.activeFrom,
    activeTo: menu.activeTo,
    activeNow: isMenuActive(menu.activeFrom, menu.activeTo, opts.now),
    sections: menu.sections
      .filter((s) => s.items.length > 0)
      .map((section) => ({
        id: section.id,
        name: withFallback(section.name),
        order: section.order,
        items: section.items.map((item) => ({
          id: item.id,
          sectionId: section.id,
          name: withFallback(item.name),
          description: item.description ? readTranslations(item.description) : null,
          priceMillimes: item.priceMillimes,
          photo: readImage(item.photo),
          tags: item.tags as MenuDto['sections'][number]['items'][number]['tags'],
          allergens: item.allergens as MenuDto['sections'][number]['items'][number]['allergens'],
          available: item.available,
          order: item.order,
          variants: item.variants.map((v) => ({
            id: v.id,
            name: v.name,
            nameAr: v.nameAr,
            nameEn: v.nameEn,
            priceMillimes: v.priceMillimes,
          })),
          options: item.options.map((o) => ({
            id: o.id,
            group: o.group,
            groupAr: o.groupAr,
            groupEn: o.groupEn,
            name: o.name,
            nameAr: o.nameAr,
            nameEn: o.nameEn,
            extraMillimes: o.extraMillimes,
            maxSelectable: o.maxSelectable,
          })),
        })),
      })),
  }));
  // Menus whose time window contains "now" first (e.g. Breakfast in the morning), default next.
  dtos.sort((a, b) => Number(b.activeNow) - Number(a.activeNow));
  return {
    venueId,
    menus: dtos,
    updatedAt: opts.menuUpdatedAt ? opts.menuUpdatedAt.toISOString() : null,
  };
}
