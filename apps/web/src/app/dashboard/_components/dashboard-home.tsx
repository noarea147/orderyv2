'use client';

import { useQuery } from '@tanstack/react-query';
import { formatTND, type Locale } from '@ordery/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, cn } from '@ordery/ui';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  Eye,
  Heart,
  MessageSquare,
  QrCode,
  Sparkles,
  Store,
  Wallet,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChecklistCard } from '@/components/dashboard/checklist-card';
import { dashKeys } from '@/components/dashboard/hooks';
import { useOpenStatusText, type OpenStatusWire } from '@/components/dashboard/open-status';
import type { ChecklistDto, PhysicalSyncDto } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

export interface OverviewDto {
  venue: { id: string; name: string; slug: string; status: string; acceptOrders: boolean };
  openStatus: OpenStatusWire;
  today: { date: string; orders: number; pending: number; active: number; revenueMillimes: number; qrScans: number };
  reviews: { unreplied: number; last7Days: number; avgRating: number; reviewCount: number };
  views7d: number;
  followers: number;
  soldOutItems: number;
  tables: number;
  upcomingEvents: number;
  physical: PhysicalSyncDto;
  checklist: ChecklistDto;
  nextActions: { key: string; href: string; count?: number; item?: string }[];
  features: { ordering: boolean; events: boolean };
  plan: string;
}

function Stat({
  icon,
  label,
  value,
  hint,
  href,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
  tone?: 'warning';
}) {
  const body = (
    <Card className={cn('h-full transition-shadow', href && 'hover:shadow-lift', tone === 'warning' && 'border-warning')}>
      <CardContent className="flex items-start gap-3 p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary [&_svg]:size-5">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="ltr-nums text-2xl font-bold leading-tight">{value}</p>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {body}
    </Link>
  ) : (
    body
  );
}

