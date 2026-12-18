'use client';

import { VENUE_SORTS, coarsenCoordinates, type BannerDto, type VenueCard as VenueCardDto } from '@ordery/shared';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  NativeSelect,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  cn,
  toast,
} from '@ordery/ui';
import { List, Map as MapIcon, Search, SlidersHorizontal, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { api } from '@/lib/api-client';
import { SponsoredBanner } from '../sponsored-banner';
import { VenueCard, VenueCardSkeleton } from '../venue-card';
import { ExploreFilters } from './explore-filters';
import { activeFilterCount, exploreQueryString, type ExploreParams } from './params';

const ExploreMap = dynamic(() => import('./explore-map'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-muted" aria-hidden="true" />,
});

export interface ExploreResult {
  items: VenueCardDto[];
  nextCursor: string | null;
  total: number;
  /** Sponsored `search_inline` banner (first page only). */
  banner?: BannerDto | null;
}

/** The inline banner comes after this many results (or after the last one). */
const BANNER_POSITION = 3;

export interface ExploreClientProps {
  params: ExploreParams;
  result: ExploreResult;
  /** Page size used by the server render (load-more pages use the same). */
  pageSize: number;
}

const GEO_PROMPTED_KEY = 'ordery_geo_auto';

export function ExploreClient({ params, result, pageSize }: ExploreClientProps) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [extra, setExtra] = useState<VenueCardDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(result.nextCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');
  const [locating, setLocating] = useState(false);
  const [query, setQuery] = useState(params.q ?? '');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  // A new server result (filters changed) resets the appended pages.
  useEffect(() => {
    setExtra([]);
    setCursor(result.nextCursor);
    setLoadError(false);
    setSelectedId(null);
  }, [result]);
  useEffect(() => setQuery(params.q ?? ''), [params.q]);

  const venues = useMemo(() => {
    const seen = new Set<string>();
    return [...result.items, ...extra].filter((v) => (seen.has(v.id) ? false : (seen.add(v.id), true)));
  }, [result.items, extra]);

  const userLocation = useMemo(() => {
    const lat = Number(params.lat);
    const lng = Number(params.lng);
    return params.lat && params.lng && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }, [params.lat, params.lng]);

  const navigate = useCallback(
    (next: ExploreParams) => {
      startTransition(() => {
        router.replace(`${pathname}${exploreQueryString(next)}`, { scroll: false });
      });
    },
    [pathname, router],
  );

  const update = useCallback(
    (patch: ExploreParams) => {
      const next: ExploreParams = { ...params };
      for (const [key, value] of Object.entries(patch) as [keyof ExploreParams, string | undefined][]) {
        if (value === undefined || value === '') delete next[key];
        else next[key] = value;
      }
      navigate(next);
    },
    [navigate, params],
  );

  const locate = useCallback(
    (silent = false) => {
      if (!('geolocation' in navigator)) {
        if (!silent) toast.error(t('web.explore.locationUnavailable'));
        return;
      }
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setLocating(false);
          // Coarse (~1 km): the exact position never leaves the browser.
          const coarse = coarsenCoordinates({ lat: position.coords.latitude, lng: position.coords.longitude });
          update({
            lat: String(coarse.lat),
            lng: String(coarse.lng),
            bbox: undefined,
            governorate: undefined,
            neighborhood: undefined,
            radius: params.radius ?? '10',
          });
        },
        () => {
          setLocating(false);
          if (!silent) toast.error(t('web.explore.locationDenied'));
        },
        { enableHighAccuracy: false, maximumAge: 600_000, timeout: 10_000 },
      );
    },
    [params.radius, t, update],
  );

  // Use the browser location automatically when the visitor already allowed it and no area is chosen.
  useEffect(() => {
    if (params.lat || params.bbox || params.governorate || params.neighborhood) return;
    if (sessionStorage.getItem(GEO_PROMPTED_KEY)) return;
    sessionStorage.setItem(GEO_PROMPTED_KEY, '1');
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((status) => {
        if (status.state === 'granted') locate(true);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, []);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    setLoadError(false);
    try {
      const page = await api.get<ExploreResult>('/venues', {
        query: { ...params, cursor, limit: pageSize, source: 'web', locale },
      });
      setExtra((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch {
      setLoadError(true);
    } finally {
      setLoadingMore(false);
    }
  };

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    update({ q: query.trim() || undefined });
  };

  const selectVenue = (id: string | null) => {
    setSelectedId(id);
    if (id) {
      listRef.current
        ?.querySelector(`[data-venue-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const filterCount = activeFilterCount(params);
  const hasLocation = Boolean(userLocation);
  const selected = venues.find((v) => v.id === selectedId) ?? null;
  const fitKey = useMemo(() => {
    const { bbox: _bbox, ...rest } = params;
    void _bbox;
    return exploreQueryString(rest);
  }, [params]);

  const sortControl = (
    <NativeSelect
      aria-label={t('common.sort')}
      value={params.sort ?? 'recommended'}
      onChange={(e) => update({ sort: e.target.value === 'recommended' ? undefined : e.target.value })}
      className="w-auto min-w-40"
    >
      {VENUE_SORTS.map((sort) => (
        <option key={sort} value={sort} disabled={sort === 'distance' && !hasLocation}>
          {t(`search.sort.${sort}`)}
        </option>
      ))}
    </NativeSelect>
  );

  const filters = (
    <ExploreFilters
      params={params}
      onChange={update}
      onLocate={() => locate(false)}
      locating={locating}
      hasLocation={hasLocation}
    />
  );

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] flex-col">
      {/* Search + sort bar */}
      <div className="sticky top-16 z-30 border-b bg-background/95 backdrop-blur">
        <div className="container flex flex-wrap items-center gap-2 py-3">
          <form onSubmit={submitSearch} role="search" className="relative min-w-0 flex-1 basis-64">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search.placeholder')}
              aria-label={t('search.placeholder')}
              className="ps-9"
              maxLength={80}
            />
          </form>
          <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" className="lg:hidden">
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                {filterCount > 0 ? t('filters.active', { count: filterCount }) : t('filters.title')}
              </Button>
            </SheetTrigger>
            <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto" closeLabel={t('common.close')}>
              <SheetHeader>
                <SheetTitle>{t('filters.title')}</SheetTitle>
              </SheetHeader>
              <div className="py-4">{filters}</div>
              <div className="sticky bottom-0 flex gap-2 border-t bg-card py-3">
                <Button variant="ghost" onClick={() => navigate(params.q ? { q: params.q } : {})}>
                  {t('filters.clearAll')}
                </Button>
                <Button className="flex-1" onClick={() => setFiltersOpen(false)}>
                  {t('filters.showResults')}
                </Button>
              </div>
            </SheetContent>
          </Sheet>
          {sortControl}
          <div className="flex rounded-xl border bg-card p-0.5 lg:hidden" role="group" aria-label={t('web.explore.view')}>
            <Button
              size="sm"
              variant={mobileView === 'list' ? 'soft' : 'ghost'}
              aria-pressed={mobileView === 'list'}
              onClick={() => setMobileView('list')}
            >
              <List className="size-4" aria-hidden="true" />
              {t('search.viewList')}
            </Button>
            <Button
              size="sm"
              variant={mobileView === 'map' ? 'soft' : 'ghost'}
              aria-pressed={mobileView === 'map'}
              onClick={() => setMobileView('map')}
            >
              <MapIcon className="size-4" aria-hidden="true" />
              {t('search.viewMap')}
            </Button>
          </div>
        </div>
        {pending ? (
          <div className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden" role="progressbar" aria-label={t('common.loading')}>
            <div className="h-full w-1/3 animate-[shimmer_1s_infinite] bg-primary" />
          </div>
        ) : null}
      </div>

      <div className="container grid flex-1 grid-cols-1 gap-6 py-6 lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_minmax(0,1.1fr)]">
        <aside className="hidden lg:block" aria-label={t('filters.title')}>
          <div className="sticky top-36 max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto pe-2">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">{t('filters.title')}</h2>
              {filterCount > 0 ? (
                <Button variant="link" size="sm" onClick={() => navigate(params.q ? { q: params.q } : {})}>
                  {t('filters.clearAll')}
                </Button>
              ) : null}
            </div>
            {filters}
          </div>
        </aside>

        <section
          ref={listRef}
          aria-labelledby="explore-results-title"
          aria-busy={pending}
          className={cn('min-w-0 space-y-4', mobileView === 'map' && 'hidden lg:block')}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 id="explore-results-title" className="font-display text-xl font-extrabold">
              {params.q ? t('web.explore.resultsFor', { q: params.q }) : t('web.explore.title')}
            </h1>
            <p className="ltr-nums text-sm text-muted-foreground" aria-live="polite">
              {t('search.results', { count: result.total })}
            </p>
          </div>
          {params.bbox ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              {t('web.explore.inThisArea')}
              <Button variant="link" size="sm" className="h-auto p-0" onClick={() => update({ bbox: undefined })}>
                <X className="size-3.5" aria-hidden="true" />
                {t('common.clear')}
              </Button>
            </p>
          ) : null}

          {venues.length === 0 ? (
            <EmptyState
              icon={<Search className="size-6" aria-hidden="true" />}
              title={t('search.noResults')}
              action={
                <Button variant="outline" onClick={() => navigate({})}>
                  {t('filters.clearAll')}
                </Button>
              }
            />
          ) : (
            <ul className={cn('grid grid-cols-1 gap-4 transition-opacity', pending && 'opacity-60')}>
              {venues.map((venue, index) => (
                <Fragment key={venue.id}>
                  <li data-venue-id={venue.id} className="min-w-0">
                    <VenueCard
                      venue={venue}
                      layout="row"
                      priority={index < 2}
                      selected={venue.id === selectedId}
                      onHover={setHoveredId}
                    />
                  </li>
                  {result.banner && index === Math.min(BANNER_POSITION, venues.length) - 1 ? (
                    <li className="min-w-0">
                      <SponsoredBanner banner={result.banner} />
                    </li>
                  ) : null}
                </Fragment>
              ))}
            </ul>
          )}

          {loadingMore ? (
            <div className="grid gap-4">
              <VenueCardSkeleton layout="row" />
              <VenueCardSkeleton layout="row" />
            </div>
          ) : null}
          {loadError ? <ErrorState title={t('errors.generic')} action={<Button onClick={loadMore}>{t('common.retry')}</Button>} /> : null}
          {cursor && !loadingMore && !loadError ? (
            <div className="flex justify-center">
              <Button variant="outline" onClick={loadMore}>
                {t('common.loadMore')}
              </Button>
            </div>
          ) : null}
        </section>

        <section
          aria-label={t('search.viewMap')}
          className={cn(
            'relative min-h-[60dvh] overflow-hidden rounded-2xl border lg:sticky lg:top-36 lg:block lg:h-[calc(100dvh-10rem)]',
            mobileView === 'list' && 'hidden',
          )}
        >
          <ExploreMap
            venues={venues}
            selectedId={selectedId}
            hoveredId={hoveredId}
            onSelect={selectVenue}
            onSearchArea={(bbox) =>
              update({ bbox, lat: undefined, lng: undefined, governorate: undefined, neighborhood: undefined })
            }
            fitKey={fitKey}
            userLocation={userLocation}
            labels={{
              searchArea: t('search.searchThisArea'),
              sponsored: t('common.sponsored'),
              mapLabel: t('web.explore.mapLabel'),
              recenter: t('home.useMyLocation'),
            }}
          />
          {selected ? (
            <div className="absolute inset-x-3 bottom-3 z-[600] mx-auto max-w-md">
              <div className="relative">
                <VenueCard venue={selected} layout="row" className="shadow-lift" />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="absolute end-1 top-1 z-10 bg-card/90"
                  onClick={() => setSelectedId(null)}
                  aria-label={t('common.close')}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
