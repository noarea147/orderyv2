/**
 * Search-as-you-type: venue names, menu items (distinct names, with how many venues serve them)
 * and neighborhoods. Accent-insensitive prefix/contains match on the normalized search text.
 */
import { prisma } from '@ordery/db';
import {
  haversineKm,
  normalizeText,
  pickTranslation,
  tokenize,
  type Locale,
} from '@ordery/shared';
import { getCatalog } from '../admin/content';

export interface Suggestions {
  venues: {
    id: string;
    slug: string;
    name: string;
    neighborhood: string;
    distanceMeters: number | null;
  }[];
  items: { name: string; venueCount: number }[];
  neighborhoods: { name: string; governorate: string; slug: string }[];
}

export async function suggest(
  query: { q: string; lat?: number; lng?: number },
  locale: Locale,
): Promise<Suggestions> {
  const q = normalizeText(query.q);
  const tokens = tokenize(q);
  if (tokens.length === 0) return { venues: [], items: [], neighborhoods: [] };
  const origin = query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : null;
  const [catalog, venues, items] = await Promise.all([
    getCatalog({ activeOnly: true }),
    prisma.venue.findMany({
      where: { status: 'published', AND: tokens.map((t) => ({ searchText: { contains: t } })) },
      select: {
        id: true,
        slug: true,
        name: true,
        neighborhood: true,
        lat: true,
        lng: true,
        reviewCount: true,
      },
      take: 40,
    }),
    prisma.menuItem.findMany({
      where: {
        AND: tokens.map((t) => ({ searchText: { contains: t } })),
        section: { menu: { venue: { status: 'published' } } },
      },
      select: { name: true, section: { select: { menu: { select: { venueId: true } } } } },
      take: 400,
    }),
  ]);
  const venueOut = venues
    .map((v) => ({
      id: v.id,
      slug: v.slug,
      name: v.name,
      neighborhood: v.neighborhood,
      distanceMeters: origin ? Math.round(haversineKm(origin, v) * 1000) : null,
      starts: normalizeText(v.name).startsWith(q) ? 1 : 0,
      reviewCount: v.reviewCount,
    }))
    .sort(
      (a, b) =>
        b.starts - a.starts ||
        (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0) ||
        b.reviewCount - a.reviewCount,
    )
    .slice(0, 5)
    .map(({ starts: _s, reviewCount: _r, ...v }) => v);

  const byName = new Map<string, { name: string; venues: Set<string> }>();
  for (const item of items) {
    const name = pickTranslation(item.name, locale);
    const key = normalizeText(name);
    if (!key) continue;
    const entry = byName.get(key) ?? { name, venues: new Set<string>() };
    entry.venues.add(item.section.menu.venueId);
    byName.set(key, entry);
  }
  const itemOut = [...byName.entries()]
    .map(([key, e]) => ({
      name: e.name,
      venueCount: e.venues.size,
      starts: key.startsWith(q) ? 1 : 0,
    }))
    .sort(
      (a, b) => b.starts - a.starts || b.venueCount - a.venueCount || a.name.localeCompare(b.name),
    )
    .slice(0, 5)
    .map(({ starts: _s, ...i }) => i);

  const hoods = catalog.neighborhoods.filter((h) => {
    const n = normalizeText(`${h.name} ${h.nameAr ?? ''} ${h.city}`);
    return tokens.every((t) => n.includes(t));
  })
    .slice(0, 5)
    .map((h) => ({
      name: locale === 'ar' && h.nameAr ? h.nameAr : h.name,
      governorate: h.governorate,
      slug: h.slug,
    }));

  return { venues: venueOut, items: itemOut, neighborhoods: hoods };
}
