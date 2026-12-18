'use client';

import {
  formatDistance,
  formatTND,
  priceLevelSymbols,
  type Locale,
  type VenueCard as VenueCardDto,
} from '@ordery/shared';
import { Badge, cn } from '@ordery/ui';
import { BadgeCheck, MapPin, Star, UtensilsCrossed } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { trackWeb } from '@/lib/web-analytics';
import { areaLabelOf, formatRating, statusLine, typeLabels } from './format';

export interface VenueCardProps {
  venue: VenueCardDto;
  /** `grid`: image on top (carousels, grids) · `row`: image on the side (result lists). */
  layout?: 'grid' | 'row';
  priority?: boolean;
  selected?: boolean;
  onHover?: (id: string | null) => void;
  className?: string;
}

/** Venue card of the public web. Sponsored cards always carry the "Sponsorisé" badge. */
export function VenueCard({ venue, layout = 'grid', priority, selected, onHover, className }: VenueCardProps) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const status = statusLine(t, venue);
  const row = layout === 'row';

  const onClick = () => {
    if (venue.sponsored && venue.boostId) {
      trackWeb({ venueId: venue.id, type: 'boost_click', meta: { boostId: venue.boostId } });
    }
  };

  return (
    <article
      className={cn(
        'group relative overflow-hidden rounded-2xl border bg-card shadow-soft transition-shadow hover:shadow-lift focus-within:ring-2 focus-within:ring-ring',
        row ? 'flex gap-0' : 'flex flex-col',
        selected && 'ring-2 ring-primary',
        className,
      )}
      onMouseEnter={onHover ? () => onHover(venue.id) : undefined}
      onMouseLeave={onHover ? () => onHover(null) : undefined}
    >
      <div
        className={cn(
          'relative shrink-0 overflow-hidden bg-muted',
          row ? 'w-32 sm:w-44' : 'aspect-[16/10] w-full',
        )}
      >
        {venue.coverImage ? (
          <Image
            src={venue.coverImage.card}
            alt=""
            fill
            priority={priority}
            sizes={row ? '176px' : '(min-width: 1024px) 320px, (min-width: 640px) 45vw, 90vw'}
            className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <UtensilsCrossed className="size-8" aria-hidden="true" />
          </div>
        )}
        {venue.sponsored ? (
          <Badge variant="sponsored" className="absolute start-2 top-2 shadow-soft">
            {t('common.sponsored')}
          </Badge>
        ) : null}
      </div>

      <div className={cn('flex min-w-0 flex-1 flex-col gap-1.5', row ? 'p-3 sm:p-4' : 'p-4')}>
        <h3 className="flex items-center gap-1.5 font-display text-base font-bold leading-snug">
          <Link
            href={`/v/${venue.slug}`}
            onClick={onClick}
            dir="auto"
            className="truncate after:absolute after:inset-0 after:content-[''] focus:outline-none"
          >
            {venue.name}
          </Link>
          {venue.verified ? (
            <BadgeCheck className="size-4 shrink-0 text-secondary" aria-label={t('venue.verified')} />
          ) : null}
        </h3>

        <p className="truncate text-sm text-muted-foreground">
          {typeLabels(venue.types, locale, 2)}
          {venue.priceLevel ? (
            <span className="ltr-nums ms-1.5 font-semibold text-foreground/80">
              · {priceLevelSymbols(venue.priceLevel, locale)}
            </span>
          ) : null}
        </p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {venue.reviewCount > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold">
              <Star className="size-4 fill-star text-star" aria-hidden="true" />
              <span className="ltr-nums">{formatRating(venue.avgRating, locale)}</span>
              <span className="font-normal text-muted-foreground">
                ({t('venue.reviewsCount', { count: venue.reviewCount })})
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">{t('venue.noReviews')}</span>
          )}
        </div>

        <p
          className={cn(
            'text-sm font-semibold',
            venue.openStatus.isOpen ? 'text-success' : 'text-muted-foreground',
          )}
        >
          <span className="ltr-nums" dir="auto">
            {status}
          </span>
        </p>

        <p className="mt-auto flex items-center gap-1 truncate text-xs text-muted-foreground">
          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {areaLabelOf(venue.governorate, venue.neighborhood, locale)}
            {venue.city && venue.city !== venue.neighborhood ? `, ${venue.city}` : ''}
          </span>
          {venue.distanceMeters !== null ? (
            <span className="ltr-nums ms-auto shrink-0 font-medium">
              {formatDistance(venue.distanceMeters, locale)}
            </span>
          ) : null}
        </p>

        {venue.matchedItems && venue.matchedItems.length > 0 ? (
          <ul className="mt-1 space-y-0.5 border-t pt-2 text-xs">
            {venue.matchedItems.map((item) => (
              <li key={item.id} className={cn('truncate', !item.available && 'text-muted-foreground line-through')}>
                {t(item.hasVariants ? 'publicApi.matchedItemFrom' : 'publicApi.matchedItem', {
                  item: item.name,
                  price: formatTND(item.priceMillimes, locale),
                })}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </article>
  );
}

export function VenueCardSkeleton({ layout = 'grid' }: { layout?: 'grid' | 'row' }) {
  return (
    <div
      className={cn('overflow-hidden rounded-2xl border bg-card', layout === 'row' ? 'flex' : '')}
      aria-hidden="true"
    >
      <div className={cn('animate-pulse bg-muted', layout === 'row' ? 'h-32 w-32 sm:w-44' : 'aspect-[16/10]')} />
      <div className="flex-1 space-y-2 p-4">
        <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
        <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );
}
