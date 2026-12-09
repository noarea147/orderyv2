import { describe, expect, it } from 'vitest';
import {
  analyticsBatchSchema,
  areaScopeSchema,
  bannerCreateSchema,
  boostCreateSchema,
  boostQuoteSchema,
  bulkPriceSchema,
  errorBody,
  errorEnvelopeSchema,
  eventCreateSchema,
  formatTunisianPhone,
  itemCreateSchema,
  menuCreateSchema,
  normalizeTunisianPhone,
  openingRangeSchema,
  orderCreateSchema,
  orderStatusUpdateSchema,
  paginatedSchema,
  paginationQuerySchema,
  phoneSchema,
  physicalMenuCreateSchema,
  physicalMenuPaySchema,
  physicalMenuQuoteSchema,
  pricingConfigSchema,
  reviewUpsertSchema,
  shippingAddressSchema,
  specialHoursSchema,
  staffInviteSchema,
  tableBulkCreateSchema,
  tileCountsSchema,
  venueCardSchema,
  venueCreateSchema,
  venueSearchQuerySchema,
  weeklyHoursSchema,
  DEFAULT_BOOST_PRICING,
  DEFAULT_PHYSICAL_MENU_PRICING,
  emptyTileCounts,
} from '../src';

const QR = 'AbCdEfGhIjKlMnOpQrStUv';

describe('phone (+216)', () => {
  it('accepts Tunisian formats and normalizes to E.164', () => {
    for (const input of [
      '+216 20 123 456',
      '+21620123456',
      '20 123 456',
      '20123456',
      '0021620123456',
      '216 20 123 456',
      '+216-20-123-456',
    ]) {
      expect(phoneSchema.parse(input), input).toBe('+21620123456');
    }
    expect(phoneSchema.parse('+216 71 234 567')).toBe('+21671234567');
    expect(phoneSchema.parse('+216 98 765 432')).toBe('+21698765432');
    expect(formatTunisianPhone('20123456')).toBe('+216 20 123 456');
  });

  it('rejects everything else', () => {
    for (const input of [
      '',
      '123',
      '+33 6 12 34 56 78',
      '+216 10 123 456',
      '+216 20 123 45',
      '+216 20 123 4567',
      'abcdefgh',
      '+216 60 123 456',
    ]) {
      expect(phoneSchema.safeParse(input).success, input).toBe(false);
    }
    expect(normalizeTunisianPhone(null)).toBeNull();
  });
});

describe('pagination & envelope', () => {
  it('pagination defaults and bounds', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.parse({ limit: '10', cursor: 'abc' })).toEqual({
      limit: 10,
      cursor: 'abc',
    });
    expect(paginationQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
    const page = paginatedSchema(venueCardSchema.pick({ id: true }));
    expect(page.parse({ items: [{ id: 'a' }], nextCursor: null })).toEqual({
      items: [{ id: 'a' }],
      nextCursor: null,
    });
  });

  it('error envelope', () => {
    const body = errorBody('PLAN_LIMIT', 'Plan limit reached', { limit: 60 });
    expect(body).toEqual({
      error: { code: 'PLAN_LIMIT', message: 'Plan limit reached', details: { limit: 60 } },
    });
    expect(errorEnvelopeSchema.safeParse(body).success).toBe(true);
    expect(errorBody('NOT_FOUND', 'x')).toEqual({ error: { code: 'NOT_FOUND', message: 'x' } });
  });
});

