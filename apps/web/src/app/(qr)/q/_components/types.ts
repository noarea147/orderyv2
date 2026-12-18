import type { ImageVariants, Locale, MenuDto, MenuItemDto, OptionDto, ReorderLine, VariantDto } from '@ordery/shared';
import { formatTND, pickTranslation } from '@ordery/shared';
import { lineKey, type CartLine } from './store';

export interface QrMenuVenue {
  id: string;
  slug: string;
  name: string;
  logo: ImageVariants | null;
  cover: ImageVariants | null;
  themeColor: string;
  /** Languages the venue shows its menu in (dashboard setting). */
  languages: Locale[];
  taxServiceNote: string | null;
  minOrderMillimes: number;
  pickupPrepMinutes: number;
  menuUpdatedAt: string | null;
  open: {
    isOpen: boolean;
    labelKey: string;
    labelParams: Record<string, string>;
    closesAt: string | null;
    closesAtLabel: string | null;
  };
}

export function variantName(v: Pick<VariantDto, 'name' | 'nameAr' | 'nameEn'>, locale: Locale): string {
  if (locale === 'ar' && v.nameAr) return v.nameAr;
  if (locale === 'en' && v.nameEn) return v.nameEn;
  return v.name;
}

export function optionName(o: Pick<OptionDto, 'name' | 'nameAr' | 'nameEn'>, locale: Locale): string {
  return variantName(o, locale);
}

export function itemName(item: Pick<MenuItemDto, 'name'>, locale: Locale): string {
  return pickTranslation(item.name, locale);
}

export function itemDescription(item: Pick<MenuItemDto, 'description'>, locale: Locale): string {
  return item.description ? pickTranslation(item.description, locale) : '';
}

/** "Grand · Lait d'avoine" */
export function lineDetail(
  variant: Pick<VariantDto, 'name' | 'nameAr' | 'nameEn'> | null,
  options: Pick<OptionDto, 'name' | 'nameAr' | 'nameEn'>[],
  locale: Locale,
): string {
  return [variant ? variantName(variant, locale) : null, ...options.map((o) => optionName(o, locale))]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Name and "variant · options" of a cart line in the current language, looked up in the menu on
 * screen. A line whose item, variant or option left the menu keeps the text captured when added.
 */
export function cartLineLabels(
  line: Pick<CartLine, 'itemId' | 'variantId' | 'optionIds' | 'name' | 'detail'>,
  menus: MenuDto[],
  locale: Locale,
): { name: string; detail: string } {
  const item = menus.flatMap((m) => m.sections.flatMap((s) => s.items)).find((i) => i.id === line.itemId);
  if (!item) return { name: line.name, detail: line.detail };
  const name = itemName(item, locale);
  const variant = item.variants.find((v) => v.id === line.variantId) ?? null;
  const options = item.options.filter((o) => line.optionIds.includes(o.id));
  if ((line.variantId && !variant) || options.length !== line.optionIds.length) return { name, detail: line.detail };
  return { name, detail: lineDetail(variant, options, locale) };
}

/** "Order again": lines re-validated by the server, as cart lines. */
export function reorderCartLines(lines: ReorderLine[], locale: Locale): CartLine[] {
  return lines.map((line) => {
    const variantId = line.variant?.id ?? null;
    const optionIds = line.options.map((o) => o.id);
    return {
      key: lineKey(line.itemId, variantId, optionIds, line.note),
      itemId: line.itemId,
      variantId,
      optionIds,
      qty: line.qty,
      note: line.note,
      name: pickTranslation(line.name, locale),
      detail: lineDetail(line.variant, line.options, locale),
      unitMillimes: line.unitMillimes,
    };
  });
}

/** Lowest price customers can pay for an item (variants included). */
export function fromPrice(item: Pick<MenuItemDto, 'priceMillimes' | 'variants'>): number {
  return item.variants.length > 0 ? Math.min(...item.variants.map((v) => v.priceMillimes)) : item.priceMillimes;
}

export function money(millimes: number, locale: Locale): string {
  return formatTND(millimes, locale);
}
