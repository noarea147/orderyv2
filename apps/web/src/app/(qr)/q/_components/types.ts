import type { ImageVariants, Locale, MenuItemDto, OptionDto, VariantDto } from '@tawla/shared';
import { formatTND, pickTranslation } from '@tawla/shared';

export interface QrMenuVenue {
  id: string;
  slug: string;
  name: string;
  logo: ImageVariants | null;
  cover: ImageVariants | null;
  themeColor: string;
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

/** Lowest price customers can pay for an item (variants included). */
export function fromPrice(item: Pick<MenuItemDto, 'priceMillimes' | 'variants'>): number {
  return item.variants.length > 0 ? Math.min(...item.variants.map((v) => v.priceMillimes)) : item.priceMillimes;
}

export function money(millimes: number, locale: Locale): string {
  return formatTND(millimes, locale);
}

/** Option groups of an item, in display order, with their selection limit. */
export function optionGroups(options: OptionDto[]): { group: string; max: number; options: OptionDto[] }[] {
  const groups = new Map<string, OptionDto[]>();
  for (const option of options) groups.set(option.group, [...(groups.get(option.group) ?? []), option]);
  return [...groups.entries()].map(([group, list]) => ({
    group,
    max: Math.max(1, ...list.map((o) => o.maxSelectable)),
    options: list,
  }));
}
