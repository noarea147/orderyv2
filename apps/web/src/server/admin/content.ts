/**
 * Platform content lists (spec §10 "Content"): governorates, neighborhoods, amenities, venue types
 * and Ramadan dates — stored in the DB (`ContentItem`, `Neighborhood`, `RamadanPeriod`) and
 * editable by the admin. `getCatalog()` is the read side for every consumer: DB rows win, the
 * constants of @tawla/shared fill whatever is missing (an empty / broken table never breaks a page).
 *
 * Governorate, amenity and venue-type CODES are fixed (they are enums validated by the shared zod
 * schemas and used in URLs / filters): the admin edits their labels, order and visibility.
 * Neighborhoods are free: create, edit, deactivate, delete.
 */
import { prisma, type Prisma } from '@tawla/db';
import {
  AMENITIES,
  AMENITY_LABELS,
  GOVERNORATES,
  NEIGHBORHOODS,
  VENUE_TYPES,
  VENUE_TYPE_LABELS,
  slugify,
  toLocalDate,
  type Labels,
} from '@tawla/shared';
import type { AuditActor } from '../audit';
import { audit } from '../audit';
import { ApiError } from '../errors';

export const CONTENT_KINDS = ['governorate', 'amenity', 'venue_type'] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export interface CatalogEntry {
  code: string;
  label: Labels;
  sortOrder: number;
  active: boolean;
  /** Governorates: `{ slug, lat, lng }`. */
  data?: Record<string, unknown> | null;
}

export interface CatalogNeighborhood {
  id: string | null;
  governorate: string;
  city: string;
  name: string;
  nameAr: string | null;
  slug: string;
  lat: number;
  lng: number;
  active: boolean;
}

export interface CatalogRamadan {
  year: number;
  start: string;
  end: string;
  approximate: boolean;
}

export interface Catalog {
  governorates: CatalogEntry[];
  amenities: CatalogEntry[];
  venueTypes: CatalogEntry[];
  neighborhoods: CatalogNeighborhood[];
  ramadan: CatalogRamadan[];
}

const DEFAULTS: Record<ContentKind, CatalogEntry[]> = {
  governorate: GOVERNORATES.map((g, i) => ({
    code: g.code,
    label: { fr: g.nameFr, ar: g.nameAr, en: g.nameEn },
    sortOrder: i,
    active: true,
    data: { slug: g.slug, lat: g.lat, lng: g.lng },
  })),
  amenity: AMENITIES.map((code, i) => ({ code, label: AMENITY_LABELS[code], sortOrder: i, active: true })),
  venue_type: VENUE_TYPES.map((code, i) => ({ code, label: VENUE_TYPE_LABELS[code], sortOrder: i, active: true })),
};

export function knownCodes(kind: ContentKind): string[] {
  return DEFAULTS[kind].map((e) => e.code);
}

function readLabels(json: unknown, fallback: Labels): Labels {
  const rec = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const pick = (k: keyof Labels) => (typeof rec[k] === 'string' && (rec[k] as string).trim() ? (rec[k] as string) : fallback[k]);
  return { fr: pick('fr'), ar: pick('ar'), en: pick('en') };
}

let cache: { at: number; value: Catalog } | null = null;
const CACHE_MS = 60_000;

/** Drops the in-process cache (called after every admin write). */
export function invalidateCatalog(): void {
  cache = null;
}

/**
 * Full catalog (inactive entries included, flagged `active: false`). `activeOnly` filters them out
 * — use it for pickers and public filters.
 */
export async function getCatalog(options: { activeOnly?: boolean; fresh?: boolean } = {}): Promise<Catalog> {
  let value: Catalog;
  if (!options.fresh && cache && Date.now() - cache.at < CACHE_MS) {
    value = cache.value;
  } else {
    value = await loadCatalog();
    cache = { at: Date.now(), value };
  }
  if (!options.activeOnly) return value;
  return {
    governorates: value.governorates.filter((e) => e.active),
    amenities: value.amenities.filter((e) => e.active),
    venueTypes: value.venueTypes.filter((e) => e.active),
    neighborhoods: value.neighborhoods.filter((n) => n.active),
    ramadan: value.ramadan,
  };
}

