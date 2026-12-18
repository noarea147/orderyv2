/**
 * Server-side pricing of an order. The client never sends prices: every line is recomputed from
 * the menu rows (item or variant price + option extras), and every choice is validated (variant
 * belongs to the item, options belong to the item, at most `maxSelectable` options per group,
 * item available and on a menu that is active now).
 */
import { readTranslations, type OrderOptionSnapshot } from '@ordery/db/json';
import {
  isMenuActive,
  lineTotal,
  optionGroupMax,
  pickTranslation,
  sumMillimes,
  type OrderItemInput,
  type TimeHM,
  type Translations,
} from '@ordery/shared';
import { ApiError } from '../errors';

export interface CatalogVariant {
  id: string;
  name: string;
  nameAr?: string | null;
  nameEn?: string | null;
  priceMillimes: number;
}

export interface CatalogOption {
  id: string;
  group: string;
  groupAr?: string | null;
  groupEn?: string | null;
  name: string;
  nameAr?: string | null;
  nameEn?: string | null;
  extraMillimes: number;
  maxSelectable: number;
}

export interface CatalogItem {
  id: string;
  /** Translations JSON (`{ fr, ar?, en? }`). */
  name: unknown;
  priceMillimes: number;
  available: boolean;
  /** The menu's time window ("Breakfast 07:00–11:00"); null = always. */
  menuActiveFrom: string | null;
  menuActiveTo: string | null;
  variants: CatalogVariant[];
  options: CatalogOption[];
}

export interface PricedOrderLine {
  itemId: string;
  variantId: string | null;
  nameSnapshot: string;
  nameTranslations: Translations;
  options: OrderOptionSnapshot[];
  /** Unit price including the variant and the option extras. */
  unitMillimes: number;
  qty: number;
  note: string | null;
}

export interface PricedOrder {
  lines: PricedOrderLine[];
  totalMillimes: number;
}

/** "Latte (Grand)" in every language the item or the variant is translated to. */
function lineNames(item: CatalogItem, variant: CatalogVariant | null): Translations {
  const names = readTranslations(item.name);
  const fr = pickTranslation(item.name, 'fr');
  const named = (name: string, size: string | undefined) => (size ? `${name} (${size})` : name);
  const out: Translations = { fr: named(fr, variant?.name) };
  if (names.ar || variant?.nameAr) out.ar = named(names.ar || fr, variant?.nameAr || variant?.name);
  if (names.en || variant?.nameEn) out.en = named(names.en || fr, variant?.nameEn || variant?.name);
  return out;
}

function optionSnapshot(o: CatalogOption): OrderOptionSnapshot {
  return {
    optionId: o.id,
    group: o.group,
    ...(o.groupAr ? { groupAr: o.groupAr } : {}),
    ...(o.groupEn ? { groupEn: o.groupEn } : {}),
    name: o.name,
    ...(o.nameAr ? { nameAr: o.nameAr } : {}),
    ...(o.nameEn ? { nameEn: o.nameEn } : {}),
    extraMillimes: o.extraMillimes,
  };
}

function invalid(index: number, field: string, message: string): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Invalid order line', {
    details: { fieldErrors: { [`items.${index}.${field}`]: [message] }, index },
  });
}

/**
 * Prices the requested lines against the catalog of the venue. Throws `ITEM_UNAVAILABLE` (409) for
 * unknown / sold-out / out-of-window items and `VALIDATION_ERROR` (422) for invalid choices.
 */
export function priceOrder(
  catalog: ReadonlyMap<string, CatalogItem>,
  lines: readonly OrderItemInput[],
  now: Date,
): PricedOrder {
  const priced: PricedOrderLine[] = lines.map((line, index) => {
    const item = catalog.get(line.itemId);
    if (!item) {
      throw new ApiError('ITEM_UNAVAILABLE', 'This item is not on the menu', {
        details: { itemId: line.itemId, index, reason: 'not_on_menu' },
      });
    }
    const name = pickTranslation(item.name, 'fr');
    if (!item.available) {
      throw new ApiError('ITEM_UNAVAILABLE', `${name} is sold out`, {
        details: { itemId: item.id, index, item: name, reason: 'sold_out' },
      });
    }
    if (!isMenuActive(item.menuActiveFrom as TimeHM | null, item.menuActiveTo as TimeHM | null, now)) {
      throw new ApiError('ITEM_UNAVAILABLE', `${name} is not served at this time`, {
        details: {
          itemId: item.id,
          index,
          item: name,
          reason: 'menu_not_active',
          activeFrom: item.menuActiveFrom,
          activeTo: item.menuActiveTo,
        },
      });
    }

    let base = item.priceMillimes;
    let variant: CatalogVariant | null = null;
    if (item.variants.length > 0) {
      if (!line.variantId) throw invalid(index, 'variantId', 'variant_required');
      variant = item.variants.find((v) => v.id === line.variantId) ?? null;
      if (!variant) throw invalid(index, 'variantId', 'unknown_variant');
      base = variant.priceMillimes;
    } else if (line.variantId) {
      throw invalid(index, 'variantId', 'unknown_variant');
    }

    const optionIds = line.optionIds ?? [];
    if (new Set(optionIds).size !== optionIds.length) {
      throw invalid(index, 'optionIds', 'duplicate_option');
    }
    const chosen: CatalogOption[] = optionIds.map((id) => {
      const option = item.options.find((o) => o.id === id);
      if (!option) throw invalid(index, 'optionIds', 'unknown_option');
      return option;
    });
    const perGroup = new Map<string, number>();
    for (const option of chosen) perGroup.set(option.group, (perGroup.get(option.group) ?? 0) + 1);
    for (const [group, count] of perGroup) {
      const max = optionGroupMax(item.options.filter((o) => o.group === group));
      if (count > max) {
        throw new ApiError('VALIDATION_ERROR', `At most ${max} choice(s) for ${group}`, {
          details: {
            fieldErrors: { [`items.${index}.optionIds`]: ['too_many_options'] },
            index,
            group,
            max,
          },
        });
      }
    }

    const unitMillimes = base + sumMillimes(chosen.map((o) => o.extraMillimes));
    return {
      itemId: item.id,
      variantId: variant?.id ?? null,
      nameSnapshot: variant ? `${name} (${variant.name})` : name,
      nameTranslations: lineNames(item, variant),
      options: chosen.map(optionSnapshot),
      unitMillimes,
      qty: line.qty,
      note: line.note?.trim() || null,
    };
  });
  return {
    lines: priced,
    totalMillimes: sumMillimes(priced.map((l) => lineTotal(l.unitMillimes, l.qty))),
  };
}

/** Total of an order's lines, skipping lines staff marked unavailable. */
export function totalOfLines(
  lines: readonly { unitMillimes: number; qty: number; unavailable?: boolean }[],
): number {
  return sumMillimes(lines.filter((l) => !l.unavailable).map((l) => lineTotal(l.unitMillimes, l.qty)));
}
