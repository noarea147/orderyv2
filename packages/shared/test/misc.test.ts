import { describe, expect, it } from 'vitest';
import {
  optionGroupMax,
  optionGroups,
  orderErrorNeedsNewKey,
  AMENITIES,
  AMENITY_LABELS,
  APP_NAME,
  boundingBox,
  canTransitionOrder,
  canTransitionPhysicalMenu,
  coarsenCoordinates,
  containsProfanity,
  DEFAULT_LOCALE,
  deepLinks,
  dirOf,
  findNeighborhood,
  findProfanity,
  flattenKeys,
  formatDistance,
  generateQrToken,
  getGovernorateBySlug,
  GOVERNORATES,
  haversineKm,
  haversineMeters,
  idempotencySlotFor,
  interpolate,
  isInTunisia,
  isQrToken,
  isRtl,
  localeFromAcceptLanguage,
  maskProfanity,
  messages,
  NEIGHBORHOODS,
  neighborhoodsOf,
  nextOrderStatus,
  normalizeText,
  ORDER_STATUSES,
  ORDER_STATUS_TRANSITIONS,
  parseOrderyLink,
  PHYSICAL_MENU_STATUSES,
  pickTranslation,
  qrUrl,
  slugify,
  toLocale,
  translate,
  uniqueSlug,
  VENUE_TYPES,
  VENUE_TYPE_LABELS,
  VENUE_TYPE_SLUGS,
  venueTypeFromSlug,
} from '../src';