async function loadCatalog(): Promise<Catalog> {
  const [items, hoods, periods] = await Promise.all([
    prisma.contentItem.findMany().catch(() => []),
    prisma.neighborhood.findMany({ orderBy: [{ governorate: 'asc' }, { name: 'asc' }] }).catch(() => []),
    prisma.ramadanPeriod.findMany({ orderBy: { year: 'asc' } }).catch(() => []),
  ]);
  const merge = (kind: ContentKind): CatalogEntry[] =>
    DEFAULTS[kind]
      .map((def) => {
        const row = items.find((i) => i.kind === kind && i.code === def.code);
        if (!row) return def;
        return {
          code: def.code,
          label: readLabels(row.label, def.label),
          sortOrder: row.sortOrder,
          active: row.active,
          data: (row.data as Record<string, unknown> | null) ?? def.data ?? null,
        };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
  const neighborhoods: CatalogNeighborhood[] =
    hoods.length > 0
      ? hoods.map((h) => ({
          id: h.id,
          governorate: h.governorate,
          city: h.city,
          name: h.name,
          nameAr: h.nameAr,
          slug: h.slug,
          lat: h.lat,
          lng: h.lng,
          active: h.active,
        }))
      : NEIGHBORHOODS.map((h) => ({ id: null, ...h, active: true }));
  return {
    governorates: merge('governorate'),
    amenities: merge('amenity'),
    venueTypes: merge('venue_type'),
    neighborhoods,
    ramadan: periods.map((p) => ({
      year: p.year,
      start: p.startsOn.toISOString().slice(0, 10),
      end: p.endsOn.toISOString().slice(0, 10),
      approximate: p.approximate,
    })),
  };
}

// ── Writes ───────────────────────────────────────────────────────────────────

export async function updateContentItem(
  kind: ContentKind,
  code: string,
  input: { label?: Labels; active?: boolean; sortOrder?: number },
  actor: AuditActor,
): Promise<CatalogEntry> {
  const def = DEFAULTS[kind].find((e) => e.code === code);
  if (!def) throw new ApiError('NOT_FOUND', 'Unknown code', { details: { kind, code } });
  const existing = await prisma.contentItem.findUnique({ where: { kind_code: { kind, code } } });
  const label = input.label ?? readLabels(existing?.label, def.label);
  const row = await prisma.contentItem.upsert({
    where: { kind_code: { kind, code } },
    create: {
      kind,
      code,
      label: label as unknown as Prisma.InputJsonValue,
      sortOrder: input.sortOrder ?? def.sortOrder,
      active: input.active ?? true,
      ...(def.data ? { data: def.data as Prisma.InputJsonValue } : {}),
    },
    update: {
      ...(input.label ? { label: input.label as unknown as Prisma.InputJsonValue } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    },
  });
  invalidateCatalog();
  await audit(actor, 'content.update', `content_${kind}`, code, {
    ...(input.label ? { label: { from: existing?.label ?? def.label, to: input.label } } : {}),
    ...(input.active !== undefined ? { active: { from: existing?.active ?? true, to: input.active } } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: { from: existing?.sortOrder ?? def.sortOrder, to: input.sortOrder } } : {}),
  });
  return { code, label: readLabels(row.label, def.label), sortOrder: row.sortOrder, active: row.active, data: (row.data as Record<string, unknown> | null) ?? null };
}

export interface NeighborhoodInput {
  governorate: string;
  city: string;
  name: string;
  nameAr?: string | null;
  lat: number;
  lng: number;
  active?: boolean;
}

async function uniqueSlug(base: string, exceptId?: string): Promise<string> {
  const root = slugify(base) || 'quartier';
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? root : `${root}-${i + 1}`;
    const clash = await prisma.neighborhood.findUnique({ where: { slug }, select: { id: true } });
    if (!clash || clash.id === exceptId) return slug;
  }
  throw new ApiError('CONFLICT', 'Could not find a free slug');
}

async function assertNoDuplicateName(governorate: string, name: string, exceptId?: string) {
  const dup = await prisma.neighborhood.findFirst({
    where: { governorate, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (dup) throw new ApiError('CONFLICT', 'This neighborhood already exists', { details: { field: 'name', id: dup.id } });
}

/** The DB is the list once it holds any row; copy the shared defaults in before the first edit. */
async function ensureNeighborhoodsSeeded(): Promise<void> {
  if ((await prisma.neighborhood.count()) > 0) return;
  await prisma.neighborhood.createMany({
    data: NEIGHBORHOODS.map((h) => ({ governorate: h.governorate, city: h.city, name: h.name, nameAr: h.nameAr, slug: h.slug, lat: h.lat, lng: h.lng })),
    skipDuplicates: true,
  });
}

export async function createNeighborhood(input: NeighborhoodInput, actor: AuditActor): Promise<CatalogNeighborhood> {
  await ensureNeighborhoodsSeeded();
  await assertNoDuplicateName(input.governorate, input.name);
  const row = await prisma.neighborhood.create({
    data: {
      governorate: input.governorate,
      city: input.city,
      name: input.name,
      nameAr: input.nameAr ?? null,
      slug: await uniqueSlug(input.name),
      lat: input.lat,
      lng: input.lng,
      active: input.active ?? true,
    },
  });
  invalidateCatalog();
  await audit(actor, 'content.neighborhood_create', 'neighborhood', row.id, input);
  return { ...row };
}

export async function updateNeighborhood(id: string, input: Partial<NeighborhoodInput>, actor: AuditActor): Promise<CatalogNeighborhood> {
  const before = await prisma.neighborhood.findUnique({ where: { id } });
  if (!before) throw new ApiError('NOT_FOUND', 'Neighborhood not found');
  if (input.name !== undefined || input.governorate !== undefined) {
    await assertNoDuplicateName(input.governorate ?? before.governorate, input.name ?? before.name, id);
  }
  const row = await prisma.neighborhood.update({
    where: { id },
    data: {
      ...(input.governorate !== undefined ? { governorate: input.governorate } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.name !== undefined ? { name: input.name, slug: await uniqueSlug(input.name, id) } : {}),
      ...(input.nameAr !== undefined ? { nameAr: input.nameAr } : {}),
      ...(input.lat !== undefined ? { lat: input.lat } : {}),
      ...(input.lng !== undefined ? { lng: input.lng } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    },
  });
  invalidateCatalog();
  await audit(actor, 'content.neighborhood_update', 'neighborhood', id, { before, input });
  return { ...row };
}

export async function deleteNeighborhood(id: string, actor: AuditActor): Promise<{ deleted: true; venuesUsingIt: number }> {
  const row = await prisma.neighborhood.findUnique({ where: { id } });
  if (!row) throw new ApiError('NOT_FOUND', 'Neighborhood not found');
  // Venues keep their free-text neighborhood: deleting a suggestion never changes a venue.
  const venuesUsingIt = await prisma.venue.count({ where: { governorate: row.governorate, neighborhood: { equals: row.name, mode: 'insensitive' } } });
  await prisma.neighborhood.delete({ where: { id } });
  invalidateCatalog();
  await audit(actor, 'content.neighborhood_delete', 'neighborhood', id, { name: row.name, governorate: row.governorate, venuesUsingIt });
  return { deleted: true, venuesUsingIt };
}

export async function upsertRamadan(
  input: { year: number; start: string; end: string; approximate: boolean },
  actor: AuditActor,
): Promise<CatalogRamadan> {
  if (Number(input.start.slice(0, 4)) !== input.year && Number(input.end.slice(0, 4)) !== input.year) {
    throw new ApiError('VALIDATION_ERROR', 'The dates must fall in the given year', {
      details: { fieldErrors: { start: ['year_mismatch'] } },
    });
  }
  const days = (Date.parse(`${input.end}T00:00:00Z`) - Date.parse(`${input.start}T00:00:00Z`)) / 86_400_000 + 1;
  if (days < 28 || days > 31) {
    throw new ApiError('VALIDATION_ERROR', 'Ramadan lasts 29 or 30 days', {
      details: { fieldErrors: { end: ['ramadan_length'] }, days },
    });
  }
  const before = await prisma.ramadanPeriod.findUnique({ where: { year: input.year } });
  const startsOn = new Date(`${input.start}T00:00:00.000Z`);
  const endsOn = new Date(`${input.end}T00:00:00.000Z`);
  const row = await prisma.ramadanPeriod.upsert({
    where: { year: input.year },
    create: { year: input.year, startsOn, endsOn, approximate: input.approximate },
    update: { startsOn, endsOn, approximate: input.approximate },
  });
  invalidateCatalog();
  await audit(actor, before ? 'content.ramadan_update' : 'content.ramadan_create', 'ramadan_period', String(input.year), {
    from: before ? { start: toLocalDateUtc(before.startsOn), end: toLocalDateUtc(before.endsOn), approximate: before.approximate } : null,
    to: input,
  });
  return { year: row.year, start: toLocalDateUtc(row.startsOn), end: toLocalDateUtc(row.endsOn), approximate: row.approximate };
}

export async function deleteRamadan(year: number, actor: AuditActor): Promise<{ deleted: true }> {
  const row = await prisma.ramadanPeriod.findUnique({ where: { year } });
  if (!row) throw new ApiError('NOT_FOUND', 'No Ramadan dates for this year');
  await prisma.ramadanPeriod.delete({ where: { year } });
  invalidateCatalog();
  await audit(actor, 'content.ramadan_delete', 'ramadan_period', String(year), {
    start: toLocalDateUtc(row.startsOn),
    end: toLocalDateUtc(row.endsOn),
  });
  return { deleted: true };
}

/** `@db.Date` values come back as UTC midnight. */
function toLocalDateUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Today's year in Tunis (default year for a new Ramadan entry). */
export function currentYear(now: Date): number {
  return Number(toLocalDate(now).slice(0, 4));
}
