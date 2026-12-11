'use client';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PaymentDto } from '@tawla/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  cn,
  EmptyState,
  ErrorState,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
  type BadgeProps,
} from '@tawla/ui';
import { Check, Minus, Receipt } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Suspense, useState } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { useGrowthFormat, useStartPayment } from '@/components/growth/format';
import { PaymentReturnNotice } from '@/components/growth/payment-return';
import { api } from '@/lib/api-client';
import type { BillingOverview, ChangePlanResult, DowngradeIssue, InvoiceView, PlanOption, PlanView } from '@/server/billing/service';

const BOOST_TYPES = ['featured_home', 'top_search', 'map_pin', 'event_highlight'];
const INVOICE_KINDS = ['upgrade', 'renewal', 'menu', 'refill_kit'];

const KEYS = {
  overview: (businessId: string) => ['growth', businessId, 'billing'] as const,
  invoices: (businessId: string) => ['growth', businessId, 'invoices'] as const,
};

const PAYMENT_VARIANT: Record<string, BadgeProps['variant']> = {
  paid: 'success',
  pending: 'warning',
  failed: 'destructive',
  cancelled: 'neutral',
  refunded: 'secondary',
};

export function usePlanName() {
  const locale = useLocale();
  const tp = useTranslations('pricing.plans');
  return (plan: Pick<PlanView, 'code' | 'name'>) => {
    const name = plan.name as Partial<Record<string, string>>;
    return name[locale] || name.fr || tp(plan.code);
  };
}

export function BillingScreen({ businessId, canManage }: { businessId: string; canManage: boolean }) {
  const t = useTranslations('growth.billing');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const overview = useQuery({
    queryKey: KEYS.overview(businessId),
    queryFn: () => api.get<BillingOverview>('/biz/subscription', { query: { businessId } }),
  });

  if (overview.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }
  if (overview.isError) {
    return (
      <ErrorState
        title={errorMessage(overview.error)}
        action={
          <Button variant="outline" onClick={() => void overview.refetch()}>
            {tc('retry')}
          </Button>
        }
      />
    );
  }
  const data = overview.data;
  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <PaymentReturnNotice invalidate={[[...KEYS.overview(businessId)], [...KEYS.invoices(businessId)]]} />
      </Suspense>
      <CurrentPlan data={data} businessId={businessId} canManage={canManage} />
      <UsageCard data={data} />
      <section aria-labelledby="plans-title" className="space-y-3">
        <h2 id="plans-title" className="text-lg font-semibold">
          {t('comparePlans')}
        </h2>
        <div className="grid gap-4 lg:grid-cols-3">
          {data.plans.map((plan) => (
            <PlanCard key={plan.code} plan={plan} data={data} businessId={businessId} canManage={canManage} />
          ))}
        </div>
      </section>
      <Invoices businessId={businessId} />
    </div>
  );
}

