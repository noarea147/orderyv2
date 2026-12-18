/**
 * Menu import: CSV parsing / validation (per-row errors), the downloadable template, and the
 * commit step shared by CSV and AI photo imports (preview → owner review → commit).
 */
import { Prisma, itemSearchText, prisma, readTranslations } from '@ordery/db';
import {
  ITEM_TAGS,
  ITEM_TAG_LABELS,
  MENU_CSV_COLUMNS,
  importedMenuSchema,
  normalizeText,
  parseTND,
  type ImportedMenu,
  type ItemTag,
  type MenuImportCommitInput,
} from '@ordery/shared';
import { ApiError } from '../errors';
import { assertPlanLimit } from '../plan';
import { recordPriceChanges, touchVenueMenu, type PriceChangeRow } from './common';
import { cleanName } from './sections';

export const CSV_MAX_BYTES = 1_000_000;
export const CSV_MAX_ROWS = 2_000;
/** Above this a price was almost certainly typed in millimes ("4500" meaning 4,500 DT). */
export const CSV_MAX_PRICE_MILLIMES = 1_000_000;

// ── CSV parsing (RFC 4180, `,` or `;`) ───────────────────────────────────────

/** Splits CSV text into rows of fields. Handles quotes, escaped quotes, CRLF and a UTF-8 BOM. */
export function parseCsv(text: string): { rows: string[][]; delimiter: ',' | ';' } {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.slice(0, Math.max(0, src.search(/\r?\n/)) || src.length);
  // French Excel saves with `;` — pick the delimiter that splits the header best.
  const delimiter: ',' | ';' =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return { rows: rows.filter((r) => r.some((f) => f.trim() !== '')), delimiter };
}

export interface CsvRowError {
  /** 1-based line number in the file (the header is line 1). */
  row: number;
  field: string;
  code: string;
  message: string;
}

export interface CsvPreview {
  menu: ImportedMenu | null;
  rows: number;
  validRows: number;
  errors: CsvRowError[];
  stats: { sections: number; items: number; variants: number };
}

const TAG_ALIASES: Map<string, ItemTag> = new Map(
  ITEM_TAGS.flatMap((tag) => {
    const labels = ITEM_TAG_LABELS[tag];
    return [tag, labels.fr, labels.en, labels.ar].map(
      (l) => [normalizeText(l), tag] as [string, ItemTag],
    );
  }),
);

function parseTags(value: string): { tags: ItemTag[]; unknown: string[] } {
  const tags: ItemTag[] = [];
  const unknown: string[] = [];
  for (const raw of value.split(/[|,;/]/)) {
    const key = normalizeText(raw);
    if (!key) continue;
    const tag = TAG_ALIASES.get(key);
    if (tag) tags.push(tag);
    else unknown.push(raw.trim());
  }
  return { tags: [...new Set(tags)], unknown };
}

/**
 * Validates a menu CSV and turns it into an `ImportedMenu`. One row per item; rows that repeat
 * the same section + item name with a `variant` value become variants of one item (its price is
 * the cheapest variant). Prices are dinars: `4,500`, `4.5`, `12`, `12 DT`.
 */
