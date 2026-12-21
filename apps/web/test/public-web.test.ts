/**
 * Public web (`(site)` pages): JSON-LD builder, SEO listing params, explore query parsing.
 * Pure tests first, then the same builders against the seeded venue.
 */
import { SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import type { MenuDto, VenueDetail } from '@ordery/shared';
import { describe, expect, it } from 'vitest';
import { normalizeExploreParams, toggleCsv, activeFilterCount } from '@/components/web/explore/params';
import { getVenueDetail, getVenueMenu } from '@/server/public/venue';
import { parseExploreQuery } from '@/server/web/explore';
import {
  buildVenueJsonLd,
  millimesToDecimal,
  openingHoursSpecification,
  schemaTypeOf,
  serializeJsonLd,
} from '@/server/web/jsonld';
import {
  combosFromVenues,
  listingAlternates,
  listingCombos,
  listingPath,
  neighborhoodSlug,
  parseListingParams,
} from '@/server/web/listing';

const SEED_NOW = new Date('2026-11-18T09:30:00.000Z');
const URL_BASE = 'https://ordery.app/v/cafe-test';

function venueFixture(overrides: Partial<VenueDetail> = {}): VenueDetail {
  return {
    id: 'v1',
    slug: 'cafe-test',
    name: 'Café Test',
    types: ['cafe', 'brunch'],
    governorate: 'tunis',
    city: 'La Marsa',
    neighborhood: 'La Marsa',
    lat: 36.878,
    lng: 10.324,
    coverImage: { thumb: '/c-200.webp', card: '/c-600.webp', full: '/c-1400.webp' },
    logo: null,
    priceLevel: 2,
    avgRating: 4.4,
    reviewCount: 12,
    verified: true,
    openStatus: { isOpen: true, closesAt: null, opensAt: null, reason: 'regular', note: null },
    distanceMeters: null,
    sponsored: false,
    boostId: null,
    menuUpdatedAt: null,
    description: { fr: 'Un café </script><script>alert(1)</script>', en: 'A café' },
    address: '12 rue du Maroc',
    phone: '+21671000000',
    whatsapp: null,
    instagram: '@cafetest',
    facebook: null,
    amenities: ['wifi'],
    photos: [{ id: 'p1', image: { thumb: 'https://img/p-200', card: 'https://img/p-600', full: 'https://img/p-1400' }, caption: null }],
    hours: [
      { weekday: 1, opens: '07:00', closes: '23:00', closesNextDay: false },
      { weekday: 2, opens: '07:00', closes: '23:00', closesNextDay: false },
      { weekday: 5, opens: '18:00', closes: '01:00', closesNextDay: true },
      { weekday: 0, opens: '09:00', closes: '23:00', closesNextDay: false },
    ],
    specialHours: [
      { date: '2026-12-25', closed: true, opens: null, closes: null, note: 'Fermé' },
      { date: '2026-12-31', closed: false, opens: '10:00', closes: '03:00', note: null },
    ],
    ramadan: null,
    followerCount: 0,
    ordering: { enabled: false, dineIn: false, pickup: false, minOrderMillimes: 0, pickupPrepMinutes: 15, taxServiceNote: null },
    languages: ['fr'],
    themeColor: null,
    showBranding: true,
    status: 'published',
    ...overrides,
  } as VenueDetail;
}

const MENU: MenuDto[] = [
  {
    id: 'm1',
    name: 'Carte',
    isDefault: true,
    activeFrom: null,
    activeTo: null,
    activeNow: true,
    sections: [
      {
        id: 's1',
        name: { fr: 'Cafés', ar: 'قهوة' },
        order: 0,
        items: [
          {
            id: 'i1',
            sectionId: 's1',
            name: { fr: 'Capucin', ar: 'كابوسان' },
            description: null,
            priceMillimes: 4500,
            photo: null,
            tags: [],
            allergens: [],
            available: true,
            order: 0,
            variants: [],
            options: [],
          },
          {
            id: 'i2',
            sectionId: 's1',
            name: { fr: 'Jus d’orange' },
            description: { fr: 'Pressé minute' },
            priceMillimes: 5000,
            photo: null,
            tags: [],
            allergens: [],
            available: false,
            order: 1,
            variants: [
              { id: 'v1', name: 'Petit', priceMillimes: 5000 },
              { id: 'v2', name: 'Grand', priceMillimes: 7500 },
            ],
            options: [],
          },
        ],
      },
    ],
  } as unknown as MenuDto,
];

describe('JSON-LD builder', () => {
  it('formats millimes as schema.org decimals with integer arithmetic', () => {
    expect(millimesToDecimal(4500)).toBe('4.500');
    expect(millimesToDecimal(12_000)).toBe('12.000');
    expect(millimesToDecimal(50)).toBe('0.050');
    expect(millimesToDecimal(-1500)).toBe('-1.500');
  });

  it('maps venue types to Restaurant / CafeOrCoffeeShop', () => {
    expect(schemaTypeOf(['cafe'])).toBe('CafeOrCoffeeShop');
    expect(schemaTypeOf(['restaurant', 'cafe'])).toBe('Restaurant');
    expect(schemaTypeOf([])).toBe('CafeOrCoffeeShop');
  });

  it('groups weekly hours and keeps past-midnight closing times and special days', () => {
    const specs = openingHoursSpecification(venueFixture().hours, venueFixture().specialHours);
    const weekly = specs.filter((s) => !('validFrom' in s));
    expect(weekly).toHaveLength(3);
    expect(weekly[0]).toMatchObject({
      opens: '07:00',
      closes: '23:00',
      dayOfWeek: ['https://schema.org/Monday', 'https://schema.org/Tuesday'],
    });
    expect(weekly.find((s) => s.opens === '18:00')).toMatchObject({ closes: '01:00', dayOfWeek: ['https://schema.org/Friday'] });
    // Monday-first ordering puts Sunday last.
    expect(weekly.find((s) => s.opens === '09:00')?.dayOfWeek).toEqual(['https://schema.org/Sunday']);
    const special = specs.filter((s) => 'validFrom' in s);
    expect(special).toEqual([
      expect.objectContaining({ validFrom: '2026-12-25', validThrough: '2026-12-25', opens: '00:00', closes: '00:00' }),
      expect.objectContaining({ validFrom: '2026-12-31', opens: '10:00', closes: '03:00' }),
    ]);
  });

  it('builds a complete CafeOrCoffeeShop document with rating, address, geo and menu', () => {
    const doc = buildVenueJsonLd({ venue: venueFixture(), menus: MENU, url: URL_BASE, locale: 'fr' });
    expect(doc).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'CafeOrCoffeeShop',
      name: 'Café Test',
      url: URL_BASE,
      telephone: '+21671000000',
      priceRange: 'Modéré',
      address: { '@type': 'PostalAddress', addressRegion: 'Tunis', addressCountry: 'TN', streetAddress: '12 rue du Maroc' },
      geo: { '@type': 'GeoCoordinates', latitude: 36.878, longitude: 10.324 },
      aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.4, reviewCount: 12, bestRating: 5 },
      sameAs: ['https://instagram.com/cafetest'],
    });
    expect(doc.image).toEqual(['https://ordery.app/c-1400.webp', 'https://img/p-1400']);
    const menu = doc.hasMenu as { hasMenuSection: { name: string; hasMenuItem: Record<string, unknown>[] }[] };
    expect(menu.hasMenuSection[0]!.name).toBe('Cafés');
    expect(menu.hasMenuSection[0]!.hasMenuItem[0]).toMatchObject({
      name: 'Capucin',
      offers: { '@type': 'Offer', price: '4.500', priceCurrency: 'TND', availability: 'https://schema.org/InStock' },
    });
    expect(menu.hasMenuSection[0]!.hasMenuItem[1]).toMatchObject({
      offers: { '@type': 'AggregateOffer', lowPrice: '5.000', highPrice: '7.500' },
    });
  });

  it('localizes names and omits the rating when there are no reviews', () => {
    const doc = buildVenueJsonLd({
      venue: venueFixture({ reviewCount: 0, avgRating: 0, types: ['restaurant'] }),
      menus: MENU,
      url: URL_BASE,
      locale: 'ar',
    });
    expect(doc['@type']).toBe('Restaurant');
    expect(doc.aggregateRating).toBeUndefined();
    expect((doc.address as { addressRegion: string }).addressRegion).toBe('تونس');
    const menu = doc.hasMenu as { hasMenuSection: { name: string; hasMenuItem: { name: string }[] }[] };
    expect(menu.hasMenuSection[0]!.name).toBe('قهوة');
    expect(menu.hasMenuSection[0]!.hasMenuItem[1]!.name).toBe('Jus d’orange'); // French fallback
  });

  it('serializes without letting the content close the script tag', () => {
    const doc = buildVenueJsonLd({ venue: venueFixture(), menus: [], url: URL_BASE, locale: 'fr' });
    const out = serializeJsonLd(doc);
    expect(out).not.toContain('</script>');
    expect(out).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(out).description).toBe('Un café </script><script>alert(1)</script>');
  });
});

