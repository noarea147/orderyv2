/** Quick filters of the QR menu, built from the tags and allergens present in the menu on screen. */
import { ALLERGENS, ITEM_TAGS, type Allergen, type ItemTag, type MenuDto, type MenuItemDto } from '@ordery/shared';

export interface DietFilters {
  /** The item must have all of these tags. */
  tags: ItemTag[];
  /** The item must declare none of these allergens. */
  without: Allergen[];
}

export const NO_DIET_FILTERS: DietFilters = { tags: [], without: [] };

export function availableDietFilters(menu: Pick<MenuDto, 'sections'> | null): DietFilters {
  const items = menu?.sections.flatMap((s) => s.items) ?? [];
  return {
    tags: ITEM_TAGS.filter((tag) => items.some((i) => i.tags.includes(tag))),
    without: ALLERGENS.filter((a) => items.some((i) => i.allergens.includes(a))),
  };
}

export function matchesDiet(item: Pick<MenuItemDto, 'tags' | 'allergens'>, filters: DietFilters): boolean {
  return filters.tags.every((tag) => item.tags.includes(tag)) && !filters.without.some((a) => item.allergens.includes(a));
}

export function toggled<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}
