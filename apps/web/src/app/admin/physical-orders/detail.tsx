'use client';

import {
  PHYSICAL_MENU_ADMIN_STATUSES,
  PHYSICAL_MENU_STATUS_TRANSITIONS,
  TILE_CHARS,
  GOVERNORATES,
  formatTunisianPhone,
  type Locale,
  type PhysicalMenuStatus,
} from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  FormField,
  NativeSelect,
  Skeleton,
  Textarea,
  buttonVariants,
  cn,
  toast,
} from '@ordery/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Circle, Download, FileArchive } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { api } from '@/lib/api-client';
import type { PhysicalMenuOrderDetail } from '@/server/physical-menu/detail';
import { dateLabel, money, orderRef } from '@/app/dashboard/physical-menu/_components/format';
import { StatusBadge } from '@/app/dashboard/physical-menu/_components/status';
import { Tile } from '@/app/dashboard/physical-menu/_components/tiles';

function governorateName(code: string, locale: Locale): string {
  const g = GOVERNORATES.find((x) => x.code === code);
  if (!g) return code;
  return locale === 'ar' ? g.nameAr : locale === 'en' ? g.nameEn : g.nameFr;
}

export function FulfilmentDetail({ orderId }: { orderId: string }) {
  const t = useTranslations('physicalMenu');
  const ta = useTranslations('physicalMenu.admin');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const key = ['admin', 'physical-order', orderId];
  const detail = useQuery({
    queryKey: key,
    queryFn: () => api.get<PhysicalMenuOrderDetail>(`/admin/physical-orders/${orderId}`),
  });
  const [next, setNext] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (detail.data) setNote(detail.data.trackingNote ?? '');
  }, [detail.data]);

  if (detail.isPending) return <Skeleton className="h-96 w-full" />;
  if (detail.isError) return <ErrorState title={errorMessage(detail.error)} />;
  const o = detail.data;
  const allowed = PHYSICAL_MENU_STATUS_TRANSITIONS[o.status].filter((s) =>
    (PHYSICAL_MENU_ADMIN_STATUSES as readonly PhysicalMenuStatus[]).includes(s),
  );

  async function save() {
    setSaving(true);
    try {
      await api.patch(`/admin/physical-orders/${orderId}`, {
        ...(next ? { status: next } : {}),
        trackingNote: note.trim() || null,
      });
      toast.success(ta('saved'));
      setNext('');
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  const files = `/api/v1/biz/physical-menu/${o.id}`;
  return (
    <div className="space-y-6">
      <Link href="/admin/physical-orders" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-ms-2')}>
        <ArrowLeft aria-hidden className="rtl-flip" />
        {ta('queueTitle')}
      </Link>
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="page-title ltr-nums">#{orderRef(o.id)}</h1>
        <StatusBadge status={o.status} />
        <span className="text-muted-foreground">
          {o.venueName} · {o.kind === 'refill_kit' ? t('ui.refillKit') : `${o.template?.name ?? ''} · ${o.size} × ${o.quantity}`}
        </span>
      </header>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('detail.files')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {o.kind === 'menu' && o.slotCount > 0 ? (
                <a href={`${files}/menu.pdf`} className={buttonVariants({ variant: 'outline' })}>
                  <Download aria-hidden />
                  {ta('downloadPrint')}
                </a>
              ) : null}
              {o.digitKit ? (
                <a href={`${files}/tiles.pdf`} className={buttonVariants({ variant: 'outline' })}>
                  <Download aria-hidden />
                  {ta('downloadTiles')}
                </a>
              ) : null}
              {o.digitKit ? (
                <a href={`/api/v1/admin/physical-orders/${o.id}/export.zip`} className={buttonVariants()}>
                  <FileArchive aria-hidden />
                  {ta('exportZip')}
                </a>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{ta('fulfilment')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField label={ta('nextStatus')} hint={allowed.length === 0 ? ta('finalStatus') : undefined}>
                <NativeSelect value={next} onChange={(e) => setNext(e.target.value)} disabled={allowed.length === 0}>
                  <option value="">{ta('keepStatus')}</option>
                  {allowed.map((s) => (
                    <option key={s} value={s}>
                      {t(`statuses.${s}`)}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label={ta('trackingNote')} hint={ta('trackingHint')}>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} />
              </FormField>
              <Button onClick={() => void save()} loading={saving}>
                {ta('save')}
              </Button>
              <ol className="space-y-2 border-t pt-4">
                {o.timeline.map((step) => (
                  <li key={step.status} className="flex items-center gap-2 text-sm">
                    {step.reached ? <CheckCircle2 aria-hidden className="size-4 text-success" /> : <Circle aria-hidden className="size-4 text-muted-foreground" />}
                    <span className={cn(!step.reached && 'text-muted-foreground')}>{t(`statuses.${step.status}`)}</span>
                    {step.at ? <span className="text-muted-foreground">{dateLabel(step.at, locale, true)}</span> : null}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          {o.digitKit ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{ta('tileCounts')}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-3">
                {TILE_CHARS.filter((c) => (o.digitKit?.total[c] ?? 0) > 0).map((c) => (
                  <span key={c} className="ltr-nums flex items-center gap-1 font-semibold">
                    <Tile value={c} className="h-7 w-5 text-sm" />× {o.digitKit?.total[c]}
                  </span>
                ))}
                <span className="ltr-nums w-full text-sm text-muted-foreground">{t('kitTotal', { count: o.digitKit.totalTiles })}</span>
              </CardContent>
            </Card>
          ) : null}
        </div>
        <aside className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{ta('shipping')}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {o.shippingAddress ? (
                <address className="not-italic">
                  {o.shippingAddress.recipientName}
                  <br />
                  {o.shippingAddress.address}
                  <br />
                  {o.shippingAddress.city} {o.shippingAddress.postalCode ?? ''} · {governorateName(o.shippingAddress.governorate, locale)}
                  <br />
                  <span className="ltr-nums">{formatTunisianPhone(o.shippingAddress.phone)}</span>
                  {o.shippingAddress.note ? <span className="block pt-1 text-muted-foreground">{o.shippingAddress.note}</span> : null}
                </address>
              ) : (
                <p className="text-muted-foreground">{ta('noAddress')}</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{t('detail.payment')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="ltr-nums text-lg font-bold">{money(o.priceMillimes, locale)}</p>
              {o.paymentMethod ? <p>{o.paymentMethod === 'cash' ? t('payCod') : t('payKonnect')}</p> : null}
              {o.paymentStatus ? (
                <Badge variant={o.paymentStatus === 'paid' ? 'success' : 'warning'}>
                  {t(`detail.paymentStatuses.${o.paymentStatus}` as 'detail.paymentStatuses.paid')}
                </Badge>
              ) : null}
              {o.paymentMethod === 'cash' && o.paymentStatus === 'pending' ? <p className="text-muted-foreground">{ta('codNote')}</p> : null}
            </CardContent>
          </Card>
          {o.kind === 'menu' ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{t('detail.summary')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>{t(`materials.${o.material}` as 'materials.pvc_forex')}</p>
                <p>{t(`languages.${o.language}`)}</p>
                <p>{o.priceFormat === 'full' ? t('formatFull') : t('formatShort')}</p>
                <p className="ltr-nums">{t('detail.slotWidth', { count: o.slotWidth })}</p>
              </CardContent>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