describe('SEO listing params', () => {
  it('parses type, governorate and neighborhood slugs', () => {
    const p = parseListingParams({ locale: 'fr', type: 'cafe', governorate: 'tunis', neighborhood: 'la-marsa' });
    expect(p).not.toBeNull();
    expect(p!.locale).toBe('fr');
    expect(p!.type).toBe('cafe');
    expect(p!.governorate?.code).toBe('tunis');
    expect(p!.neighborhood).toMatchObject({ name: 'La Marsa', slug: 'la-marsa', governorate: 'tunis' });
  });

  it('accepts shorter listings and multi-word type slugs', () => {
    expect(parseListingParams({ locale: 'ar', type: 'salon-de-the' })).toMatchObject({
      locale: 'ar',
      type: 'salon_de_the',
      governorate: null,
      neighborhood: null,
    });
    expect(parseListingParams({ locale: 'en', type: 'rooftop', governorate: 'sousse' })?.governorate?.code).toBe('sousse');
    expect(parseListingParams({ locale: 'fr', type: 'CAFE', governorate: 'Tunis' })?.type).toBe('cafe');
  });

  it('rejects unknown locales, types, governorates and neighborhoods outside the governorate', () => {
    expect(parseListingParams({ locale: 'de', type: 'cafe' })).toBeNull();
    expect(parseListingParams({ locale: 'fr', type: 'bar' })).toBeNull();
    expect(parseListingParams({ locale: 'fr', type: 'cafe', governorate: 'paris' })).toBeNull();
    expect(parseListingParams({ locale: 'fr', type: 'cafe', governorate: 'sousse', neighborhood: 'la-marsa' })).toBeNull();
    expect(parseListingParams({ locale: 'fr', type: 'cafe', governorate: 'tunis', neighborhood: 'nowhere' })).toBeNull();
  });

  it('accepts free-text neighborhoods that published venues use', () => {
    const known = [{ governorate: 'ariana', neighborhood: 'Cité El Ghazela Nord' }];
    expect(neighborhoodSlug('ariana', 'Cité El Ghazela Nord')).toBe('cite-el-ghazela-nord');
    expect(parseListingParams({ locale: 'fr', type: 'cafe', governorate: 'ariana', neighborhood: 'cite-el-ghazela-nord' })).toBeNull();
    expect(
      parseListingParams({ locale: 'fr', type: 'cafe', governorate: 'ariana', neighborhood: 'cite-el-ghazela-nord' }, known)
        ?.neighborhood,
    ).toMatchObject({ name: 'Cité El Ghazela Nord', nameAr: null });
  });

  it('builds paths and hreflang alternates', () => {
    expect(listingPath({ locale: 'fr', type: 'cafe', governorate: 'tunis', neighborhoodSlug: 'la-marsa' })).toBe(
      '/fr/cafe/tunis/la-marsa',
    );
    expect(listingPath({ locale: 'en', type: 'coffee_shop', governorate: 'ben_arous' })).toBe('/en/coffee-shop/ben-arous');
    const p = parseListingParams({ locale: 'fr', type: 'cafe', governorate: 'tunis', neighborhood: 'lac-1' })!;
    expect(listingAlternates(p)).toEqual({ fr: '/fr/cafe/tunis/lac-1', ar: '/ar/cafe/tunis/lac-1', en: '/en/cafe/tunis/lac-1' });
  });

  it('derives listing combinations (type × area) from venues', () => {
    const at = new Date('2026-11-01T00:00:00Z');
    const combos = combosFromVenues([
      { types: ['cafe', 'brunch'], governorate: 'tunis', neighborhood: 'La Marsa', updatedAt: at },
      { types: ['cafe'], governorate: 'tunis', neighborhood: 'Lac 1', updatedAt: at },
      { types: ['cafe'], governorate: 'tunis', neighborhood: 'La Marsa', updatedAt: at },
      { types: ['unknown'], governorate: 'tunis', neighborhood: 'La Marsa', updatedAt: at },
    ]);
    const key = (c: (typeof combos)[number]) => `${c.type}/${c.governorate}/${c.neighborhood?.slug ?? '*'}`;
    const byKey = new Map(combos.map((c) => [key(c), c.venueCount]));
    expect(byKey.get('cafe/tunis/*')).toBe(3);
    expect(byKey.get('cafe/tunis/la-marsa')).toBe(2);
    expect(byKey.get('cafe/tunis/lac-1')).toBe(1);
    expect(byKey.get('brunch/tunis/la-marsa')).toBe(1);
    expect([...byKey.keys()].some((k) => k.startsWith('unknown'))).toBe(false);
  });
});