describe('venue', () => {
  const venue = {
    name: 'Café des Délices',
    types: ['cafe', 'salon_de_the'],
    governorate: 'tunis',
    city: 'Carthage',
    neighborhood: 'Sidi Bou Said',
    address: 'Rue Habib Thameur',
    lat: 36.8707,
    lng: 10.3413,
    phone: '+216 71 234 567',
    amenities: ['wifi', 'sea_view'],
  };

  it('creates a venue', () => {
    const parsed = venueCreateSchema.parse(venue);
    expect(parsed.phone).toBe('+21671234567');
    expect(parsed.amenities).toEqual(['wifi', 'sea_view']);
    expect(venueCreateSchema.parse({ ...venue, phone: '', amenities: undefined })).toMatchObject({
      phone: null,
      amenities: [],
    });
  });

  it('rejects bad input', () => {
    expect(venueCreateSchema.safeParse({ ...venue, types: [] }).success).toBe(false);
    expect(venueCreateSchema.safeParse({ ...venue, types: ['nightclub'] }).success).toBe(false);
    expect(venueCreateSchema.safeParse({ ...venue, governorate: 'paris' }).success).toBe(false);
    expect(venueCreateSchema.safeParse({ ...venue, lat: 136 }).success).toBe(false);
    expect(venueCreateSchema.safeParse({ ...venue, phone: '12345' }).success).toBe(false);
  });

  it('parses the search query string', () => {
    const q = venueSearchQuerySchema.parse({
      lat: '36.83',
      lng: '10.23',
      q: ' matcha ',
      types: 'cafe,brunch',
      amenities: 'wifi',
      openNow: 'true',
      priceLevel: '1,2',
      minRating: '4',
      sort: 'distance',
      limit: '10',
    });
    expect(q).toMatchObject({
      lat: 36.83,
      lng: 10.23,
      radius: 10,
      q: 'matcha',
      types: ['cafe', 'brunch'],
      amenities: ['wifi'],
      openNow: true,
      priceLevel: [1, 2],
      minRating: 4,
      sort: 'distance',
      limit: 10,
    });
    expect(venueSearchQuerySchema.parse({})).toMatchObject({
      sort: 'recommended',
      radius: 10,
      limit: 20,
    });
    expect(venueSearchQuerySchema.safeParse({ types: 'nightclub' }).success).toBe(false);
    expect(venueSearchQuerySchema.safeParse({ sort: 'random' }).success).toBe(false);
    expect(venueSearchQuerySchema.safeParse({ bbox: '36.7,10.1,36.9,10.4' }).success).toBe(true);
  });

  it('hours, special hours, tables, staff', () => {
    expect(
      openingRangeSchema.safeParse({
        weekday: 5,
        opens: '08:00',
        closes: '01:00',
        closesNextDay: true,
      }).success,
    ).toBe(true);
    expect(
      openingRangeSchema.safeParse({ weekday: 5, opens: '08:00', closes: '01:00' }).success,
    ).toBe(false);
    expect(
      openingRangeSchema.safeParse({ weekday: 7, opens: '08:00', closes: '12:00' }).success,
    ).toBe(false);
    expect(
      openingRangeSchema.safeParse({ weekday: 1, opens: '8:00', closes: '12:00' }).success,
    ).toBe(false);
    expect(
      weeklyHoursSchema.parse({ ranges: [{ weekday: 1, opens: '08:00', closes: '23:00' }] })
        .ranges[0]?.closesNextDay,
    ).toBe(false);
    expect(specialHoursSchema.safeParse({ date: '2026-03-20', closed: true }).success).toBe(true);
    expect(specialHoursSchema.safeParse({ date: '2026-03-20', closed: false }).success).toBe(false);
    expect(specialHoursSchema.safeParse({ date: '2026-02-30', closed: true }).success).toBe(false);
    expect(tableBulkCreateSchema.parse({ from: 1, to: 30 })).toMatchObject({
      prefix: 'T',
      from: 1,
      to: 30,
    });
    expect(tableBulkCreateSchema.safeParse({ from: 30, to: 1 }).success).toBe(false);
    expect(staffInviteSchema.safeParse({ role: 'waiter' }).success).toBe(false);
    expect(staffInviteSchema.safeParse({ role: 'waiter', email: 'Sami@Example.com' }).success).toBe(
      true,
    );
    expect(staffInviteSchema.safeParse({ role: 'owner', email: 'a@b.tn' }).success).toBe(false);
  });
});

