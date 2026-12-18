/**
 * Menu editor logic: menus, sections, items, variants, options, availability and bulk prices.
 * Every write keeps `Venue.menuUpdatedAt` / `priceLevel`, `MenuItem.searchText`, the
 * `PriceChange` log and the physical-menu sync state up to date.
 */
import {
  Prisma,
  itemSearchText,
  prisma,
  readImage,
  readTranslations,
  type ItemOption,
  type ItemVariant,
  type MenuItem,
} from '@ordery/db';
import {
  applyBulkPriceUpdate,
  isMenuActive,
  type BulkPriceInput,
  type ItemCreateInput,
  type ItemUpdateInput,
  type OptionInput,
  type VariantInput,
} from '@ordery/shared';
import { assertPlanLimit, getVenuePlan } from '../plan';
import { ApiError } from '../errors';
import { markPhysicalMenusOutOfSync } from '../physical-menu-sync';
import { recordPriceChanges, touchVenueMenu, type Db, type PriceChangeRow } from './common';

// ── DTOs ─────────────────────────────────────────────────────────────────────

type ItemWithChildren = MenuItem & { variants: ItemVariant[]; options: ItemOption[] };

function cleanTranslations(json: unknown) {
  const t = readTranslations(json);
  return { fr: t.fr ?? '', ar: t.ar ?? null, en: t.en ?? null };
}

export function toVariantDto(v: ItemVariant) {
  return {
    id: v.id,
    name: v.name,
    nameAr: v.nameAr,
    nameEn: v.nameEn,
    priceMillimes: v.priceMillimes,
    order: v.order,
  };
}

export function toOptionDto(o: ItemOption) {
  return {
    id: o.id,
    group: o.group,
    groupAr: o.groupAr,
    groupEn: o.groupEn,
    name: o.name,
    nameAr: o.nameAr,
    nameEn: o.nameEn,
    extraMillimes: o.extraMillimes,
    maxSelectable: o.maxSelectable,
    order: o.order,
  };
}

export function toItemDto(item: ItemWithChildren) {
  const description = item.description ? readTranslations(item.description) : null;
  return {
    id: item.id,
    sectionId: item.sectionId,
    name: cleanTranslations(item.name),
    description:
      description && (description.fr || description.ar || description.en)
        ? { fr: description.fr || null, ar: description.ar ?? null, en: description.en ?? null }
        : null,
    priceMillimes: item.priceMillimes,
    photo: readImage(item.photo),
    tags: item.tags,
    allergens: item.allergens,
    available: item.available,
    order: item.order,
    variants: [...item.variants].sort((a, b) => a.order - b.order).map(toVariantDto),
    options: [...item.options].sort((a, b) => a.order - b.order).map(toOptionDto),
    updatedAt: item.updatedAt,
  };
}

export type BizItemDto = ReturnType<typeof toItemDto>;

const itemInclude = { variants: true, options: true } as const;

/** Full editor tree of a venue: menus → sections → items (+ variants / options) and plan usage. */
export async function loadMenuTree(venueId: string, at: Date) {
  const [venue, menus, plan] = await Promise.all([
    prisma.venue.findUniqueOrThrow({
      where: { id: venueId },
      select: { id: true, menuUpdatedAt: true },
    }),
    prisma.menu.findMany({
      where: { venueId },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      include: {
        sections: {
          orderBy: [{ order: 'asc' }, { id: 'asc' }],
          include: {
            items: { orderBy: [{ order: 'asc' }, { createdAt: 'asc' }], include: itemInclude },
          },
        },
      },
    }),
    getVenuePlan(venueId),
  ]);
  const itemCount = menus.reduce(
    (n, m) => n + m.sections.reduce((k, s) => k + s.items.length, 0),
    0,
  );
  return {
    venueId: venue.id,
    updatedAt: venue.menuUpdatedAt,
    usage: {
      menus: { count: menus.length, limit: plan.limits.menus },
      items: { count: itemCount, limit: plan.limits.items },
    },
    menus: menus.map((m) => ({
      id: m.id,
      name: m.name,
      isDefault: m.isDefault,
      activeFrom: m.activeFrom,
      activeTo: m.activeTo,
      activeNow: isMenuActive(m.activeFrom, m.activeTo, at),
      order: m.order,
      sections: m.sections.map((s) => ({
        id: s.id,
        menuId: s.menuId,
        name: cleanTranslations(s.name),
        order: s.order,
        items: s.items.map(toItemDto),
      })),
    })),
  };
}