export function previewCsv(text: string): CsvPreview {
  const { rows } = parseCsv(text);
  const errors: CsvRowError[] = [];
  const empty: CsvPreview = {
    menu: null,
    rows: 0,
    validRows: 0,
    errors,
    stats: { sections: 0, items: 0, variants: 0 },
  };
  if (rows.length === 0) {
    errors.push({ row: 1, field: 'file', code: 'empty_file', message: 'The file is empty' });
    return empty;
  }
  const header = rows[0]!.map((h) => normalizeText(h).replace(/\s+/g, '_'));
  const col = new Map(header.map((h, i) => [h, i]));
  for (const required of ['section_fr', 'name_fr', 'price'] as const) {
    if (!col.has(required))
      errors.push({
        row: 1,
        field: required,
        code: 'missing_column',
        message: `Missing column "${required}"`,
      });
  }
  if (errors.length > 0) return empty;
  const body = rows.slice(1);
  if (body.length > CSV_MAX_ROWS) {
    errors.push({
      row: CSV_MAX_ROWS + 2,
      field: 'file',
      code: 'too_many_rows',
      message: `At most ${CSV_MAX_ROWS} rows per import`,
    });
    return { ...empty, rows: body.length };
  }
  const get = (r: string[], name: (typeof MENU_CSV_COLUMNS)[number]) => {
    const i = col.get(name);
    return i === undefined ? '' : (r[i] ?? '').trim();
  };

  type Draft = ImportedMenu['sections'][number];
  const sections = new Map<string, Draft>();
  const items = new Map<string, Draft['items'][number]>();
  let validRows = 0;

  body.forEach((r, index) => {
    const line = index + 2;
    const rowErrors: CsvRowError[] = [];
    const sectionFr = get(r, 'section_fr');
    const nameFr = get(r, 'name_fr');
    const priceRaw = get(r, 'price');
    const variant = get(r, 'variant');
    if (!sectionFr)
      rowErrors.push({
        row: line,
        field: 'section_fr',
        code: 'required',
        message: 'Section name (fr) is required',
      });
    if (!nameFr)
      rowErrors.push({
        row: line,
        field: 'name_fr',
        code: 'required',
        message: 'Item name (fr) is required',
      });
    if (nameFr.length > 120)
      rowErrors.push({
        row: line,
        field: 'name_fr',
        code: 'too_long',
        message: 'At most 120 characters',
      });
    const price = parseTND(priceRaw);
    if (!priceRaw)
      rowErrors.push({
        row: line,
        field: 'price',
        code: 'required',
        message: 'Price is required (e.g. 4,500)',
      });
    else if (price === null)
      rowErrors.push({
        row: line,
        field: 'price',
        code: 'invalid_price',
        message: `"${priceRaw}" is not a price (use 4,500 or 4.5)`,
      });
    else if (price > CSV_MAX_PRICE_MILLIMES)
      rowErrors.push({
        row: line,
        field: 'price',
        code: 'price_too_high',
        message: `${priceRaw} DT looks too high: write dinars, e.g. 4,500`,
      });
    const { tags, unknown } = parseTags(get(r, 'tags'));
    if (unknown.length > 0) {
      rowErrors.push({
        row: line,
        field: 'tags',
        code: 'unknown_tag',
        message: `Unknown tag(s): ${unknown.join(', ')} (allowed: ${ITEM_TAGS.join(', ')})`,
      });
    }
    if (variant.length > 60)
      rowErrors.push({
        row: line,
        field: 'variant',
        code: 'too_long',
        message: 'At most 60 characters',
      });
    if (rowErrors.length > 0 || price === null) {
      errors.push(...rowErrors);
      return;
    }
    validRows += 1;
    const sectionKey = normalizeText(sectionFr);
    let section = sections.get(sectionKey);
    if (!section) {
      section = {
        name: { fr: sectionFr, ar: get(r, 'section_ar') || null, en: get(r, 'section_en') || null },
        items: [],
      };
      sections.set(sectionKey, section);
    }
    const itemKey = `${sectionKey}|${normalizeText(nameFr)}`;
    const existing = items.get(itemKey);
    const description = {
      fr: get(r, 'description_fr') || null,
      ar: get(r, 'description_ar') || null,
      en: get(r, 'description_en') || null,
    };
    if (existing && variant) {
      if (existing.variants.some((v) => normalizeText(v.name) === normalizeText(variant))) {
        errors.push({
          row: line,
          field: 'variant',
          code: 'duplicate_variant',
          message: `Variant "${variant}" is listed twice`,
        });
        validRows -= 1;
        return;
      }
      existing.variants.push({ name: variant, priceMillimes: price });
      existing.priceMillimes = Math.min(...existing.variants.map((v) => v.priceMillimes));
      existing.tags = [...new Set([...existing.tags, ...tags])];
      return;
    }
    if (existing) {
      errors.push({
        row: line,
        field: 'name_fr',
        code: 'duplicate_item',
        message: `"${nameFr}" is already listed in "${sectionFr}" (add a variant column to list sizes)`,
      });
      validRows -= 1;
      return;
    }
    const item = {
      name: { fr: nameFr, ar: get(r, 'name_ar') || null, en: get(r, 'name_en') || null },
      description: description.fr || description.ar || description.en ? description : null,
      priceMillimes: price,
      tags,
      variants: variant ? [{ name: variant, priceMillimes: price }] : [],
    };
    items.set(itemKey, item);
    section.items.push(item);
  });

  const candidate = { sections: [...sections.values()].filter((s) => s.items.length > 0) };
  const parsed = candidate.sections.length > 0 ? importedMenuSchema.safeParse(candidate) : null;
  if (parsed && !parsed.success) {
    errors.push({
      row: 1,
      field: 'file',
      code: 'invalid_menu',
      message: parsed.error.issues[0]?.message ?? 'Invalid menu',
    });
  }
  const menu = parsed?.success ? parsed.data : null;
  return {
    menu,
    rows: body.length,
    validRows,
    errors: errors.sort((a, b) => a.row - b.row),
    stats: {
      sections: menu?.sections.length ?? 0,
      items: menu?.sections.reduce((n, s) => n + s.items.length, 0) ?? 0,
      variants:
        menu?.sections.reduce(
          (n, s) => n + s.items.reduce((k, i) => k + i.variants.length, 0),
          0,
        ) ?? 0,
    },
  };
}

