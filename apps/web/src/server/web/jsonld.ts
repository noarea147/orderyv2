/**
 * schema.org JSON-LD of a public venue page (`Restaurant` / `CafeOrCoffeeShop` / `Bakery` with
 * address, geo, openingHoursSpecification, aggregateRating and the menu as `hasMenu`).
 * Pure: unit-tested in `test/public-web.test.ts`.
 */
import {
  SCHEMA_ORG_TYPE,
  governorateName,
  pickTranslation,
  priceLevelSymbols,
  type Locale,
  type MenuDto,
  type VenueDetail,
} from '@ordery/shared';

const SCHEMA_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** Menu items listed in `hasMenu` (keeps the document small on huge menus). */
const MAX_MENU_ITEMS = 150;

/** `4500` → `"4.500"` (schema.org wants a dot decimal; integer arithmetic only). */
export function millimesToDecimal(millimes: number): string {
  const sign = millimes < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(millimes));
  const dinars = (abs - (abs % 1000)) / 1000;
  return `${sign}${dinars}.${String(abs % 1000).padStart(3, '0')}`;
}

export type JsonLd = Record<string, unknown>;

export interface VenueJsonLdInput {
  venue: Pick<
    VenueDetail,
    | 'name'
    | 'slug'
    | 'types'
    | 'description'
    | 'address'
    | 'city'
    | 'neighborhood'
    | 'governorate'
    | 'lat'
    | 'lng'
    | 'phone'
    | 'instagram'
    | 'facebook'
    | 'coverImage'
    | 'logo'
    | 'photos'
    | 'priceLevel'
    | 'avgRating'
    | 'reviewCount'
    | 'hours'
    | 'specialHours'
  >;
  menus: MenuDto[];
  /** Absolute URL of the page. */
  url: string;
  locale: Locale;
}

/** schema.org type: the first venue type decides (defaults to `CafeOrCoffeeShop`). */
export function schemaTypeOf(types: readonly string[]): string {
  const first = types[0] as keyof typeof SCHEMA_ORG_TYPE | undefined;
  return (first && SCHEMA_ORG_TYPE[first]) || 'CafeOrCoffeeShop';
}

/** Weekly ranges grouped by identical opens/closes → one spec per time range. */
export function openingHoursSpecification(
  hours: VenueDetail['hours'],
  specialHours: VenueDetail['specialHours'] = [],
): JsonLd[] {
  const groups = new Map<string, { opens: string; closes: string; days: number[] }>();
  for (const range of hours) {
    const key = `${range.opens}-${range.closes}`;
    const group = groups.get(key) ?? { opens: range.opens, closes: range.closes, days: [] };
    if (!group.days.includes(range.weekday)) group.days.push(range.weekday);
    groups.set(key, group);
  }
  const weekly: JsonLd[] = [...groups.values()].map((g) => ({
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: g.days
      .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
      .map((d) => `https://schema.org/${SCHEMA_DAYS[d]}`),
    opens: g.opens,
    // A closing time before the opening time means "after midnight" (schema.org convention).
    closes: g.closes,
  }));
  const special: JsonLd[] = specialHours.map((s) =>
    s.closed || !s.opens || !s.closes
      ? {
          '@type': 'OpeningHoursSpecification',
          validFrom: s.date,
          validThrough: s.date,
          opens: '00:00',
          closes: '00:00',
        }
      : {
          '@type': 'OpeningHoursSpecification',
          validFrom: s.date,
          validThrough: s.date,
          opens: s.opens,
          closes: s.closes,
        },
  );
  return [...weekly, ...special];
}

function menuJsonLd(menus: MenuDto[], locale: Locale, url: string): JsonLd | null {
  let budget = MAX_MENU_ITEMS;
  const sections: JsonLd[] = [];
  for (const menu of menus) {
    for (const section of menu.sections) {
      if (budget <= 0) break;
      const items = section.items.slice(0, budget);
      budget -= items.length;
      sections.push({
        '@type': 'MenuSection',
        name: pickTranslation(section.name, locale),
        hasMenuItem: items.map((item) => {
          const description = item.description ? pickTranslation(item.description, locale) : '';
          const prices =
            item.variants.length > 0 ? item.variants.map((v) => v.priceMillimes) : [item.priceMillimes];
          const low = Math.min(...prices);
          const high = Math.max(...prices);
          return {
            '@type': 'MenuItem',
            name: pickTranslation(item.name, locale),
            ...(description ? { description } : {}),
            offers:
              low === high
                ? {
                    '@type': 'Offer',
                    price: millimesToDecimal(low),
                    priceCurrency: 'TND',
                    availability: item.available
                      ? 'https://schema.org/InStock'
                      : 'https://schema.org/OutOfStock',
                  }
                : {
                    '@type': 'AggregateOffer',
                    lowPrice: millimesToDecimal(low),
                    highPrice: millimesToDecimal(high),
                    priceCurrency: 'TND',
                  },
          };
        }),
      });
    }
  }
  if (sections.length === 0) return null;
  return { '@type': 'Menu', url: `${url}#menu`, hasMenuSection: sections };
}

export function buildVenueJsonLd({ venue, menus, url, locale }: VenueJsonLdInput): JsonLd {
  const images = [venue.coverImage?.full, ...venue.photos.map((p) => p.image.full)].filter(
    (src): src is string => Boolean(src),
  );
  const absolute = (src: string) => (src.startsWith('http') ? src : new URL(src, url).toString());
  const description = venue.description ? pickTranslation(venue.description, locale) : '';
  const sameAs = [venue.instagram, venue.facebook]
    .filter((v): v is string => Boolean(v))
    .map((v) => (v.startsWith('http') ? v : `https://instagram.com/${v.replace(/^@/, '')}`));
  const menu = menuJsonLd(menus, locale, url);
  const hours = openingHoursSpecification(venue.hours, venue.specialHours);
  return {
    '@context': 'https://schema.org',
    '@type': schemaTypeOf(venue.types),
    '@id': `${url}#venue`,
    name: venue.name,
    url,
    ...(description ? { description } : {}),
    ...(images.length ? { image: [...new Set(images.map(absolute))].slice(0, 6) } : {}),
    ...(venue.logo ? { logo: absolute(venue.logo.card) } : {}),
    ...(venue.phone ? { telephone: venue.phone } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress: venue.address,
      addressLocality: venue.neighborhood ? `${venue.neighborhood}, ${venue.city}` : venue.city,
      addressRegion: governorateName(venue.governorate, locale),
      addressCountry: 'TN',
    },
    geo: { '@type': 'GeoCoordinates', latitude: venue.lat, longitude: venue.lng },
    ...(venue.priceLevel ? { priceRange: priceLevelSymbols(venue.priceLevel, 'fr') } : {}),
    currenciesAccepted: 'TND',
    ...(hours.length ? { openingHoursSpecification: hours } : {}),
    ...(venue.reviewCount > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: venue.avgRating,
            reviewCount: venue.reviewCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    ...(menu ? { hasMenu: menu } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

/** Serializes JSON-LD for a `<script type="application/ld+json">` (no `</script>` injection). */
export function serializeJsonLd(data: JsonLd | JsonLd[]): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028')
    .replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');
}

/** BreadcrumbList for venue and listing pages. */
export function breadcrumbJsonLd(items: { name: string; url: string }[]): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}