export async function loadItem(itemId: string, db: Db = prisma): Promise<BizItemDto> {
  const item = await db.menuItem.findUniqueOrThrow({ where: { id: itemId }, include: itemInclude });
  return toItemDto(item);
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function translationsJson(value: { fr?: string | null; ar?: string | null; en?: string | null }) {
  const out: Record<string, string> = {};
  for (const key of ['fr', 'ar', 'en'] as const) {
    const v = value[key];
    if (typeof v === 'string' && v.trim() !== '') out[key] = v.trim();
  }
  return out;
}

function descriptionJson(value: ItemCreateInput['description']) {
  if (!value) return Prisma.DbNull;
  const json = translationsJson(value);
  return Object.keys(json).length > 0 ? json : Prisma.DbNull;
}

/** Section of the venue or a 404 (prevents moving items into another venue's menu). */
export async function sectionOfVenue(sectionId: string, venueId: string, db: Db = prisma) {
  const section = await db.menuSection.findFirst({
    where: { id: sectionId, menu: { venueId } },
    select: { id: true, menuId: true },
  });
  if (!section)
    throw new ApiError('NOT_FOUND', 'Section not found', { details: { field: 'sectionId' } });
  return section;
}

function variantRows(itemId: string, variants: readonly VariantInput[]) {
  return variants.map((v, order) => ({
    itemId,
    name: v.name,
    nameAr: v.nameAr ?? null,
    nameEn: v.nameEn ?? null,
    priceMillimes: v.priceMillimes,
    order,
  }));
}

function optionRows(itemId: string, options: readonly OptionInput[]) {
  return options.map((o, order) => ({
    itemId,
    group: o.group,
    groupAr: o.groupAr ?? null,
    groupEn: o.groupEn ?? null,
    name: o.name,
    nameAr: o.nameAr ?? null,
    nameEn: o.nameEn ?? null,
    extraMillimes: o.extraMillimes,
    maxSelectable: o.maxSelectable,
    order,
  }));
}

// ── Items ────────────────────────────────────────────────────────────────────

/** Creates an item at the end of its section (plan limit enforced). */
export async function createItem(
  venueId: string,
  businessId: string,
  input: ItemCreateInput,
  at: Date,
) {
  return prisma.$transaction(async (tx) => {
    await sectionOfVenue(input.sectionId, venueId, tx);
    await assertPlanLimit(businessId, 'items', { venueId, db: tx });
    const order = await tx.menuItem.count({ where: { sectionId: input.sectionId } });
    const name = translationsJson(input.name);
    const item = await tx.menuItem.create({
      data: {
        sectionId: input.sectionId,
        name,
        description: descriptionJson(input.description),
        priceMillimes: input.priceMillimes,
        photo: input.photo ?? Prisma.DbNull,
        tags: [...new Set(input.tags)],
        allergens: [...new Set(input.allergens)],
        available: input.available,
        soldOutAt: input.available ? null : at,
        order,
        searchText: itemSearchText(name),
        createdAt: at,
      },
    });
    if (input.variants.length > 0)
      await tx.itemVariant.createMany({ data: variantRows(item.id, input.variants) });
    if (input.options.length > 0)
      await tx.itemOption.createMany({ data: optionRows(item.id, input.options) });
    await touchVenueMenu(venueId, at, tx);
    await markPhysicalMenusOutOfSync({ venueId, itemIds: [item.id] }, { db: tx });
    return loadItem(item.id, tx);
  });
}

/**
 * Updates an item. Price changes (base price and variants) are logged and flag physical menus;
 * `variants` / `options`, when sent, replace the item's lists (matched by id, missing ones deleted).
 */
export async function updateItem(
  venueId: string,
  itemId: string,
  input: ItemUpdateInput,
  userId: string | null,
  at: Date,
) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.menuItem.findUniqueOrThrow({
      where: { id: itemId },
      include: itemInclude,
    });
    if (input.sectionId && input.sectionId !== before.sectionId)
      await sectionOfVenue(input.sectionId, venueId, tx);
    const priceRows: PriceChangeRow[] = [];
    if (input.priceMillimes !== undefined && input.priceMillimes !== before.priceMillimes) {
      priceRows.push({
        itemId,
        oldMillimes: before.priceMillimes,
        newMillimes: input.priceMillimes,
      });
    }
    const name = input.name ? translationsJson(input.name) : undefined;
    const moving = input.sectionId !== undefined && input.sectionId !== before.sectionId;
    await tx.menuItem.update({
      where: { id: itemId },
      data: {
        ...(name ? { name, searchText: itemSearchText(name) } : {}),
        ...(input.description !== undefined
          ? { description: descriptionJson(input.description) }
          : {}),
        ...(input.priceMillimes !== undefined ? { priceMillimes: input.priceMillimes } : {}),
        ...(input.photo !== undefined ? { photo: input.photo ?? Prisma.DbNull } : {}),
        ...(input.tags !== undefined ? { tags: [...new Set(input.tags)] } : {}),
        ...(input.allergens !== undefined ? { allergens: [...new Set(input.allergens)] } : {}),
        // Saving the form of an item that is already sold out keeps the original time.
        ...(input.available !== undefined && input.available !== before.available
          ? availabilityData(input.available, at)
          : {}),
        ...(moving
          ? {
              sectionId: input.sectionId,
              order: await tx.menuItem.count({ where: { sectionId: input.sectionId } }),
            }
          : {}),
      },
    });

    if (input.variants) {
      const existing = new Map(before.variants.map((v) => [v.id, v]));
      const keep = new Set<string>();
      for (const [order, v] of input.variants.entries()) {
        const current = v.id ? existing.get(v.id) : undefined;
        if (current) {
          keep.add(current.id);
          if (current.priceMillimes !== v.priceMillimes) {
            priceRows.push({
              itemId,
              variantId: current.id,
              oldMillimes: current.priceMillimes,
              newMillimes: v.priceMillimes,
            });
          }
          await tx.itemVariant.update({
            where: { id: current.id },
            data: {
              name: v.name,
              nameAr: v.nameAr ?? null,
              nameEn: v.nameEn ?? null,
              priceMillimes: v.priceMillimes,
              order,
            },
          });
        } else {
          await tx.itemVariant.create({ data: { ...variantRows(itemId, [v])[0]!, order } });
        }
      }
      const removed = before.variants.filter((v) => !keep.has(v.id)).map((v) => v.id);
      if (removed.length > 0) await tx.itemVariant.deleteMany({ where: { id: { in: removed } } });
    }

    if (input.options) {
      const existing = new Map(before.options.map((o) => [o.id, o]));
      const keep = new Set<string>();
      for (const [order, o] of input.options.entries()) {
        const current = o.id ? existing.get(o.id) : undefined;
        const data = { ...optionRows(itemId, [o])[0]!, order };
        if (current) {
          keep.add(current.id);
          await tx.itemOption.update({ where: { id: current.id }, data });
        } else {
          await tx.itemOption.create({ data });
        }
      }
      const removed = before.options.filter((o) => !keep.has(o.id)).map((o) => o.id);
      if (removed.length > 0) await tx.itemOption.deleteMany({ where: { id: { in: removed } } });
    }

    await touchVenueMenu(venueId, at, tx);
    await recordPriceChanges(venueId, priceRows, userId, at, tx);
    const item = await loadItem(itemId, tx);
    return { item, before: toItemDto(before), priceChanges: priceRows.length };
  });
}