function CurrentPlan({ data, businessId, canManage }: { data: BillingOverview; businessId: string; canManage: boolean }) {
  const t = useTranslations('growth.billing');
  const td = useTranslations('dashboard.billing');
  const fmt = useGrowthFormat();
  const planName = usePlanName();
  const errorMessage = useErrorMessage();
  const startPayment = useStartPayment();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const sub = data.subscription;
  const paid = data.plan.priceMillimesMonthly > 0;
  const pendingPlan = sub?.pendingPlanCode ? data.plans.find((p) => p.code === sub.pendingPlanCode) : null;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: KEYS.overview(businessId) });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardDescription>{data.business.displayName}</CardDescription>
        <CardTitle className="flex flex-wrap items-center gap-2 text-2xl">
          {td('current', { plan: planName(data.plan) })}
          {sub ? <Badge variant={sub.status === 'active' ? 'success' : sub.status === 'past_due' ? 'warning' : 'neutral'}>{t(`subStatus.${sub.status}`)}</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-lg font-semibold">
          {paid ? t('pricePerMonth', { price: fmt.money(data.plan.priceMillimesMonthly) }) : t('freeForever')}
        </p>
        {sub && paid && !sub.pendingPlanCode ? <p>{td('renewsOn', { date: fmt.date(sub.currentPeriodEnd) })}</p> : null}
        {sub?.status === 'past_due' && sub.graceEndsAt ? (
          <p role="alert" className="rounded-lg bg-warning/15 p-3">
            {t('pastDue', { date: fmt.date(sub.graceEndsAt) })}
          </p>
        ) : null}
        {pendingPlan && sub ? (
          <p role="status" className="rounded-lg bg-muted p-3">
            {sub.pendingPlanCode === 'free'
              ? t('cancelScheduled', { date: fmt.date(sub.currentPeriodEnd) })
              : t('downgradeScheduled', { plan: planName(pendingPlan), date: fmt.date(sub.currentPeriodEnd) })}
          </p>
        ) : null}
        {data.pendingPayment ? (
          <p role="status" className="rounded-lg bg-secondary/10 p-3">
            {t('pendingPayment', { amount: fmt.money(data.pendingPayment.amountMillimes) })}
          </p>
        ) : null}
        {data.freeMonthlyBoost.days > 0 ? (
          <p className="text-muted-foreground">
            {data.freeMonthlyBoost.available ? t('freeBoostAvailable', { days: data.freeMonthlyBoost.days }) : t('freeBoostUsed')}
          </p>
        ) : null}
      </CardContent>
      {canManage ? (
        <CardFooter className="flex flex-wrap gap-2">
          {data.pendingPayment ? (
            <Button disabled={busy} onClick={() => void run(async () => void (await startPayment(data.pendingPayment!.paymentId, '/dashboard/billing')))}>
              {t('continuePayment')}
            </Button>
          ) : null}
          {sub?.renewalDue ? (
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const payment = await api.post<PaymentDto>('/biz/subscription/renew', { businessId });
                  await startPayment(payment.id, '/dashboard/billing');
                })
              }
            >
              {t('renewNow', { amount: fmt.money(data.plan.priceMillimesMonthly) })}
            </Button>
          ) : null}
          {sub?.pendingPlanCode ? (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api.post('/biz/subscription/resume', { businessId });
                  toast.success(t('resumed'));
                })
              }
            >
              {t('keepPlan', { plan: planName(data.plan) })}
            </Button>
          ) : paid ? (
            <Button variant="ghost" disabled={busy} onClick={() => setConfirmCancel(true)}>
              {td('cancelPlan')}
            </Button>
          ) : null}
        </CardFooter>
      ) : null}
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={td('cancelPlan')}
        description={sub ? t('cancelExplain', { date: fmt.date(sub.currentPeriodEnd) }) : undefined}
        confirmLabel={t('cancelConfirm')}
        loading={busy}
        onConfirm={() =>
          void run(async () => {
            await api.post<ChangePlanResult>('/biz/subscription/cancel', { businessId });
            setConfirmCancel(false);
            toast.success(t('cancelDone'));
          })
        }
      />
    </Card>
  );
}

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const td = useTranslations('dashboard.billing');
  const fmt = useGrowthFormat();
  const ratio = limit === null ? 0 : limit === 0 ? 1 : Math.min(1, used / limit);
  const over = limit !== null && used > limit;
  return (
    <div className="space-y-1">
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className={cn('tabular-nums', over && 'font-semibold text-destructive')}>
          {fmt.number(used)} / {limit === null ? td('unlimited') : fmt.number(limit)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit ?? used}
        aria-valuenow={used}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn('h-full rounded-full', over ? 'bg-destructive' : ratio >= 0.85 ? 'bg-warning' : 'bg-primary')}
          style={{ width: `${limit === null ? 8 : Math.max(4, ratio * 100)}%` }}
        />
      </div>
    </div>
  );
}

function UsageCard({ data }: { data: BillingOverview }) {
  const t = useTranslations('growth.billing');
  const td = useTranslations('dashboard.billing');
  const limits = data.plan.limits;
  const venues = data.usage.perVenue;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{td('usage')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <UsageBar label={t('venues')} used={data.usage.venues} limit={limits.venues} />
        {venues.slice(0, 6).map((v) => (
          <div key={v.venueId} className="space-y-3 rounded-lg border p-3">
            <p className="font-medium">{v.name}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <UsageBar label={t('menus')} used={v.menus} limit={limits.menus} />
              <UsageBar label={t('items')} used={v.items} limit={limits.items} />
              <UsageBar label={t('staff')} used={v.staff} limit={limits.features.staff ? limits.staff : 0} />
            </div>
          </div>
        ))}
        {venues.length > 6 ? <p className="text-sm text-muted-foreground">{t('moreVenues', { count: venues.length - 6 })}</p> : null}
      </CardContent>
    </Card>
  );
}

