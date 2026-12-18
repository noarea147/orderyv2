import {
  EVENT_CATEGORY_LABELS,
  formatTND,
  labelOf,
  parseRRule,
  type EventDto,
  type Locale,
} from '@ordery/shared';
import { Badge, Button, EmptyState } from '@ordery/ui';
import { CalendarDays, Clock, Repeat } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { formatDay, formatTime, intlLocale } from '../format';

function recurrenceLabel(event: EventDto, t: ReturnType<typeof useTranslations>): string | null {
  if (!event.rrule) return null;
  const rule = parseRRule(event.rrule);
  if (!rule) return null;
  if (rule.freq === 'DAILY') return t('event.recurringDaily');
  if (rule.freq === 'WEEKLY') {
    const days = rule.byDay;
    if (days.length > 0) return t('event.recurringWeekly', { day: days.map((d) => t(`weekdays.long.${d}`)).join(', ') });
  }
  return null;
}

function EventCard({ event, locale, past }: { event: EventDto; locale: Locale; past?: boolean }) {
  const t = useTranslations();
  const start = new Date(event.startsAt);
  const recurring = recurrenceLabel(event, t);
  const day = new Intl.DateTimeFormat(intlLocale(locale), { day: 'numeric', timeZone: 'Africa/Tunis' }).format(start);
  const month = new Intl.DateTimeFormat(intlLocale(locale), { month: 'short', timeZone: 'Africa/Tunis' }).format(start);
  return (
    <li className="flex gap-4 rounded-2xl border bg-card p-4 shadow-soft">
      <div
        className="flex size-16 shrink-0 flex-col items-center justify-center rounded-xl bg-secondary text-secondary-foreground"
        aria-hidden="true"
      >
        <span className="ltr-nums font-display text-2xl font-extrabold leading-none">{day}</span>
        <span className="text-xs font-semibold uppercase">{month}</span>
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{labelOf(EVENT_CATEGORY_LABELS[event.category], locale)}</Badge>
          {event.sponsored ? <Badge variant="sponsored">{t('common.sponsored')}</Badge> : null}
          {past ? <Badge variant="neutral">{t('event.past')}</Badge> : null}
        </div>
        <h4 className="font-display text-base font-bold leading-snug">{event.title}</h4>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-4" aria-hidden="true" />
            {formatDay(event.startsAt, locale)}
          </span>
          <span className="ltr-nums inline-flex items-center gap-1">
            <Clock className="size-4" aria-hidden="true" />
            {formatTime(event.startsAt, locale)} – {formatTime(event.endsAt, locale)}
          </span>
          {recurring ? (
            <span className="inline-flex items-center gap-1">
              <Repeat className="size-4" aria-hidden="true" />
              {recurring}
            </span>
          ) : null}
        </p>
        {event.description ? <p className="line-clamp-3 text-sm leading-relaxed">{event.description}</p> : null}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <span className="ltr-nums text-sm font-bold text-primary">
            {event.priceMillimes ? formatTND(event.priceMillimes, locale) : t('event.free')}
          </span>
          {event.bookingUrl && !past ? (
            <Button asChild size="sm" variant="outline">
              <a href={event.bookingUrl} target="_blank" rel="noopener noreferrer">
                {t('event.book')}
              </a>
            </Button>
          ) : null}
        </div>
      </div>
      {event.coverImage ? (
        <Image
          src={event.coverImage.card}
          alt=""
          width={120}
          height={120}
          className="hidden size-28 shrink-0 rounded-xl object-cover sm:block"
          loading="lazy"
        />
      ) : null}
    </li>
  );
}

export function EventsPanel({
  events,
  locale,
}: {
  events: { upcoming: EventDto[]; past: EventDto[] };
  locale: Locale;
}) {
  const t = useTranslations();
  return (
    <div className="space-y-6">
      {events.upcoming.length === 0 ? (
        <EmptyState icon={<CalendarDays className="size-6" aria-hidden="true" />} title={t('venue.noEvents')} />
      ) : (
        <ul className="space-y-3">
          {events.upcoming.map((event) => (
            <EventCard key={event.id} event={event} locale={locale} />
          ))}
        </ul>
      )}
      {events.past.length > 0 ? (
        <details className="group">
          <summary className="cursor-pointer text-sm font-semibold text-muted-foreground hover:text-foreground">
            {t('web.venue.pastEvents', { count: events.past.length })}
          </summary>
          <ul className="mt-3 space-y-3 opacity-80">
            {events.past.map((event) => (
              <EventCard key={event.id} event={event} locale={locale} past />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
