/**
 * SEO listing page: `/<locale>/<type>[/<governorate>[/<neighborhood>]]` — server-rendered list of the
 * best venues of a type in an area, with ItemList + BreadcrumbList JSON-LD, hreflang alternates and
 * internal links to sibling areas / types. Empty combinations render but are `noindex`.
 */
import { governorateName, venueSearchQuerySchema, type Locale } from '@ordery/shared';
import { Button, EmptyState } from '@ordery/ui';
import { ChevronRight, Map as MapIcon, Search } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { serverNow } from '@/server/clock';
import { runSearch } from '@/server/web/explore';
import { breadcrumbJsonLd, serializeJsonLd } from '@/server/web/jsonld';
import {
  areaName,
  listingAlternates,
  listingCombos,
  listingPath,
  parseListingParams,
  publishedAreas,
  type ListingParams,
  type ListingSegments,
} from '@/server/web/listing';
import { absoluteUrl } from '@/server/web/site';
import { exploreQueryString } from './explore/params';
import { VenueCard } from './venue-card';

const PAGE_SIZE = 24;

async function resolve(segments: ListingSegments): Promise<ListingParams> {
  const params = parseListingParams(segments, segments.neighborhood ? await publishedAreas() : []);
  if (!params) notFound();
  return params;
}

async function titles(params: ListingParams) {
  const t = await getTranslations({ locale: params.locale });
  const type = t(`web.typePlural.${params.type}`);
  const area = params.governorate ? areaName(params.locale, params.governorate, params.neighborhood) : null;
  const title = area ? t('web.listing.titleArea', { type, area }) : t('web.listing.titleCountry', { type });
  return { t, type, area, title };
}

/** One search per request (metadata + page share it). */
const cachedSearch = cache(
  async (locale: Locale, type: string, governorate: string | null, neighborhood: string | null, nowIso: string) => {
    const query = venueSearchQuerySchema.parse({
      types: type,
      governorate: governorate ?? undefined,
      neighborhood: neighborhood ?? undefined,
      sort: 'recommended',
      limit: PAGE_SIZE,
    });
    return runSearch(query, { locale, now: new Date(nowIso) });
  },
);

function search(params: ListingParams, now: Date) {
  return cachedSearch(
    params.locale,
    params.type,
    params.governorate?.code ?? null,
    params.neighborhood?.name ?? null,
    now.toISOString(),
  );
}

export async function listingMetadata(segments: ListingSegments): Promise<Metadata> {
  const params = await resolve(segments);
  const { t, type, area, title } = await titles(params);
  const now = await serverNow();
  const result = await search(params, now);
  const path = listingPath({
    locale: params.locale,
    type: params.type,
    governorate: params.governorate?.code,
    neighborhoodSlug: params.neighborhood?.slug,
  });
  const description = t('web.listing.metaDescription', {
    count: result.total,
    type: type.toLowerCase(),
    area: area ?? t('web.listing.tunisia'),
  });
  return {
    title,
    description,
    alternates: { canonical: path, languages: listingAlternates(params) },
    openGraph: { title, description, url: path, type: 'website' },
    robots: result.total === 0 ? { index: false, follow: true } : undefined,
  };
}

