/**
 * Shape of the platform catalog (lists the admin edits) and its defaults, the constants of
 * @ordery/shared. No server import: used by `@/server/admin/content` and by the browser pickers.
 */
import {
  AMENITIES,
  AMENITY_LABELS,
  GOVERNORATES,
  NEIGHBORHOODS,
  VENUE_TYPES,
  VENUE_TYPE_LABELS,
  labelOf,
  type Labels,
} from '@ordery/shared';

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

export const DEFAULT_CATALOG: Catalog = {
  governorates: GOVERNORATES.map((g, i) => ({
    code: g.code,
    label: { fr: g.nameFr, ar: g.nameAr, en: g.nameEn },
    sortOrder: i,
    active: true,
    data: { slug: g.slug, lat: g.lat, lng: g.lng },
  })),
  amenities: AMENITIES.map((code, i) => ({ code, label: AMENITY_LABELS[code], sortOrder: i, active: true })),
  venueTypes: VENUE_TYPES.map((code, i) => ({ code, label: VENUE_TYPE_LABELS[code], sortOrder: i, active: true })),
  neighborhoods: NEIGHBORHOODS.map((h) => ({ id: null, ...h, active: true })),
  ramadan: [],
};

/**
 * Choices of a picker: the active entries of the catalog, plus what is already selected even if the
 * admin has hidden it since (otherwise the owner could neither see nor remove it).
 */
export function catalogOptions(
  entries: readonly CatalogEntry[],
  defaults: readonly CatalogEntry[],
  selected: readonly string[],
  locale: string,
): { value: string; label: string }[] {
  const hidden = defaults.filter((d) => selected.includes(d.code) && !entries.some((e) => e.code === d.code));
  return [...entries, ...hidden].map((e) => ({ value: e.code, label: labelOf(e.label, locale) }));
}
