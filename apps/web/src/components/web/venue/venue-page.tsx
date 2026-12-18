/**
 * Public venue page (`/v/<slug>` and `/<locale>/v/<slug>`), server-rendered for SEO: localized
 * metadata, JSON-LD (venue + breadcrumbs), photos, actions, and the Menu / Info / Events / Reviews /
 * Photos tabs. Unpublished venues are 404 for everybody but their owner, staff and admins (preview).
 */
import {
  APP_NAME,
  deepLinks,
  governorateName,
  localWeekday,
  pickTranslation,
  priceLevelSymbols,
  toLocalDate,
  truncate,
  type Locale,
} from '@ordery/shared';
import { Badge, StarRating } from '@ordery/ui';
import { BadgeCheck, ChevronRight, Clock, Eye, QrCode, RefreshCw, ShoppingBag } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { breadcrumbJsonLd, buildVenueJsonLd, serializeJsonLd } from '@/server/web/jsonld';
import { listingPath, neighborhoodSlug } from '@/server/web/listing';
import { absoluteUrl, loadVenue, loadVenuePage, menuAgeDays, pageLocale } from '@/server/web/site';
import { areaLabelOf, formatRating, statusLine, typeLabel, typeLabels } from '../format';
import { EventsPanel } from './events-panel';
import { InfoPanel } from './info-panel';
import { MenuView } from './menu-view';
import { HeroGallery, PhotoGrid, type GalleryPhoto } from './photo-gallery';
import { ReviewsPanel } from './reviews-panel';
import { VenueActions } from './venue-actions';
import { VENUE_TABS, type VenueTab } from './tabs';
import { VenueTabs } from './venue-tabs';

export function venuePath(slug: string, locale?: Locale | null): string {
  return locale ? `/${locale}/v/${slug}` : `/v/${slug}`;
}

export async function venueMetadata(slug: string, prefixed: Locale | null): Promise<Metadata> {
  const { venue } = await loadVenue(slug);
  const locale = await pageLocale();
  const t = await getTranslations();
  const type = venue.types[0] ? typeLabel(venue.types[0], locale) : APP_NAME;
  const area = areaLabelOf(venue.governorate, venue.neighborhood || venue.city, locale);
  const title = t('web.venue.metaTitle', { name: venue.name, type, area });
  const description = truncate(
    (venue.description ? pickTranslation(venue.description, locale) : '') ||
      t('web.venue.metaDescription', { name: venue.name, type, area, city: venue.city }),
    160,
  );
  const path = venuePath(slug, prefixed);
  return {
    title: { absolute: `${title} · ${APP_NAME}` },
    description,
    alternates: {
      canonical: path,
      languages: {
        fr: venuePath(slug, 'fr'),
        ar: venuePath(slug, 'ar'),
        en: venuePath(slug, 'en'),
        'x-default': venuePath(slug),
      },
    },
    openGraph: {
      title,
      description,
      url: path,
      type: 'website',
      siteName: APP_NAME,
      locale: locale === 'ar' ? 'ar_TN' : locale === 'en' ? 'en_US' : 'fr_TN',
    },
    // og:image / twitter:image come from the `opengraph-image.tsx` files of the routes.
    twitter: { card: 'summary_large_image', title, description },
    robots: venue.status === 'published' ? undefined : { index: false, follow: false },
    appLinks: { ios: { url: deepLinks.venue(slug), app_name: APP_NAME } },
    other: { 'al:android:url': deepLinks.venue(slug), 'al:android:app_name': APP_NAME },
  };
}

