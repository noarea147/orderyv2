'use client';

import { GOVERNORATES, VENUE_STATUSES, VENUE_TYPE_LABELS, labelOf, type VenueType } from '@ordery/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  NativeSelect,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@ordery/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Store } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useGrowthFormat } from '@/components/growth/format';
import { api } from '@/lib/api-client';
import type { AdminVenueRow } from '@/server/admin/venues';
import { ConfirmDialog, useDebounced, useErrorToast } from '../_components/shared';
import { statusVariant } from '../_components/status';

interface VenuePage {
  items: AdminVenueRow[];
  nextCursor: string | null;
  total: number;
  countsByStatus: Record<string, number>;
}


export function VenuesAdmin({ initial }: { initial: { status?: string; verified?: string; q?: string } }) {
  const t = useTranslations('admin');
  const setup = useTranslations('merchantSetup');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const onError = useErrorToast();
  const qc = useQueryClient();
  const [q, setQ] = useState(initial.q ?? '');
  const [status, setStatus] = useState(initial.status ?? '');
  const [verified, setVerified] = useState(initial.verified ?? '');
  const [governorate, setGovernorate] = useState('');
  const [suspending, setSuspending] = useState<AdminVenueRow | null>(null);
  const search = useDebounced(q.trim());
  const filters = { q: search || undefined, status: status || undefined, verified: verified || undefined, governorate: governorate || undefined };

  const list = useInfiniteQuery({
    queryKey: ['admin', 'venues', filters],
    queryFn: ({ pageParam }) => api.get<VenuePage>('/admin/venues', { query: { ...filters, limit: 30, cursor: pageParam ?? undefined } }),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const first = list.data?.pages[0];

  const patch = useMutation({
    mutationFn: (input: { id: string; body: Record<string, unknown> }) => api.patch<AdminVenueRow>(`/admin/venues/${input.id}`, input.body),
    onSuccess: (venue) => {
      toast.success(t('venues.saved', { name: venue.name }));
      setSuspending(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'venues'] });
    },
    onError,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {VENUE_STATUSES.map((s) => (
          <Button key={s} size="sm" variant={status === s ? 'primary' : 'outline'} onClick={() => setStatus(status === s ? '' : s)} aria-pressed={status === s}>
            {t(`venues.statuses.${s}`)}
            <Badge variant="neutral" className="ltr-nums">
              {first?.countsByStatus[s] ?? 0}
            </Badge>
          </Button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label={t('venues.search')}>
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('venues.searchPlaceholder')} />
        </FormField>
        <FormField label={tc('status')}>
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{tc('all')}</option>
            {VENUE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`venues.statuses.${s}`)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={t('venues.verified')}>
          <NativeSelect value={verified} onChange={(e) => setVerified(e.target.value)}>
            <option value="">{tc('all')}</option>
            <option value="true">{t('venues.verifiedOnly')}</option>
            <option value="false">{t('venues.unverifiedOnly')}</option>
          </NativeSelect>
        </FormField>
        <FormField label={t('venues.governorate')}>
          <NativeSelect value={governorate} onChange={(e) => setGovernorate(e.target.value)}>
            <option value="">{tc('all')}</option>
            {GOVERNORATES.map((g) => (
              <option key={g.code} value={g.code}>
                {fmt.governorate(g.code)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>

      {list.isPending ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState title={t('loadError')} action={<Button onClick={() => void list.refetch()}>{tc('retry')}</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Store aria-hidden="true" />} title={t('venues.empty')} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('venues.count', { count: first?.total ?? rows.length })}</p>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tc('name')}</TableHead>
                  <TableHead>{t('venues.area')}</TableHead>
                  <TableHead>{t('venues.business')}</TableHead>
                  <TableHead>{tc('status')}</TableHead>
                  <TableHead className="text-end">{tc('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell>
                      <Link href={`/admin/venues/${v.id}`} className="font-semibold hover:underline">
                        {v.name}
                      </Link>
                      {v.verified ? <BadgeCheck className="ms-1 inline size-4 text-secondary" aria-label={t('venues.verifiedBadge')} /> : null}
                      <p className="text-xs text-muted-foreground">
                        {v.types.map((ty) => labelOf(VENUE_TYPE_LABELS[ty as VenueType] ?? { fr: ty, ar: ty, en: ty }, fmt.locale)).join(' · ')}
                      </p>
                    </TableCell>
                    <TableCell className="text-sm">
                      {v.neighborhood}
                      <p className="text-xs text-muted-foreground">{fmt.governorate(v.governorate)}</p>
                    </TableCell>
                    <TableCell className="text-sm">
                      {v.business.displayName}
                      <p className="text-xs text-muted-foreground">
                        <span className="ltr-nums">{v.business.owner.email}</span> · {t(`plans.names.${v.business.planCode}`)}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(v.status)}>{t(`venues.statuses.${v.status}`)}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant={v.verified ? 'ghost' : 'soft'}
                          loading={patch.isPending && patch.variables?.id === v.id && 'verified' in patch.variables.body}
                          onClick={() => patch.mutate({ id: v.id, body: { verified: !v.verified } })}
                        >
                          {v.verified ? t('venues.unverify') : t('venues.verify')}
                        </Button>
                        {v.status === 'suspended' ? (
                          <Button size="sm" variant="outline" onClick={() => patch.mutate({ id: v.id, body: { status: 'published' } })}>
                            {t('venues.unsuspend')}
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setSuspending(v)}>
                            {t('venues.suspend')}
                          </Button>
                        )}
                        <Button size="sm" asChild><Link href={`/admin/venues/${v.id}/manage`}>{setup('manage')}</Link></Button>
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/admin/venues/${v.id}`}>{t('venues.impersonate')}</Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {list.hasNextPage ? (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => void list.fetchNextPage()} loading={list.isFetchingNextPage}>
                {tc('loadMore')}
              </Button>
            </div>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={suspending !== null}
        onOpenChange={(open) => !open && setSuspending(null)}
        title={t('venues.suspendTitle', { name: suspending?.name ?? '' })}
        description={t('venues.suspendHelp')}
        confirmLabel={t('venues.suspend')}
        destructive
        reason={{ label: t('moderation.reason'), required: true }}
        loading={patch.isPending}
        onConfirm={(reason) => suspending && patch.mutate({ id: suspending.id, body: { status: 'suspended', reason } })}
      />
    </div>
  );
}
