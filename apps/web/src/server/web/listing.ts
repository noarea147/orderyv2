/**
 * SEO listing pages `/<locale>/<type>[/<governorate>[/<neighborhood>]]`, e.g. `/fr/cafe/tunis/la-marsa`.
 *
 * Segment parsing is pure (unit-tested): the type is a `VENUE_TYPE_SLUGS` value, the governorate a
 * `GOVERNORATES` slug and the neighborhood either a shared suggestion slug of that governorate or the
 * slug of a free-text neighborhood that published venues actually use (passed in as `knownAreas`).
 */
import { prisma } from '@ordery/db';
import {
  GOVERNORATES,
  LOCALES,
  NEIGHBORHOODS,
  VENUE_TYPES,
  VENUE_TYPE_SLUGS,
  getGovernorateBySlug,
  isGovernorateCode,
  isLocale,
  slugify,
  venueTypeFromSlug,
  type Governorate,
  type GovernorateCode,
  type Locale,
  type VenueType,
} from '@ordery/shared';

export interface ListingArea {
  governorate: GovernorateCode;
  /** Display name stored in `Venue.neighborhood` (e.g. "La Marsa"). */
  name: string;
  /** Arabic name when known (shared suggestion list). */
  nameAr: string | null;
  slug: string;
}

export interface ListingParams {
  locale: Locale;
  type: VenueType;
  governorate: Governorate | null;
  neighborhood: ListingArea | null;
}

export interface ListingSegments {
  locale: string;
  type: string;
  governorate?: string;
  neighborhood?: string;
}

/** Slug of a neighborhood display name: the shared suggestion's slug when it exists. */
export function neighborhoodSlug(governorate: GovernorateCode, name: string): string {
  const needle = name.trim().toLowerCase();
  const known = NEIGHBORHOODS.find(
    (h) => h.governorate === governorate && h.name.toLowerCase() === needle,
  );
  return known ? known.slug : slugify(name);
}

/** Every neighborhood a listing can point to: shared suggestions + free-text areas of venues. */
export function listingAreas(
  knownAreas: readonly { governorate: string; neighborhood: string }[] = [],
): ListingArea[] {
  const out = new Map<string, ListingArea>();
  for (const h of NEIGHBORHOODS) {
    out.set(`${h.governorate}/${h.slug}`, {
      governorate: h.governorate,
      name: h.name,
      nameAr: h.nameAr,
      slug: h.slug,
    });
  }
  for (const a of knownAreas) {
    if (!isGovernorateCode(a.governorate) || !a.neighborhood.trim()) continue;
    const slug = neighborhoodSlug(a.governorate, a.neighborhood);
    const key = `${a.governorate}/${slug}`;
    if (!out.has(key)) {
      out.set(key, { governorate: a.governorate, name: a.neighborhood.trim(), nameAr: null, slug });
    }
  }
  return [...out.values()];
}

/**
 * Validates the URL segments of a listing page. Returns null (→ 404) for an unknown locale, type,
 * governorate or neighborhood, or a neighborhood that is not in the governorate.
 */