describe('menu', () => {
  it('menu time window must be complete', () => {
    expect(
      menuCreateSchema.safeParse({ name: 'Breakfast', activeFrom: '07:00', activeTo: '11:00' })
        .success,
    ).toBe(true);
    expect(menuCreateSchema.safeParse({ name: 'Breakfast', activeFrom: '07:00' }).success).toBe(
      false,
    );
    expect(menuCreateSchema.parse({ name: 'Carte' })).toMatchObject({ isDefault: false });
  });

  it('item with variants and options; prices are integer millimes', () => {
    const item = itemCreateSchema.parse({
      sectionId: 's1',
      name: { fr: 'Capucin', ar: 'كابوسان' },
      priceMillimes: 2500,
      tags: ['popular'],
      variants: [
        { name: 'Petit', priceMillimes: 2500 },
        { name: 'Grand', priceMillimes: 3500 },
      ],
      options: [{ group: 'Lait', name: 'Lait d’avoine', extraMillimes: 1000 }],
    });
    expect(item.available).toBe(true);
    expect(item.options[0]).toMatchObject({ maxSelectable: 1, extraMillimes: 1000 });
    expect(
      itemCreateSchema.safeParse({ sectionId: 's1', name: { fr: 'X' }, priceMillimes: 2.5 })
        .success,
    ).toBe(false);
    expect(
      itemCreateSchema.safeParse({ sectionId: 's1', name: { fr: 'X' }, priceMillimes: -100 })
        .success,
    ).toBe(false);
    expect(
      itemCreateSchema.safeParse({ sectionId: 's1', name: { ar: 'قهوة' }, priceMillimes: 100 })
        .success,
    ).toBe(false);
    expect(
      itemCreateSchema.safeParse({
        sectionId: 's1',
        name: { fr: 'X' },
        priceMillimes: 100,
        tags: ['vegan'],
      }).success,
    ).toBe(false);
  });

  it('bulk price update', () => {
    expect(
      bulkPriceSchema.parse({ itemIds: ['a'], mode: 'percent', value: 7.5, roundTo: 100 }),
    ).toMatchObject({ preview: false, includeVariants: true });
    expect(bulkPriceSchema.safeParse({ itemIds: ['a'], mode: 'amount', value: 500 }).success).toBe(
      true,
    );
    expect(bulkPriceSchema.safeParse({ itemIds: ['a'], mode: 'amount', value: 0.5 }).success).toBe(
      false,
    );
    expect(bulkPriceSchema.safeParse({ itemIds: ['a'], mode: 'percent', value: 900 }).success).toBe(
      false,
    );
    expect(bulkPriceSchema.safeParse({ itemIds: [], mode: 'percent', value: 5 }).success).toBe(
      false,
    );
    expect(
      bulkPriceSchema.safeParse({ itemIds: ['a'], mode: 'percent', value: 5, roundTo: 250 })
        .success,
    ).toBe(false);
  });
});