describe('constants', () => {
  it('APP_NAME is a single constant', () => {
    expect(APP_NAME).toBe('Ordery');
  });

  it('has the 24 governorates with unique codes and slugs, all inside Tunisia', () => {
    expect(GOVERNORATES).toHaveLength(24);
    expect(new Set(GOVERNORATES.map((g) => g.code)).size).toBe(24);
    expect(new Set(GOVERNORATES.map((g) => g.slug)).size).toBe(24);
    for (const g of GOVERNORATES) {
      expect(isInTunisia(g), g.code).toBe(true);
      expect(g.nameAr.length).toBeGreaterThan(1);
      expect(g.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
    expect(getGovernorateBySlug('ben-arous')?.code).toBe('ben_arous');
  });

  it('neighborhood suggestions cover every governorate, with unique slugs', () => {
    expect(new Set(NEIGHBORHOODS.map((n) => n.slug)).size).toBe(NEIGHBORHOODS.length);
    for (const g of GOVERNORATES) expect(neighborhoodsOf(g.code).length, g.code).toBeGreaterThan(0);
    for (const n of NEIGHBORHOODS) {
      expect(isInTunisia(n), n.slug).toBe(true);
      // within 150 km of its governorate center
      const gov = GOVERNORATES.find((g) => g.code === n.governorate);
      expect(gov && haversineKm(gov, n), n.slug).toBeLessThan(150);
    }
    for (const name of ['Lac 1', 'Lac 2', 'La Marsa', 'Sidi Bou Said', 'Menzah', 'Centre-ville']) {
      expect(findNeighborhood('tunis', name), name).toBeDefined();
    }
    expect(findNeighborhood('ariana', 'Ennasr')).toBeDefined();
    expect(findNeighborhood('manouba', 'Manouba')).toBeDefined();
    expect(findNeighborhood('sousse', 'sousse-khezama')?.name).toBe('Sousse Khezama');
  });

  it('catalog labels exist in the three languages', () => {
    for (const t of VENUE_TYPES) {
      expect(
        VENUE_TYPE_LABELS[t].fr && VENUE_TYPE_LABELS[t].ar && VENUE_TYPE_LABELS[t].en,
      ).toBeTruthy();
      expect(venueTypeFromSlug(VENUE_TYPE_SLUGS[t])).toBe(t);
    }
    expect(VENUE_TYPES).toHaveLength(9);
    expect(AMENITIES).toHaveLength(15);
    for (const a of AMENITIES) expect(AMENITY_LABELS[a].ar.length).toBeGreaterThan(0);
  });

  it('order status machine', () => {
    expect(canTransitionOrder('pending', 'accepted')).toBe(true);
    expect(canTransitionOrder('pending', 'rejected')).toBe(true);
    expect(canTransitionOrder('accepted', 'preparing')).toBe(true);
    expect(canTransitionOrder('preparing', 'ready')).toBe(true);
    expect(canTransitionOrder('ready', 'served')).toBe(true);
    expect(canTransitionOrder('pending', 'served')).toBe(false);
    expect(canTransitionOrder('served', 'pending')).toBe(false);
    expect(canTransitionOrder('rejected', 'accepted')).toBe(false);
    expect(canTransitionOrder('accepted', 'rejected')).toBe(false);
    expect(nextOrderStatus('pending')).toBe('accepted');
    expect(nextOrderStatus('ready')).toBe('served');
    expect(nextOrderStatus('served')).toBeNull();
    expect(nextOrderStatus('cancelled')).toBeNull();
    for (const s of ORDER_STATUSES) expect(ORDER_STATUS_TRANSITIONS[s]).toBeDefined();
  });

  it('physical menu status machine follows the spec flow', () => {
    const flow = [
      'draft',
      'proof_ready',
      'approved',
      'paid',
      'in_production',
      'shipped',
      'delivered',
    ] as const;
    for (let i = 0; i < flow.length - 1; i++) {
      const from = flow[i];
      const to = flow[i + 1];
      if (from && to) expect(canTransitionPhysicalMenu(from, to), `${from}→${to}`).toBe(true);
    }
    expect(canTransitionPhysicalMenu('draft', 'paid')).toBe(false);
    expect(canTransitionPhysicalMenu('proof_ready', 'paid')).toBe(false);
    expect(canTransitionPhysicalMenu('delivered', 'shipped')).toBe(false);
    expect(canTransitionPhysicalMenu('shipped', 'cancelled')).toBe(false);
    expect(PHYSICAL_MENU_STATUSES).toHaveLength(8);
  });
});

describe('geo', () => {
  const lac1 = { lat: 36.8325, lng: 10.2335 };
  const marsa = { lat: 36.8782, lng: 10.3247 };

  it('haversine', () => {
    expect(haversineMeters(lac1, lac1)).toBe(0);
    const km = haversineKm(lac1, marsa);
    expect(km).toBeGreaterThan(9);
    expect(km).toBeLessThan(10.5);
    // Tunis → Sousse ≈ 115 km
    expect(haversineKm({ lat: 36.8065, lng: 10.1815 }, { lat: 35.8256, lng: 10.6369 })).toBeCloseTo(
      116.5,
      0,
    );
  });

  it('coarsens coordinates to ~1 km', () => {
    const c = coarsenCoordinates({ lat: 36.832547, lng: 10.233519 });
    expect(c).toEqual({ lat: 36.83, lng: 10.23 });
    expect(haversineKm(c, { lat: 36.832547, lng: 10.233519 })).toBeLessThan(1.1);
  });

  it('formats distances per locale', () => {
    expect(formatDistance(347)).toBe('350 m');
    expect(formatDistance(4)).toBe('10 m');
    expect(formatDistance(1240, 'fr')).toBe('1,2 km');
    expect(formatDistance(1240, 'en')).toBe('1.2 km');
    expect(formatDistance(14800, 'fr')).toBe('15 km');
    expect(formatDistance(1240, 'ar')).toBe('1,2 كم');
    expect(formatDistance(-1)).toBe('');
  });

  it('boundingBox contains points within the radius', () => {
    const box = boundingBox(lac1, 10);
    expect(marsa.lat).toBeGreaterThan(box.minLat);
    expect(marsa.lat).toBeLessThan(box.maxLat);
    expect(marsa.lng).toBeLessThan(box.maxLng);
    expect(box.maxLat - box.minLat).toBeCloseTo(0.18, 1);
  });
});

describe('option groups', () => {
  const option = (id: string, group: string, maxSelectable: number) => ({ id, group, maxSelectable });

  it('keeps the display order and limits a group by its largest maxSelectable, not the first one', () => {
    const groups = optionGroups([
      option('a', 'Suppléments', 1),
      option('b', 'Lait', 1),
      option('c', 'Suppléments', 3),
    ]);
    expect(groups.map((g) => [g.group, g.max, g.options.map((o) => o.id)])).toEqual([
      ['Suppléments', 3, ['a', 'c']],
      ['Lait', 1, ['b']],
    ]);
  });

  it('always lets one option be picked', () => {
    expect(optionGroupMax([{ maxSelectable: 0 }])).toBe(1);
    expect(optionGroupMax([])).toBe(1);
    expect(optionGroups([])).toEqual([]);
  });
});

describe('text', () => {
  it('normalizes accents and Arabic variants', () => {
    expect(normalizeText('  Café Délices ')).toBe('cafe delices');
    expect(normalizeText('قَهْوَة')).toBe('قهوه');
    expect(normalizeText('أريانة')).toBe('اريانه');
  });

  it('slugify / uniqueSlug', async () => {
    expect(slugify('Café des Délices — La Marsa')).toBe('cafe-des-delices-la-marsa');
    expect(slugify("L'Étoile du Nord")).toBe('letoile-du-nord');
    expect(slugify('مقهى')).toBe('');
    const taken = new Set(['cafe-x', 'cafe-x-2']);
    expect(await uniqueSlug('Café X', (s) => taken.has(s))).toBe('cafe-x-3');
    expect(await uniqueSlug('مقهى', () => false)).toBe('venue');
  });
});

describe('profanity', () => {
  it('lets normal reviews through (FR / AR / EN / Derja)', () => {
    for (const ok of [
      'Très bon café, service rapide et terrasse agréable.',
      'Best capucin in La Marsa! The classic brunch was perfect.',
      'قهوة ممتازة وخدمة سريعة، المكان نظيف',
      'El kahwa bnina barcha w el service behi',
      'Le cocktail passion est top, assiette généreuse',
      'A quick bite before the match, nice associates',
      '',
    ]) {
      expect(findProfanity(ok), ok).toEqual([]);
    }
    expect(containsProfanity(null)).toBe(false);
  });

  it('catches profanity in each language, including masked spellings', () => {
    for (const bad of [
      'Service de merde',
      'MERDE!!!',
      'm3rde',
      'meeerde',
      'This place is shit',
      'what a f.u.c.k.i.n.g joke',
      'sh!t coffee',
      'nique ta mère le serveur',
      'serveur 7mar',
      'ya3tik 3asba',
      'خدمة زبي',
      'صاحب المحل حمار',
    ]) {
      expect(containsProfanity(bad), bad).toBe(true);
    }
  });

  it('masks offending words', () => {
    expect(maskProfanity('Service de merde, vraiment')).toBe('Service de m****, vraiment');
    expect(maskProfanity('Très bon café')).toBe('Très bon café');
  });
});

describe('qr', () => {
  it('generates random 22-char URL-safe tokens', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const t = generateQrToken();
      expect(t).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(isQrToken(t)).toBe(true);
      tokens.add(t);
    }
    expect(tokens.size).toBe(500);
    expect(isQrToken('short')).toBe(false);
    expect(isQrToken('a'.repeat(21) + '!')).toBe(false);
    expect(isQrToken(42)).toBe(false);
  });

  it('builds and parses links', () => {
    const token = 'AbCdEfGhIjKlMnOpQrStUv';
    expect(qrUrl('https://ordery.app/', token)).toBe(`https://ordery.app/q/${token}`);
    expect(deepLinks.qr(token)).toBe(`ordery://q/${token}`);
    expect(deepLinks.venue('cafe-x')).toBe('ordery://venue/cafe-x');
    expect(parseOrderyLink(`https://ordery.app/q/${token}`)).toEqual({ kind: 'qr', qrToken: token });
    expect(parseOrderyLink(`http://localhost:3000/q/${token}?src=print`)).toEqual({
      kind: 'qr',
      qrToken: token,
    });
    expect(parseOrderyLink(`https://ordery.app/ar/q/${token}`)).toEqual({
      kind: 'qr',
      qrToken: token,
    });
    expect(parseOrderyLink(`ordery://q/${token}`)).toEqual({ kind: 'qr', qrToken: token });
    expect(parseOrderyLink('ordery://venue/cafe-x')).toEqual({ kind: 'venue', slug: 'cafe-x' });
    expect(parseOrderyLink('https://ordery.app/v/cafe-x')).toEqual({ kind: 'venue', slug: 'cafe-x' });
    expect(parseOrderyLink('https://ordery.app/q/tooshort')).toBeNull();
    expect(parseOrderyLink('https://example.com/menu.pdf')).toBeNull();
    expect(parseOrderyLink('WIFI:S:cafe;T:WPA;P:secret;;')).toBeNull();
  });
});