function csvField(value: string, delimiter: string): string {
  return /["\n\r]/.test(value) || value.includes(delimiter)
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

/** Template to download: header + realistic Tunisian example rows (`;`, UTF-8 BOM for Excel). */
export function csvTemplate(): string {
  const d = ';';
  const example: string[][] = [
    [
      'Cafés',
      'قهوة',
      'Coffee',
      'Express',
      'اكسبريس',
      'Espresso',
      '',
      '',
      '',
      '1,800',
      '',
      'popular',
    ],
    [
      'Cafés',
      'قهوة',
      'Coffee',
      'Capucin',
      'كابوسان',
      'Capucin',
      'Express allongé au lait',
      '',
      '',
      '2,200',
      '',
      '',
    ],
    [
      'Cafés',
      'قهوة',
      'Coffee',
      'Café crème',
      'قهوة بالحليب',
      'Coffee with milk',
      '',
      '',
      '',
      '3,000',
      'Petit',
      '',
    ],
    [
      'Cafés',
      'قهوة',
      'Coffee',
      'Café crème',
      'قهوة بالحليب',
      'Coffee with milk',
      '',
      '',
      '',
      '3,800',
      'Grand',
      '',
    ],
    [
      'Plats tunisiens',
      'أطباق تونسية',
      'Tunisian dishes',
      'Ojja merguez',
      'عجة مرقاز',
      'Merguez ojja',
      'Œufs, sauce tomate piquante, merguez',
      '',
      '',
      '12,500',
      '',
      'spicy|homemade',
    ],
  ];
  const lines = [
    MENU_CSV_COLUMNS.join(d),
    ...example.map((r) => r.map((f) => csvField(f, d)).join(d)),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// ── Commit (CSV and AI) ──────────────────────────────────────────────────────

export interface ImportResult {
  menuId: string;
  sectionsCreated: number;
  itemsCreated: number;
  itemsUpdated: number;
  priceChanges: number;
  physicalMenusAffected: number;
}

/**
 * Saves a reviewed import into a menu (a new default menu when `menuId` is omitted).
 * `append`: sections with the same French name are merged and items with the same French name
 * are updated in place (price changes are logged like any other); `replace`: the menu's sections
 * are deleted first. Plan item limits apply to the items created.
 */
export async function commitImport(
  venueId: string,
  businessId: string,
  input: MenuImportCommitInput,
  userId: string | null,
  at: Date,
): Promise<ImportResult> {
  return prisma.$transaction(
    async (tx) => {
      let menuId = input.menuId;
      if (menuId) {
        const menu = await tx.menu.findFirst({
          where: { id: menuId, venueId },
          select: { id: true },
        });
        if (!menu)
          throw new ApiError('NOT_FOUND', 'Menu not found', { details: { field: 'menuId' } });
      } else {
        const existing = await tx.menu.findFirst({
          where: { venueId, isDefault: true },
          select: { id: true },
        });
        if (existing) menuId = existing.id;
        else {
          await assertPlanLimit(businessId, 'menus', { venueId, db: tx });
          menuId = (
            await tx.menu.create({
              data: { venueId, name: 'Menu', isDefault: true, createdAt: at },
            })
          ).id;
        }
      }
      if (input.mode === 'replace') await tx.menuSection.deleteMany({ where: { menuId } });

      const sections = await tx.menuSection.findMany({
        where: { menuId },
        include: { items: { include: { variants: true } } },
        orderBy: { order: 'asc' },
      });
      const sectionByName = new Map(
        sections.map((s) => [normalizeText(readTranslations(s.name).fr ?? ''), s]),
      );
      let sectionOrder = sections.length;

      // Count new items first to enforce the plan once.
      let newItems = 0;
      for (const s of input.menu.sections) {
        const existing = sectionByName.get(normalizeText(s.name.fr));
        const names = new Set(
          existing?.items.map((i) => normalizeText(readTranslations(i.name).fr ?? '')) ?? [],
        );
        newItems += s.items.filter((i) => !names.has(normalizeText(i.name.fr))).length;
      }
      if (newItems > 0)
        await assertPlanLimit(businessId, 'items', { venueId, adding: newItems, db: tx });

      const priceRows: PriceChangeRow[] = [];
      const result: ImportResult = {
        menuId,
        sectionsCreated: 0,
        itemsCreated: 0,
        itemsUpdated: 0,
        priceChanges: 0,
        physicalMenusAffected: 0,
      };
      for (const s of input.menu.sections) {
        let section = sectionByName.get(normalizeText(s.name.fr));
        if (!section) {
          const created = await tx.menuSection.create({
            data: { menuId, name: cleanName(s.name), order: sectionOrder++ },
          });
          section = { ...created, items: [] };
          sectionByName.set(normalizeText(s.name.fr), section);
          result.sectionsCreated += 1;
        }
        const byName = new Map(
          section.items.map((i) => [normalizeText(readTranslations(i.name).fr ?? ''), i]),
        );
        let itemOrder = section.items.length;
        for (const it of s.items) {
          const name = cleanName(it.name);
          const description = it.description
            ? cleanName({
                fr: it.description.fr ?? '',
                ar: it.description.ar,
                en: it.description.en,
              })
            : null;
          if (description && !description.fr) delete description.fr;
          const descriptionJson =
            description && Object.keys(description).length > 0 ? description : Prisma.DbNull;
          const current = byName.get(normalizeText(it.name.fr));
          if (current) {
            if (current.priceMillimes !== it.priceMillimes) {
              priceRows.push({
                itemId: current.id,
                oldMillimes: current.priceMillimes,
                newMillimes: it.priceMillimes,
              });
            }
            await tx.menuItem.update({
              where: { id: current.id },
              data: {
                name: { ...(current.name as object), ...name },
                searchText: itemSearchText({ ...(current.name as object), ...name }),
                priceMillimes: it.priceMillimes,
                ...(it.description ? { description: descriptionJson } : {}),
                ...(it.tags.length > 0
                  ? { tags: [...new Set([...current.tags, ...it.tags])] }
                  : {}),
              },
            });
            const variants = new Map(current.variants.map((v) => [normalizeText(v.name), v]));
            for (const [order, v] of it.variants.entries()) {
              const cv = variants.get(normalizeText(v.name));
              if (cv) {
                if (cv.priceMillimes !== v.priceMillimes) {
                  priceRows.push({
                    itemId: current.id,
                    variantId: cv.id,
                    oldMillimes: cv.priceMillimes,
                    newMillimes: v.priceMillimes,
                  });
                  await tx.itemVariant.update({
                    where: { id: cv.id },
                    data: { priceMillimes: v.priceMillimes },
                  });
                }
              } else {
                await tx.itemVariant.create({
                  data: {
                    itemId: current.id,
                    name: v.name,
                    priceMillimes: v.priceMillimes,
                    order: current.variants.length + order,
                  },
                });
              }
            }
            result.itemsUpdated += 1;
          } else {
            const created = await tx.menuItem.create({
              data: {
                sectionId: section.id,
                name,
                description: descriptionJson,
                priceMillimes: it.priceMillimes,
                tags: it.tags,
                allergens: [],
                order: itemOrder++,
                searchText: itemSearchText(name),
                createdAt: at,
              },
            });
            if (it.variants.length > 0) {
              await tx.itemVariant.createMany({
                data: it.variants.map((v, order) => ({
                  itemId: created.id,
                  name: v.name,
                  priceMillimes: v.priceMillimes,
                  order,
                })),
              });
            }
            byName.set(normalizeText(it.name.fr), { ...created, variants: [] });
            result.itemsCreated += 1;
          }
        }
      }
      await touchVenueMenu(venueId, at, tx);
      const { logged, sync } = await recordPriceChanges(venueId, priceRows, userId, at, tx);
      result.priceChanges = logged;
      result.physicalMenusAffected = sync.affected;
      return result;
    },
    { timeout: 60_000 },
  );
}
