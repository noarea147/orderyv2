/** "Auto-translate" of a whole menu: fills missing ar / en names and descriptions from French. */
import { itemSearchText, prisma, readTranslations } from '@tawla/db';
import type { Locale } from '@tawla/shared';
import { translateTexts } from './ai';
import { touchVenueMenu } from './common';

const BATCH = 60;
const MAX_TEXTS = 600;

interface Target {
  kind: 'section' | 'item' | 'description';
  id: string;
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
      items: { select: { id: true, name: true, description: true } },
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
      } else {
        await prisma.menuItem.update({ where: { id: target.id }, data: { description: next } });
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
