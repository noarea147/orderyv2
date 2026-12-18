import { PAYMENT_PURPOSES, PHYSICAL_MENU_STATUSES, formatTND } from '@ordery/shared';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@ordery/ui';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { adminDashboard } from '@/server/admin/stats';
import { requireRole } from '@/server/auth/session';
import { serverNow } from '@/server/clock';
import { RevenueChart } from './_components/revenue-chart';

/** Admin home: platform counts, the queues to clear, revenue by purpose (spec §10). */
export default async function AdminHomePage() {
  await requireRole('admin', '/admin');
  const [t, tPm, locale, now] = await Promise.all([
    getTranslations('admin'),
    getTranslations('physicalMenu'),
    getLocale(),
    serverNow(),
  ]);
  const data = await adminDashboard(now);
  const num = (n: number) => n.toLocaleString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`);
  const money = (m: number) => formatTND(m, locale);
  const totalRevenue = PAYMENT_PURPOSES.reduce((s, p) => s + data.revenueByPurpose[p], 0);
  const total30 = PAYMENT_PURPOSES.reduce((s, p) => s + data.revenueLast30Days[p], 0);

  const stats = [
    { label: t('stats.venues'), value: num(data.venues.total), hint: t('dashboard.venuesHint', { published: data.venues.published, verified: data.venues.verified }), href: '/admin/venues' },
    { label: t('stats.users'), value: num(data.users.total), hint: t('dashboard.usersHint', { owners: data.users.owners, recent: data.users.newLast30Days }), href: '/admin/users' },
    { label: t('stats.orders'), value: num(data.orders.total), hint: t('dashboard.ordersHint', { count: data.orders.last30Days }) },
    { label: t('stats.activeBoosts'), value: num(data.activeBoosts), hint: t('dashboard.bannersHint', { count: data.activeBanners }), href: '/admin/boosts' },
    { label: t('dashboard.revenue30'), value: money(total30), hint: t('dashboard.revenueTotal', { amount: money(totalRevenue) }) },
  ];
  const queues = [
    { label: t('dashboard.queueBanners'), count: data.queues.pendingBanners, href: '/admin/boosts?tab=banners' },
    { label: t('dashboard.queueReported'), count: data.queues.reportedReviews, href: '/admin/moderation?filter=reported' },
    { label: t('dashboard.queueFlagged'), count: data.queues.flaggedReviews, href: '/admin/moderation?filter=flagged' },
    { label: t('dashboard.queuePhysical'), count: data.queues.physicalToFulfil, href: '/admin/physical-orders' },
    { label: t('dashboard.queueUnverified'), count: data.venues.unverifiedPublished, href: '/admin/venues?verified=false&status=published' },
    { label: t('dashboard.queueCash'), count: data.queues.pendingCashPayments, href: '/admin/physical-orders?paymentStatus=pending' },
    { label: t('dashboard.queueRefunds'), count: data.queues.refundsDue, href: '/admin/payments' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.dashboard')}</h1>
        <p className="page-subtitle">{t('dashboard.subtitle')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {stats.map((stat) => {
          const body = (
            <Card className="h-full transition-colors hover:border-primary/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-muted-foreground">{stat.label}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                <p className="ltr-nums text-2xl font-extrabold">{stat.value}</p>
                <p className="text-xs text-muted-foreground">{stat.hint}</p>
              </CardContent>
            </Card>
          );
          return stat.href ? (
            <Link key={stat.label} href={stat.href} className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {body}
            </Link>
          ) : (
            <div key={stat.label}>{body}</div>
          );
        })}
      </div>

      <section aria-labelledby="queues" className="space-y-3">
        <h2 id="queues" className="text-lg font-bold">
          {t('dashboard.queues')}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {queues.map((q) => (
            <Link
              key={q.label}
              href={q.href}
              className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm font-medium hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{q.label}</span>
              <Badge variant={q.count > 0 ? 'warning' : 'neutral'} className="ltr-nums">
                {num(q.count)}
              </Badge>
            </Link>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('stats.revenueByPurpose')}</CardTitle>
          </CardHeader>
          <CardContent>
            <RevenueChart monthly={data.monthly} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('dashboard.byPurpose')}</CardTitle>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="pb-2 text-start font-medium">{t('dashboard.purpose')}</th>
                  <th className="pb-2 text-end font-medium">{t('dashboard.last30')}</th>
                  <th className="pb-2 text-end font-medium">{t('dashboard.allTime')}</th>
                </tr>
              </thead>
              <tbody>
                {PAYMENT_PURPOSES.map((p) => (
                  <tr key={p} className="border-t">
                    <td className="py-2">{t(`purposes.${p}`)}</td>
                    <td className="ltr-nums py-2 text-end">{money(data.revenueLast30Days[p])}</td>
                    <td className="ltr-nums py-2 text-end font-semibold">{money(data.revenueByPurpose[p])}</td>
                  </tr>
                ))}
                <tr className="border-t">
                  <td className="py-2 text-muted-foreground">{t('dashboard.refunded')}</td>
                  <td />
                  <td className="ltr-nums py-2 text-end text-muted-foreground">
                    {money(PAYMENT_PURPOSES.reduce((s, p) => s + data.refundedByPurpose[p], 0))}
                  </td>
                </tr>
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('dashboard.physicalByStatus')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {PHYSICAL_MENU_STATUSES.map((s) => (
              <Link key={s} href={`/admin/physical-orders?status=${s}`}>
                <Badge variant={(data.physicalOrdersByStatus[s] ?? 0) > 0 ? 'secondary' : 'outline'} className="gap-1.5 px-3 py-1 text-sm">
                  {tPm(`statuses.${s}`)}
                  <span className="ltr-nums font-bold">{num(data.physicalOrdersByStatus[s] ?? 0)}</span>
                </Badge>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
