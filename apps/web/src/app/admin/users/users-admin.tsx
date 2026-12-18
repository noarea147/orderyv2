'use client';

import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  NativeSelect,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@ordery/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Users } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useGrowthFormat } from '@/components/growth/format';
import { api } from '@/lib/api-client';
import type { AdminUserDetail, AdminUserRow } from '@/server/admin/users';
import { ConfirmDialog, useDebounced, useErrorToast } from '../_components/shared';

interface UserPage {
  items: AdminUserRow[];
  nextCursor: string | null;
  total: number;
}

export function UsersAdmin({ initialQ, currentUserId }: { initialQ?: string; currentUserId: string }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const [q, setQ] = useState(initialQ ?? '');
  const [role, setRole] = useState('');
  const [banned, setBanned] = useState('');
  const [kind, setKind] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const search = useDebounced(q.trim());
  const filters = { q: search || undefined, role: role || undefined, banned: banned || undefined, kind: kind || undefined };

  const list = useInfiniteQuery({
    queryKey: ['admin', 'users', filters],
    queryFn: ({ pageParam }) => api.get<UserPage>('/admin/users', { query: { ...filters, limit: 30, cursor: pageParam ?? undefined } }),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label={t('users.search')}>
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('users.searchPlaceholder')} />
        </FormField>
        <FormField label={t('users.role')}>
          <NativeSelect value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">{tc('all')}</option>
            <option value="customer">{t('users.roles.customer')}</option>
            <option value="admin">{t('users.roles.admin')}</option>
          </NativeSelect>
        </FormField>
        <FormField label={t('users.kind')}>
          <NativeSelect value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{tc('all')}</option>
            <option value="owner">{t('users.kinds.owner')}</option>
            <option value="staff">{t('users.kinds.staff')}</option>
            <option value="customer">{t('users.kinds.customer')}</option>
          </NativeSelect>
        </FormField>
        <FormField label={t('users.banned')}>
          <NativeSelect value={banned} onChange={(e) => setBanned(e.target.value)}>
            <option value="">{tc('all')}</option>
            <option value="true">{t('users.bannedOnly')}</option>
            <option value="false">{t('users.activeOnly')}</option>
          </NativeSelect>
        </FormField>
      </div>

      {list.isPending ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState title={t('loadError')} action={<Button onClick={() => void list.refetch()}>{tc('retry')}</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Users aria-hidden="true" />} title={t('users.empty')} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('users.count', { count: list.data?.pages[0]?.total ?? rows.length })}</p>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tc('name')}</TableHead>
                  <TableHead>{t('users.contact')}</TableHead>
                  <TableHead>{t('users.role')}</TableHead>
                  <TableHead>{t('users.activity')}</TableHead>
                  <TableHead>{t('users.joined')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <button type="button" className="text-start font-semibold hover:underline" onClick={() => setOpenId(u.id)}>
                        {u.name}
                      </button>
                      {u.banned ? <Badge variant="destructive" className="ms-2">{t('users.banned')}</Badge> : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      <span className="ltr-nums block">{u.email ?? '—'}</span>
                      <span className="ltr-nums block text-xs text-muted-foreground">{u.phone ?? ''}</span>
                    </TableCell>
                    <TableCell className="space-x-1 text-sm rtl:space-x-reverse">
                      <Badge variant={u.role === 'admin' ? 'warning' : 'neutral'}>{t(`users.roles.${u.role}`)}</Badge>
                      {u.businesses.length ? <Badge variant="secondary">{t('users.kinds.owner')}</Badge> : null}
                      {u.staffRoles ? <Badge variant="outline">{t('users.kinds.staff')}</Badge> : null}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{t('users.activityLine', { reviews: u.reviews, orders: u.orders })}</TableCell>
                    <TableCell className="ltr-nums text-xs text-muted-foreground">{fmt.date(u.createdAt)}</TableCell>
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

      <Sheet open={openId !== null} onOpenChange={(open) => !open && setOpenId(null)}>
        <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-lg" closeLabel={tc('close')}>
          {openId ? <UserDetail userId={openId} currentUserId={currentUserId} onDeleted={() => setOpenId(null)} /> : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function UserDetail({ userId, currentUserId, onDeleted }: { userId: string; currentUserId: string; onDeleted: () => void }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [dialog, setDialog] = useState<'ban' | 'delete' | 'role' | null>(null);
  const [hideReviews, setHideReviews] = useState(false);
  const detail = useQuery({ queryKey: ['admin', 'user', userId], queryFn: () => api.get<AdminUserDetail>(`/admin/users/${userId}`) });

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<AdminUserDetail>(`/admin/users/${userId}`, body),
    onSuccess: (user) => {
      qc.setQueryData(['admin', 'user', userId], user);
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast.success(t('users.saved'));
      setDialog(null);
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/admin/users/${userId}`),
    onSuccess: () => {
      toast.success(t('users.deleted'));
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      setDialog(null);
      onDeleted();
    },
    onError,
  });

  if (detail.isPending) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (detail.isError) return <ErrorState title={t('loadError')} action={<Button onClick={() => void detail.refetch()}>{tc('retry')}</Button>} />;
  const u = detail.data;
  const self = u.id === currentUserId;

  return (
    <div className="space-y-5">
      <SheetHeader>
        <SheetTitle>{u.name}</SheetTitle>
        <SheetDescription className="ltr-nums">{[u.email, u.phone].filter(Boolean).join(' · ')}</SheetDescription>
      </SheetHeader>
      <div className="flex flex-wrap gap-2">
        <Badge variant={u.role === 'admin' ? 'warning' : 'neutral'}>{t(`users.roles.${u.role}`)}</Badge>
        {u.banned ? <Badge variant="destructive">{t('users.banned')}</Badge> : null}
        {u.emailVerified ? <Badge variant="success">{t('users.emailVerified')}</Badge> : null}
        <Badge variant="outline">{u.locale.toUpperCase()}</Badge>
      </div>
      {u.banned && u.banReason ? (
        <p className="rounded-lg bg-destructive/5 px-3 py-2 text-sm">
          {t('users.banReason')}: {u.banReason}
        </p>
      ) : null}
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.joined')}</dt>
          <dd className="ltr-nums">{fmt.date(u.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.lastSession')}</dt>
          <dd className="ltr-nums">{u.lastSessionAt ? fmt.dateTime(u.lastSessionAt) : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.signIn')}</dt>
          <dd>{u.signInMethods.join(', ') || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.sessions')}</dt>
          <dd className="ltr-nums">{u.activeSessions}</dd>
        </div>
      </dl>
      {u.businesses.length ? (
        <section className="space-y-1 text-sm">
          <h3 className="font-semibold">{t('users.businesses')}</h3>
          <ul>
            {u.businesses.map((b) => (
              <li key={b.id}>
                <Link className="hover:underline" href={`/admin/venues?q=${encodeURIComponent(b.displayName)}`}>
                  {b.displayName}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {u.staff.length ? (
        <section className="space-y-1 text-sm">
          <h3 className="font-semibold">{t('users.staffAt')}</h3>
          <ul>
            {u.staff.map((s) => (
              <li key={s.venueId}>
                <Link className="hover:underline" href={`/admin/venues/${s.venueId}`}>
                  {s.venueName}
                </Link>{' '}
                · {t(`owner.staffRoles.${s.role}`)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {u.recentReviews.length ? (
        <section className="space-y-1 text-sm">
          <h3 className="font-semibold">{t('users.recentReviews')}</h3>
          <ul className="space-y-1">
            {u.recentReviews.map((r) => (
              <li key={r.id} className="flex justify-between gap-2">
                <span>
                  {'★'.repeat(r.rating)} {r.venueName}
                </span>
                <span className="text-muted-foreground">{t(`moderation.statuses.${r.status}`)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-2 border-t pt-4">
        <h3 className="text-sm font-semibold">{tc('actions')}</h3>
        <div className="flex flex-wrap gap-2">
          {u.role === 'admin' ? (
            <Button size="sm" variant="outline" disabled={self} onClick={() => setDialog('role')}>
              {t('users.removeAdmin')}
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={u.banned} onClick={() => setDialog('role')}>
              {t('users.makeAdmin')}
            </Button>
          )}
          {u.banned ? (
            <Button size="sm" variant="soft" loading={patch.isPending} onClick={() => patch.mutate({ banned: false })}>
              {t('moderation.unbanUser')}
            </Button>
          ) : (
            <Button size="sm" variant="destructive" disabled={self || u.role === 'admin'} onClick={() => setDialog('ban')}>
              {t('moderation.banUser')}
            </Button>
          )}
          <Button size="sm" variant="outline" asChild>
            <a href={`/api/v1/admin/users/${u.id}/export`} download>
              <Download className="size-4" aria-hidden="true" />
              {t('users.exportData')}
            </a>
          </Button>
          <Button size="sm" variant="ghost" className="text-destructive" disabled={self || u.role === 'admin' || u.businesses.length > 0} onClick={() => setDialog('delete')}>
            {t('users.deleteUser')}
          </Button>
        </div>
        {u.businesses.length > 0 ? <p className="text-xs text-muted-foreground">{t('users.ownerCannotDelete')}</p> : null}
      </section>

      {u.recentAudit.length ? (
        <section className="space-y-1 text-sm">
          <h3 className="font-semibold">{t('nav.audit')}</h3>
          <ul className="space-y-1">
            {u.recentAudit.map((a) => (
              <li key={a.id} className="flex justify-between gap-2">
                <span className="font-mono text-xs">{a.action}</span>
                <span className="ltr-nums text-xs text-muted-foreground">{fmt.dateTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
          <Link href={`/admin/audit?entityId=${u.id}`} className="text-xs font-semibold hover:underline">
            {tc('seeAll')}
          </Link>
        </section>
      ) : null}

      <ConfirmDialog
        open={dialog === 'role'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={u.role === 'admin' ? t('users.removeAdmin') : t('users.makeAdmin')}
        description={u.role === 'admin' ? t('users.removeAdminHelp') : t('users.makeAdminHelp')}
        confirmLabel={tc('confirm')}
        loading={patch.isPending}
        onConfirm={() => patch.mutate({ role: u.role === 'admin' ? 'customer' : 'admin' })}
      />
      <ConfirmDialog
        open={dialog === 'ban'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('moderation.banTitle', { name: u.name })}
        description={t('moderation.banHelp')}
        confirmLabel={t('moderation.banUser')}
        destructive
        reason={{ label: t('moderation.reason'), required: true }}
        loading={patch.isPending}
        onConfirm={(reason) => patch.mutate({ banned: true, banReason: reason, hideReviews })}
      >
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={hideReviews} onCheckedChange={(v) => setHideReviews(v === true)} />
          {t('moderation.hideAllReviews')}
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('users.deleteTitle', { name: u.name })}
        description={t('users.deleteHelp')}
        confirmLabel={t('users.deleteUser')}
        destructive
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
