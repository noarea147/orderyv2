import type { MenuDto, MenuItemDto, OptionDto, VariantDto } from '@tawla/shared';
import { normalizeText, pickTranslation } from '@tawla/shared';

export function itemName(item: Pick<MenuItemDto, 'name'>, locale: string): string {
  return pickTranslation(item.name, locale);
}

export function variantName(v: Pick<VariantDto, 'name' | 'nameAr' | 'nameEn'>, locale: string): string {
  if (locale === 'ar' && v.nameAr) return v.nameAr;
  if (locale === 'en' && v.nameEn) return v.nameEn;
  return v.name;
}

export const optionName = variantName as (
  o: Pick<OptionDto, 'name' | 'nameAr' | 'nameEn'>,
  locale: string,
) => string;

/** Lowest price shown on a card: base price, or the cheapest variant. */
export function displayPrice(item: Pick<MenuItemDto, 'priceMillimes' | 'variants'>): {
  millimes: number;
  from: boolean;
} {
  if (!item.variants.length) return { millimes: item.priceMillimes, from: false };
  const min = Math.min(...item.variants.map((v) => v.priceMillimes));
  const max = Math.max(...item.variants.map((v) => v.priceMillimes));
  return { millimes: min, from: min !== max };
}

/** Option groups in display order: `[group, options[]]`. */
export function optionGroups(options: OptionDto[]): [string, OptionDto[]][] {
  const map = new Map<string, OptionDto[]>();
  for (const o of options) map.set(o.group, [...(map.get(o.group) ?? []), o]);
  return [...map.entries()];
}

/** Filter a menu by a text query (name / description, accent-insensitive); drops empty sections. */
export function filterMenu(menu: MenuDto, query: string, locale: string): MenuDto {
  const q = normalizeText(query.trim());
  if (!q) return menu;
  return {
    ...menu,
    sections: menu.sections
      .map((s) => ({
        ...s,
        items: s.items.filter((i) => {
          const hay = normalizeText(
            [
              pickTranslation(i.name, locale),
              pickTranslation(i.name, 'fr'),
              i.description ? pickTranslation(i.description, locale) : '',
            ].join(' '),
          );
          return hay.includes(q);
        }),
      }))
      .filter((s) => s.items.length > 0),
  };
}

export function findItem(
  menus: MenuDto[],
  itemId: string,
): { item: MenuItemDto; menu: MenuDto } | null {
  for (const menu of menus) {
    for (const s of menu.sections) {
      const item = s.items.find((i) => i.id === itemId);
      if (item) return { item, menu };
    }
  }
  return null;
}
