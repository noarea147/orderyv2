import { pickTranslation, type Locale, type VenueDetail } from '@ordery/shared';
import { Badge, cn } from '@ordery/ui';
import { Facebook, Instagram, MapPin, Moon, Phone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { amenityLabel, formatDay, socialUrl } from '../format';
import { MiniMap } from './mini-map';

/** Monday-first week, as Tunisian venues print it. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export interface HoursTableProps {
  hours: VenueDetail['hours'];
  /** Weekday (0 = Sunday) of today in Africa/Tunis. */
  today: number;
}

export function HoursTable({ hours, today }: HoursTableProps) {
  const t = useTranslations();
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{t('venue.hours')}</caption>
      <tbody>
        {WEEK.map((day) => {
          const ranges = hours.filter((h) => h.weekday === day);
          const isToday = day === today;
          return (
            <tr
              key={day}
              aria-current={isToday ? 'date' : undefined}
              className={cn('border-b last:border-0', isToday && 'bg-accent/60 font-semibold')}
            >
              <th scope="row" className="py-2 ps-2 text-start font-medium">
                {t(`weekdays.long.${day}`)}
                {isToday ? <span className="ms-2 text-xs font-bold text-primary">{t('common.today')}</span> : null}
              </th>
              <td className="py-2 pe-2 text-end">
                {ranges.length === 0 ? (
                  <span className="text-muted-foreground">{t('venue.closedAllDay')}</span>
                ) : (
                  <span className="ltr-nums inline-flex flex-col items-end">
                    {ranges.map((r) => (
                      <span key={`${r.opens}-${r.closes}`}>
                        {r.opens} – {r.closes}
                      </span>
                    ))}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export interface InfoPanelProps {
  venue: VenueDetail;
  locale: Locale;
  today: number;
  /** `YYYY-MM-DD` in Africa/Tunis. */
  todayDate: string;
}

export function InfoPanel({ venue, locale, today, todayDate }: InfoPanelProps) {
  const t = useTranslations();
  const description = venue.description ? pickTranslation(venue.description, locale) : '';
  const special = venue.specialHours.filter((s) => s.date >= todayDate).slice(0, 8);
  const ramadan = venue.ramadan;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        {description ? (
          <section className="space-y-2">
            <h3 className="font-display text-lg font-bold">{t('web.venue.about')}</h3>
            <p className="whitespace-pre-line leading-relaxed text-muted-foreground">{description}</p>
          </section>
        ) : null}

        <section className="space-y-2">
          <h3 className="font-display text-lg font-bold">{t('venue.hours')}</h3>
          {venue.hours.length > 0 ? (
            <HoursTable hours={venue.hours} today={today} />
          ) : (
            <p className="text-muted-foreground">{t('venue.status.noHours')}</p>
          )}
        </section>

        {ramadan ? (
          <section className="space-y-2 rounded-xl border border-secondary/30 bg-secondary/5 p-4">
            <h3 className="flex items-center gap-2 font-display text-base font-bold">
              <Moon className="size-4 text-secondary" aria-hidden="true" />
              {t('venue.ramadanHours')}
            </h3>
            <p className="text-sm">
              {t('web.venue.ramadanPeriod', {
                start: formatDay(ramadan.start, locale),
                end: formatDay(ramadan.end, locale),
              })}
            </p>
            <p className="ltr-nums text-base font-semibold">
              {ramadan.opens} – {ramadan.closes}
            </p>
            {ramadan.note ? <p className="text-sm text-muted-foreground">{ramadan.note}</p> : null}
          </section>
        ) : null}

        {special.length > 0 ? (
          <section className="space-y-2">
            <h3 className="font-display text-base font-bold">{t('venue.specialHours')}</h3>
            <ul className="divide-y rounded-xl border bg-card text-sm">
              {special.map((s) => (
                <li key={s.date} className="flex items-start justify-between gap-3 px-3 py-2">
                  <span>
                    <span className="font-medium">{formatDay(s.date, locale)}</span>
                    {s.note ? <span className="block text-xs text-muted-foreground">{s.note}</span> : null}
                  </span>
                  {s.closed || !s.opens || !s.closes ? (
                    <Badge variant="destructive">{t('venue.closedAllDay')}</Badge>
                  ) : (
                    <span className="ltr-nums font-semibold">
                      {s.opens} – {s.closes}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <div className="space-y-6">
        {venue.amenities.length > 0 ? (
          <section className="space-y-2">
            <h3 className="font-display text-lg font-bold">{t('venue.amenities')}</h3>
            <ul className="flex flex-wrap gap-2">
              {venue.amenities.map((a) => (
                <li key={a}>
                  <Badge variant="neutral" className="px-3 py-1 text-sm font-medium">
                    {amenityLabel(a, locale)}
                  </Badge>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="space-y-3">
          <h3 className="font-display text-lg font-bold">{t('venue.address')}</h3>
          <p className="flex items-start gap-2 text-sm">
            <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {venue.address}
              <span className="block text-muted-foreground">
                {venue.neighborhood}, {venue.city}
              </span>
            </span>
          </p>
          <div className="h-56 overflow-hidden rounded-xl border">
            <MiniMap lat={venue.lat} lng={venue.lng} label={t('web.venue.mapOf', { name: venue.name })} />
          </div>
        </section>

        {venue.phone || venue.instagram || venue.facebook ? (
          <section className="space-y-2">
            <h3 className="font-display text-lg font-bold">{t('web.venue.contact')}</h3>
            <ul className="space-y-1.5 text-sm">
              {venue.phone ? (
                <li>
                  <a href={`tel:${venue.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-2 hover:underline">
                    <Phone className="size-4 text-primary" aria-hidden="true" />
                    <span className="ltr-nums">{venue.phone}</span>
                  </a>
                </li>
              ) : null}
              {venue.instagram ? (
                <li>
                  <a
                    href={socialUrl('instagram', venue.instagram)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 hover:underline"
                  >
                    <Instagram className="size-4 text-primary" aria-hidden="true" />
                    Instagram
                  </a>
                </li>
              ) : null}
              {venue.facebook ? (
                <li>
                  <a
                    href={socialUrl('facebook', venue.facebook)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 hover:underline"
                  >
                    <Facebook className="size-4 text-primary" aria-hidden="true" />
                    Facebook
                  </a>
                </li>
              ) : null}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