export async function ListingPage({ segments }: { segments: ListingSegments }) {
  const params = await resolve(segments);
  const { t, area, title } = await titles(params);
  const now = await serverNow();
  const [result, combos] = await Promise.all([search(params, now), listingCombos()]);
  const locale: Locale = params.locale;
  const gov = params.governorate?.code ?? null;
  const path = listingPath({ locale, type: params.type, governorate: gov, neighborhoodSlug: params.neighborhood?.slug });

  const exploreHref = `/explore${exploreQueryString({
    types: params.type,
    governorate: gov ?? undefined,
    neighborhood: params.neighborhood?.slug,
  })}`;

  // Internal links: other areas for this type, other types for this area.
  const siblingAreas = combos
    .filter((c) =>
      c.type === params.type &&
      (gov
        ? c.governorate === gov && c.neighborhood && c.neighborhood.slug !== params.neighborhood?.slug
        : !c.neighborhood),
    )
    .slice(0, 16);
  const otherTypes = combos
    .filter((c) =>
      c.type !== params.type &&
      (gov ? c.governorate === gov && (c.neighborhood?.slug ?? null) === (params.neighborhood?.slug ?? null) : false),
    )
    .slice(0, 9);

  const crumbs = [
    { name: t('nav.home'), path: '/' },
    { name: t(`web.typePlural.${params.type}`), path: listingPath({ locale, type: params.type }) },
    ...(params.governorate
      ? [
          {
            name: areaName(locale, params.governorate, null),
            path: listingPath({ locale, type: params.type, governorate: gov }),
          },
        ]
      : []),
    ...(params.neighborhood && params.governorate
      ? [{ name: areaName(locale, params.governorate, params.neighborhood), path }]
      : []),
  ];

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: title,
      numberOfItems: result.items.length,
      itemListElement: result.items.map((venue, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: absoluteUrl(`/v/${venue.slug}`),
        name: venue.name,
      })),
    },
    breadcrumbJsonLd(crumbs.map((c) => ({ name: c.name, url: absoluteUrl(c.path) }))),
  ];

  const comboLabel = (c: (typeof combos)[number]) => {
    if (!c.neighborhood) return governorateName(c.governorate, locale);
    return locale === 'ar' && c.neighborhood.nameAr ? c.neighborhood.nameAr : c.neighborhood.name;
  };

  return (
    <div className="container space-y-8 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />

      <nav aria-label={t('web.venue.breadcrumb')} className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1">
          {crumbs.map((crumb, index) => (
            <li key={crumb.path} className="flex items-center gap-1">
              {index < crumbs.length - 1 ? (
                <>
                  <Link href={crumb.path} className="hover:text-foreground hover:underline">
                    {crumb.name}
                  </Link>
                  <ChevronRight className="size-3.5 rtl-flip" aria-hidden="true" />
                </>
              ) : (
                <span aria-current="page" className="font-medium text-foreground">
                  {crumb.name}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <h1 className="font-display text-3xl font-extrabold leading-tight sm:text-4xl">{title}</h1>
          <p className="text-lg text-muted-foreground">
            {t('web.listing.intro', {
              count: result.total,
              type: t(`web.typePlural.${params.type}`).toLowerCase(),
              area: area ?? t('web.listing.tunisia'),
            })}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href={exploreHref}>
            <MapIcon className="size-4" aria-hidden="true" />
            {t('web.listing.openMap')}
          </Link>
        </Button>
      </header>

      {result.items.length === 0 ? (
        <EmptyState
          icon={<Search className="size-6" aria-hidden="true" />}
          title={t('web.listing.empty', { type: t(`web.typePlural.${params.type}`).toLowerCase(), area: area ?? '' })}
          action={
            <Button asChild>
              <Link href="/explore">{t('landing.findCta')}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {result.items.map((venue, index) => (
            <li key={venue.id}>
              <VenueCard venue={venue} priority={index < 4} className="h-full" />
            </li>
          ))}
        </ul>
      )}

      {result.total > result.items.length ? (
        <div className="flex justify-center">
          <Button asChild variant="outline" size="lg">
            <Link href={exploreHref}>{t('web.listing.seeAll', { count: result.total })}</Link>
          </Button>
        </div>
      ) : null}

      {siblingAreas.length > 0 ? (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-bold">
            {t('web.listing.otherAreas', { type: t(`web.typePlural.${params.type}`) })}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {siblingAreas.map((c) => (
              <li key={`${c.governorate}/${c.neighborhood?.slug ?? ''}`}>
                <Link
                  href={listingPath({ locale, type: c.type, governorate: c.governorate, neighborhoodSlug: c.neighborhood?.slug })}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-sm font-medium hover:border-primary hover:bg-accent"
                >
                  {comboLabel(c)}
                  <span className="ltr-nums text-xs text-muted-foreground">{c.venueCount}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {otherTypes.length > 0 && area ? (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-bold">{t('web.listing.otherTypes', { area })}</h2>
          <ul className="flex flex-wrap gap-2">
            {otherTypes.map((c) => (
              <li key={c.type}>
                <Link
                  href={listingPath({ locale, type: c.type, governorate: c.governorate, neighborhoodSlug: c.neighborhood?.slug })}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-sm font-medium hover:border-primary hover:bg-accent"
                >
                  {t(`web.typePlural.${c.type}`)}
                  <span className="ltr-nums text-xs text-muted-foreground">{c.venueCount}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
