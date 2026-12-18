import { HOME_QUICK_CATEGORIES, type HomeFeed, type VenueCard, labelOf, AMENITY_LABELS, VENUE_TYPE_LABELS } from '@ordery/shared';
import { useQuery } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { endpoints } from '@/api/endpoints';
import { BrandLogo } from '@/components/BrandLogo';
import { BannerAd } from '@/components/BannerAd';
import { EventCard } from '@/components/EventCard';
import { Icon } from '@/components/Icon';
import { TableBanner } from '@/components/TableBanner';
import { Text } from '@/components/Text';
import { Chip, EmptyState, ErrorState, IconButton, SectionHeader, Skeleton } from '@/components/ui';
import { VenueTile } from '@/components/VenueCards';
import { areaQuery, useLocation } from '@/lib/location';
import { TAP, colors, radius, spacing } from '@/theme';

export function useHomeFeed() {
  const loc = useLocation();
  const q = areaQuery(loc);
  return useQuery({
    queryKey: ['home', q],
    queryFn: () => endpoints.home(q),
    staleTime: 60_000,
  });
}

function Rail({
  title,
  venues,
  placement,
  action,
}: {
  title: string;
  venues: VenueCard[];
  placement: string;
  action?: { label: string; onPress: () => void };
}) {
  if (!venues.length) return null;
  return (
    <View>
      <SectionHeader title={title} action={action} />
      <FlatList
        horizontal
        data={venues}
        keyExtractor={(v) => v.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: 6 }}
        renderItem={({ item }) => <VenueTile card={item} placement={placement} />}
      />
    </View>
  );
}

function HomeSkeleton() {
  return (
    <View style={{ padding: spacing.lg, gap: spacing.lg }} testID="home-skeleton">
      <Skeleton height={150} rounded={radius.lg} />
      <Skeleton width="50%" height={20} />
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Skeleton width={250} height={220} rounded={radius.lg} />
        <Skeleton width={120} height={220} rounded={radius.lg} />
      </View>
      <Skeleton width="40%" height={20} />
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Skeleton width={250} height={220} rounded={radius.lg} />
        <Skeleton width={120} height={220} rounded={radius.lg} />
      </View>
    </View>
  );
}

export function HomeContent({ feed }: { feed: HomeFeed }) {
  const { t } = useTranslation();
  const areaLabel = feed.area.neighborhood ?? feed.area.label;
  const nothing =
    !feed.featured.length && !feed.openNow.length && !feed.topRated.length && !feed.newVenues.length;
  return (
    <View>
      {feed.banner ? <BannerAd banner={feed.banner} /> : null}
      <Rail title={t('home.featured')} venues={feed.featured} placement="featured_home" />
      <Rail
        title={t('home.openNow')}
        venues={feed.openNow}
        placement="open_now"
        action={{ label: t('common.seeAll'), onPress: () => router.push('/search?openNow=1' as Href) }}
      />
      {feed.eventsThisWeek.length ? (
        <View>
          <SectionHeader title={t('home.eventsThisWeek')} />
          <FlatList
            horizontal
            data={feed.eventsThisWeek}
            keyExtractor={(e) => e.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: 6 }}
            renderItem={({ item }) => <EventCard event={item} />}
          />
        </View>
      ) : null}
      <Rail
        title={t('home.topRatedIn', { area: areaLabel })}
        venues={feed.topRated}
        placement="top_rated"
        action={{ label: t('common.seeAll'), onPress: () => router.push('/search?sort=rating' as Href) }}
      />
      <Rail title={t('home.newOnOrdery')} venues={feed.newVenues} placement="new" />
      {nothing ? (
        <EmptyState
          icon="map-outline"
          title={t('home.emptyArea')}
          action={{ label: t('home.changeArea'), onPress: () => router.push('/area' as Href) }}
        />
      ) : null}
    </View>
  );
}

export default function HomeScreen() {
  const { t, i18n } = useTranslation();
  const loc = useLocation();
  const feed = useHomeFeed();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loc.refresh(), feed.refetch()]);
    setRefreshing(false);
  }, [loc, feed]);

  const areaLabel = loc.area?.label ?? feed.data?.area.label ?? t('publicApi.areaNearby');

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <BrandLogo size={36} />
        <Pressable
          testID="area-picker"
          onPress={() => router.push('/area' as Href)}
          accessibilityRole="button"
          accessibilityLabel={`${t('home.changeArea')}: ${areaLabel}`}
          style={styles.areaButton}
        >
          <Icon name="location" size={18} color={colors.primary} />
          <View style={{ flexShrink: 1 }}>
            <Text variant="label">{t('home.changeArea')}</Text>
            <Text weight="800" numberOfLines={1} style={{ fontSize: 17 }}>
              {areaLabel}
            </Text>
          </View>
          <Icon name="chevron-down" size={16} color={colors.mutedForeground} />
        </Pressable>
        <IconButton
          icon="notifications-outline"
          label={t('notifications.title')}
          onPress={() => router.push('/notifications' as Href)}
        />
      </View>

      <ScrollView
        testID="home-scroll"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        contentContainerStyle={{ paddingBottom: spacing.xxl }}
      >
        <Pressable
          testID="home-search"
          onPress={() => router.push('/search' as Href)}
          accessibilityRole="search"
          accessibilityLabel={t('home.searchPlaceholder')}
          style={styles.search}
        >
          <Icon name="search" size={20} color={colors.mutedForeground} />
          <Text variant="caption" style={{ fontSize: 15 }}>
            {t('home.searchPlaceholder')}
          </Text>
        </Pressable>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}
        >
          {HOME_QUICK_CATEGORIES.map((c) => {
            const label =
              c.kind === 'type'
                ? labelOf(VENUE_TYPE_LABELS[c.value], i18n.language)
                : labelOf(AMENITY_LABELS[c.value], i18n.language);
            const param = c.kind === 'type' ? `types=${c.value}` : `amenities=${c.value}`;
            return (
              <Chip
                key={c.value}
                label={label}
                testID={`category-${c.value}`}
                onPress={() => router.push(`/search?${param}` as Href)}
              />
            );
          })}
        </ScrollView>

        <TableBanner />

        {feed.data ? (
          <HomeContent feed={feed.data} />
        ) : feed.isError ? (
          <ErrorState onRetry={() => void feed.refetch()} />
        ) : (
          <HomeSkeleton />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  areaButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: TAP,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.lg,
    minHeight: 50,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
