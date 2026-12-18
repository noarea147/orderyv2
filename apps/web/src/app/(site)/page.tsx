import { LogoMark } from '@/components/logo';
import { prisma } from '@ordery/db';
import {
  APP_NAME,
  EVENT_CATEGORY_LABELS,
  HOME_QUICK_CATEGORIES,
  currencySymbol,
  formatTND,
  labelOf,
  type EventDto,
  type Locale,
} from '@ordery/shared';
import { Badge, Button } from '@ordery/ui';
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  LayoutTemplate,
  Megaphone,
  QrCode,
  Search,
  Smartphone,
  UtensilsCrossed,
} from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { TileSwap } from '@/components/web/landing/tile-swap';
import { PlanCards, loadPublicPlans } from '@/components/web/plan-cards';
import { amenityLabel, formatDay, formatTime, typeLabel } from '@/components/web/format';
import { VenueCard } from '@/components/web/venue-card';
import { serverNow } from '@/server/clock';
import { homeFeed } from '@/server/public/home';
import { listingCombos, listingPath } from '@/server/web/listing';
import { pageLocale } from '@/server/web/site';
import { getAndroidAppUrl } from '@/lib/store-link';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: { absolute: `${APP_NAME} — ${t('common.tagline')}` },
    description: t('web.landing.metaDescription'),
    alternates: { canonical: '/' },
    openGraph: { title: `${APP_NAME} — ${t('common.tagline')}`, description: t('web.landing.metaDescription'), url: '/' },
  };
}

async function platformStats() {
  const [venues, items, areas] = await Promise.all([
    prisma.venue.count({ where: { status: 'published' } }),
    prisma.menuItem.count({ where: { section: { menu: { venue: { status: 'published' } } } } }),
    prisma.venue.findMany({
      where: { status: 'published' },
      select: { neighborhood: true },
      distinct: ['governorate', 'neighborhood'],
    }),
  ]);
  return { venues, items, areas: areas.length };
}

