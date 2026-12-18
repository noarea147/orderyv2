import {
  AMENITY_LABELS,
  type Amenity,
  EVENT_CATEGORY_LABELS,
  type EventCategory,
  ITEM_TAG_LABELS,
  type ItemTag,
  type Locale,
  type OpenStatusDto,
  VENUE_TYPE_LABELS,
  type VenueCard,
  type VenueType,
  describeOpenStatus,
  formatDistance,
  formatTND,
  labelOf,
  priceLevelSymbols,
} from '@ordery/shared';
import type { TFunction } from 'i18next';

export function money(millimes: number, locale: string): string {
  return formatTND(millimes, locale as Locale);
}

export function venueTypes(types: readonly string[], locale: string, max = 2): string {
  return types
    .slice(0, max)
    .map((ty) => labelOf(VENUE_TYPE_LABELS[ty as VenueType], locale))
    .join(' · ');
}

export function amenityLabel(a: string, locale: string): string {
  const labels = AMENITY_LABELS[a as Amenity];
  return labels ? labelOf(labels, locale) : a;
}

export function tagLabel(tag: string, locale: string): string {
  const labels = ITEM_TAG_LABELS[tag as ItemTag];
  return labels ? labelOf(labels, locale) : tag;
}

export function categoryLabel(c: string, locale: string): string {
  const labels = EVENT_CATEGORY_LABELS[c as EventCategory];
  return labels ? labelOf(labels, locale) : c;
}

export function priceLevelText(level: number | null | undefined, locale: string): string {
  return priceLevelSymbols(level ?? null, locale);
}

/** "Open · closes 01:00" for a card or a detail (uses the server label when present). */
export function openStatusText(
  t: TFunction,
  card: Pick<VenueCard, 'openStatus'> & { statusLabel?: VenueCard['statusLabel'] },
): string {
  const label = card.statusLabel ?? describeFromDto(card.openStatus);
  const { time, weekday } = label.params;
  return t(label.key, {
    time,
    day: weekday !== undefined ? t(`weekdays.long.${weekday}`) : undefined,
  });
}

function describeFromDto(s: OpenStatusDto) {
  return describeOpenStatus({
    isOpen: s.isOpen,
    closesAt: s.closesAt ? new Date(s.closesAt) : null,
    opensAt: s.opensAt ? new Date(s.opensAt) : null,
    reason: s.reason,
  });
}

export function distanceText(meters: number | null | undefined, locale: string): string | null {
  if (meters === null || meters === undefined) return null;
  return formatDistance(meters, locale);
}

/** Whole days between an ISO date and now (≥ 0). */
export function daysAgo(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const ms = now - new Date(iso).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

export function menuUpdatedText(t: TFunction, iso: string | null | undefined): string | null {
  const d = daysAgo(iso);
  if (d === null) return null;
  return d === 0 ? t('venue.menuUpdatedToday') : t('venue.menuUpdatedDaysAgo', { count: d });
}

const TZ = 'Africa/Tunis';
/** Local Tunis date/time ("sam. 14 déc. · 20:30"). */
export function dateTimeText(iso: string, locale: string): string {
  const tag = locale === 'ar' ? 'ar-TN' : locale === 'en' ? 'en-GB' : 'fr-FR';
  try {
    return new Intl.DateTimeFormat(tag, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: TZ,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function timeText(iso: string, locale: string): string {
  const tag = locale === 'ar' ? 'ar-TN' : locale === 'en' ? 'en-GB' : 'fr-FR';
  try {
    return new Intl.DateTimeFormat(tag, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: TZ,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}

export function dateText(iso: string, locale: string): string {
  const tag = locale === 'ar' ? 'ar-TN' : locale === 'en' ? 'en-GB' : 'fr-FR';
  try {
    return new Intl.DateTimeFormat(tag, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: TZ,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}
