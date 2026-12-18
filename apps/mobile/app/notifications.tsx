import type { NotificationDto } from '@ordery/shared';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { endpoints } from '@/api/endpoints';
import { routeForPayload } from '@/components/NotificationRouter';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Divider, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { dateTimeText } from '@/lib/format';
import { colors, spacing } from '@/theme';

const ICONS: Partial<Record<NotificationDto['type'], IconName>> = {
  order_status: 'receipt-outline',
  event_new: 'calendar-outline',
  promo_new: 'pricetag-outline',
  review_reply: 'chatbubble-outline',
};

export function notificationText(t: (k: string, p?: Record<string, unknown>) => string, n: NotificationDto): string {
  const p = n.payload as NotificationDto['payload'] & { title?: string; body?: string };
  if (p.titleKey) {
    const params: Record<string, unknown> = { ...(p.params ?? {}) };
    if (typeof params.status === 'string') params.status = t(`order.status.${params.status}`);
    return t(p.titleKey, params);
  }
  return p.title ?? p.body ?? t('notifications.title');
}

export default function NotificationsScreen() {
  const { t, i18n } = useTranslation();
  const { isSignedIn } = useAuth();
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: ['notifications', 'list'],
    queryFn: ({ pageParam }) => endpoints.notifications(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: isSignedIn,
  });

  const unread = q.data?.pages[0]?.unread ?? 0;
  useEffect(() => {
    if (unread > 0) {
      const id = setTimeout(() => {
        void endpoints.markRead().then(() => qc.invalidateQueries({ queryKey: ['notifications', 'unread'] }));
      }, 1500);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [unread, qc]);

  const items = (q.data?.pages ?? []).flatMap((p) => p.items);
  if (!isSignedIn) return <EmptyState icon="notifications-outline" title={t('auth.loginRequired')} action={{ label: t('auth.login'), onPress: () => router.push('/login' as Href) }} />;

  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      data={items}
      keyExtractor={(n) => n.id}
      ItemSeparatorComponent={Divider}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      renderItem={({ item }) => (
        <Pressable
          testID="notification-item"
          onPress={() => {
            const target = routeForPayload(item.payload as Record<string, unknown>);
            if (target && target !== '/notifications') router.push(target as Href);
          }}
          accessibilityRole="button"
          style={[styles.row, !item.readAt && { backgroundColor: colors.primarySoft }]}
        >
          <Icon name={ICONS[item.type] ?? 'notifications-outline'} size={22} color={colors.primary} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight={item.readAt ? '500' : '700'}>{notificationText(t, item)}</Text>
            <Text variant="caption">{dateTimeText(item.createdAt, i18n.language)}</Text>
          </View>
        </Pressable>
      )}
      ListEmptyComponent={
        q.isLoading ? (
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <Skeleton height={56} />
            <Skeleton height={56} />
          </View>
        ) : q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : (
          <EmptyState icon="notifications-off-outline" title={t('notifications.empty')} />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg, alignItems: 'center' },
});
