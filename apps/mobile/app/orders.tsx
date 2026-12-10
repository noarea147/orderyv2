import { useInfiniteQuery } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { endpoints } from '@/api/endpoints';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Divider, EmptyState, ErrorState, Pill, Skeleton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { dateTimeText, money } from '@/lib/format';
import { useLocalOrders } from '@/lib/orders';
import { colors, spacing } from '@/theme';

/** Signed-in: `GET /me/orders`. Guests: the orders placed from this device. */
export default function OrdersScreen() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const { isSignedIn } = useAuth();
  const local = useLocalOrders();
  const q = useInfiniteQuery({
    queryKey: ['orders', 'mine'],
    queryFn: ({ pageParam }) => endpoints.myOrders(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: isSignedIn,
  });

  if (!isSignedIn) {
    return (
      <FlatList
        style={{ backgroundColor: colors.background }}
        data={local}
        keyExtractor={(o) => o.id}
        ItemSeparatorComponent={Divider}
        renderItem={({ item }) => (
          <Pressable style={styles.row} accessibilityRole="button" onPress={() => router.push(`/order/${item.id}${item.accessToken ? `?t=${encodeURIComponent(item.accessToken)}` : ''}` as Href)}>
            <Icon name="receipt-outline" size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text weight="700">{item.venueName}</Text>
              <Text variant="caption">
                {t('order.number', { number: item.number })} · {dateTimeText(item.createdAt, locale)}
              </Text>
            </View>
            <Icon name="chevron-forward" size={18} color={colors.mutedForeground} />
          </Pressable>
        )}
        ListEmptyComponent={<EmptyState icon="receipt-outline" title={t('order.noOrders')} />}
      />
    );
  }

  const items = (q.data?.pages ?? []).flatMap((p) => p.items);
  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      data={items}
      keyExtractor={(o) => o.id}
      ItemSeparatorComponent={Divider}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      renderItem={({ item }) => {
        const failed = item.status === 'cancelled' || item.status === 'rejected';
        return (
          <Pressable testID="order-row" style={styles.row} accessibilityRole="button" onPress={() => router.push(`/order/${item.id}` as Href)}>
            <Icon name="receipt-outline" size={22} color={colors.primary} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="700">{item.venueName}</Text>
              <Text variant="caption">
                {t('order.number', { number: item.number })} · {dateTimeText(item.createdAt, locale)} · {money(item.totalMillimes, locale)}
              </Text>
              <Pill label={t(`order.status.${item.status}`)} tone={failed ? 'danger' : item.status === 'served' || item.status === 'ready' ? 'success' : 'info'} />
            </View>
            <Icon name="chevron-forward" size={18} color={colors.mutedForeground} />
          </Pressable>
        );
      }}
      ListEmptyComponent={
        q.isLoading ? (
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <Skeleton height={64} />
            <Skeleton height={64} />
          </View>
        ) : q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : (
          <EmptyState icon="receipt-outline" title={t('order.noOrders')} />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
});