export async function deleteItem(venueId: string, itemId: string, at: Date) {
  await prisma.$transaction(async (tx) => {
    const item = await tx.menuItem.delete({ where: { id: itemId } });
    // Close the gap in the section order.
    await tx.menuItem.updateMany({
      where: { sectionId: item.sectionId, order: { gt: item.order } },
      data: { order: { decrement: 1 } },
    });
    await touchVenueMenu(venueId, at, tx);
    await markPhysicalMenusOutOfSync({ venueId, itemIds: [itemId] }, { db: tx });
  });
}

/** Single price edit (inline editor). */
export async function setItemPrice(
  venueId: string,
  itemId: string,
  priceMillimes: number,
  userId: string | null,
  at: Date,
) {
  return updateItem(venueId, itemId, { priceMillimes }, userId, at);
}

// ── Variants & options (one at a time) ───────────────────────────────────────

export async function createVariant(
  venueId: string,
  itemId: string,
  input: VariantInput,
  userId: string | null,
  at: Date,
) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.itemVariant.count({ where: { itemId } });
    if (order >= 10)
      throw new ApiError('CONFLICT', 'An item can have up to 10 variants', {
        details: { limit: 10 },
      });
    const variant = await tx.itemVariant.create({
      data: { ...variantRows(itemId, [input])[0]!, order },
    });
    await touchVenueMenu(venueId, at, tx);
    await recordPriceChanges(venueId, [], userId, at, tx); // layout of physical menus may change
    return toVariantDto(variant);
  });
}

