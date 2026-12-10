import type { ItemDto, MenuDto, MenuTreeDto, SectionDto } from '@/components/dashboard/types';

/** Item ids per section id, in display order. */
export type ItemLayout = Record<string, string[]>;

export function layoutOf(menu: MenuDto): ItemLayout {
  return Object.fromEntries(menu.sections.map((s) => [s.id, s.items.map((i) => i.id)]));
}

export function findItem(tree: MenuTreeDto | undefined, itemId: string): ItemDto | undefined {
  for (const menu of tree?.menus ?? []) {
    for (const section of menu.sections) {
      const item = section.items.find((i) => i.id === itemId);
      if (item) return item;
    }
  }
  return undefined;
}

/** Returns a copy of the tree with `update` applied to one item (optimistic updates). */
export function patchItem(tree: MenuTreeDto, itemId: string, update: (item: ItemDto) => ItemDto): MenuTreeDto {
  return {
    ...tree,
    menus: tree.menus.map((menu) => ({
      ...menu,
      sections: menu.sections.map((section) => ({
        ...section,
        items: section.items.map((item) => (item.id === itemId ? update(item) : item)),
      })),
    })),
  };
}

/** Applies a section order and an item layout to one menu of the tree. */
export function applyLayout(
  tree: MenuTreeDto,
  menuId: string,
  sectionOrder: string[],
  layout: ItemLayout,
): MenuTreeDto {
  return {
    ...tree,
    menus: tree.menus.map((menu) => {
      if (menu.id !== menuId) return menu;
      const items = new Map<string, ItemDto>();
      for (const s of menu.sections) for (const i of s.items) items.set(i.id, i);
      const sections = new Map<string, SectionDto>(menu.sections.map((s) => [s.id, s]));
      return {
        ...menu,
        sections: sectionOrder
          .map((id) => sections.get(id))
          .filter((s): s is SectionDto => Boolean(s))
          .map((s, order) => ({
            ...s,
            order,
            items: (layout[s.id] ?? [])
              .map((id) => items.get(id))
              .filter((i): i is ItemDto => Boolean(i))
              .map((i, index) => ({ ...i, sectionId: s.id, order: index })),
          })),
      };
    }),
  };
}

/** Section that contains `itemId` in the layout. */
export function sectionOfItem(layout: ItemLayout, itemId: string): string | undefined {
  return Object.keys(layout).find((sectionId) => layout[sectionId]?.includes(itemId));
}

export function itemCount(menu: MenuDto | undefined): number {
  return menu?.sections.reduce((n, s) => n + s.items.length, 0) ?? 0;
}

export function missingTranslations(name: { ar: string | null; en: string | null }): boolean {
  return !name.ar || !name.en;
}
