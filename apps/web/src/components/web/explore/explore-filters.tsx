'use client';

import {
  AMENITIES,
  GOVERNORATES,
  VENUE_TYPES,
  isGovernorateCode,
  priceLevelSymbols,
  type Locale,
} from '@ordery/shared';
import { Button, Label, NativeSelect, Switch, cn } from '@ordery/ui';
import { LocateFixed, Star } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCatalog } from '@/lib/use-catalog';
import { amenityLabel, typeLabel } from '../format';
import { csvValues, toggleCsv, type ExploreParams } from './params';

const RADII = ['1', '3', '5', '10', '20', '50'];
const RATINGS = ['3.5', '4', '4.5'];

export interface ExploreFiltersProps {
  params: ExploreParams;
  onChange: (patch: ExploreParams, opts?: { replaceAll?: boolean }) => void;
  onLocate: () => void;
  locating: boolean;
  hasLocation: boolean;
}

function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'tap-target inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        pressed
          ? 'border-primary bg-primary text-primary-foreground'
          : 'bg-card text-foreground hover:border-primary/60 hover:bg-accent',
      )}
    >
      {children}
    </button>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-2.5">
      <legend className="text-sm font-bold">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Filter controls of `/explore` (desktop sidebar and mobile sheet). Every change updates the URL. */
export function ExploreFilters({ params, onChange, onLocate, locating, hasLocation }: ExploreFiltersProps) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const types = csvValues(params.types);
  const amenities = csvValues(params.amenities);
  const prices = csvValues(params.priceLevel);
  const governorate = params.governorate && isGovernorateCode(params.governorate) ? params.governorate : '';
  const { neighborhoods } = useCatalog();
  const hoods = neighborhoods.filter((h) => h.governorate === governorate);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3">
        <Label htmlFor="filter-open-now" className="cursor-pointer text-sm font-bold">
          {t('filters.openNow')}
        </Label>
        <Switch
          id="filter-open-now"
          checked={params.openNow === 'true'}
          onCheckedChange={(checked) => onChange({ openNow: checked ? 'true' : undefined })}
        />
      </div>

      <Group title={t('filters.distance')}>
        {hasLocation ? (
          <NativeSelect
            aria-label={t('filters.distance')}
            value={params.radius ?? '10'}
            onChange={(e) => onChange({ radius: e.target.value })}
          >
            {RADII.map((km) => (
              <option key={km} value={km}>
                {t('filters.within', { km })}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <Button type="button" variant="outline" className="w-full" onClick={onLocate} loading={locating}>
            <LocateFixed className="size-4" aria-hidden="true" />
            {t('home.useMyLocation')}
          </Button>
        )}
      </Group>

      <Group title={t('filters.governorate')}>
        <NativeSelect
          aria-label={t('filters.governorate')}
          value={governorate}
          onChange={(e) =>
            onChange({ governorate: e.target.value || undefined, neighborhood: undefined, bbox: undefined })
          }
        >
          <option value="">{t('web.explore.anyArea')}</option>
          {GOVERNORATES.map((g) => (
            <option key={g.code} value={g.code}>
              {locale === 'ar' ? g.nameAr : locale === 'en' ? g.nameEn : g.nameFr}
            </option>
          ))}
        </NativeSelect>
        {hoods.length > 0 ? (
          <NativeSelect
            aria-label={t('filters.neighborhood')}
            value={params.neighborhood ?? ''}
            onChange={(e) => onChange({ neighborhood: e.target.value || undefined, bbox: undefined })}
          >
            <option value="">{t('web.explore.anyNeighborhood')}</option>
            {hoods.map((h) => (
              <option key={h.slug} value={h.slug}>
                {locale === 'ar' && h.nameAr ? h.nameAr : h.name}
              </option>
            ))}
          </NativeSelect>
        ) : null}
      </Group>

      <Group title={t('filters.priceLevel')}>
        <div className="flex flex-wrap gap-2">
          {['1', '2', '3', '4'].map((level) => (
            <Chip
              key={level}
              pressed={prices.includes(level)}
              onClick={() => onChange({ priceLevel: toggleCsv(params.priceLevel, level) })}
            >
              <span className="ltr-nums">{priceLevelSymbols(Number(level), locale)}</span>
            </Chip>
          ))}
        </div>
      </Group>

      <Group title={t('web.explore.rating')}>
        <div className="flex flex-wrap gap-2">
          {RATINGS.map((rating) => (
            <Chip
              key={rating}
              pressed={params.minRating === rating}
              onClick={() => onChange({ minRating: params.minRating === rating ? undefined : rating })}
            >
              <Star className="size-3.5 fill-current" aria-hidden="true" />
              <span className="ltr-nums">
                {t('filters.minRating', { rating: locale === 'en' ? rating : rating.replace('.', ',') })}
              </span>
            </Chip>
          ))}
        </div>
      </Group>

      <Group title={t('filters.types')}>
        <div className="flex flex-wrap gap-2">
          {VENUE_TYPES.map((type) => (
            <Chip
              key={type}
              pressed={types.includes(type)}
              onClick={() => onChange({ types: toggleCsv(params.types, type) })}
            >
              {typeLabel(type, locale)}
            </Chip>
          ))}
        </div>
      </Group>

      <Group title={t('filters.amenities')}>
        <div className="flex flex-wrap gap-2">
          {AMENITIES.map((amenity) => (
            <Chip
              key={amenity}
              pressed={amenities.includes(amenity)}
              onClick={() => onChange({ amenities: toggleCsv(params.amenities, amenity) })}
            >
              {amenityLabel(amenity, locale)}
            </Chip>
          ))}
        </div>
      </Group>
    </div>
  );
}
