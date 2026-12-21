import { AMENITY_LABELS, VENUE_TYPE_LABELS, formatTND, labelOf, priceLevelLabel, type Amenity, type VenueType } from '@ordery/shared';
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@ordery/ui';
import { BadgeCheck, Eye } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { isApiError } from '@/server/errors';
import { adminVenueOverview } from '@/server/admin/venues';
import { requireRole } from '@/server/auth/session';
import { serverNow } from '@/server/clock';
import { statusVariant } from '../../_components/status';
import { VenueAdminActions } from './venue-actions';

/**
 * "View as owner (read-only)": what the owner sees in their dashboard, rendered server-side from
 * the admin's own session. No owner session is created and nothing on the page can mutate the
 * venue; the admin actions live in the separate panel at the top (audited).
 */
export default async function AdminVenuePage({ params }: { params: Promise<{ venueId: string }> }) {
  const { venueId } = await params;
  await requireRole('admin', `/admin/venues/${venueId}`);
  const [t, tw, tc, tPm, locale, now] = await Promise.all([
    getTranslations('admin'),
    getTranslations('weekdays'),
    getTranslations('common'),
    getTranslations('physicalMenu'),
    getLocale(),
    serverNow(),
  ]);
  const data = await adminVenueOverview(venueId, now).catch((err: unknown) => {
    if (isApiError(err) && err.code === 'NOT_FOUND') notFound();
    throw err;
  });
  const { venue, counts } = data;
  const tag = locale === 'ar' ? 'ar-TN' : `${locale}-TN`;
  const money = (m: number) => formatTND(m, locale);
  const date = (iso: string) => new Date(iso).toLocaleDateString(tag, { dateStyle: 'medium', timeZone: 'Africa/Tunis' });
  const dateTime = (iso: string) => new Date(iso).toLocaleString(tag, { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Tunis' });

  const kpis = [
    { label: t('owner.items'), value: counts.items, hint: t('owner.unavailable', { count: counts.unavailableItems }) },
    { label: t('owner.orders30'), value: counts.orders30d, hint: money(counts.revenue30dMillimes) },
    { label: t('owner.rating'), value: venue.avgRating.toFixed(1), hint: t('owner.reviews', { count: venue.reviewCount }) },
    { label: t('owner.followers'), value: venue.followerCount, hint: t('owner.events', { count: counts.upcomingEvents }) },
    { label: t('owner.tables'), value: counts.tables, hint: t('owner.staff', { count: counts.staff }) },
    { label: t('owner.reports'), value: counts.openReports, hint: t('owner.photos', { count: counts.photos }) },
  ];

  return (
    <div className="space-y-6">
      <nav aria-label={t('owner.breadcrumb')} className="text-sm text-muted-foreground">
        <Link href="/admin/venues" className="hover:underline">
          {t('nav.venues')}
        </Link>{' '}
        / <span>{venue.name}</span>
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="page-title flex flex-wrap items-center gap-2">
            {venue.name}
            {venue.verified ? <BadgeCheck className="size-6 text-secondary" aria-label={t('venues.verifiedBadge')} /> : null}
            <Badge variant={statusVariant(venue.status)}>{t(`venues.statuses.${venue.status}`)}</Badge>
          </h1>
          <p className="page-subtitle">
            {venue.business.displayName} · <span className="ltr-nums">{venue.business.owner.email}</span> · {t(`plans.names.${venue.business.planCode}`)}
          </p>
        </div>
        <Link className="rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground" href={`/admin/venues/${venue.id}/manage`}>{(await getTranslations('merchantSetup'))('manage')}</Link>
        <VenueAdminActions venue={venue} />
      </div>

      <div role="note" className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
        <Eye className="size-4 shrink-0" aria-hidden="true" />
        <span>{t('venues.impersonating', { name: venue.business.owner.name })}</span>
        {venue.status === 'published' ? (
          <Link href={`/v/${venue.slug}`} className="ms-auto font-semibold underline" target="_blank">
            {t('owner.publicPage')}
          </Link>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="space-y-1 pt-5">
              <p className="text-xs font-semibold text-muted-foreground">{k.label}</p>
              <p className="ltr-nums text-2xl font-extrabold">{k.value}</p>
              <p className="text-xs text-muted-foreground">{k.hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('owner.profile')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <Field label={t('venues.types')}>
              {venue.types.map((ty) => labelOf(VENUE_TYPE_LABELS[ty as VenueType] ?? { fr: ty, ar: ty, en: ty }, locale)).join(' · ')}
            </Field>
            <Field label={t('venues.address')}>
              {venue.address}, {venue.neighborhood}, {venue.city}
            </Field>
            <Field label={t('venues.phone')}>
              <span className="ltr-nums">{venue.phone ?? '—'}</span>
            </Field>
            <Field label="WhatsApp">
              <span className="ltr-nums">{venue.whatsapp ?? '—'}</span>
            </Field>
            <Field label="Instagram / Facebook">
              {[venue.instagram, venue.facebook].filter(Boolean).join(' · ') || '—'}
            </Field>
            <Field label={t('owner.priceLevel')}>
              {priceLevelLabel(venue.priceLevelOverride ?? venue.priceLevel, locale) || '—'}
              {venue.priceLevelOverride ? ` (${t('owner.override')})` : ''}
            </Field>
            <Field label={t('owner.ordering')}>
              {venue.settings.acceptOrders
                ? [venue.settings.acceptDineIn ? t('owner.dineIn') : null, venue.settings.acceptPickup ? t('owner.pickup') : null].filter(Boolean).join(' · ')
                : t('owner.orderingOff')}
            </Field>
            <Field label={t('owner.menuUpdated')}>{venue.menuUpdatedAt ? date(venue.menuUpdatedAt) : '—'}</Field>
            <div className="sm:col-span-2">
              <Field label={t('venues.amenities')}>
                {venue.amenities.length
                  ? venue.amenities.map((a) => labelOf(AMENITY_LABELS[a as Amenity] ?? { fr: a, ar: a, en: a }, locale)).join(' · ')
                  : '—'}
              </Field>
            </div>
            {venue.description.fr || venue.description.ar || venue.description.en ? (
              <div className="sm:col-span-2">
                <Field label={tc('description')}>{venue.description[locale as 'fr' | 'ar' | 'en'] || venue.description.fr}</Field>
              </div>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('owner.hours')}</CardTitle>
          </CardHeader>
          <CardContent>
            {data.hours.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('owner.noHours')}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                  const ranges = data.hours.filter((h) => h.weekday === d);
                  return (
                    <li key={d} className="flex justify-between gap-2">
                      <span>{tw(`long.${d}`)}</span>
                      <span className="ltr-nums text-muted-foreground">
                        {ranges.length ? ranges.map((r) => `${r.opens}–${r.closes}${r.closesNextDay ? ' +1' : ''}`).join(', ') : t('owner.closed')}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('owner.menu', { menus: counts.menus, items: counts.items })}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {data.menus.length === 0 ? (
            <EmptyState title={t('owner.noMenu')} />
          ) : (
            data.menus.map((m) => (
              <div key={m.id} className="space-y-3">
                <h3 className="font-bold">
                  {m.name}
                  {m.activeFrom && m.activeTo ? <span className="ltr-nums ms-2 text-sm font-normal text-muted-foreground">{`${m.activeFrom}–${m.activeTo}`}</span> : null}
                </h3>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {m.sections.map((s) => (
                    <div key={s.id} className="rounded-xl border p-3">
                      <p className="mb-2 text-sm font-semibold">{s.name}</p>
                      <ul className="space-y-1 text-sm">
                        {s.items.map((i) => (
                          <li key={i.id} className={`flex justify-between gap-2 ${i.available ? '' : 'text-muted-foreground line-through'}`}>
                            <span>{i.name}</span>
                            <span className="ltr-nums shrink-0">
                              {i.variants.length ? i.variants.map((v) => money(v.priceMillimes)).join(' / ') : money(i.priceMillimes)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <ListCard title={t('owner.recentOrders')} empty={t('owner.none')}>
          {data.recentOrders.map((o) => (
            <li key={o.id} className="flex justify-between gap-2">
              <span>
                <span className="ltr-nums font-semibold">{o.number}</span> · {t(`owner.orderTypes.${o.type}`)} · {t(`owner.orderStatuses.${o.status}`)}
              </span>
              <span className="ltr-nums text-muted-foreground">
                {money(o.totalMillimes)} · {dateTime(o.createdAt)}
              </span>
            </li>
          ))}
        </ListCard>
        <ListCard title={t('owner.recentReviews')} empty={t('owner.none')}>
          {data.recentReviews.map((r) => (
            <li key={r.id} className="space-y-0.5">
              <div className="flex justify-between gap-2">
                <span className="font-semibold">
                  {'★'.repeat(r.rating)} <span className="font-normal">{r.author ?? t('moderation.deletedUser')}</span>
                </span>
                <span className="flex gap-1">
                  {r.status !== 'visible' ? <Badge variant="warning">{t(`moderation.statuses.${r.status}`)}</Badge> : null}
                  {r.replied ? <Badge variant="neutral">{t('moderation.replied')}</Badge> : null}
                </span>
              </div>
              {r.text ? <p className="line-clamp-2 text-muted-foreground">{r.text}</p> : null}
            </li>
          ))}
        </ListCard>
        <ListCard title={t('owner.boosts')} empty={t('owner.none')}>
          {data.boosts.map((b) => (
            <li key={b.id} className="flex justify-between gap-2">
              <span>
                {t(`boosts.types.${b.type}`)} · {t(`boosts.statuses.${b.displayStatus}`)}
              </span>
              <span className="ltr-nums text-muted-foreground">
                {date(b.startsAt)} → {date(b.endsAt)} · {money(b.priceMillimes)}
              </span>
            </li>
          ))}
        </ListCard>
        <ListCard title={t('owner.physical')} empty={t('owner.none')}>
          {data.physicalOrders.map((p) => (
            <li key={p.id} className="flex justify-between gap-2">
              <Link href={`/admin/physical-orders/${p.id}`} className="hover:underline">
                {p.kind === 'refill_kit' ? t('owner.refillKit') : t('owner.physicalMenu')} × <span className="ltr-nums">{p.quantity}</span>
                {p.outOfSyncCount > 0 ? <Badge variant="warning" className="ms-2">{t('owner.outOfSync', { count: p.outOfSyncCount })}</Badge> : null}
              </Link>
              <span className="ltr-nums text-muted-foreground">
                {tPm(`statuses.${p.status}`)} · {money(p.priceMillimes)}
              </span>
            </li>
          ))}
        </ListCard>
        <ListCard title={t('owner.staffList')} empty={t('owner.none')}>
          {data.staff.map((s) => (
            <li key={s.userId} className="flex justify-between gap-2">
              <Link href={`/admin/users?q=${encodeURIComponent(s.email)}`} className="hover:underline">
                {s.name}
              </Link>
              <span className="text-muted-foreground">{t(`owner.staffRoles.${s.role}`)}</span>
            </li>
          ))}
        </ListCard>
        <ListCard title={t('owner.billing')} empty={t('owner.none')}>
          {data.billing ? (
            <>
              <li className="flex justify-between gap-2">
                <span>{t(`plans.names.${data.billing.plan.code}`)}</span>
                <span className="ltr-nums text-muted-foreground">{money(data.billing.plan.priceMillimesMonthly)} / {t('owner.month')}</span>
              </li>
              {data.billing.subscription ? (
                <li className="flex justify-between gap-2">
                  <span>{t('owner.subscription')}</span>
                  <span className="ltr-nums text-muted-foreground">
                    {data.billing.subscription.status}
                    {data.billing.subscription.currentPeriodEnd ? ` · ${date(data.billing.subscription.currentPeriodEnd)}` : ''}
                  </span>
                </li>
              ) : null}
              <li className="flex justify-between gap-2">
                <span>{t('owner.venuesUsed')}</span>
                <span className="ltr-nums text-muted-foreground">
                  {data.billing.usage.venues} / {data.billing.plan.limits.venues ?? '∞'}
                </span>
              </li>
            </>
          ) : null}
        </ListCard>
      </div>

      <ListCard title={t('owner.auditTrail')} empty={t('owner.none')}>
        {data.recentAudit.map((a) => (
          <li key={a.id} className="flex justify-between gap-2">
            <span className="font-mono text-xs">{a.action}</span>
            <span className="ltr-nums text-muted-foreground">
              {a.actor} · {dateTime(a.createdAt)}
            </span>
          </li>
        ))}
      </ListCard>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p>{children}</p>
    </div>
  );
}

function ListCard({ title, empty, children }: { title: string; empty: string; children: React.ReactNode }) {
  const items = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>{items.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : <ul className="space-y-2 text-sm">{children}</ul>}</CardContent>
    </Card>
  );
}