export async function VenuePage({
  slug,
  prefixed,
  tab,
}: {
  slug: string;
  prefixed: Locale | null;
  tab?: string;
}) {
  const locale = await pageLocale();
  const t = await getTranslations();
  const { venue, menu, reviews, events, auth, now, membership } = await loadVenuePage(slug, locale);

  const today = localWeekday(now);
  const todayDate = toLocalDate(now);
  const ageDays = menuAgeDays(venue.menuUpdatedAt, now);
  const pageUrl = absoluteUrl(venuePath(slug, prefixed));
  const primaryType = venue.types[0] ?? null;
  const hoodSlug = neighborhoodSlug(venue.governorate, venue.neighborhood);
  const hoodName = areaLabelOf(venue.governorate, venue.neighborhood, locale);
  const initialTab: VenueTab = VENUE_TABS.includes(tab as VenueTab) ? (tab as VenueTab) : 'menu';
  const itemCount = menu.menus.reduce((sum, m) => sum + m.sections.reduce((s, sec) => s + sec.items.length, 0), 0);

  const photos: GalleryPhoto[] = [];
  const seen = new Set<string>();
  for (const photo of [
    ...(venue.coverImage ? [{ id: 'cover', image: venue.coverImage, caption: null }] : []),
    ...venue.photos,
  ]) {
    if (seen.has(photo.image.full)) continue;
    seen.add(photo.image.full);
    photos.push(photo);
  }

  const crumbs = [
    { name: t('nav.home'), path: '/' },
    { name: t('nav.explore'), path: '/explore' },
    ...(primaryType
      ? [
          {
            name: t('web.listing.titleArea', {
              type: t(`web.typePlural.${primaryType}`),
              area: governorateName(venue.governorate, locale),
            }),
            path: listingPath({ locale, type: primaryType, governorate: venue.governorate }),
          },
          {
            name: t('web.listing.titleArea', { type: t(`web.typePlural.${primaryType}`), area: hoodName }),
            path: listingPath({ locale, type: primaryType, governorate: venue.governorate, neighborhoodSlug: hoodSlug }),
          },
        ]
      : []),
    { name: venue.name, path: venuePath(slug, prefixed) },
  ];

  const jsonLd = [
    buildVenueJsonLd({ venue, menus: menu.menus, url: pageUrl, locale }),
    breadcrumbJsonLd(crumbs.map((c) => ({ name: c.name, url: absoluteUrl(c.path) }))),
  ];

  return (
    <div className="container space-y-6 py-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      {venue.status !== 'published' ? (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-warning bg-warning/20 px-4 py-3 text-sm font-medium">
          <Eye className="size-4" aria-hidden="true" />
          {t('web.venue.previewBanner')}
        </div>
      ) : null}

      <nav aria-label={t('web.venue.breadcrumb')} className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1">
          {crumbs.slice(0, -1).map((crumb) => (
            <li key={crumb.path} className="flex items-center gap-1">
              <Link href={crumb.path} className="hover:text-foreground hover:underline">
                {crumb.name}
              </Link>
              <ChevronRight className="size-3.5 rtl-flip" aria-hidden="true" />
            </li>
          ))}
          <li aria-current="page" className="font-medium text-foreground">
            {venue.name}
          </li>
        </ol>
      </nav>

      <HeroGallery photos={photos} name={venue.name} />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <header className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-3xl font-extrabold leading-tight sm:text-4xl">{venue.name}</h1>
              {venue.verified ? (
                <Badge variant="secondary" className="text-sm">
                  <BadgeCheck aria-hidden="true" />
                  {t('venue.verified')}
                </Badge>
              ) : null}
            </div>
            <p className="text-muted-foreground">
              {typeLabels(venue.types, locale, 4)}
              {venue.priceLevel ? (
                <span className="ltr-nums ms-2 font-semibold text-foreground">· {priceLevelSymbols(venue.priceLevel, locale)}</span>
              ) : null}
              <span className="ms-2">· {hoodName}, {venue.city}</span>
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {venue.reviewCount > 0 ? (
                <a href="?tab=reviews" className="inline-flex items-center gap-2 hover:underline">
                  <StarRating value={venue.avgRating} label={t('web.review.averageLabel', { rating: formatRating(venue.avgRating, locale) })} />
                  <span className="ltr-nums font-bold">{formatRating(venue.avgRating, locale)}</span>
                  <span className="text-sm text-muted-foreground">{t('venue.reviewsCount', { count: venue.reviewCount })}</span>
                </a>
              ) : (
                <span className="text-sm text-muted-foreground">{t('venue.noReviews')}</span>
              )}
              <span
                className={
                  venue.openStatus.isOpen
                    ? 'inline-flex items-center gap-1.5 font-semibold text-success'
                    : 'inline-flex items-center gap-1.5 font-semibold text-muted-foreground'
                }
              >
                <Clock className="size-4" aria-hidden="true" />
                <span className="ltr-nums" dir="auto">
                  {statusLine(t, venue)}
                </span>
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {ageDays !== null ? (
                <Badge variant={ageDays <= 30 ? 'success' : 'neutral'} className="text-sm">
                  <RefreshCw aria-hidden="true" />
                  {ageDays === 0 ? t('venue.menuUpdatedToday') : t('venue.menuUpdatedDaysAgo', { count: ageDays })}
                </Badge>
              ) : null}
              {venue.ordering.enabled && venue.ordering.dineIn ? (
                <Badge variant="secondary" className="text-sm">
                  <QrCode aria-hidden="true" />
                  {t('venue.orderingAvailable')}
                </Badge>
              ) : null}
              {venue.ordering.enabled && venue.ordering.pickup ? (
                <Badge variant="secondary" className="text-sm">
                  <ShoppingBag aria-hidden="true" />
                  {t('venue.pickupAvailable')}
                </Badge>
              ) : null}
            </div>
          </header>

          <VenueActions
            venue={{
              id: venue.id,
              slug: venue.slug,
              name: venue.name,
              phone: venue.phone,
              whatsapp: venue.whatsapp,
              lat: venue.lat,
              lng: venue.lng,
            }}
            viewer={venue.viewer ? { favorited: venue.viewer.favorited, following: venue.viewer.following } : null}
            followerCount={venue.followerCount}
          />

          <VenueTabs
            venueId={venue.id}
            initialTab={initialTab}
            label={venue.name}
            tabs={[
              { value: 'menu', label: t('venue.tabs.menu'), count: itemCount, content: <MenuView menus={menu.menus} /> },
              {
                value: 'info',
                label: t('venue.tabs.info'),
                content: <InfoPanel venue={venue} locale={locale} today={today} todayDate={todayDate} />,
              },
              {
                value: 'events',
                label: t('venue.tabs.events'),
                count: events.upcoming.length,
                content: <EventsPanel events={events} locale={locale} />,
              },
              {
                value: 'reviews',
                label: t('venue.tabs.reviews'),
                count: venue.reviewCount,
                content: (
                  <ReviewsPanel
                    venue={{ id: venue.id, slug: venue.slug, name: venue.name }}
                    initial={reviews}
                    viewer={{ signedIn: Boolean(auth.user), isStaff: Boolean(membership) }}
                    today={todayDate}
                  />
                ),
              },
              {
                value: 'photos',
                label: t('venue.tabs.photos'),
                count: photos.length,
                content: <PhotoGrid photos={photos} name={venue.name} />,
              },
            ]}
          />
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start" aria-label={t('venue.tabs.info')}>
          <div className="space-y-3 rounded-2xl border bg-card p-5 shadow-soft">
            <h2 className="font-display text-base font-bold">{t('web.venue.today')}</h2>
            {(() => {
              const ranges = venue.hours.filter((h) => h.weekday === today);
              return ranges.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('venue.closedAllDay')}</p>
              ) : (
                <p className="ltr-nums text-lg font-semibold">{ranges.map((r) => `${r.opens} – ${r.closes}`).join(' · ')}</p>
              );
            })()}
            <p className={venue.openStatus.isOpen ? 'text-sm font-semibold text-success' : 'text-sm text-muted-foreground'}>
              {statusLine(t, venue)}
            </p>
            <hr />
            <p className="text-sm">
              {venue.address}
              <span className="block text-muted-foreground">
                {venue.neighborhood}, {venue.city}
              </span>
            </p>
            {primaryType ? (
              <Link
                href={listingPath({ locale, type: primaryType, governorate: venue.governorate, neighborhoodSlug: hoodSlug })}
                className="block text-sm font-semibold text-primary hover:underline"
              >
                {t('web.venue.moreInArea', { type: t(`web.typePlural.${primaryType}`), area: hoodName })}
              </Link>
            ) : null}
          </div>
          <div className="space-y-2 rounded-2xl bg-secondary p-5 text-secondary-foreground">
            <p className="flex items-center gap-2 font-display font-bold">
              <QrCode className="size-5" aria-hidden="true" />
              {t('web.venue.appCardTitle')}
            </p>
            <p className="text-sm text-secondary-foreground/85">{t('web.venue.appCardBody')}</p>
            <a href={deepLinks.venue(slug)} className="inline-block text-sm font-bold underline underline-offset-4">
              {t('web.venue.openInApp')}
            </a>
          </div>
          {!membership && !auth.isAdmin ? (
            <p className="px-1 text-xs text-muted-foreground">
              {t('venue.ownThisPlace')}{' '}
              <Link href="/signup?as=business" className="font-semibold text-primary hover:underline">
                {t('landing.businessCta')}
              </Link>
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

