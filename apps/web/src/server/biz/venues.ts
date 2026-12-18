/** Businesses and venues of the dashboard: creation, slugs, DTOs and the publish checklist. */
import { prisma, readImage, venueSearchText, type Venue } from '@ordery/db';
import { effectivePriceLevel, generateQrToken, qrUrl, slugify, venueUrl } from '@ordery/shared';
import { env } from '../env';
import type { Db } from './common';

// ── Slugs ────────────────────────────────────────────────────────────────────

const ARABIC_LATIN: Record<string, string> = {
  ا: 'a',
  أ: 'a',
  إ: 'i',
  آ: 'a',
  ء: '',
  ؤ: 'o',
  ئ: 'i',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'ch',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'dh',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'k',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'a',
  و: 'ou',
  ي: 'i',
  ى: 'a',
  ـ: '',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

/**
 * Latin transliteration of Arabic letters (Tunisian/French conventions: ش → ch, و → ou), so
 * `"مقهى الياسمين"` gives a readable slug instead of an empty one. Diacritics are dropped.
 */
export function transliterateArabic(input: string): string {
  let out = '';
  for (const ch of input.replace(/[ً-ٰٟ]/g, '')) {
    out += ch in ARABIC_LATIN ? ARABIC_LATIN[ch] : ch;
  }
  return out;
}

/** Slug of a name: accents stripped, Arabic transliterated, `venue` when nothing is left. */
export function slugBase(name: string): string {
  return slugify(transliterateArabic(name)) || 'venue';
}

/**
 * Unique venue slug: `cafe-jasmin`, then `cafe-jasmin-la-marsa` (adds the neighborhood, as people
 * search "café X La Marsa"), then numeric suffixes.
 */
export async function generateVenueSlug(
  name: string,
  neighborhood: string | null | undefined,
  db: Db = prisma,
  excludeVenueId?: string,
): Promise<string> {
  const taken = async (slug: string) => {
    const row = await db.venue.findUnique({ where: { slug }, select: { id: true } });
    return !!row && row.id !== excludeVenueId;
  };
  const base = slugBase(name).slice(0, 60).replace(/-+$/, '');
  if (!(await taken(base))) return base;
  const area = neighborhood ? slugBase(neighborhood) : '';
  const withArea =
    area && area !== 'venue' ? `${base}-${area}`.slice(0, 72).replace(/-+$/, '') : base;
  if (withArea !== base && !(await taken(withArea))) return withArea;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${withArea}-${i}`;
    if (!(await taken(candidate))) return candidate;
  }
  return `${withArea}-${generateQrToken().slice(0, 6).toLowerCase()}`;
}

/** A fresh random 22-char QR token that is not used by any table or venue yet. */
export async function uniqueQrToken(db: Db = prisma): Promise<string> {
  for (;;) {
    const token = generateQrToken();
    const [table, venue] = await Promise.all([
      db.table.findUnique({ where: { qrToken: token }, select: { id: true } }),
      db.venue.findUnique({ where: { qrToken: token }, select: { id: true } }),
    ]);
    if (!table && !venue) return token;
  }
}

export { venueSearchText };

// ── DTOs ─────────────────────────────────────────────────────────────────────

export type BizVenueDto = ReturnType<typeof toBizVenueDto>;

/** Everything the dashboard needs about a venue (private fields included). */
export function toBizVenueDto(venue: Venue, role: string | null) {
  return {
    id: venue.id,
    businessId: venue.businessId,
    slug: venue.slug,
    name: venue.name,
    types: venue.types,
    description: venue.description ?? null,
    governorate: venue.governorate,
    city: venue.city,
    neighborhood: venue.neighborhood,
    address: venue.address,
    lat: venue.lat,
    lng: venue.lng,
    phone: venue.phone,
    whatsapp: venue.whatsapp,
    instagram: venue.instagram,
    facebook: venue.facebook,
    coverImage: readImage(venue.coverImage),
    logo: readImage(venue.logo),
    amenities: venue.amenities,
    priceLevel: effectivePriceLevel(venue.priceLevel, venue.priceLevelOverride),
    priceLevelDerived: venue.priceLevel,
    priceLevelOverride: venue.priceLevelOverride,
    status: venue.status,
    verified: venue.verified,
    avgRating: venue.avgRating,
    reviewCount: venue.reviewCount,
    followerCount: venue.followerCount,
    qrToken: venue.qrToken,
    qrUrl: qrUrl(env.appUrl, venue.qrToken),
    publicUrl: venueUrl(env.appUrl, venue.slug),
    settings: toSettingsDto(venue),
    menuUpdatedAt: venue.menuUpdatedAt,
    publishedAt: venue.publishedAt,
    createdAt: venue.createdAt,
    updatedAt: venue.updatedAt,
    /** Caller's role at this venue (`owner`, `manager`, `waiter`, `editor`, `admin`). */
    role,
  };
}

export function toSettingsDto(venue: Venue) {
  return {
    acceptOrders: venue.acceptOrders,
    acceptDineIn: venue.acceptDineIn,
    acceptPickup: venue.acceptPickup,
    minOrderMillimes: venue.minOrderMillimes,
    pickupPrepMinutes: venue.pickupPrepMinutes,
    taxServiceNote: venue.taxServiceNote,
    languages: venue.languages,
    themeColor: venue.themeColor,
    resetAvailabilityAtMidnight: venue.resetAvailabilityAtMidnight,
  };
}

// ── Publish checklist ────────────────────────────────────────────────────────

export const CHECKLIST_KEYS = [
  'profile',
  'contact',
  'hours',
  'menu',
  'cover',
  'logo',
  'photos',
  'description',
  'amenities',
] as const;
export type ChecklistKey = (typeof CHECKLIST_KEYS)[number];

/** Required to publish; the others are recommendations that improve ranking and conversion. */
const REQUIRED: ReadonlySet<ChecklistKey> = new Set([
  'profile',
  'contact',
  'hours',
  'menu',
  'cover',
]);

export interface ChecklistItem {
  key: ChecklistKey;
  done: boolean;
  required: boolean;
  /** Dashboard page that fixes it. */
  href: string;
  /** i18n key of the label (`bizApi.checklist.<key>`). */
  labelKey: string;
}

export interface Checklist {
  venueId: string;
  status: string;
  ready: boolean;
  /** Required items still missing (publishing is refused while not empty). */
  missing: ChecklistKey[];
  /** Recommended items still missing. */
  recommended: ChecklistKey[];
  /** 0–100, all items counted. */
  score: number;
  items: ChecklistItem[];
}

const HREF: Record<ChecklistKey, string> = {
  profile: '/dashboard/settings',
  contact: '/dashboard/settings',
  hours: '/dashboard/hours',
  menu: '/dashboard/menu',
  cover: '/dashboard/settings#photos',
  logo: '/dashboard/settings#photos',
  photos: '/dashboard/settings#photos',
  description: '/dashboard/settings',
  amenities: '/dashboard/settings#amenities',
};

/** What a venue still misses before it can be published (spec §6.1 step 7). */
export async function venueChecklist(venueId: string, db: Db = prisma): Promise<Checklist> {
  const venue = await db.venue.findUniqueOrThrow({ where: { id: venueId } });
  const [hours, pricedItems, photos] = await Promise.all([
    db.openingHours.count({ where: { venueId } }),
    db.menuItem.count({ where: { section: { menu: { venueId } }, priceMillimes: { gt: 0 } } }),
    db.photo.count({ where: { venueId } }),
  ]);
  const description = (venue.description ?? {}) as Record<string, unknown>;
  const done: Record<ChecklistKey, boolean> = {
    profile:
      venue.name.trim().length >= 2 &&
      venue.types.length > 0 &&
      venue.address.trim().length >= 3 &&
      Number.isFinite(venue.lat) &&
      Number.isFinite(venue.lng),
    contact: Boolean(venue.phone || venue.whatsapp),
    hours: hours > 0,
    menu: pricedItems > 0,
    cover: readImage(venue.coverImage) !== null,
    logo: readImage(venue.logo) !== null,
    photos: photos >= 3,
    description: typeof description.fr === 'string' && description.fr.trim().length >= 20,
    amenities: venue.amenities.length > 0,
  };
  const items: ChecklistItem[] = CHECKLIST_KEYS.map((key) => ({
    key,
    done: done[key],
    required: REQUIRED.has(key),
    href: HREF[key],
    labelKey: `bizApi.checklist.${key}`,
  }));
  const missing = items.filter((i) => i.required && !i.done).map((i) => i.key);
  const recommended = items.filter((i) => !i.required && !i.done).map((i) => i.key);
  return {
    venueId,
    status: venue.status,
    ready: missing.length === 0,
    missing,
    recommended,
    score: Math.round((items.filter((i) => i.done).length / items.length) * 100),
    items,
  };
}
