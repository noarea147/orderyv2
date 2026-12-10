import type { MenuItemDto, OptionDto, VariantDto } from '@tawla/shared';
import { ORDER_MAX_QTY_PER_ITEM, lineTotal, sumMillimes } from '@tawla/shared';

import { STORAGE_KEYS } from './storage';
import { createStore, useStore } from './store';

export interface CartLine {
  /** Stable key: item + variant + sorted options + note. */
  key: string;
  itemId: string;
  name: string;
  variantId: string | null;
  variantName: string | null;
  optionIds: string[];
  optionNames: string[];
  /** Display price per unit (base or variant + option extras). The server recomputes every price. */
  unitMillimes: number;
  qty: number;
  note: string | null;
}

export interface Cart {
  venueId: string | null;
  venueSlug: string | null;
  venueName: string | null;
  lines: CartLine[];
  note: string;
}

export const EMPTY_CART: Cart = { venueId: null, venueSlug: null, venueName: null, lines: [], note: '' };

/** Unit price of an item with a variant and options (pure, integer millimes). */
export function unitPrice(
  item: Pick<MenuItemDto, 'priceMillimes'>,
  variant: Pick<VariantDto, 'priceMillimes'> | null | undefined,
  options: Pick<OptionDto, 'extraMillimes'>[],
): number {
  const base = variant ? variant.priceMillimes : item.priceMillimes;
  return base + sumMillimes(options.map((o) => o.extraMillimes));
}

export function lineKey(
  itemId: string,
  variantId: string | null,
  optionIds: string[],
  note: string | null,
): string {
  return [itemId, variantId ?? '-', [...optionIds].sort().join('+'), (note ?? '').trim()].join('|');
}

export function cartTotal(lines: Pick<CartLine, 'unitMillimes' | 'qty'>[]): number {
  return sumMillimes(lines.map((l) => lineTotal(l.unitMillimes, l.qty)));
}

export function cartCount(lines: Pick<CartLine, 'qty'>[]): number {
  return lines.reduce((n, l) => n + l.qty, 0);
}

/** Add a line (merging identical ones). Returns a new cart; starts a new cart for another venue. */
export function addLine(
  cart: Cart,
  venue: { id: string; slug: string; name: string },
  line: Omit<CartLine, 'key'>,
): Cart {
  const base = cart.venueId === venue.id ? cart : { ...EMPTY_CART };
  const key = lineKey(line.itemId, line.variantId, line.optionIds, line.note);
  const existing = base.lines.find((l) => l.key === key);
  const lines = existing
    ? base.lines.map((l) =>
        l.key === key ? { ...l, qty: Math.min(ORDER_MAX_QTY_PER_ITEM, l.qty + line.qty) } : l,
      )
    : [...base.lines, { ...line, key }];
  return { ...base, venueId: venue.id, venueSlug: venue.slug, venueName: venue.name, lines };
}

export function setLineQty(cart: Cart, key: string, qty: number): Cart {
  const lines =
    qty <= 0
      ? cart.lines.filter((l) => l.key !== key)
      : cart.lines.map((l) =>
          l.key === key ? { ...l, qty: Math.min(ORDER_MAX_QTY_PER_ITEM, qty) } : l,
        );
  return lines.length ? { ...cart, lines } : { ...EMPTY_CART };
}

export const cartStore = createStore<Cart>(EMPTY_CART, STORAGE_KEYS.cart);

export function useCart(): Cart {
  return useStore(cartStore);
}