export async function updateVariant(
  venueId: string,
  variantId: string,
  input: Partial<VariantInput>,
  userId: string | null,
  at: Date,
) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.itemVariant.findUniqueOrThrow({ where: { id: variantId } });
    const variant = await tx.itemVariant.update({
      where: { id: variantId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.nameAr !== undefined ? { nameAr: input.nameAr ?? null } : {}),
        ...(input.nameEn !== undefined ? { nameEn: input.nameEn ?? null } : {}),
        ...(input.priceMillimes !== undefined ? { priceMillimes: input.priceMillimes } : {}),
      },
    });
    await touchVenueMenu(venueId, at, tx);
    await recordPriceChanges(
      venueId,
      input.priceMillimes !== undefined
        ? [
            {
              itemId: before.itemId,
              variantId,
              oldMillimes: before.priceMillimes,
              newMillimes: input.priceMillimes,
            },
          ]
        : [],
      userId,
      at,
      tx,
    );
    return toVariantDto(variant);
  });
}

export async function deleteVariant(venueId: string, variantId: string, at: Date) {
  await prisma.$transaction(async (tx) => {
    await tx.itemVariant.delete({ where: { id: variantId } });
    await touchVenueMenu(venueId, at, tx);
    await markPhysicalMenusOutOfSync({ venueId, variantIds: [variantId] }, { db: tx });
  });
}

export async function createOption(venueId: string, itemId: string, input: OptionInput, at: Date) {
  const order = await prisma.itemOption.count({ where: { itemId } });
  if (order >= 40)
    throw new ApiError('CONFLICT', 'An item can have up to 40 options', { details: { limit: 40 } });
  const option = await prisma.itemOption.create({
    data: { ...optionRows(itemId, [input])[0]!, order },
  });
  await touchVenueMenu(venueId, at);
  return toOptionDto(option);
}

export async function updateOption(
  venueId: string,
  optionId: string,
  input: Partial<OptionInput>,
  at: Date,
) {
  const option = await prisma.itemOption.update({
    where: { id: optionId },
    data: {
      ...(input.group !== undefined ? { group: input.group } : {}),
      ...(input.groupAr !== undefined ? { groupAr: input.groupAr ?? null } : {}),
      ...(input.groupEn !== undefined ? { groupEn: input.groupEn ?? null } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.nameAr !== undefined ? { nameAr: input.nameAr ?? null } : {}),
      ...(input.nameEn !== undefined ? { nameEn: input.nameEn ?? null } : {}),
      ...(input.extraMillimes !== undefined ? { extraMillimes: input.extraMillimes } : {}),
      ...(input.maxSelectable !== undefined ? { maxSelectable: input.maxSelectable } : {}),
    },
  });
  await touchVenueMenu(venueId, at);
  return toOptionDto(option);
}

// ── Reordering ───────────────────────────────────────────────────────────────

/**
 * Sets the item order of `sectionId` to `ids`. Ids of items currently in other sections of the
 * same venue are moved into this section (drag across sections).
 */
export async function reorderItems(
  venueId: string,
  sectionId: string,
  ids: readonly string[],
  at: Date,
) {
  if (new Set(ids).size !== ids.length)
    throw new ApiError('BAD_REQUEST', 'Duplicate ids', { details: { field: 'ids' } });
  await prisma.$transaction(async (tx) => {
    await sectionOfVenue(sectionId, venueId, tx);
    const items = await tx.menuItem.findMany({
      where: { id: { in: [...ids] }, section: { menu: { venueId } } },
      select: { id: true, sectionId: true },
    });
    if (items.length !== ids.length)
      throw new ApiError('BAD_REQUEST', 'Unknown item ids', { details: { field: 'ids' } });
    const movedFrom = new Set(
      items.filter((i) => i.sectionId !== sectionId).map((i) => i.sectionId),
    );
    for (const [order, id] of ids.entries()) {
      await tx.menuItem.update({ where: { id }, data: { sectionId, order } });
    }
    // Items of the target section that were not listed keep their relative order, after the listed ones.
    const rest = await tx.menuItem.findMany({
      where: { sectionId, id: { notIn: [...ids] } },
      orderBy: { order: 'asc' },
      select: { id: true },
    });
    for (const [i, row] of rest.entries()) {
      await tx.menuItem.update({ where: { id: row.id }, data: { order: ids.length + i } });
    }
    // Compact the source sections.
    for (const source of movedFrom) {
      const left = await tx.menuItem.findMany({
        where: { sectionId: source },
        orderBy: { order: 'asc' },
        select: { id: true },
      });
      for (const [order, row] of left.entries())
        await tx.menuItem.update({ where: { id: row.id }, data: { order } });
    }
    await touchVenueMenu(venueId, at, tx);
    if (movedFrom.size > 0)
      await markPhysicalMenusOutOfSync({ venueId, itemIds: [...ids] }, { db: tx });
  });
}

