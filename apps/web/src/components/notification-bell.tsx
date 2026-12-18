'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationDto } from '@ordery/shared';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Skeleton,
  cn,
} from '@ordery/ui';
import { Bell } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api-client';
import { sameOriginPath } from '@/lib/safe-path';

interface NotificationPage {
  items: NotificationDto[];
  nextCursor: string | null;
  unread: number;
}

const KEYS = { all: ['notifications'], unread: ['notifications', 'unread'], list: ['notifications', 'list'] } as const;

/** In-app notifications of the signed-in user: unread badge, latest messages, link to the subject. */
export function NotificationBell() {
  const t = useTranslations();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const unread = useQuery({
    queryKey: KEYS.unread,
    queryFn: () => api.get<{ unread: number }>('/notifications/unread-count'),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const list = useInfiniteQuery({
    queryKey: KEYS.list,
    queryFn: ({ pageParam }) =>
      api.get<NotificationPage>('/notifications', { query: { limit: 15, cursor: pageParam ?? undefined } }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: open,
    staleTime: 0,
  });
  const markRead = useMutation({
    mutationFn: (ids?: string[]) => api.post('/notifications/read', ids ? { ids } : {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.all }),
  });

  const count = unread.data?.unread ?? 0;
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  const openItem = (item: NotificationDto) => {
    if (!item.readAt) markRead.mutate([item.id]);
    const path = sameOriginPath(item.payload.url);
    if (path) router.push(path);
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={count > 0 ? t('notifications.unreadCount', { count }) : t('notifications.title')}
          data-testid="notification-bell"
        >
          <Bell aria-hidden="true" />
          {count > 0 ? (
            <span
              className="ltr-nums absolute end-0.5 top-0.5 min-w-5 rounded-full bg-destructive px-1 text-center text-[11px] font-bold leading-5 text-destructive-foreground"
              aria-hidden="true"
              data-testid="notification-count"
            >
              {count > 99 ? '99+' : count}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-[70dvh] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <p className="font-semibold">{t('notifications.title')}</p>
        </div>
        {count > 0 ? (
          <DropdownMenuItem
            className="justify-center text-sm font-semibold text-primary"
            disabled={markRead.isPending}
            onSelect={(event) => {
              event.preventDefault();
              markRead.mutate(undefined);
            }}
          >
            {t('notifications.markAllRead')}
          </DropdownMenuItem>
        ) : null}
        {list.isPending ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : list.isError ? (
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              void list.refetch();
            }}
          >
            {t('errors.generic')} {t('common.retry')}
          </DropdownMenuItem>
        ) : items.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t('notifications.empty')}</p>
        ) : (
          items.map((item) => (
            <DropdownMenuItem key={item.id} className="items-start gap-3 py-2.5" onSelect={() => openItem(item)} data-testid="notification-item">
              <NotificationText item={item} />
            </DropdownMenuItem>
          ))
        )}
        {list.hasNextPage ? (
          <DropdownMenuItem
            className="justify-center text-sm font-semibold"
            disabled={list.isFetchingNextPage}
            onSelect={(event) => {
              event.preventDefault();
              void list.fetchNextPage();
            }}
          >
            {t('common.loadMore')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NotificationText({ item }: { item: NotificationDto }) {
  const t = useTranslations();
  const format = useFormatter();
  // `title` / `body` are rendered by the server in the recipient's language (fallback).
  const payload = item.payload as NotificationDto['payload'] & { title?: string; body?: string };
  const params = { ...(payload.params ?? {}) };
  if (typeof params.status === 'string' && t.has(`physicalMenu.statuses.${params.status}`)) {
    params.status = t(`physicalMenu.statuses.${params.status}`);
  }
  const key = payload.titleKey;
  const title = key && t.has(key) ? t(key, params) : (payload.title ?? t('notifications.title'));
  const body = key && t.has(`${key}Body`) ? t(`${key}Body`, params) : payload.body;
  return (
    <>
      <span
        className={cn('mt-1.5 size-2 shrink-0 rounded-full', item.readAt ? 'bg-transparent' : 'bg-primary')}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className={cn('block text-sm', !item.readAt && 'font-semibold')}>
          {title}
          {!item.readAt ? <span className="sr-only"> ({t('notifications.unread')})</span> : null}
        </span>
        {body ? <span className="line-clamp-2 block text-xs text-muted-foreground">{body}</span> : null}
        <time dateTime={item.createdAt} className="block text-xs text-muted-foreground">
          {format.relativeTime(new Date(item.createdAt), new Date())}
        </time>
      </span>
    </>
  );
}
