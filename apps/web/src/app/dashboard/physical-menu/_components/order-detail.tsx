'use client';

import { formatTunisianPhone, type Locale, type PaymentDto, type PhysicalMenuStatus } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  buttonVariants,
  cn,
  toast,
} from '@ordery/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowLeftRight, CheckCircle2, Circle, Download, ExternalLink, Pencil, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { api, isApiClientError } from '@/lib/api-client';
import type { PhysicalMenuOrderDetail } from '@/server/physical-menu/detail';
import { dateLabel, money, orderRef } from './format';
import { physicalKeys } from './list';
import { ShippingPayForm } from './shipping-form';
import { StatusBadge, SyncBadge } from './status';
import { Stepper } from './stepper';
import { KitTable } from './wizard';

const STEP_OF: Record<PhysicalMenuStatus, number> = {
  draft: 4,
  proof_ready: 5,
  approved: 6,
  paid: 7,
  in_production: 7,
  shipped: 7,
  delivered: 7,
  cancelled: 7,
};

export interface DetailPermissions {
  order: boolean;
  approve: boolean;
  pay: boolean;
}

export function OrderDetail({
  orderId,
  permissions,
}: {
  orderId: string;
  venueId: string;
  permissions: DetailPermissions;
}) {
  const t = useTranslations('physicalMenu');
  const td = useTranslations('physicalMenu.detail');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const [busy, setBusy] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);

  const detail = useQuery({
    queryKey: physicalKeys.order(orderId),
    queryFn: () => api.get<PhysicalMenuOrderDetail>(`/biz/physical-menu/${orderId}`),
  });

  // Back from Konnect: tell the user and drop the query string.
  const paymentResult = search.get('payment');
  useEffect(() => {
    if (!paymentResult) return;
    if (paymentResult === 'success') toast.success(td('paymentSuccess'));
    else toast.error(td('paymentFailed'));
    void queryClient.invalidateQueries({ queryKey: physicalKeys.order(orderId) });
    router.replace(`/dashboard/physical-menu/${orderId}`);
  }, [paymentResult, orderId, queryClient, router, td]);

  async function act(name: string, run: () => Promise<unknown>, success?: string) {
    setBusy(name);
    try {
      await run();
      if (success) toast.success(success);
      setOutdated(false);
      await queryClient.invalidateQueries({ queryKey: ['physical-menu'] });
    } catch (error) {
      if (isApiClientError(error) && (error.details as { reason?: string } | undefined)?.reason === 'proof_outdated') setOutdated(true);
      else toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  if (detail.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (detail.isError) {
    return (
      <ErrorState
        title={t('ui.loadError')}
        action={
          <Button variant="outline" onClick={() => void detail.refetch()}>
            {t('ui.retry')}
          </Button>
        }
      />
    );
  }
  const order = detail.data;
  const isRefill = order.kind === 'refill_kit';
  const base = `/api/v1/biz/physical-menu/${order.id}`;
  const cancellable = ['draft', 'proof_ready', 'approved'].includes(order.status) && permissions.order;

  return (
    <div className="space-y-6">
      <Link href="/dashboard/physical-menu" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-ms-2')}>
        <ArrowLeft aria-hidden className="rtl-flip" />
        {td('back')}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="page-title">
            {isRefill ? t('ui.refillKit') : order.template?.name}
            {!isRefill ? (
              <span className="ltr-nums ms-2 text-lg font-semibold text-muted-foreground">
                {order.size === 'custom' && order.customSizeMm ? `${order.customSizeMm.width}×${order.customSizeMm.height} mm` : order.size}
                {order.quantity > 1 ? ` × ${order.quantity}` : ''}
              </span>
            ) : null}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="ltr-nums">{t('ui.orderRef', { ref: orderRef(order.id) })}</span>
            <StatusBadge status={order.status} />
            <SyncBadge tracked={order.tracked} outOfSyncCount={order.outOfSyncCount} layoutChanged={order.layoutChanged} />
          </p>
          {order.parent ? (
            <p className="text-sm">
              <Link className="underline" href={`/dashboard/physical-menu/${order.parent.id}`}>
                {t('ui.refillFor', { ref: orderRef(order.parent.id) })}
              </Link>
            </p>
          ) : null}
        </div>
        {cancellable ? (
          <Button
            variant="ghost"
            className="text-destructive"
            loading={busy === 'cancel'}
            onClick={() => {
              if (window.confirm(td('cancelConfirm'))) {
                void act('cancel', () => api.post(`/biz/physical-menu/${order.id}/cancel`), td('cancelled'));
              }
            }}
          >
            <XCircle aria-hidden />
            {td('cancelOrder')}
          </Button>
        ) : null}
      </header>

      {!isRefill && order.status !== 'cancelled' ? <Stepper current={STEP_OF[order.status]} /> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          {order.status === 'cancelled' ? (
            <Card>
              <CardContent className="p-6 text-muted-foreground">{td('cancelled')}</CardContent>
            </Card>
          ) : null}

          {order.status === 'draft' ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('steps.proof')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-muted-foreground">{td('draftHint')}</p>
                {permissions.order ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      loading={busy === 'proof'}
                      onClick={() => void act('proof', () => api.post(`/biz/physical-menu/${order.id}/proof`), t('wizard.proofGenerated'))}
                    >
                      {t('generateProof')}
                    </Button>
                    <Link href={`/dashboard/physical-menu/new?orderId=${order.id}`} className={buttonVariants({ variant: 'outline' })}>
                      <Pencil aria-hidden />
                      {td('editConfig')}
                    </Link>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {order.status === 'proof_ready' ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('proofTitle')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-muted-foreground">{td('proofHint')}</p>
                <ProofViewer base={base} />
                {outdated ? (
                  <div role="alert" className="rounded-lg border border-warning bg-warning/15 p-3 text-sm">
                    {td('proofOutdated')}
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {permissions.approve ? (
                    <Button
                      size="lg"
                      loading={busy === 'approve'}
                      onClick={() => void act('approve', () => api.post(`/biz/physical-menu/${order.id}/approve`), td('approvedToast'))}
                    >
                      <CheckCircle2 aria-hidden />
                      {t('approveProof')}
                    </Button>
                  ) : null}
                  {permissions.order ? (
                    <>
                      <Button
                        variant="outline"
                        loading={busy === 'proof'}
                        onClick={() => void act('proof', () => api.post(`/biz/physical-menu/${order.id}/proof`), t('wizard.proofGenerated'))}
                      >
                        {td('regenerate')}
                      </Button>
                      <Link href={`/dashboard/physical-menu/new?orderId=${order.id}`} className={buttonVariants({ variant: 'ghost' })}>
                        <Pencil aria-hidden />
                        {td('editConfig')}
                      </Link>
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {order.status === 'approved' ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('steps.shipping')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {order.proofApprovedAt && !isRefill ? (
                  <p className="text-sm text-success">{t('proofApproved', { date: dateLabel(order.proofApprovedAt, locale) })}</p>
                ) : null}
                {order.paymentStatus === 'failed' || order.paymentStatus === 'cancelled' ? (
                  <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                    {td('paymentFailed')}
                  </p>
                ) : null}
                {permissions.pay ? (
                  <ShippingPayForm
                    order={order}
                    onPaid={async (payment: PaymentDto, method) => {
                      if (method === 'konnect') {
                        const init = await api.post<PaymentDto>(`/payments/${payment.id}/init`, {
                          returnUrl: `/dashboard/physical-menu/${order.id}`,
                        });
                        if (init.paymentUrl) {
                          window.location.assign(init.paymentUrl);
                          return;
                        }
                      }
                      toast.success(td('codConfirmed'));
                      await queryClient.invalidateQueries({ queryKey: ['physical-menu'] });
                    }}
                  />
                ) : (
                  <p className="text-muted-foreground">{td('ownerPays')}</p>
                )}
              </CardContent>
            </Card>
          ) : null}

          {['paid', 'in_production', 'shipped', 'delivered'].includes(order.status) ? (
            <>
              {order.tracked ? <SyncCard order={order} /> : null}
              <Card>
                <CardHeader>
                  <CardTitle>{td('trackingTitle')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ol className="space-y-3">
                    {order.timeline.map((step) => (
                      <li key={step.status} className="flex items-start gap-3">
                        {step.reached ? (
                          <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
                        ) : (
                          <Circle aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                        )}
                        <span className={cn(!step.reached && 'text-muted-foreground')}>
                          <span className="font-semibold">{t(`statuses.${step.status}`)}</span>
                          {step.at ? <span className="ms-2 text-sm text-muted-foreground">{dateLabel(step.at, locale, true)}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ol>
                  {order.trackingNote ? (
                    <p className="rounded-lg bg-muted p-3 text-sm">
                      <span className="font-semibold">{td('trackingNote')}: </span>
                      {order.trackingNote}
                    </p>
                  ) : null}
                  {order.paymentMethod === 'cash' && order.paymentStatus === 'pending' ? (
                    <p className="text-sm text-muted-foreground">{td('codPending', { amount: money(order.priceMillimes, locale) })}</p>
                  ) : null}
                </CardContent>
              </Card>
            </>
          ) : null}

          {order.status !== 'draft' && order.status !== 'cancelled' && (order.menuPdfUrl || order.tileSheetPdfUrl) && order.status !== 'proof_ready' ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{td('files')}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {order.menuPdfUrl ? (
                  <a href={order.menuPdfUrl} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                    <Download aria-hidden />
                    {t('proofMenu')}
                  </a>
                ) : null}
                {order.tileSheetPdfUrl ? (
                  <a href={order.tileSheetPdfUrl} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                    <Download aria-hidden />
                    {t('proofTiles')}
                  </a>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {order.refills.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{td('refills')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {order.refills.map((r) => (
                  <Link
                    key={r.id}
                    href={`/dashboard/physical-menu/${r.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 hover:bg-muted"
                  >
                    <span className="ltr-nums text-sm">
                      {t('ui.orderRef', { ref: orderRef(r.id) })} · {dateLabel(r.createdAt, locale)} ·{' '}
                      {t('kitTotal', { count: r.digitKit?.totalTiles ?? 0 })}
                    </span>
                    <StatusBadge status={r.status} />
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <aside className="min-w-0 space-y-4">
          <SummaryAside order={order} />
        </aside>
      </div>
    </div>
  );
}

function ProofViewer({ base }: { base: string }) {
  const t = useTranslations('physicalMenu');
  const td = useTranslations('physicalMenu.detail');
  return (
    <Tabs defaultValue="menu">
      <TabsList>
        <TabsTrigger value="menu">{t('proofMenu')}</TabsTrigger>
        <TabsTrigger value="tiles">{t('proofTiles')}</TabsTrigger>
      </TabsList>
      {(['menu', 'tiles'] as const).map((kind) => (
        <TabsContent key={kind} value={kind} className="space-y-2">
          <div className="h-[75vh] min-h-96 overflow-hidden rounded-xl border bg-muted">
            <iframe title={kind === 'menu' ? t('proofMenu') : t('proofTiles')} src={`${base}/${kind}.pdf?inline=1#view=FitH`} className="size-full" />
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`${base}/${kind}.pdf?inline=1`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              <ExternalLink aria-hidden />
              {td('openPdf')}
            </a>
            <a href={`${base}/${kind}.pdf`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              <Download aria-hidden />
              {td('download')}
            </a>
          </div>
        </TabsContent>
      ))}
      <p className="pt-2 text-sm text-muted-foreground">{t('proofNotice')}</p>
    </Tabs>
  );
}

function SyncCard({ order }: { order: PhysicalMenuOrderDetail }) {
  const t = useTranslations('physicalMenu');
  const td = useTranslations('physicalMenu.detail');
  const out = order.outOfSyncCount > 0 || order.layoutChanged;
  return (
    <Card className={cn(out && 'border-warning')}>
      <CardContent className="flex flex-wrap items-center gap-4 p-4">
        <ArrowLeftRight aria-hidden className={cn('size-8', out ? 'text-warning-foreground' : 'text-success')} />
        <div className="flex-1 space-y-1">
          <p className="font-bold">{td('syncTitle')}</p>
          <p className="text-sm text-muted-foreground">
            {order.outOfSyncCount > 0 ? td('syncOut', { count: order.outOfSyncCount }) : td('syncOk', { count: order.slotCount })}
          </p>
          {order.layoutChanged ? <p className="text-sm">{t('layoutChanged')}</p> : null}
        </div>
        <Link
          href={`/dashboard/physical-menu/${order.id}/swap-guide`}
          className={buttonVariants({ variant: out ? 'primary' : 'outline' })}
        >
          {t('openSwapGuide')}
        </Link>
      </CardContent>
    </Card>
  );
}

function SummaryAside({ order }: { order: PhysicalMenuOrderDetail }) {
  const t = useTranslations('physicalMenu');
  const td = useTranslations('physicalMenu.detail');
  const tw = useTranslations('physicalMenu.wizard');
  const locale = useLocale() as Locale;
  const p = order.priceBreakdown;
  return (
    <>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{td('summary')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <dl className="space-y-1">
            {order.kind === 'menu' ? (
              <>
                <Item label={t('material')} value={t(`materials.${order.material}` as 'materials.pvc_forex')} />
                <Item label={t('language')} value={t(`languages.${order.language}`)} />
                <Item label={t('priceFormat')} value={order.priceFormat === 'full' ? t('formatFull') : t('formatShort')} />
                <Item label={td('prices')} value={String(order.slotCount)} />
              </>
            ) : null}
            {order.digitKit ? <Item label={t('kitTitle')} value={t('kitTotal', { count: order.digitKit.totalTiles })} /> : null}
          </dl>
          {p ? (
            <dl className="ltr-nums space-y-1 border-t pt-2">
              {p.printMillimes > 0 ? <Item label={tw('print')} value={money(p.printMillimes, locale)} /> : null}
              <Item label={tw('tiles', { count: order.digitKit?.totalTiles ?? 0 })} value={money(p.tilesMillimes, locale)} />
              {p.discountMillimes > 0 ? <Item label={t('discount')} value={`− ${money(p.discountMillimes, locale)}`} /> : null}
              <Item label={t('shipping')} value={money(p.shippingMillimes, locale)} />
              <Item label={tw('total')} value={money(p.totalMillimes, locale)} strong />
            </dl>
          ) : null}
          {order.paymentStatus ? (
            <p className="flex items-center gap-2">
              <span>{td('payment')}:</span>
              <Badge variant={order.paymentStatus === 'paid' ? 'success' : 'warning'}>
                {td(`paymentStatuses.${order.paymentStatus}` as 'paymentStatuses.paid')}
              </Badge>
            </p>
          ) : null}
        </CardContent>
      </Card>
      {order.digitKit && order.kind === 'menu' && order.status !== 'draft' ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('kitTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <KitTable needed={order.digitKit.needed} spares={order.digitKit.spares} total={order.digitKit.total} />
          </CardContent>
        </Card>
      ) : null}
      {order.shippingAddress ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{td('shippingTo')}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <address className="not-italic">
              {order.shippingAddress.recipientName}
              <br />
              {order.shippingAddress.address}
              <br />
              {order.shippingAddress.city}
              {order.shippingAddress.postalCode ? ` ${order.shippingAddress.postalCode}` : ''}
              <br />
              <span className="ltr-nums">{formatTunisianPhone(order.shippingAddress.phone)}</span>
            </address>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

function Item({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-2', strong && 'border-t pt-1 text-base font-extrabold')}>
      <dt className={cn(!strong && 'text-muted-foreground')}>{label}</dt>
      <dd className="text-end">{value}</dd>
    </div>
  );
}