function FeatureLine({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={cn('flex items-start gap-2', !ok && 'text-muted-foreground')}>
      {ok ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <Minus className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{children}</span>
    </li>
  );
}

function IssueText({ issue }: { issue: DowngradeIssue }) {
  const t = useTranslations('growth.billing.issues');
  return <>{t(issue.resource, { venue: issue.venueName ?? '', limit: issue.limit ?? 0, current: issue.current ?? 0 })}</>;
}

function PlanCard({ plan, data, businessId, canManage }: { plan: PlanOption; data: BillingOverview; businessId: string; canManage: boolean }) {
  const t = useTranslations('growth.billing');
  const tp = useTranslations('pricing');
  const fmt = useGrowthFormat();
  const planName = usePlanName();
  const errorMessage = useErrorMessage();
  const startPayment = useStartPayment();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const l = plan.limits;
  const current = plan.direction === 'current';
  const blockers = plan.issues.filter((i) => i.severity === 'blocker');
  const warnings = plan.issues.filter((i) => i.severity === 'warning');
  const paidRunning = !!data.subscription && data.plan.priceMillimesMonthly > 0 && data.subscription.status === 'active';

  async function change() {
    setBusy(true);
    try {
      const result = await api.post<ChangePlanResult>('/biz/subscription', { plan: plan.code, businessId });
      setConfirm(false);
      if (result.action === 'payment') {
        if (await startPayment(result.payment.id, '/dashboard/billing')) return;
        toast.success(t('paymentStarted'));
      } else if (result.action === 'scheduled') {
        toast.success(t('scheduledToast', { plan: planName(plan), date: fmt.date(result.effectiveAt) }));
      } else {
        toast.success(t('switchedToast', { plan: planName(plan) }));
      }
      await queryClient.invalidateQueries({ queryKey: KEYS.overview(businessId) });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className={cn('flex flex-col', current && 'border-primary ring-1 ring-primary')}>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          {planName(plan)}
          {current ? <Badge>{tp('currentPlan')}</Badge> : null}
        </CardTitle>
        <p className="text-2xl font-bold">
          {plan.priceMillimesMonthly === 0 ? t('freeForever') : t('pricePerMonth', { price: fmt.money(plan.priceMillimesMonthly) })}
        </p>
      </CardHeader>
      <CardContent className="flex-1 space-y-4 text-sm">
        <ul className="space-y-2">
          <FeatureLine ok>{l.venues === null ? tp('venuesUnlimited') : tp('venues', { count: l.venues })}</FeatureLine>
          <FeatureLine ok>
            {l.menus === null && l.items === null ? tp('unlimitedMenus') : tp('menusItems', { menus: l.menus ?? '∞', items: l.items ?? '∞' })}
          </FeatureLine>
          <FeatureLine ok={l.features.ordering}>{tp('ordering')}</FeatureLine>
          <FeatureLine ok={l.features.events}>{tp('events')}</FeatureLine>
          <FeatureLine ok={l.features.staff}>{tp('staff')}</FeatureLine>
          <FeatureLine ok>{tp('analyticsDays', { count: l.analyticsDays })}</FeatureLine>
          <FeatureLine ok={l.features.noBranding}>{l.features.noBranding ? tp('noBranding') : tp('branding')}</FeatureLine>
          <FeatureLine ok={l.features.priorityListing}>{tp('priorityListing')}</FeatureLine>
          <FeatureLine ok={l.monthlyFreeFeaturedBoostDays > 0}>{tp('freeBoost')}</FeatureLine>
          <FeatureLine ok={l.features.csvExport}>{tp('csvExport')}</FeatureLine>
          {l.physicalMenuDiscountPercent > 0 ? <FeatureLine ok>{tp('physicalDiscount', { percent: l.physicalMenuDiscountPercent })}</FeatureLine> : null}
        </ul>
        {!current && blockers.length > 0 ? (
          <div className="rounded-lg bg-destructive/10 p-3 text-destructive">
            <p className="font-medium">{t('blockedTitle')}</p>
            <ul className="mt-1 list-disc space-y-1 ps-5">
              {blockers.map((issue, i) => (
                <li key={i}>
                  <IssueText issue={issue} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {!current && warnings.length > 0 && blockers.length === 0 ? (
          <ul className="list-disc space-y-1 rounded-lg bg-warning/15 p-3 ps-7">
            {warnings.map((issue, i) => (
              <li key={i}>
                <IssueText issue={issue} />
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      {canManage && !current ? (
        <CardFooter>
          <Button
            className="w-full"
            variant={plan.direction === 'upgrade' ? 'primary' : 'outline'}
            disabled={!plan.canSwitch || busy || data.subscription?.pendingPlanCode === plan.code}
            onClick={() => setConfirm(true)}
          >
            {data.subscription?.pendingPlanCode === plan.code
              ? t('alreadyScheduled')
              : plan.direction === 'upgrade'
                ? tp('choose', { plan: planName(plan) })
                : tp('downgrade')}
          </Button>
        </CardFooter>
      ) : null}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        destructive={plan.direction === 'downgrade'}
        title={tp('choose', { plan: planName(plan) })}
        description={
          plan.direction === 'upgrade' ? (
            <span className="space-y-1">
              <span className="block">{t('upgradeExplain', { amount: fmt.money(plan.amountDueMillimes ?? plan.priceMillimesMonthly) })}</span>
              {plan.creditMillimes > 0 ? <span className="block">{t('creditExplain', { credit: fmt.money(plan.creditMillimes) })}</span> : null}
            </span>
          ) : plan.amountDueMillimes ? (
            t('upgradeExplain', { amount: fmt.money(plan.amountDueMillimes) })
          ) : paidRunning && data.subscription ? (
            plan.priceMillimesMonthly > 0 ? (
              t('downgradePaidExplain', {
                date: fmt.date(data.subscription.currentPeriodEnd),
                plan: planName(plan),
                price: fmt.money(plan.priceMillimesMonthly),
              })
            ) : (
              t('downgradeExplain', { date: fmt.date(data.subscription.currentPeriodEnd) })
            )
          ) : (
            t('downgradeNow')
          )
        }
        confirmLabel={plan.amountDueMillimes ? t('goToPayment') : t('confirmChange')}
        loading={busy}
        onConfirm={() => void change()}
      />
    </Card>
  );
}

function Invoices({ businessId }: { businessId: string }) {
  const t = useTranslations('growth.billing');
  const td = useTranslations('dashboard.billing');
  const tc = useTranslations('common');
  const tb = useTranslations('dashboard.boosts.types');
  const tp = useTranslations('pricing.plans');
  const tpl = useTranslations('dashboard.boosts.placements');
  const fmt = useGrowthFormat();
  const errorMessage = useErrorMessage();
  const invoices = useInfiniteQuery({
    queryKey: KEYS.invoices(businessId),
    queryFn: ({ pageParam }) =>
      api.get<{ items: InvoiceView[]; nextCursor: string | null }>('/biz/subscription/invoices', {
        query: { businessId, cursor: pageParam ?? undefined, limit: 20 },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = invoices.data?.pages.flatMap((p) => p.items) ?? [];

  /** Readable detail of a payment: the server label tokens (`type · venue`, `plan · kind`) translated. */
  function label(invoice: InvoiceView): string {
    if (!invoice.label) return '';
    return invoice.label
      .split(' · ')
      .filter(Boolean)
      .map((token) => {
        if (BOOST_TYPES.includes(token)) return tb(token);
        if (token === 'home_top' || token === 'search_inline') return tpl(token);
        if (token === 'free' || token === 'pro' || token === 'premium') return tp(token);
        if (INVOICE_KINDS.includes(token)) return t(`invoiceKinds.${token}`);
        return token;
      })
      .join(' · ');
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{td('payments')}</CardTitle>
      </CardHeader>
      <CardContent>
        {invoices.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : invoices.isError ? (
          <ErrorState
            title={errorMessage(invoices.error)}
            action={
              <Button variant="outline" onClick={() => void invoices.refetch()}>
                {tc('retry')}
              </Button>
            }
          />
        ) : items.length === 0 ? (
          <EmptyState icon={<Receipt className="size-8" aria-hidden />} title={t('noInvoices')} />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('invoiceNumber')}</TableHead>
                  <TableHead>{tc('date')}</TableHead>
                  <TableHead>{tc('description')}</TableHead>
                  <TableHead className="text-end">{tc('total')}</TableHead>
                  <TableHead>{tc('status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono text-xs">{inv.number}</TableCell>
                    <TableCell>{fmt.date(inv.paidAt ?? inv.createdAt)}</TableCell>
                    <TableCell>
                      <span className="font-medium">{td(`purposes.${inv.purpose}`)}</span>
                      {inv.label ? <span className="block text-xs text-muted-foreground">{label(inv)}</span> : null}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">{fmt.money(inv.amountMillimes)}</TableCell>
                    <TableCell>
                      <Badge variant={PAYMENT_VARIANT[inv.status] ?? 'neutral'}>{t(`paymentStatus.${inv.status}`)}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {invoices.hasNextPage ? (
          <Button variant="outline" className="mt-4" disabled={invoices.isFetchingNextPage} onClick={() => void invoices.fetchNextPage()}>
            {tc('loadMore')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
