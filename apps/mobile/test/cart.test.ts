import { EMPTY_CART, addLine, cartCount, cartFromReorder, cartTotal, lineKey, setLineQty, unitPrice } from '@/lib/cart';
import { pickupSlots } from '@/lib/orders';
import { orderingModes } from '@/lib/venue';

const venue = { id: 'v1', slug: 'cafe', name: 'Café' };
const line = {
  itemId: 'i1',
  name: 'Capucin',
  variantId: null,
  variantName: null,
  optionIds: [],
  optionNames: [],
  unitMillimes: 2500,
  qty: 1,
  note: null,
};

describe('cart math (integer millimes)', () => {
  it('prices a line from the variant and the option extras', () => {
    expect(unitPrice({ priceMillimes: 3000 }, null, [])).toBe(3000);
    expect(unitPrice({ priceMillimes: 3000 }, { priceMillimes: 4500 }, [{ extraMillimes: 500 }, { extraMillimes: 800 }])).toBe(5800);
  });

  it('sums lines × quantities without floats', () => {
    let cart = addLine(EMPTY_CART, venue, { ...line, qty: 2 });
    cart = addLine(cart, venue, { ...line, itemId: 'i2', name: 'Thé', unitMillimes: 1800, qty: 3 });
    expect(cartTotal(cart.lines)).toBe(2 * 2500 + 3 * 1800);
    expect(Number.isInteger(cartTotal(cart.lines))).toBe(true);
    expect(cartCount(cart.lines)).toBe(5);
  });

  it('merges identical lines (options in any order) and keeps different notes apart', () => {
    let cart = addLine(EMPTY_CART, venue, { ...line, optionIds: ['a', 'b'] });
    cart = addLine(cart, venue, { ...line, optionIds: ['b', 'a'] });
    cart = addLine(cart, venue, { ...line, note: 'sans sucre' });
    expect(cart.lines).toHaveLength(2);
    expect(cart.lines[0]?.qty).toBe(2);
    expect(lineKey('i1', null, ['b', 'a'], null)).toBe(lineKey('i1', null, ['a', 'b'], ''));
  });

  it('caps quantities at 20 and removes a line at 0', () => {
    let cart = addLine(EMPTY_CART, venue, { ...line, qty: 15 });
    cart = addLine(cart, venue, { ...line, qty: 10 });
    expect(cart.lines[0]?.qty).toBe(20);
    const key = cart.lines[0]?.key as string;
    expect(setLineQty(cart, key, 0)).toEqual(EMPTY_CART);
  });

  it('starts a new cart when ordering from another venue', () => {
    const cart = addLine(addLine(EMPTY_CART, venue, line), { id: 'v2', slug: 'b', name: 'B' }, line);
    expect(cart.venueId).toBe('v2');
    expect(cart.lines).toHaveLength(1);
  });

  it('offers 15-minute pickup slots after the prep time', () => {
    const now = new Date('2026-12-10T10:07:00.000Z');
    const slots = pickupSlots(now, 15, 3);
    expect(slots.map((s) => s.toISOString())).toEqual([
      '2026-12-10T10:30:00.000Z',
      '2026-12-10T10:45:00.000Z',
      '2026-12-10T11:00:00.000Z',
    ]);
  });

  it('allows dine-in only with a table QR of the same venue', () => {
    const v = { id: 'v1', ordering: { enabled: true, dineIn: true, pickup: false, minOrderMillimes: 0, pickupPrepMinutes: 15, taxServiceNote: null } };
    const table = { venueId: 'v1', table: { id: 't', label: 'T12', zone: 'Terrasse' }, dineInEnabled: true };
    expect(orderingModes(v, null)).toEqual([]);
    expect(orderingModes(v, table)).toEqual(['dine_in']);
    expect(orderingModes(v, { ...table, venueId: 'other' })).toEqual([]);
    expect(orderingModes({ ...v, ordering: { ...v.ordering, pickup: true } }, null)).toEqual(['pickup']);
    expect(orderingModes({ ...v, ordering: { ...v.ordering, enabled: false } }, table)).toEqual([]);
  });
});

describe('"Order again"', () => {
  it('builds a new cart from the lines the server re-validated, in the app language', () => {
    const changes = [{ code: 'sold_out' as const, item: { fr: 'Ojja' } }];
    const cart = cartFromReorder(
      {
        venue,
        changes,
        lines: [
          {
            itemId: 'i1',
            name: { fr: 'Café au lait', ar: 'قهوة بالحليب' },
            variant: { id: 'v2', name: 'Grand', nameAr: 'كبير', nameEn: null },
            options: [{ id: 'o1', name: 'Avoine', nameAr: null, nameEn: 'Oat' }],
            unitMillimes: 5500,
            qty: 2,
            note: null,
          },
        ],
      },
      'ar',
    );
    expect(cart).toMatchObject({ venueId: 'v1', venueSlug: 'cafe', venueName: 'Café', changes, note: '' });
    expect(cart.lines).toEqual([
      {
        key: lineKey('i1', 'v2', ['o1'], null),
        itemId: 'i1',
        name: 'قهوة بالحليب',
        variantId: 'v2',
        variantName: 'كبير',
        optionIds: ['o1'],
        optionNames: ['Avoine'],
        unitMillimes: 5500,
        qty: 2,
        note: null,
      },
    ]);
    expect(cartTotal(cart.lines)).toBe(11000);
  });
});
