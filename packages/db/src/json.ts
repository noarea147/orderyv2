/**
 * Typed readers for the Json columns. Prisma types them as `JsonValue`; these helpers turn them
 * into the shapes documented in the schema without trusting the stored data blindly.
 */
import {
  normalizeText,
  parseTileCounts,
  type ImageVariants,
  type TileCounts,
  type Translations,
} from '@ordery/shared';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : undefined;

/** `{ fr, ar?, en? }` column → `Translations` (empty object when the column is null/invalid). */
export function readTranslations(json: unknown): Translations {
  if (!isRecord(json)) return {};
  const out: Translations = {};
  const fr = str(json.fr);
  const ar = str(json.ar);
  const en = str(json.en);
  if (fr !== undefined) out.fr = fr;
  if (ar !== undefined) out.ar = ar;
  if (en !== undefined) out.en = en;
  return out;
}

/** `{ thumb, card, full }` column → `ImageVariants | null`. */
export function readImage(json: unknown): ImageVariants | null {
  if (!isRecord(json)) return null;
  const thumb = str(json.thumb);
  const card = str(json.card);
  const full = str(json.full);
  if (!thumb || !card || !full) return null;
  return { thumb, card, full };
}

/** `Review.photos` column → list of image variants. */
export function readImageList(json: unknown): ImageVariants[] {
  if (!Array.isArray(json)) return [];
  const out: ImageVariants[] = [];
  for (const entry of json) {
    const image = readImage(entry);
    if (image) out.push(image);
  }
  return out;
}

export interface OrderOptionSnapshot {
  /** Menu option the customer picked; missing on orders placed before it was stored. */
  optionId?: string;
  group: string;
  groupAr?: string;
  groupEn?: string;
  name: string;
  nameAr?: string;
  nameEn?: string;
  extraMillimes: number;
}

/** `OrderItem.options` column → option snapshots. */
export function readOrderOptions(json: unknown): OrderOptionSnapshot[] {
  if (!Array.isArray(json)) return [];
  const out: OrderOptionSnapshot[] = [];
  for (const entry of json) {
    if (!isRecord(entry)) continue;
    const group = str(entry.group);
    const name = str(entry.name);
    const extra = entry.extraMillimes;
    if (group && name && typeof extra === 'number' && Number.isInteger(extra)) {
      const option: OrderOptionSnapshot = { group, name, extraMillimes: extra };
      for (const key of ['optionId', 'groupAr', 'groupEn', 'nameAr', 'nameEn'] as const) {
        const value = str(entry[key]);
        if (value !== undefined) option[key] = value;
      }
      out.push(option);
    }
  }
  return out;
}

/** `PhysicalMenuOrder.spareInventory` / tile-count JSON → `TileCounts` (zeros when missing). */
export function readTileCounts(json: unknown): TileCounts {
  return parseTileCounts(json);
}

/** Snapshot entry of `PhysicalMenuOrder.digitSlots`. */
export interface DigitSlotSnapshot {
  slotIndex: number;
  itemId: string;
  variantId: string | null;
  label: Translations;
  printedMillimes: number;
  tiles: string;
}

export function readDigitSlots(json: unknown): DigitSlotSnapshot[] {
  if (!Array.isArray(json)) return [];
  const out: DigitSlotSnapshot[] = [];
  for (const entry of json) {
    if (!isRecord(entry)) continue;
    const itemId = str(entry.itemId);
    const tiles = str(entry.tiles);
    const { slotIndex, printedMillimes } = entry;
    if (
      !itemId ||
      !tiles ||
      typeof slotIndex !== 'number' ||
      typeof printedMillimes !== 'number' ||
      !Number.isInteger(printedMillimes)
    )
      continue;
    out.push({
      slotIndex,
      itemId,
      variantId: str(entry.variantId) ?? null,
      label: readTranslations(entry.label),
      printedMillimes,
      tiles,
    });
  }
  return out;
}

// ── Search text (kept in sync by every write path) ───────────────────────────

/** Value of `Venue.searchText`: normalized name + neighborhood + city. */
export function venueSearchText(venue: {
  name: string;
  neighborhood?: string | null;
  city?: string | null;
}): string {
  return normalizeText([venue.name, venue.neighborhood, venue.city].filter(Boolean).join(' '));
}

/** Value of `MenuItem.searchText`: normalized fr + ar + en names. */
export function itemSearchText(name: unknown): string {
  const t = readTranslations(name);
  return normalizeText([t.fr, t.ar, t.en].filter(Boolean).join(' '));
}