describe('orders, reviews, events', () => {
  const order = {
    venueId: 'v1',
    type: 'dine_in',
    qrToken: QR,
    items: [
      { itemId: 'i1', variantId: 'var1', optionIds: ['o1', 'o2'], qty: 2 },
      { itemId: 'i2', qty: 1 },
    ],
    paymentMethod: 'cash',
    guestName: 'Sami',
    guestPhone: '20 123 456',
  };

  it('order with variant + options', () => {
    const parsed = orderCreateSchema.parse(order);
    expect(parsed.items[1]?.optionIds).toEqual([]);
    expect(parsed.guestPhone).toBe('+21620123456');
    expect(orderCreateSchema.safeParse({ ...order, qrToken: undefined }).success).toBe(false); // dine-in needs a table QR
    expect(
      orderCreateSchema.safeParse({ ...order, type: 'pickup', qrToken: undefined }).success,
    ).toBe(true);
    expect(orderCreateSchema.safeParse({ ...order, items: [] }).success).toBe(false);
    expect(
      orderCreateSchema.safeParse({ ...order, items: [{ itemId: 'i1', qty: 0 }] }).success,
    ).toBe(false);
    expect(orderCreateSchema.safeParse({ ...order, paymentMethod: 'bitcoin' }).success).toBe(false);
    expect(orderCreateSchema.safeParse({ ...order, qrToken: 'sequential-1' }).success).toBe(false);
    // unknown keys such as client-side prices are stripped
    const withPrice = orderCreateSchema.parse({ ...order, totalMillimes: 1 });
    expect('totalMillimes' in withPrice).toBe(false);
  });

  it('status update needs a reason when rejecting', () => {
    expect(orderStatusUpdateSchema.safeParse({ status: 'accepted' }).success).toBe(true);
    expect(orderStatusUpdateSchema.safeParse({ status: 'rejected' }).success).toBe(false);
    expect(
      orderStatusUpdateSchema.safeParse({ status: 'rejected', reason: 'Rupture de stock' }).success,
    ).toBe(true);
  });

  it('review', () => {
    expect(reviewUpsertSchema.parse({ rating: 5 })).toMatchObject({ rating: 5, photos: [] });
    expect(reviewUpsertSchema.safeParse({ rating: 6 }).success).toBe(false);
    expect(reviewUpsertSchema.safeParse({ rating: 4.5 }).success).toBe(false);
    const photo = { thumb: 't', card: 'c', full: 'f' };
    expect(
      reviewUpsertSchema.safeParse({ rating: 4, photos: Array.from({ length: 6 }, () => photo) })
        .success,
    ).toBe(false);
    expect(
      reviewUpsertSchema.safeParse({ rating: 4, food: 5, service: 3, visitDate: '2026-06-01' })
        .success,
    ).toBe(true);
  });

  it('event with RRULE', () => {
    const event = {
      title: 'Soirée Ligue des Champions',
      startsAt: '2026-06-10T19:00:00.000Z',
      endsAt: '2026-06-10T22:00:00.000Z',
      category: 'football_match',
      rrule: 'FREQ=WEEKLY;BYDAY=WE',
    };
    const parsed = eventCreateSchema.parse(event);
    expect(parsed.startsAt).toBeInstanceOf(Date);
    expect(parsed.status).toBe('draft');
    expect(eventCreateSchema.safeParse({ ...event, rrule: 'FREQ=HOURLY' }).success).toBe(false);
    expect(
      eventCreateSchema.safeParse({ ...event, endsAt: '2026-06-10T18:00:00.000Z' }).success,
    ).toBe(false);
    expect(eventCreateSchema.safeParse({ ...event, category: 'karaoke' }).success).toBe(false);
    expect(
      eventCreateSchema.safeParse({ ...event, rrule: null, priceMillimes: 15000 }).success,
    ).toBe(true);
  });
});