function SectionTitle({ title, href, cta }: { title: string; href?: string; cta?: string }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <h2 className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">{title}</h2>
      {href && cta ? (
        <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-primary hover:underline">
          {cta}
          <ArrowRight className="size-4 rtl-flip" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

function EventTile({ event, locale, sponsoredLabel }: { event: EventDto; locale: Locale; sponsoredLabel: string }) {
  return (
    <li className="relative flex min-w-0 gap-3 rounded-2xl border bg-card p-4 shadow-soft transition-shadow hover:shadow-lift">
      <div className="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-primary text-primary-foreground" aria-hidden="true">
        <CalendarDays className="size-5" />
      </div>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{labelOf(EVENT_CATEGORY_LABELS[event.category], locale)}</Badge>
          {event.sponsored ? <Badge variant="sponsored">{sponsoredLabel}</Badge> : null}
        </div>
        <h3 className="truncate font-semibold">
          <Link href={`/v/${event.venue.slug}?tab=events`} className="after:absolute after:inset-0 after:content-['']">
            {event.title}
          </Link>
        </h3>
        <p className="truncate text-sm text-muted-foreground">
          {event.venue.name} · {event.venue.neighborhood}
        </p>
        <p className="text-sm font-medium">
          {formatDay(event.startsAt, locale)} · <span className="ltr-nums">{formatTime(event.startsAt, locale)}</span>
        </p>
      </div>
    </li>
  );
}

export default async function LandingPage() {
  const [locale, now] = await Promise.all([pageLocale(), serverNow()]);
  const t = await getTranslations();
  const [feed, stats, plans, combos] = await Promise.all([
    homeFeed({ governorate: 'tunis' }, { now, locale, source: 'web' }),
    platformStats(),
    loadPublicPlans(locale),
    listingCombos(),
  ]);

  const quick = HOME_QUICK_CATEGORIES.map((c) => ({
    href: c.kind === 'type' ? `/explore?types=${c.value}` : `/explore?amenities=${c.value}`,
    label: c.kind === 'type' ? typeLabel(c.value, locale) : amenityLabel(c.value, locale),
  }));
  const heroCards = feed.topRated.slice(0, 2);
  const areaLinks = combos.filter((c) => c.neighborhood && (c.type === 'cafe' || c.type === 'restaurant')).slice(0, 14);
  const iosUrl = process.env.NEXT_PUBLIC_IOS_APP_URL || null;
  const androidUrl = getAndroidAppUrl();

  const features = [
    { icon: UtensilsCrossed, title: t('landing.featureMenuTitle'), body: t('landing.featureMenuBody') },
    { icon: QrCode, title: t('landing.featureQrTitle'), body: t('landing.featureQrBody') },
    { icon: LayoutTemplate, title: t('landing.featurePhysicalTitle'), body: t('landing.featurePhysicalBody') },
    { icon: Megaphone, title: t('landing.featureBoostTitle'), body: t('landing.featureBoostBody') },
    { icon: BarChart3, title: t('landing.featureAnalyticsTitle'), body: t('landing.featureAnalyticsBody') },
  ];
  const tileRows = [
    { name: t('web.landing.tileItem1'), oldMillimes: 4500, newMillimes: 5000 },
    { name: t('web.landing.tileItem2'), oldMillimes: 12000, newMillimes: 9500 },
    { name: t('web.landing.tileItem3'), oldMillimes: 3800, newMillimes: 4200 },
  ];

  return (
    <>
      {/* ── Hero: find your café ─────────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#fffaf4] via-[#fff2e4] to-[#ffd4ad] text-[#351c13]">
        <div aria-hidden="true" className="absolute end-[5%] top-1/2 hidden size-[38vw] -translate-y-1/2 rounded-full border border-white/80 bg-orange-300/20 ring-[4rem] ring-white/25 lg:block" />
        <div className="container relative grid items-center gap-10 py-14 md:py-20 lg:grid-cols-[1.15fr_1fr]">
          <div className="space-y-6">
            <Badge className="bg-orange-100 text-orange-900 gap-2 before:size-2 before:rounded-full before:bg-orange-500">{t('web.landing.eyebrow')}</Badge>
            <h1 className="font-display text-4xl font-extrabold tracking-[-0.045em] leading-[1.08] sm:text-5xl lg:text-6xl">
              {t('landing.heroTitle')}
            </h1>
            <p className="max-w-xl text-lg text-[#705044]">{t('landing.heroSubtitle')}</p>
            <form action="/explore" method="get" role="search" className="flex max-w-xl gap-2 rounded-2xl bg-card p-2 shadow-lift">
              <label htmlFor="hero-q" className="sr-only">
                {t('home.searchPlaceholder')}
              </label>
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 hidden sm:block size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input
                  id="hero-q"
                  name="q"
                  type="search"
                  maxLength={80}
                  placeholder={t('home.searchPlaceholder')}
                  className="h-12 w-full rounded-xl bg-transparent ps-3 sm:ps-10 pe-3 text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>
              <Button type="submit" size="lg" className="max-sm:size-12 max-sm:p-0">
                <Search className="size-5 sm:hidden" aria-hidden="true" />
                <span className="max-sm:sr-only">{t('common.search')}</span>
              </Button>
            </form>
            <Button asChild variant="outline" size="lg" className="border-orange-300 bg-white/80 text-orange-950 hover:bg-white">
              <a href={androidUrl} target="_blank" rel="noopener noreferrer">
                <Smartphone className="size-5" aria-hidden="true" />
                Google Play
              </a>
            </Button>
            <ul className="flex flex-wrap gap-2" aria-label={t('web.landing.quickCategories')}>
              {quick.map((c) => (
                <li key={c.href}>
                  <Link
                    href={c.href}
                    className="inline-flex rounded-full border border-orange-200 bg-white/80 px-3.5 py-1.5 text-sm font-semibold text-orange-950 transition-colors hover:bg-orange-100"
                  >
                    {c.label}
                  </Link>
                </li>
              ))}
            </ul>
            {stats.venues > 0 && <dl className="grid max-w-xl grid-cols-3 gap-4 border-t border-orange-900/15 pt-6">
              {[
                { value: stats.venues, label: t('web.landing.statVenues') },
                { value: stats.items, label: t('web.landing.statItems') },
                { value: stats.areas, label: t('web.landing.statAreas') },
              ].map((s) => (
                <div key={s.label} className="flex flex-col">
                  <dt className="text-sm text-[#705044]">{s.label}</dt>
                  <dd className="ltr-nums order-first font-display text-3xl font-extrabold">
                    {new Intl.NumberFormat('fr-FR').format(s.value)}
                  </dd>
                </div>
              ))}
            </dl>}
          </div>
          {heroCards.length > 0 ? (
            <div className="relative hidden min-h-[26rem] lg:block" aria-hidden="true">
              {heroCards.map((venue, i) => (
                <div
                  key={venue.id}
                  className={
                    i === 0
                      ? 'absolute end-6 top-0 w-80 rotate-2 transition-transform hover:rotate-0'
                      : 'absolute start-0 top-40 w-80 -rotate-3 transition-transform hover:rotate-0'
                  }
                  inert
                >
                  <VenueCard venue={venue} priority={i === 0} className="shadow-lift" />
                </div>
              ))}
            </div>
          ) : (
            <div className="hidden justify-center lg:flex"><LogoMark className="size-48 -rotate-6 shadow-lift" /></div>
          )}
        </div>
      </section>

      <div className="container space-y-16 py-14">
        {/* ── Highlights near Tunis ─────────────────────────────────────── */}
        {feed.featured.length > 0 ? (
          <section className="space-y-5" aria-labelledby="featured-title">
            <div id="featured-title">
              <SectionTitle title={t('web.landing.featuredTitle', { area: feed.area.label })} href="/explore" cta={t('common.seeAll')} />
            </div>
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {feed.featured.slice(0, 4).map((venue) => (
                <li key={venue.id}>
                  <VenueCard venue={venue} className="h-full" />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {feed.openNow.length > 0 ? (
          <section className="space-y-5">
            <SectionTitle title={t('web.landing.openNowTitle', { area: feed.area.label })} href="/explore?openNow=true" cta={t('common.seeAll')} />
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {feed.openNow.slice(0, 4).map((venue) => (
                <li key={venue.id}>
                  <VenueCard venue={venue} className="h-full" />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {feed.eventsThisWeek.length > 0 ? (
          <section className="space-y-5">
            <SectionTitle title={t('home.eventsThisWeek')} />
            <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {feed.eventsThisWeek.slice(0, 6).map((event) => (
                <EventTile key={event.id} event={event} locale={locale} sponsoredLabel={t('common.sponsored')} />
              ))}
            </ul>
          </section>
        ) : null}

        {feed.topRated.length > 2 ? (
          <section className="space-y-5">
            <SectionTitle title={t('home.topRatedIn', { area: feed.area.label })} href="/explore?sort=rating" cta={t('common.seeAll')} />
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {feed.topRated.slice(0, 8).map((venue) => (
                <li key={venue.id}>
                  <VenueCard venue={venue} className="h-full" />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {areaLinks.length > 0 ? (
          <section className="space-y-4">
            <SectionTitle title={t('web.landing.browseAreas')} />
            <ul className="flex flex-wrap gap-2">
              {areaLinks.map((c) => (
                <li key={`${c.type}/${c.governorate}/${c.neighborhood?.slug}`}>
                  <Link
                    href={listingPath({ locale, type: c.type, governorate: c.governorate, neighborhoodSlug: c.neighborhood?.slug })}
                    className="inline-flex items-center gap-1.5 rounded-full border bg-card px-4 py-2 text-sm font-medium transition-colors hover:border-primary hover:bg-accent"
                  >
                    {t('web.listing.titleArea', {
                      type: t(`web.typePlural.${c.type}`),
                      area: locale === 'ar' && c.neighborhood?.nameAr ? c.neighborhood.nameAr : (c.neighborhood?.name ?? ''),
                    })}
                    <span className="ltr-nums text-xs text-muted-foreground">{c.venueCount}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* ── App ──────────────────────────────────────────────────────── */}
        <section id="app" className="scroll-mt-20 overflow-hidden rounded-3xl bg-primary text-primary-foreground">
          <div className="grid gap-8 p-8 sm:p-12 md:grid-cols-[1.4fr_1fr] md:items-center">
            <div className="space-y-4">
              <h2 className="font-display text-3xl font-extrabold leading-tight">{t('web.landing.appTitle')}</h2>
              <p className="text-lg text-primary-foreground/90">{t('web.landing.appBody')}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                {iosUrl ? (
                  <Button asChild size="lg" variant="secondary">
                    <a href={iosUrl} rel="noopener noreferrer">
                      <Smartphone className="size-5" aria-hidden="true" />
                      App Store
                    </a>
                  </Button>
                ) : null}
                {androidUrl ? (
                  <Button asChild size="lg" variant="secondary">
                    <a href={androidUrl} rel="noopener noreferrer">
                      <Smartphone className="size-5" aria-hidden="true" />
                      Google Play
                    </a>
                  </Button>
                ) : null}
                {!iosUrl && !androidUrl ? (
                  <Badge className="bg-white/15 px-4 py-2 text-sm text-white">{t('web.landing.appSoon')}</Badge>
                ) : null}
                <Button asChild size="lg" variant="outline" className="border-white/40 bg-white/10 text-white hover:bg-white/20 hover:text-white">
                  <Link href="/explore">{t('web.landing.useWeb')}</Link>
                </Button>
              </div>
            </div>
            <ul className="space-y-3 text-sm">
              {[t('web.landing.appPoint1'), t('web.landing.appPoint2'), t('web.landing.appPoint3')].map((point) => (
                <li key={point} className="flex gap-3 rounded-xl bg-white/10 p-3">
                  <QrCode className="size-5 shrink-0" aria-hidden="true" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ── For businesses ───────────────────────────────────────────── */}
        <section id="business" className="scroll-mt-20 space-y-12">
          <div className="max-w-3xl space-y-3">
            <Badge>{t('nav.forBusinesses')}</Badge>
            <h2 className="font-display text-3xl font-extrabold leading-tight sm:text-4xl">{t('landing.businessTitle')}</h2>
            <p className="text-lg text-muted-foreground">{t('landing.businessSubtitle')}</p>
          </div>

          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {features.map(({ icon: Icon, title, body }) => (
              <li key={title} className="space-y-2 rounded-2xl border bg-card p-5 shadow-soft">
                <span className="flex size-11 items-center justify-center rounded-xl bg-accent text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="font-display font-bold">{title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>

          <div className="space-y-6 rounded-3xl bg-accent/50 p-6 sm:p-10">
            <div className="max-w-3xl space-y-2">
              <h3 className="font-display text-2xl font-extrabold sm:text-3xl">{t('web.landing.physicalTitle')}</h3>
              <p className="text-muted-foreground">{t('web.landing.physicalBody')}</p>
            </div>
            <TileSwap
              rows={tileRows}
              currency={currencySymbol(locale)}
              title={t('web.landing.boardTitle')}
              guideTitle={t('web.landing.guideTitle')}
              swapLabel={({ position, remove, add, item }) =>
                t('web.landing.swapLine', { item, position, remove: remove || t('web.landing.blankTile'), add: add || t('web.landing.blankTile') })
              }
            />
            <p className="text-sm text-muted-foreground">
              {t('web.landing.physicalFoot', { price: formatTND(tileRows[0]!.newMillimes, locale) })}
            </p>
          </div>

          <div className="space-y-6">
            <h3 className="font-display text-2xl font-extrabold">{t('landing.howItWorks')}</h3>
            <ol className="grid gap-5 md:grid-cols-3">
              {[t('landing.step1'), t('landing.step2'), t('landing.step3')].map((step, index) => (
                <li key={step} className="flex gap-3 rounded-2xl border bg-card p-5">
                  <span className="ltr-nums flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                    {index + 1}
                  </span>
                  <p className="pt-1.5 text-sm font-medium leading-relaxed">{step}</p>
                </li>
              ))}
            </ol>
          </div>

          {plans.length > 0 ? (
            <div className="space-y-6">
              <SectionTitle title={t('pricing.title')} href="/business/pricing" cta={t('web.pricing.compare')} />
              <PlanCards plans={plans} locale={locale} />
            </div>
          ) : null}

          <div className="flex flex-col items-start gap-4 rounded-3xl bg-secondary p-8 text-secondary-foreground sm:flex-row sm:items-center sm:justify-between sm:p-10">
            <div className="space-y-1">
              <p className="font-display text-2xl font-extrabold">{t('web.landing.ctaTitle')}</p>
              <p className="text-secondary-foreground/85">{t('web.landing.ctaBody')}</p>
            </div>
            <Button asChild size="xl" className="h-auto min-h-12 whitespace-normal py-3 text-center">
              <Link href="/signup?as=business">{t('landing.businessCta')}</Link>
            </Button>
          </div>
        </section>
      </div>
    </>
  );
}
