/**
 * "Order again": turns a past order into cart lines that can be ordered now. Everything is
 * re-validated against today's menu (still on it, available, menu window, size, options and their
 * limits) and re-priced; what differs from the original order is reported so the customer is told.
 * Nothing is written: the customer still reviews the cart and checks out through `POST /orders`.
 */
import { prisma, readOrderOptions, readTranslations } from '@ordery/db';
import {
  ORDER_MAX_QTY_PER_ITEM,
  isMenuActive,
  optionGroupMax,
  sumMillimes,
  type ReorderChange,
  type ReorderLine,
  type ReorderResponse,
  type TimeHM,
  type Translations,
} from '@ordery/shared';
import { ApiError } from '../errors';
import { loadCatalog } from './create';
import type { OrderRow } from './dto';
import type { CatalogItem, CatalogOption } from './pricing';

type PastLine = Pick<
  OrderRow['items'][number],
  'itemId' | 'variantId' | 'nameSnapshot' | 'nameTranslations' | 'options' | 'unitMillimes' | 'qty' | 'note'
>;

const named = (o: { name: string; nameAr?: string | null; nameEn?: string | null }): Translations => ({
  fr: o.name,
  ar: o.nameAr ?? null,
  en: o.nameEn ?? null,
});

/** Same item, size, options and note: one cart line. */
const sameLine = (a: ReorderLine, b: ReorderLine) =>
  a.itemId === b.itemId &&
  a.variant?.id === b.variant?.id &&
  (a.note ?? '').toLowerCase() === (b.note ?? '').toLowerCase() &&
  a.options.map((o) => o.id).sort().join() === b.options.map((o) => o.id).sort().join();

/** Pure: past lines + today's catalog → orderable lines and the list of differences. */
export function planReorder(
  past: readonly PastLine[],
  catalog: ReadonlyMap<string, CatalogItem>,
  now: Date,
): Pick<ReorderResponse, 'lines' | 'changes'> {
  const lines: ReorderLine[] = [];
  const changes: ReorderChange[] = [];

  for (const line of past) {
    const snapshot: Translations = { ...readTranslations(line.nameTranslations) };
    snapshot.fr ??= line.nameSnapshot;

    const item = line.itemId ? catalog.get(line.itemId) : undefined;
    if (!item) {
      changes.push({ code: 'removed', item: snapshot });
      continue;
    }
    const name = readTranslations(item.name);
    if (!item.available) {
      changes.push({ code: 'sold_out', item: name });
      continue;
    }
    if (!isMenuActive(item.menuActiveFrom as TimeHM | null, item.menuActiveTo as TimeHM | null, now)) {
      changes.push({
        code: 'menu_not_active',
        item: name,
        ...(item.menuActiveFrom ? { activeFrom: item.menuActiveFrom } : {}),
        ...(item.menuActiveTo ? { activeTo: item.menuActiveTo } : {}),
      });
      continue;
    }
    // A deleted size leaves `variantId` empty. An item that got sizes since then needs a choice too.
    const variant = item.variants.find((v) => v.id === line.variantId) ?? null;
    if (!variant && (item.variants.length > 0 || line.variantId)) {
      changes.push({ code: 'variant_gone', item: snapshot });
      continue;
    }

    const chosen: CatalogOption[] = [];
    let keptExtrasThen = 0;
    const options = readOrderOptions(line.options);
    for (const old of options) {
      // Orders placed before option ids were stored are matched by their French names.
      const option = item.options.find((o) =>
        old.optionId ? o.id === old.optionId : o.group === old.group && o.name === old.name,
      );
      const inGroup = option ? item.options.filter((o) => o.group === option.group) : [];
      const taken = option ? chosen.filter((o) => o.group === option.group).length : 0;
      if (!option || chosen.includes(option) || taken >= optionGroupMax(inGroup)) {
        changes.push({ code: 'option_removed', item: name, option: named(old) });
        continue;
      }
      chosen.push(option);
      keptExtrasThen += old.extraMillimes;
    }

    const unitMillimes = (variant ?? item).priceMillimes + sumMillimes(chosen.map((o) => o.extraMillimes));
    // Like for like: options that are gone are already reported, they are not a price change.
    const unitThen = line.unitMillimes - sumMillimes(options.map((o) => o.extraMillimes)) + keptExtrasThen;
    if (unitMillimes !== unitThen) {
      changes.push({ code: 'price_changed', item: snapshot, fromMillimes: unitThen, toMillimes: unitMillimes });
    }

    const next: ReorderLine = {
      itemId: item.id,
      name,
      variant: variant
        ? { id: variant.id, name: variant.name, nameAr: variant.nameAr ?? null, nameEn: variant.nameEn ?? null }
        : null,
      options: chosen.map((o) => ({ id: o.id, name: o.name, nameAr: o.nameAr ?? null, nameEn: o.nameEn ?? null })),
      unitMillimes,
      qty: Math.min(ORDER_MAX_QTY_PER_ITEM, line.qty),
      note: line.note?.trim() || null,
    };
    const twin = lines.find((l) => sameLine(l, next));
    if (twin) twin.qty = Math.min(ORDER_MAX_QTY_PER_ITEM, twin.qty + next.qty);
    else lines.push(next);
  }
  return { lines, changes };
}

export async function reorder(order: OrderRow, now: Date): Promise<ReorderResponse> {
  const venue = await prisma.venue.findUnique({
    where: { id: order.venueId },
    select: { id: true, slug: true, name: true, status: true },
  });
  if (!venue || venue.status !== 'published') {
    throw new ApiError('ORDERING_DISABLED', 'This venue does not take orders online', {
      details: { reason: 'not_published' },
    });
  }
  const catalog = await loadCatalog(
    venue.id,
    order.items.flatMap((i) => (i.itemId ? [i.itemId] : [])),
  );
  return {
    venue: { id: venue.id, slug: venue.slug, name: venue.name },
    ...planReorder(order.items, catalog, now),
  };
}