describe('i18n', () => {
  it('fr / ar / en catalogs have exactly the same keys', () => {
    const fr = flattenKeys(messages.fr).sort();
    const ar = flattenKeys(messages.ar).sort();
    const en = flattenKeys(messages.en).sort();
    expect(fr.length).toBeGreaterThan(500);
    expect(ar).toEqual(fr);
    expect(en).toEqual(fr);
  });

  it('placeholders match across languages and no message is empty', () => {
    const placeholders = (s: string): string[] =>
      [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();
    for (const key of flattenKeys(messages.fr)) {
      const fr = translate('fr', key);
      const ar = translate('ar', key);
      const en = translate('en', key);
      expect(fr.trim().length, key).toBeGreaterThan(0);
      expect(ar.trim().length, key).toBeGreaterThan(0);
      expect(en.trim().length, key).toBeGreaterThan(0);
      expect(placeholders(ar), key).toEqual(placeholders(fr));
      expect(placeholders(en), key).toEqual(placeholders(fr));
      // next-intl (ICU): a straight apostrophe before "{" would start a quoted section
      expect(fr.includes("'{"), key).toBe(false);
      expect(en.includes("'{"), key).toBe(false);
    }
  });

  it('helpers', () => {
    expect(DEFAULT_LOCALE).toBe('fr');
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('ar-TN')).toBe(true);
    expect(isRtl('fr')).toBe(false);
    expect(dirOf('ar')).toBe('rtl');
    expect(dirOf('en')).toBe('ltr');
    expect(toLocale('EN-us')).toBe('en');
    expect(toLocale('de')).toBe('fr');
    expect(toLocale(undefined)).toBe('fr');
    expect(localeFromAcceptLanguage('ar-TN,ar;q=0.9,fr;q=0.8')).toBe('ar');
    expect(localeFromAcceptLanguage('de-DE,de;q=0.9,en;q=0.5')).toBe('en');
    expect(localeFromAcceptLanguage(null)).toBe('fr');
    expect(translate('fr', 'venue.status.openUntil', { time: '01:00' })).toBe(
      'Ouvert · ferme à 01:00',
    );
    expect(translate('en', 'venue.status.openUntil', { time: '01:00' })).toBe(
      'Open · closes 01:00',
    );
    expect(translate('ar', 'common.sponsored')).toBe('إعلان مموّل');
    expect(translate('fr', 'common.sponsored')).toBe('Sponsorisé');
    expect(translate('en', 'venue.youAreAt', { table: 'T12', zone: 'Terrasse' })).toBe(
      'You are at T12 — Terrasse',
    );
    expect(translate('fr', 'does.not.exist')).toBe('does.not.exist');
    expect(interpolate('{a} + {b}', { a: 1 })).toBe('1 + {b}');
    expect(pickTranslation({ fr: 'Café', ar: 'قهوة' }, 'ar')).toBe('قهوة');
    expect(pickTranslation({ fr: 'Café', ar: '' }, 'ar')).toBe('Café');
    expect(pickTranslation({ fr: 'Café' }, 'en')).toBe('Café');
    expect(pickTranslation('plain', 'en')).toBe('plain');
    expect(pickTranslation(null, 'en')).toBe('');
  });
});