describe('boosts, banners, physical menu, analytics', () => {
  const scope = { kind: 'neighborhood', governorate: 'tunis', neighborhood: 'La Marsa' };

  it('area scope', () => {
    expect(areaScopeSchema.safeParse(scope).success).toBe(true);
    expect(areaScopeSchema.safeParse({ kind: 'governorate', governorate: 'sousse' }).success).toBe(
      true,
    );
    expect(areaScopeSchema.safeParse({ kind: 'neighborhood', governorate: 'tunis' }).success).toBe(
      false,
    );
  });

  it('boost quote / create', () => {
    expect(
      boostQuoteSchema.safeParse({ venueId: 'v1', type: 'featured_home', scope, durationDays: 7 })
        .success,
    ).toBe(true);
    expect(
      boostQuoteSchema.safeParse({ venueId: 'v1', type: 'featured_home', scope, durationDays: 5 })
        .success,
    ).toBe(false);
    expect(
      boostQuoteSchema.safeParse({ venueId: 'v1', type: 'event_highlight', scope, durationDays: 7 })
        .success,
    ).toBe(false);
    expect(
      boostQuoteSchema.safeParse({
        venueId: 'v1',
        type: 'event_highlight',
        scope,
        durationDays: 7,
        eventId: 'e1',
      }).success,
    ).toBe(true);
    expect(
      boostCreateSchema.parse({ venueId: 'v1', type: 'top_search', scope, durationDays: 3 }),
    ).toMatchObject({
      paymentMethod: 'konnect',
      useFreeMonthlyBoost: false,
    });
  });

  it('banner', () => {
    const banner = {
      image: { thumb: 't', card: 'c', full: 'f' },
      targetUrl: 'https://example.tn/promo',
      placement: 'home_top',
      scope,
      startsAt: '2026-06-01T00:00:00Z',
      endsAt: '2026-06-15T00:00:00Z',
    };
    expect(bannerCreateSchema.safeParse(banner).success).toBe(true);
    expect(bannerCreateSchema.safeParse({ ...banner, targetUrl: undefined }).success).toBe(false);
    expect(
      bannerCreateSchema.safeParse({ ...banner, endsAt: '2026-05-01T00:00:00Z' }).success,
    ).toBe(false);
  });

  it('physical menu quote / order / pay', () => {
    const cfg = { venueId: 'v1', templateId: 't1', size: 'A2', material: 'pvc_forex', quantity: 1 };
    expect(physicalMenuQuoteSchema.parse(cfg)).toMatchObject({
      language: 'fr',
      priceFormat: 'full',
      headroom: false,
      sectionsIncluded: [],
    });
    expect(physicalMenuQuoteSchema.safeParse({ ...cfg, size: 'custom' }).success).toBe(false);
    expect(
      physicalMenuQuoteSchema.safeParse({
        ...cfg,
        size: 'custom',
        customSizeMm: { width: 600, height: 900 },
      }).success,
    ).toBe(true);
    expect(physicalMenuQuoteSchema.safeParse({ ...cfg, quantity: 0 }).success).toBe(false);
    expect(
      physicalMenuCreateSchema.parse({ ...cfg, language: 'fr_ar', priceFormat: 'short' }),
    ).toMatchObject({
      logoPlacement: 'top_center',
      fontPair: 'cairo_inter',
    });
    const address = {
      recipientName: 'Sami Ben Ali',
      governorate: 'tunis',
      city: 'La Marsa',
      address: '12 rue de la Plage',
      phone: '20123456',
    };
    expect(shippingAddressSchema.parse(address).phone).toBe('+21620123456');
    expect(
      physicalMenuPaySchema.safeParse({ shippingAddress: address, paymentMethod: 'cash' }).success,
    ).toBe(true);
    expect(
      physicalMenuPaySchema.safeParse({
        shippingAddress: { ...address, phone: 'x' },
        paymentMethod: 'cash',
      }).success,
    ).toBe(false);
    expect(tileCountsSchema.safeParse(emptyTileCounts()).success).toBe(true);
    expect(tileCountsSchema.safeParse({ ...emptyTileCounts(), '5': -1 }).success).toBe(false);
  });

  it('analytics batch', () => {
    const ev = {
      venueId: 'v1',
      type: 'qr_scan',
      source: 'qr',
      tableId: 't1',
      meta: { itemId: 'i1' },
    };
    expect(analyticsBatchSchema.safeParse({ events: [ev] }).success).toBe(true);
    expect(analyticsBatchSchema.safeParse({ events: [] }).success).toBe(false);
    expect(
      analyticsBatchSchema.safeParse({ events: [{ ...ev, type: 'page_scroll' }] }).success,
    ).toBe(false);
    expect(
      analyticsBatchSchema.safeParse({ events: Array.from({ length: 51 }, () => ev) }).success,
    ).toBe(false);
  });

  it('the default pricing tables satisfy the admin config schema', () => {
    const cfg = {
      boost: DEFAULT_BOOST_PRICING,
      physicalMenu: {
        tileUnitMillimes: DEFAULT_PHYSICAL_MENU_PRICING.tileUnitMillimes,
        shippingMillimes: DEFAULT_PHYSICAL_MENU_PRICING.shippingMillimes,
        spareKit: DEFAULT_PHYSICAL_MENU_PRICING.spareKit,
        sizeMultiplierPercent: DEFAULT_PHYSICAL_MENU_PRICING.sizeMultiplierPercent,
        materialMultiplierPercent: DEFAULT_PHYSICAL_MENU_PRICING.materialMultiplierPercent,
      },
    };
    expect(pricingConfigSchema.safeParse(cfg).success).toBe(true);
  });
});
