import { useInfiniteQuery } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { endpoints } from '@/api/endpoints';
import { Text } from '@/components/Text';
import { Divider, EmptyState, ErrorState, Pill, Skeleton, Stars } from '@/components/ui';
import { dateText } from '@/lib/format';
import { colors, spacing } from '@/theme';

export default function MyReviewsScreen() {
  const { t, i18n } = useTranslation();
  const q = useInfiniteQuery({
    queryKey: ['myReviews'],
    queryFn: ({ pageParam }) => endpoints.myReviews(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = (q.data?.pages ?? []).flatMap((p) => p.items);
  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      data={items}
      keyExtractor={(r) => r.id}
      ItemSeparatorComponent={Divider}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      renderItem={({ item }) => (
        <Pressable style={styles.row} accessibilityRole="button" onPress={() => router.push(`/venue/${item.venue.slug}/review` as Href)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text weight="700" style={{ flex: 1 }}>
              {item.venue.name}
            </Text>
            {item.status === 'flagged' ? <Pill label={t('mobile.underReview')} tone="warning" /> : null}
            {item.status === 'hidden' ? <Pill label={t('mobile.hidden')} tone="danger" /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Stars rating={item.rating} />
            <Text variant="caption">{dateText(item.createdAt, i18n.language)}</Text>
          </View>
          {item.text ? <Text numberOfLines={3}>{item.text}</Text> : null}
          {item.reply ? (
            <Text variant="caption" color={colors.secondary}>
              {t('review.ownerReply')}: {item.reply.text}
            </Text>
          ) : null}
        </Pressable>
      )}
      ListEmptyComponent={
        q.isLoading ? (
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <Skeleton height={80} />
          </View>
        ) : q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : (
          <EmptyState icon="chatbubbles-outline" title={t('mobile.noReviewsYet')} />
        )
      }
    />
  );
}

const styles = StyleSheet.create({ row: { padding: spacing.lg, gap: 6 } });
