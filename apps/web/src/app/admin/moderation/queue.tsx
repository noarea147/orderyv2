'use client';

import { Badge, Button, Card, CardContent, Checkbox, EmptyState, ErrorState, Input, Skeleton, StarRating, toast } from '@ordery/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Flag, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useGrowthFormat } from '@/components/growth/format';
import { api } from '@/lib/api-client';
import type { ModerationReview } from '@/server/admin/moderation';
import { ConfirmDialog, useDebounced, useErrorToast } from '../_components/shared';

export type QueueFilter = 'open' | 'reported' | 'flagged' | 'hidden' | 'all';

interface QueuePage {
  items: ModerationReview[];
  nextCursor: string | null;
  counts: { open: number; reported: number; flagged: number; hidden: number };
}

type Pending =
  | { kind: 'hide'; review: ModerationReview }
  | { kind: 'ban'; review: ModerationReview }
  | null;

export function ModerationQueue({ initialFilter }: { initialFilter: QueueFilter }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [filter, setFilter] = useState<QueueFilter>(initialFilter);
  const [q, setQ] = useState('');
  const [pending, setPending] = useState<Pending>(null);
  const [hideReviews, setHideReviews] = useState(true);
  const search = useDebounced(q.trim());

  const list = useInfiniteQuery({
    queryKey: ['admin', 'moderation', filter, search],
    queryFn: ({ pageParam }) =>
      api.get<QueuePage>('/admin/reviews', { query: { filter, q: search || undefined, limit: 20, cursor: pageParam ?? undefined } }),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const counts = list.data?.pages[0]?.counts;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin', 'moderation'] });

  const moderate = useMutation({
    mutationFn: (input: { id: string; action: 'hide' | 'restore' | 'dismiss_reports'; reason?: string }) =>
      api.post(`/admin/reviews/${input.id}`, { action: input.action, reason: input.reason || null }),
    onSuccess: (_d, input) => {
      toast.success(t(`moderation.done.${input.action}`));
      setPending(null);
      refresh();
    },
    onError,
  });
  const ban = useMutation({
    mutationFn: (input: { userId: string; banned: boolean; reason?: string; hideReviews?: boolean }) =>
      api.patch(`/admin/users/${input.userId}`, { banned: input.banned, banReason: input.reason || null, hideReviews: input.hideReviews }),
    onSuccess: (_d, input) => {
      toast.success(input.banned ? t('moderation.bannedToast') : t('moderation.unbannedToast'));
      setPending(null);
      refresh();
    },
    onError,
  });

  const tabs: QueueFilter[] = ['open', 'reported', 'flagged', 'hidden', 'all'];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div role="tablist" aria-label={t('nav.moderation')} className="flex flex-wrap gap-2">
          {tabs.map((f) => (
            <Button key={f} role="tab" aria-selected={filter === f} size="sm" variant={filter === f ? 'primary' : 'outline'} onClick={() => setFilter(f)}>
              {t(`moderation.filters.${f}`)}
              {counts && f !== 'all' ? (
                <Badge variant="neutral" className="ltr-nums">
                  {counts[f]}
                </Badge>
              ) : null}
            </Button>
          ))}
        </div>
        <Input
          type="search"
          className="ms-auto max-w-xs"
          aria-label={t('moderation.search')}
          placeholder={t('moderation.search')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {list.isPending ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState title={t('loadError')} action={<Button onClick={() => void list.refetch()}>{tc('retry')}</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<ShieldCheck aria-hidden="true" />} title={t('moderation.empty')} />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id}>
              <Card>
                <CardContent className="space-y-3 pt-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StarRating value={r.rating} size="sm" label={t('moderation.stars', { count: r.rating })} />
                        <Badge variant={r.status === 'visible' ? 'success' : r.status === 'flagged' ? 'warning' : 'destructive'}>
                          {t(`moderation.statuses.${r.status}`)}
                        </Badge>
                        {r.moderationNote ? <Badge variant="outline">{t.has(`moderation.notes.${r.moderationNote}`) ? t(`moderation.notes.${r.moderationNote}`) : r.moderationNote}</Badge> : null}
                        {r.openReports > 0 ? (
                          <Badge variant="destructive" className="gap-1">
                            <Flag className="size-3" aria-hidden="true" />
                            {t('moderation.openReports', { count: r.openReports })}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        <Link href={`/admin/venues/${r.venue.id}`} className="font-semibold text-foreground hover:underline">
                          {r.venue.name}
                        </Link>{' '}
                        · {fmt.dateTime(r.createdAt)}
                      </p>
                    </div>
                    <div className="text-end text-sm">
                      {r.author ? (
                        <>
                          <Link href={`/admin/users?q=${encodeURIComponent(r.author.email)}`} className="font-semibold hover:underline">
                            {r.author.name}
                          </Link>
                          {r.author.banned ? <Badge variant="destructive" className="ms-2">{t('users.banned')}</Badge> : null}
                          <p className="text-xs text-muted-foreground">
                            {t('moderation.authorStats', { reviews: r.author.reviewCount, flagged: r.author.flaggedCount })}
                          </p>
                        </>
                      ) : (
                        <span className="text-muted-foreground">{t('moderation.deletedUser')}</span>
                      )}
                    </div>
                  </div>
                  {r.text ? <p className="whitespace-pre-line text-sm">{r.text}</p> : <p className="text-sm italic text-muted-foreground">{t('moderation.noText')}</p>}
                  {r.photos.length ? (
                    <div className="flex gap-2">
                      {r.photos.map((src) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={src} src={src} alt="" className="size-16 rounded-lg object-cover" loading="lazy" />
                      ))}
                    </div>
                  ) : null}
                  {r.reply ? (
                    <p className="rounded-lg bg-muted px-3 py-2 text-sm">
                      <span className="font-semibold">{t('moderation.ownerReply')}</span> {r.reply}
                    </p>
                  ) : null}
                  {r.reports.length ? (
                    <div className="space-y-1 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm">
                      <p className="font-semibold">{t('moderation.reports')}</p>
                      <ul className="space-y-1">
                        {r.reports.map((rep) => (
                          <li key={rep.id} className={rep.resolved ? 'text-muted-foreground line-through' : ''}>
                            “{rep.reason}” — {rep.byVenue ? t('moderation.byVenue') : (rep.reporter ?? t('moderation.deletedUser'))} · {fmt.date(rep.createdAt)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {r.status !== 'hidden' ? (
                      <Button size="sm" variant="destructive" onClick={() => setPending({ kind: 'hide', review: r })}>
                        {t('moderation.hide')}
                      </Button>
                    ) : null}
                    {r.status !== 'visible' ? (
                      <Button size="sm" variant="soft" loading={moderate.isPending && moderate.variables?.id === r.id} onClick={() => moderate.mutate({ id: r.id, action: 'restore' })}>
                        {t('moderation.restore')}
                      </Button>
                    ) : null}
                    {r.openReports > 0 ? (
                      <Button size="sm" variant="outline" onClick={() => moderate.mutate({ id: r.id, action: 'dismiss_reports' })}>
                        {t('moderation.dismiss')}
                      </Button>
                    ) : null}
                    {r.author ? (
                      r.author.banned ? (
                        <Button size="sm" variant="ghost" onClick={() => r.author && ban.mutate({ userId: r.author.id, banned: false })}>
                          {t('moderation.unbanUser')}
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setPending({ kind: 'ban', review: r })}>
                          {t('moderation.banUser')}
                        </Button>
                      )
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage ? (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => void list.fetchNextPage()} loading={list.isFetchingNextPage}>
            {tc('loadMore')}
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        open={pending?.kind === 'hide'}
        onOpenChange={(open) => !open && setPending(null)}
        title={t('moderation.hideTitle')}
        description={t('moderation.hideHelp')}
        confirmLabel={t('moderation.hide')}
        destructive
        reason={{ label: t('moderation.reason') }}
        loading={moderate.isPending}
        onConfirm={(reason) => pending && moderate.mutate({ id: pending.review.id, action: 'hide', reason })}
      />
      <ConfirmDialog
        open={pending?.kind === 'ban'}
        onOpenChange={(open) => !open && setPending(null)}
        title={t('moderation.banTitle', { name: pending?.review.author?.name ?? '' })}
        description={t('moderation.banHelp')}
        confirmLabel={t('moderation.banUser')}
        destructive
        reason={{ label: t('moderation.reason'), required: true }}
        loading={ban.isPending}
        onConfirm={(reason) =>
          pending?.review.author && ban.mutate({ userId: pending.review.author.id, banned: true, reason, hideReviews })
        }
      >
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={hideReviews} onCheckedChange={(v) => setHideReviews(v === true)} />
          {t('moderation.hideAllReviews')}
        </label>
      </ConfirmDialog>
    </div>
  );
}