describe('order idempotency (client)', () => {
  it('keeps the key for an identical retry and changes it with the request', () => {
    let n = 0;
    const newKey = () => `key-${++n}`;
    const body = { venueId: 'v1', paymentMethod: 'konnect', items: [{ itemId: 'i1', qty: 2 }] };
    const first = idempotencySlotFor(null, body, newKey);
    expect(first.key).toBe('key-1');
    expect(first.body).not.toContain('konnect');
    expect(idempotencySlotFor(first, { ...body }, newKey)).toBe(first);
    const cash = idempotencySlotFor(first, { ...body, paymentMethod: 'cash' }, newKey);
    expect(cash.key).toBe('key-2');
    const otherCart = idempotencySlotFor(cash, { ...body, paymentMethod: 'cash', items: [{ itemId: 'i1', qty: 3 }] }, newKey);
    expect(otherCart.key).toBe('key-3');
  });

  it('asks for a new key after a final answer, not after a lost one', () => {
    expect(orderErrorNeedsNewKey({ status: 409, code: 'ITEM_UNAVAILABLE' })).toBe(true);
    expect(orderErrorNeedsNewKey({ status: 502, code: 'PAYMENT_FAILED' })).toBe(true);
    expect(orderErrorNeedsNewKey({ status: 503, code: 'PAYMENT_FAILED' })).toBe(true);
    expect(orderErrorNeedsNewKey({ status: 429, code: 'RATE_LIMITED' })).toBe(false);
    expect(orderErrorNeedsNewKey({ status: 500, code: 'INTERNAL' })).toBe(false);
    expect(orderErrorNeedsNewKey({ status: 0, code: 'NETWORK' })).toBe(false);
  });
});