// ── Availability ─────────────────────────────────────────────────────────────

/** `available` + `soldOutAt`, always written together (the midnight reset reads the latter). */
export function availabilityData(available: boolean, at: Date) {
  return { available, soldOutAt: available ? null : at };
}

export async function setAvailability(
  itemIds: readonly string[],
  available: boolean,
  at: Date,
  db: Db = prisma,
) {
  const result = await db.menuItem.updateMany({
    where: { id: { in: [...itemIds] } },
    data: availabilityData(available, at),
  });
  return result.count;
}

/** "Everything back in stock": marks every item of the venue available again. */
export async function resetVenueAvailability(venueId: string, db: Db = prisma): Promise<number> {
  const result = await db.menuItem.updateMany({
    where: { section: { menu: { venueId } }, available: false },
    data: { available: true, soldOutAt: null },
  });
  return result.count;
}

// ── Bulk price update ────────────────────────────────────────────────────────

export interface BulkPriceRow {
  itemId: string;
  variantId: string | null;
  name: string;
  oldMillimes: number;
  newMillimes: number;
}

/** Old → new price per item (and variant) for a bulk update. Pure computation, nothing saved. */
export async function computeBulkPrice(
  venueId: string,
  input: BulkPriceInput,
  db: Db = prisma,
): Promise<BulkPriceRow[]> {
  const items = await db.menuItem.findMany({
    where: { id: { in: input.itemIds }, section: { menu: { venueId } } },
    include: {
      variants: { orderBy: { order: 'asc' } },
      section: { select: { order: true, menu: { select: { order: true } } } },
    },
  });
  if (items.length !== new Set(input.itemIds).size) {
    throw new ApiError('BAD_REQUEST', 'Some items do not belong to this venue', {
      details: { field: 'itemIds' },
    });
  }
  const rule = { mode: input.mode, value: input.value, roundTo: input.roundTo ?? undefined };
  const position = new Map(input.itemIds.map((id, i) => [id, i]));
  items.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
  const rows: BulkPriceRow[] = [];
  for (const item of items) {
    const name = readTranslations(item.name).fr ?? '';
    rows.push({
      itemId: item.id,
      variantId: null,
      name,
      oldMillimes: item.priceMillimes,
      newMillimes: applyBulkPriceUpdate(item.priceMillimes, rule),
    });
    if (input.includeVariants) {
      for (const v of item.variants) {
        rows.push({
          itemId: item.id,
          variantId: v.id,
          name: `${name} — ${v.name}`,
          oldMillimes: v.priceMillimes,
          newMillimes: applyBulkPriceUpdate(v.priceMillimes, rule),
        });
      }
    }
  }
  return rows;
}

/** Preview (`input.preview`) or apply a bulk price update. */
export async function bulkPriceUpdate(
  venueId: string,
  input: BulkPriceInput,
  userId: string | null,
  at: Date,
) {
  if (input.preview) {
    const rows = await computeBulkPrice(venueId, input);
    return {
      preview: true,
      rows,
      changed: rows.filter((r) => r.oldMillimes !== r.newMillimes).length,
      physicalMenusAffected: 0,
    };
  }
  return prisma.$transaction(
    async (tx) => {
      const rows = await computeBulkPrice(venueId, input, tx);
      for (const row of rows) {
        if (row.oldMillimes === row.newMillimes) continue;
        if (row.variantId)
          await tx.itemVariant.update({
            where: { id: row.variantId },
            data: { priceMillimes: row.newMillimes },
          });
        else
          await tx.menuItem.update({
            where: { id: row.itemId },
            data: { priceMillimes: row.newMillimes },
          });
      }
      await touchVenueMenu(venueId, at, tx);
      const { sync } = await recordPriceChanges(venueId, rows, userId, at, tx);
      return {
        preview: false,
        rows,
        changed: rows.filter((r) => r.oldMillimes !== r.newMillimes).length,
        physicalMenusAffected: sync.affected,
      };
    },
    { timeout: 30_000 },
  );
}