export function parseListingParams(
  segments: ListingSegments,
  knownAreas: readonly { governorate: string; neighborhood: string }[] = [],
): ListingParams | null {
  const locale = decode(segments.locale);
  if (!isLocale(locale)) return null;
  const type = venueTypeFromSlug(decode(segments.type).toLowerCase());
  if (!type) return null;
  if (segments.governorate === undefined) {
    return { locale, type, governorate: null, neighborhood: null };
  }
  const governorate = getGovernorateBySlug(decode(segments.governorate).toLowerCase());
  if (!governorate) return null;
  if (segments.neighborhood === undefined) {
    return { locale, type, governorate, neighborhood: null };
  }
  const slug = decode(segments.neighborhood).toLowerCase();
  const neighborhood = listingAreas(knownAreas).find(
    (a) => a.governorate === governorate.code && a.slug === slug,
  );
  if (!neighborhood) return null;
  return { locale, type, governorate, neighborhood };
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Path of a listing page. */
export function listingPath(input: {
  locale: Locale;
  type: VenueType;
  governorate?: GovernorateCode | null;
  neighborhoodSlug?: string | null;
}): string {
  const parts = [input.locale, VENUE_TYPE_SLUGS[input.type]];
  if (input.governorate) {
    const gov = GOVERNORATES.find((g) => g.code === input.governorate);
    if (gov) {
      parts.push(gov.slug);
      if (input.neighborhoodSlug) parts.push(input.neighborhoodSlug);
    }
  }
  return `/${parts.join('/')}`;
}

/** Localized display name of an area. */
export function areaName(
  locale: Locale,
  governorate: Governorate,
  neighborhood: ListingArea | null,
): string {
  if (neighborhood) return locale === 'ar' && neighborhood.nameAr ? neighborhood.nameAr : neighborhood.name;
  return locale === 'ar' ? governorate.nameAr : locale === 'en' ? governorate.nameEn : governorate.nameFr;
}

export interface ListingCombo {
  type: VenueType;
  governorate: GovernorateCode;
  /** null = the whole governorate. */
  neighborhood: ListingArea | null;
  venueCount: number;
  lastModified: Date | null;
}

interface VenueAreaRow {
  types: string[];
  governorate: string;
  neighborhood: string;
  updatedAt: Date;
}

/** Pure part of {@link listingCombos}: (type × governorate [× neighborhood]) with ≥ 1 venue. */
export function combosFromVenues(rows: readonly VenueAreaRow[]): ListingCombo[] {
  const areas = listingAreas(rows);
  const areaBySlug = new Map(areas.map((a) => [`${a.governorate}/${a.slug}`, a]));
  const combos = new Map<string, ListingCombo>();
  const bump = (key: string, base: Omit<ListingCombo, 'venueCount' | 'lastModified'>, at: Date) => {
    const current = combos.get(key);
    if (current) {
      current.venueCount += 1;
      if (!current.lastModified || at > current.lastModified) current.lastModified = at;
    } else {
      combos.set(key, { ...base, venueCount: 1, lastModified: at });
    }
  };
  for (const row of rows) {
    if (!isGovernorateCode(row.governorate)) continue;
    const slug = neighborhoodSlug(row.governorate, row.neighborhood);
    const area = areaBySlug.get(`${row.governorate}/${slug}`) ?? null;
    for (const raw of row.types) {
      const type = VENUE_TYPES.find((t) => t === raw);
      if (!type) continue;
      bump(`${type}/${row.governorate}`, { type, governorate: row.governorate, neighborhood: null }, row.updatedAt);
      if (area) {
        bump(
          `${type}/${row.governorate}/${area.slug}`,
          { type, governorate: row.governorate, neighborhood: area },
          row.updatedAt,
        );
      }
    }
  }
  return [...combos.values()].sort(
    (a, b) => b.venueCount - a.venueCount || a.type.localeCompare(b.type),
  );
}

/** Listing combinations that hold at least one published venue (sitemap, internal links). */
export async function listingCombos(): Promise<ListingCombo[]> {
  const rows = await prisma.venue.findMany({
    where: { status: 'published' },
    select: { types: true, governorate: true, neighborhood: true, updatedAt: true },
  });
  return combosFromVenues(rows);
}

/** Distinct (governorate, neighborhood) pairs of published venues. */
export async function publishedAreas(): Promise<{ governorate: string; neighborhood: string }[]> {
  return prisma.venue.findMany({
    where: { status: 'published' },
    select: { governorate: true, neighborhood: true },
    distinct: ['governorate', 'neighborhood'],
  });
}

/** `hreflang` alternates of a listing page. */
export function listingAlternates(params: Omit<ListingParams, 'locale'>): Record<Locale, string> {
  const out = {} as Record<Locale, string>;
  for (const locale of LOCALES) {
    out[locale] = listingPath({
      locale,
      type: params.type,
      governorate: params.governorate?.code ?? null,
      neighborhoodSlug: params.neighborhood?.slug ?? null,
    });
  }
  return out;
}