export function DashboardHome({
  venueId,
  userName,
  initial,
  sections,
  canOwn,
}: {
  venueId: string;
  userName: string;
  initial: OverviewDto;
  sections: { key: string; href: string }[];
  canOwn: boolean;
}) {
  const t = useTranslations('dashboard');
  const tg = useTranslations();
  const locale = useLocale() as Locale;
  const openText = useOpenStatusText();
  const { data } = useQuery({
    queryKey: dashKeys.overview(venueId),
    queryFn: () => api.get<OverviewDto>(`/biz/venues/${venueId}/overview`),
    initialData: initial,
    refetchInterval: 60_000,
  });
  const o = data ?? initial;
  const visible = new Set(sections.map((s) => s.key));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">{t('overview.welcome', { name: userName })}</h1>
          <p className="page-subtitle flex flex-wrap items-center gap-2">
            <span>{o.venue.name}</span>
            <Badge variant={o.openStatus.isOpen ? 'success' : 'neutral'}>{openText(o.openStatus)}</Badge>
            {o.venue.status === 'published' ? <Badge variant="secondary">{t('home.statusPublished')}</Badge> : null}
          </p>
        </div>
        {canOwn ? (
          <Button asChild variant="outline">
            <Link href="/dashboard/onboarding?new=venue">
              <Store aria-hidden="true" />
              {t('nav.addVenue')}
            </Link>
          </Button>
        ) : null}
      </div>

      {o.venue.status === 'draft' ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-warning bg-warning/10 p-4">
          <AlertTriangle className="size-5 text-warning-foreground" aria-hidden="true" />
          <p className="flex-1 font-semibold">
            {o.checklist.ready ? t('home.readyToPublish') : t('home.draftMissing', { count: o.checklist.missing.length })}
          </p>
          <Button asChild size="sm">
            <Link href={o.checklist.ready ? '/dashboard/settings#publish' : '/dashboard/onboarding'}>
              {o.checklist.ready ? t('onboarding.publishNow') : t('home.continueSetup')}
            </Link>
          </Button>
        </div>
      ) : null}
      {o.venue.status === 'suspended' ? (
        <div role="alert" className="rounded-2xl border border-destructive bg-destructive/5 p-4 font-semibold text-destructive">
          {t('overview.suspendedBanner')}
        </div>
      ) : null}

      {o.physical.menusOutOfSync > 0 && visible.has('physicalMenu') ? (
        <Link
          href={
            o.physical.firstOrderId
              ? `/dashboard/physical-menu/${o.physical.firstOrderId}/swap-guide`
              : '/dashboard/physical-menu'
          }
          className="flex items-center gap-3 rounded-2xl border border-warning bg-warning/10 p-4 font-semibold hover:bg-warning/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
          <span className="flex-1">
            {t('overview.outOfSync')} —{' '}
            {o.physical.layoutChanged
              ? t('home.layoutChanged')
              : t('home.pricesToSwap', { count: o.physical.pricesOutOfSync })}
          </span>
          <ArrowRight className="size-4 rtl-flip" aria-hidden="true" />
        </Link>
      ) : null}

      <section aria-labelledby="today-title" className="space-y-3">
        <h2 id="today-title" className="text-lg font-bold">
          {t('overview.today')}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.has('orders') ? (
            <Stat
              icon={<ClipboardList aria-hidden="true" />}
              label={t('home.ordersToday')}
              value={o.today.orders}
              hint={
                o.features.ordering
                  ? t('home.revenueToday', { amount: formatTND(o.today.revenueMillimes, locale) })
                  : t('orders.planRequired')
              }
              href="/dashboard/orders"
            />
          ) : null}
          {visible.has('orders') ? (
            <Stat
              icon={<Wallet aria-hidden="true" />}
              label={t('overview.pendingOrders')}
              value={o.today.pending}
              hint={t('home.activeOrders', { count: o.today.active })}
              href="/dashboard/orders"
              tone={o.today.pending > 0 ? 'warning' : undefined}
            />
          ) : null}
          {visible.has('reviews') ? (
            <Stat
              icon={<MessageSquare aria-hidden="true" />}
              label={t('home.unrepliedReviews')}
              value={o.reviews.unreplied}
              hint={t('home.reviewsHint', {
                rating: o.reviews.avgRating.toFixed(1),
                count: o.reviews.reviewCount,
                recent: o.reviews.last7Days,
              })}
              href="/dashboard/reviews?replied=false"
            />
          ) : null}
          {visible.has('analytics') ? (
            <Stat
              icon={<Eye aria-hidden="true" />}
              label={t('overview.views7d')}
              value={o.views7d}
              href="/dashboard/analytics"
            />
          ) : null}
          <Stat icon={<QrCode aria-hidden="true" />} label={t('home.qrScansToday')} value={o.today.qrScans} />
          <Stat icon={<Heart aria-hidden="true" />} label={t('home.followers')} value={o.followers} />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              {t('home.nextActions')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {o.nextActions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('home.allGood')}</p>
            ) : (
              <ul className="space-y-1">
                {o.nextActions.map((action, index) => (
                  <li key={`${action.key}-${action.item ?? index}`}>
                    <Link
                      href={action.href}
                      className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex-1">
                        {action.key === 'checklist' && action.item
                          ? t('home.actions.checklist', {
                              item: tg(`bizApi.checklist.${action.item}` as 'bizApi.checklist.profile'),
                            })
                          : t(`home.actions.${action.key}` as 'home.actions.publish', { count: action.count ?? 0 })}
                      </span>
                      <ArrowRight className="size-4 text-muted-foreground rtl-flip" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <ChecklistCard checklist={o.checklist} />
      </div>

      <section aria-labelledby="shortcuts-title" className="space-y-3">
        <h2 id="shortcuts-title" className="text-lg font-bold">
          {t('home.shortcuts')}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {sections.map((section) => (
            <Link
              key={section.key}
              href={section.href}
              className="flex min-h-14 items-center justify-between gap-2 rounded-xl border bg-card px-4 font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t(`nav.${section.key}` as 'nav.menu')}
              <ArrowRight className="size-4 text-muted-foreground rtl-flip" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
