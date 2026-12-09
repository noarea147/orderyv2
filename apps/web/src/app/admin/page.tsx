import { prisma } from '@tawla/db';
import { Card, CardContent, CardHeader, CardTitle } from '@tawla/ui';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';

/**
 * Admin home — core placeholder with the headline counts; the admin feature (revenue by purpose,
 * physical orders by status, queues) replaces the body.
 */
export default async function AdminHomePage() {
  await requireRole('admin', '/admin');
  const t = await getTranslations('admin');
  const [venues, users, orders, activeBoosts, physicalOrders] = await Promise.all([
    prisma.venue.count(),
    prisma.user.count(),
    prisma.order.count(),
    prisma.boost.count({ where: { status: 'active' } }),
    prisma.physicalMenuOrder.count(),
  ]);
  const stats = [
    { label: t('stats.venues'), value: venues },
    { label: t('stats.users'), value: users },
    { label: t('stats.orders'), value: orders },
    { label: t('stats.activeBoosts'), value: activeBoosts },
    { label: t('stats.physicalOrders'), value: physicalOrders },
  ];

  return (
    <div className="space-y-6">
      <h1 className="page-title">{t('nav.dashboard')}</h1>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader>
              <CardTitle className="text-sm font-semibold text-muted-foreground">{stat.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="ltr-nums text-3xl font-extrabold">{stat.value.toLocaleString('fr-TN')}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