describe('explore URL state', () => {
  it('normalizes params and drops invalid values instead of failing', () => {
    const params = normalizeExploreParams({ q: ' ojja ', types: ['cafe', 'rooftop'], foo: 'bar', openNow: 'true', minRating: 'abc' });
    expect(params).toEqual({ q: 'ojja', types: 'cafe,rooftop', openNow: 'true', minRating: 'abc' });
    const query = parseExploreQuery(params, 30);
    expect(query).toMatchObject({ q: 'ojja', types: ['cafe', 'rooftop'], openNow: true, limit: 30 });
    expect(query.minRating).toBeUndefined();
    expect(toggleCsv('cafe,brunch', 'cafe')).toBe('brunch');
    expect(toggleCsv(undefined, 'wifi')).toBe('wifi');
    expect(toggleCsv('wifi', 'wifi')).toBeUndefined();
    expect(activeFilterCount({ types: 'cafe,brunch', openNow: 'true', governorate: 'tunis' })).toBe(4);
  });
});

describe('with the seeded database', () => {
  it('builds the JSON-LD of the seeded main venue', async () => {
    const venue = await getVenueDetail(SEED_MAIN_VENUE.slug, { auth: null, now: SEED_NOW });
    const menu = await getVenueMenu(venue.id, { now: SEED_NOW, locale: 'fr', menuUpdatedAt: null });
    const doc = buildVenueJsonLd({ venue, menus: menu.menus, url: `https://ordery.app/v/${venue.slug}`, locale: 'fr' });
    expect(['CafeOrCoffeeShop', 'Restaurant', 'Bakery']).toContain(doc['@type']);
    expect(doc.name).toBe(venue.name);
    expect(Array.isArray(doc.openingHoursSpecification)).toBe(true);
    expect((doc.openingHoursSpecification as unknown[]).length).toBeGreaterThan(0);
    const sections = (doc.hasMenu as { hasMenuSection: { hasMenuItem: { offers: { priceCurrency: string } }[] }[] }).hasMenuSection;
    expect(sections.length).toBeGreaterThan(0);
    expect(sections[0]!.hasMenuItem[0]!.offers.priceCurrency).toBe('TND');
    if (venue.reviewCount > 0) expect(doc.aggregateRating).toMatchObject({ reviewCount: venue.reviewCount });
  });

  it('lists the listing pages that hold published venues (sitemap)', async () => {
    const combos = await listingCombos();
    expect(combos.length).toBeGreaterThan(5);
    expect(combos.every((c) => c.venueCount > 0)).toBe(true);
    // Every neighborhood combo can be parsed back from its own URL.
    for (const c of combos.filter((x) => x.neighborhood).slice(0, 20)) {
      const path = listingPath({ locale: 'fr', type: c.type, governorate: c.governorate, neighborhoodSlug: c.neighborhood!.slug });
      const [, locale, type, governorate, neighborhood] = path.split('/');
      const parsed = parseListingParams(
        { locale: locale!, type: type!, governorate, neighborhood },
        [{ governorate: c.governorate, neighborhood: c.neighborhood!.name }],
      );
      expect(parsed?.neighborhood?.slug).toBe(c.neighborhood!.slug);
    }
  });
});
