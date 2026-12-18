import type { ReviewDto, ReviewSummary } from '@ordery/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { endpoints } from '@/api/endpoints';
import { useAuth } from '@/lib/auth';
import { absoluteUrl } from '@/lib/config';
import { dateText } from '@/lib/format';
import { TAP, colors, radius, spacing } from '@/theme';

import { Button } from '../Button';
import { Icon } from '../Icon';
import { Text } from '../Text';
import { Chip, EmptyState, ErrorState, Pill, Skeleton, Stars } from '../ui';

const SORTS = ['recent', 'helpful', 'rating_high', 'rating_low'] as const;
const REPORT_REASONS = ['spam', 'offensive', 'fake', 'other'] as const;

export function RatingSummary({ summary }: { summary: ReviewSummary }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...summary.distribution);
  return (
    <View style={styles.summary} testID="rating-summary">
      <View style={{ alignItems: 'center', gap: 4, minWidth: 90 }}>
        <Text style={{ fontSize: 40, fontWeight: '800' }}>{summary.avgRating.toFixed(1)}</Text>
        <Stars rating={summary.avgRating} size={15} />
        <Text variant="caption">{t('venue.reviewsCount', { count: summary.reviewCount })}</Text>
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        {[5, 4, 3, 2, 1].map((star) => {
          const n = summary.distribution[star - 1] ?? 0;
          return (
            <View key={star} style={styles.barRow} accessibilityLabel={`${t('review.stars', { count: star })}: ${n}`}>
              <Text variant="caption" style={{ width: 14 }}>
                {star}
              </Text>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${(n / max) * 100}%` }]} />
              </View>
              <Text variant="caption" style={{ width: 28, textAlign: 'right' }}>
                {n}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function ReviewItem({
  review,
  slug,
}: {
  review: ReviewDto & { markedHelpful?: boolean };
  slug: string;
}) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { requireAuth } = useAuth();
  const [helpful, setHelpful] = useState({ marked: !!review.markedHelpful, count: review.helpfulCount });
  const helpfulMut = useMutation({
    mutationFn: (next: boolean) => endpoints.markHelpful(review.id, next),
    onSuccess: (r) => setHelpful({ marked: r.helpful, count: r.helpfulCount }),
  });
  const reportMut = useMutation({
    mutationFn: (reason: string) => endpoints.reportReview(review.id, reason),
    onSuccess: () => {
      Alert.alert(t('review.reported'));
      void qc.invalidateQueries({ queryKey: ['reviews', slug] });
    },
  });
  const report = () => {
    if (!requireAuth(`/venue/${slug}`)) return;
    Alert.alert(t('review.reportReason'), undefined, [
      ...REPORT_REASONS.map((r) => ({ text: t(`mobile.reportReasons.${r}`), onPress: () => reportMut.mutate(t(`mobile.reportReasons.${r}`)) })),
      { text: t('common.cancel'), style: 'cancel' as const },
    ]);
  };
  const subs = (['food', 'service', 'ambiance', 'value'] as const).filter((k) => review[k]);
  return (
    <View style={styles.review} testID="review-item">
      <View style={styles.reviewHead}>
        <View style={styles.avatar}>
          {review.author.avatar ? (
            <Image source={{ uri: absoluteUrl(review.author.avatar) }} style={StyleSheet.absoluteFill} />
          ) : (
            <Text weight="800" color={colors.primary}>
              {review.author.name.slice(0, 1).toUpperCase()}
            </Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text weight="700">{review.author.id ? review.author.name : t('review.deletedUser')}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Stars rating={review.rating} size={13} />
            <Text variant="caption">{dateText(review.createdAt, i18n.language)}</Text>
          </View>
        </View>
        {review.mine && review.status === 'flagged' ? <Pill label={t('mobile.underReview')} tone="warning" /> : null}
      </View>
      {subs.length ? (
        <Text variant="caption">{subs.map((k) => `${t(`review.${k}`)} ${review[k]}/5`).join(' · ')}</Text>
      ) : null}
      {review.text ? <Text>{review.text}</Text> : null}
      {review.photos.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          {review.photos.map((p, i) => (
            <Image key={i} source={{ uri: absoluteUrl(p.thumb) }} style={styles.reviewPhoto} contentFit="cover" cachePolicy="memory-disk" />
          ))}
        </ScrollView>
      ) : null}
      {review.reply ? (
        <View style={styles.reply}>
          <Text weight="700" style={{ fontSize: 13 }} color={colors.secondary}>
            {t('review.ownerReply')}
          </Text>
          <Text style={{ fontSize: 14 }}>{review.reply.text}</Text>
        </View>
      ) : null}
      {!review.mine ? (
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <Pressable
            onPress={() => {
              if (requireAuth(`/venue/${slug}`)) helpfulMut.mutate(!helpful.marked);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: helpful.marked }}
            style={styles.action}
          >
            <Icon name={helpful.marked ? 'thumbs-up' : 'thumbs-up-outline'} size={16} color={colors.secondary} />
            <Text variant="caption" color={colors.secondary}>
              {t('mobile.helpful')} {helpful.count ? `(${helpful.count})` : ''}
            </Text>
          </Pressable>
          <Pressable onPress={report} accessibilityRole="button" style={styles.action}>
            <Icon name="flag-outline" size={16} color={colors.mutedForeground} />
            <Text variant="caption">{t('review.report')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export function ReviewsTab({ slug, hasReviewed }: { slug: string; hasReviewed?: boolean }) {
  const { t } = useTranslation();
  const [sort, setSort] = useState<(typeof SORTS)[number]>('recent');
  const [withPhotos, setWithPhotos] = useState(false);
  const { requireAuth } = useAuth();
  const q = useInfiniteQuery({
    queryKey: ['reviews', slug, sort, withPhotos],
    queryFn: ({ pageParam }) => endpoints.venueReviews(slug, { sort, withPhotos: withPhotos || undefined, cursor: pageParam, limit: 10 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const first = q.data?.pages[0];
  const mine = first?.myReview ?? null;
  const items = (q.data?.pages ?? []).flatMap((p) => p.items).filter((r) => r.id !== mine?.id);

  const write = () => {
    if (requireAuth(`/venue/${slug}/review`)) router.push(`/venue/${slug}/review` as Href);
  };

  return (
    <View style={{ paddingVertical: spacing.lg, gap: spacing.md }} testID="reviews-tab">
      {first?.summary ? <RatingSummary summary={first.summary} /> : null}
      <View style={{ paddingHorizontal: spacing.lg }}>
        <Button
          testID="write-review"
          icon="create-outline"
          label={mine || hasReviewed ? t('review.editMine') : t('review.write')}
          variant="secondary"
          onPress={write}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
        {SORTS.map((s) => (
          <Chip key={s} label={t(`review.sort.${s}`)} selected={sort === s} onPress={() => setSort(s)} />
        ))}
        <Chip icon="images-outline" label={t('review.withPhotos')} selected={withPhotos} onPress={() => setWithPhotos(!withPhotos)} />
      </ScrollView>
      {mine ? <ReviewItem review={{ ...mine, mine: true }} slug={slug} /> : null}
      {q.isLoading ? (
        <View style={{ padding: spacing.lg, gap: spacing.md }}>
          <Skeleton height={70} />
          <Skeleton height={70} />
        </View>
      ) : q.isError ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : items.length === 0 && !mine ? (
        <EmptyState icon="chatbubbles-outline" title={t('venue.noReviews')} />
      ) : (
        items.map((r) => <ReviewItem key={r.id} review={r} slug={slug} />)
      )}
      {q.hasNextPage ? (
        <View style={{ paddingHorizontal: spacing.lg }}>
          <Button label={t('common.loadMore')} variant="outline" loading={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', gap: spacing.lg, paddingHorizontal: spacing.lg, alignItems: 'center' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  barTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.muted, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4, backgroundColor: colors.star },
  review: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  reviewPhoto: { width: 96, height: 96, borderRadius: radius.md, backgroundColor: colors.muted },
  reply: { backgroundColor: colors.secondarySoft, borderRadius: radius.md, padding: spacing.md, gap: 4 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: TAP },
});
