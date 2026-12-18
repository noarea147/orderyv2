/**
 * "Auto-translate" of a whole menu: fills missing ar / en section and item names, descriptions,
 * variant and option names and option group names from French.
 */
import { itemSearchText, prisma, readTranslations } from '@ordery/db';
import type { Locale } from '@ordery/shared';
import { translateTexts } from './ai';
import { touchVenueMenu } from './common';

const BATCH = 60;
const MAX_TEXTS = 600;

interface Target {
  kind: 'section' | 'item' | 'description' | 'variant' | 'option' | 'optionGroup';
  /** Row id (`optionGroup`: the item id). */
  id: string;
  /** `optionGroup` only: the French group name shared by the options of the group. */
  group?: string;
  current: Record<string, string>;
  fr: string;
  missing: Locale[];
}

export async function fillMissingTranslations(
  venueId: string,
  options: { menuId?: string; overwrite: boolean },
  at: Date,
): Promise<{ translated: number; sections: number; items: number; remaining: number }> {
  const sections = await prisma.menuSection.findMany({
    where: { menu: { venueId, ...(options.menuId ? { id: options.menuId } : {}) } },
    select: {
      id: true,
      name: true,
      items: {
        select: {
          id: true,
          name: true,
          description: true,
          variants: { select: { id: true, name: true, nameAr: true, nameEn: true } },
          options: { select: { id: true, group: true, groupAr: true, groupEn: true, name: true, nameAr: true, nameEn: true } },
        },
      },
    },
  });
  const targets: Target[] = [];
  const consider = (kind: Target['kind'], id: string, json: unknown) => {
    const t = readTranslations(json);
    if (!t.fr) return;
    const missing = (['ar', 'en'] as const).filter((l) => options.overwrite || !t[l]);
    if (missing.length > 0)
      targets.push({ kind, id, current: t as Record<string, string>, fr: t.fr, missing });
  };
  for (const s of sections) {
    consider('section', s.id, s.name);
    for (const i of s.items) {
      consider('item', i.id, i.name);
      if (i.description) consider('description', i.id, i.description);
      for (const v of i.variants) consider('variant', v.id, { fr: v.name, ar: v.nameAr, en: v.nameEn });
      for (const o of i.options) consider('option', o.id, { fr: o.name, ar: o.nameAr, en: o.nameEn });
      const groups = new Map<string, { fr: string; ar: string | null; en: string | null }>();
      for (const o of i.options) {
        const g = groups.get(o.group) ?? { fr: o.group, ar: null, en: null };
        groups.set(o.group, { fr: o.group, ar: g.ar ?? o.groupAr, en: g.en ?? o.groupEn });
      }
      for (const [group, names] of groups) {
        const before = targets.length;
        consider('optionGroup', i.id, names);
        if (targets.length > before) targets[targets.length - 1]!.group = group;
      }
    }
  }
  const todo = targets.slice(0, MAX_TEXTS);
  const touched = { sections: new Set<string>(), items: new Set<string>() };
  let translated = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const results = await translateTexts(
      batch.map((t) => t.fr),
      'fr',
      ['ar', 'en'],
    );
    for (const [index, target] of batch.entries()) {
      const tr = results[index]?.translations ?? {};
      const next = { ...target.current };
      for (const l of target.missing) if (tr[l]) next[l] = tr[l]!;
      if (JSON.stringify(next) === JSON.stringify(target.current)) continue;
      translated += 1;
      if (target.kind === 'section') {
        await prisma.menuSection.update({ where: { id: target.id }, data: { name: next } });
        touched.sections.add(target.id);
      } else if (target.kind === 'item') {
        await prisma.menuItem.update({
          where: { id: target.id },
          data: { name: next, searchText: itemSearchText(next) },
        });
        touched.items.add(target.id);
      } else if (target.kind === 'description') {
        await prisma.menuItem.update({ where: { id: target.id }, data: { description: next } });
        touched.items.add(target.id);
      } else if (target.kind === 'variant') {
        await prisma.itemVariant.update({
          where: { id: target.id },
          data: { nameAr: next.ar ?? null, nameEn: next.en ?? null },
        });
      } else if (target.kind === 'option') {
        await prisma.itemOption.update({
          where: { id: target.id },
          data: { nameAr: next.ar ?? null, nameEn: next.en ?? null },
        });
      } else {
        await prisma.itemOption.updateMany({
          where: { itemId: target.id, group: target.group ?? '' },
          data: { groupAr: next.ar ?? null, groupEn: next.en ?? null },
        });
        touched.items.add(target.id);
      }
    }
  }
  if (translated > 0) await touchVenueMenu(venueId, at);
  return {
    translated,
    sections: touched.sections.size,
    items: touched.items.size,
    remaining: Math.max(0, targets.length - todo.length),
  };
}
