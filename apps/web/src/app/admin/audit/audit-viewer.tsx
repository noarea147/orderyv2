'use client';

import {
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
} from '@ordery/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, useState } from 'react';
import { useGrowthFormat } from '@/components/growth/format';
import { api } from '@/lib/api-client';
import type { AuditRow } from '@/server/admin/audit-log';
import { useDebounced } from '../_components/shared';

interface AuditPage {
  items: AuditRow[];
  nextCursor: string | null;
  entities: { entity: string; count: number }[];
}

interface Filters {
  actor: string;
  action: string;
  entity: string;
  entityId: string;
  from: string;
  to: string;
}

export function AuditViewer({ initial }: { initial: Partial<Filters> }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const [f, setF] = useState<Filters>({ actor: '', action: '', entity: '', entityId: '', from: '', to: '', ...initial });
  const [open, setOpen] = useState<string | null>(null);
  const debounced = useDebounced(f);
  const query = Object.fromEntries(Object.entries(debounced).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()]));

  const list = useInfiniteQuery({
    queryKey: ['admin', 'audit', query],
    queryFn: ({ pageParam }) => api.get<AuditPage>('/admin/audit', { query: { ...query, limit: 50, cursor: pageParam ?? undefined } }),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const entities = list.data?.pages[0]?.entities ?? [];
  const set = (key: keyof Filters) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [key]: e.target.value }));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <FormField label={t('audit.actor')}>
          <Input type="search" value={f.actor} onChange={set('actor')} placeholder="admin@…" />
        </FormField>
        <FormField label={t('audit.action')} hint={t('audit.actionHint')}>
          <Input type="search" value={f.action} onChange={set('action')} placeholder="venue." />
        </FormField>
        <FormField label={t('audit.entity')}>
          <NativeSelect value={f.entity} onChange={set('entity')}>
            <option value="">{tc('all')}</option>
            {entities.map((e) => (
              <option key={e.entity} value={e.entity}>
                {e.entity} ({e.count})
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={t('audit.entityId')}>
          <Input value={f.entityId} onChange={set('entityId')} className="ltr-nums" />
        </FormField>
        <FormField label={t('audit.from')}>
          <Input type="date" value={f.from} onChange={set('from')} className="ltr-nums" />
        </FormField>
        <FormField label={t('audit.to')}>
          <Input type="date" value={f.to} onChange={set('to')} className="ltr-nums" />
        </FormField>
      </div>
      {list.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : list.isError ? (
        <ErrorState title={t('loadError')} action={<Button onClick={() => void list.refetch()}>{tc('retry')}</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<ScrollText aria-hidden="true" />} title={t('audit.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('audit.when')}</TableHead>
                <TableHead>{t('audit.actor')}</TableHead>
                <TableHead>{t('audit.action')}</TableHead>
                <TableHead>{t('audit.entity')}</TableHead>
                <TableHead className="text-end">{t('audit.diff')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                  <TableRow>
                    <TableCell className="ltr-nums whitespace-nowrap text-xs">{fmt.dateTime(r.createdAt)}</TableCell>
                    <TableCell className="text-sm">
                      {r.actor.name}
                      {r.actor.email && r.actor.email !== r.actor.name ? <p className="ltr-nums text-xs text-muted-foreground">{r.actor.email}</p> : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{r.action}</TableCell>
                    <TableCell className="text-xs">
                      {r.entity}
                      <button
                        type="button"
                        className="ltr-nums block font-mono text-muted-foreground hover:underline"
                        onClick={() => setF((x) => ({ ...x, entity: r.entity, entityId: r.entityId }))}
                      >
                        {r.entityId}
                      </button>
                    </TableCell>
                    <TableCell className="text-end">
                      {r.diff ? (
                        <Button size="sm" variant="ghost" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                          {open === r.id ? tc('close') : tc('view')}
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                  {open === r.id ? (
                    <TableRow>
                      <TableCell colSpan={5}>
                        <pre dir="ltr" className="max-h-80 overflow-auto rounded-lg bg-muted p-3 text-xs">
                          {JSON.stringify(r.diff, null, 2)}
                        </pre>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {list.hasNextPage ? (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => void list.fetchNextPage()} loading={list.isFetchingNextPage}>
            {tc('loadMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
