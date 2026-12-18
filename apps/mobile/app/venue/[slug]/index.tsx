import type { MenuItemDto, VenueDetail } from '@ordery/shared';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isApiError } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { EventCard } from '@/components/EventCard';
import { Icon } from '@/components/Icon';
import { TableBanner } from '@/components/TableBanner';
import { Text } from '@/components/Text';
import { EmptyState, ErrorState, IconButton, Pill, Skeleton } from '@/components/ui';
import { ActionBar } from '@/components/venue/ActionBar';
import { CartBar } from '@/components/venue/CartBar';
import { InfoTab } from '@/components/venue/InfoTab';
import { MenuTab } from '@/components/venue/MenuTab';
import { ReviewsTab } from '@/components/venue/ReviewsTab';
import { ServiceButtons } from '@/components/venue/ServiceButtons';
import { track } from '@/lib/analytics';
import { absoluteUrl } from '@/lib/config';
import { distanceText, menuUpdatedText, openStatusText, priceLevelText, venueTypes } from '@/lib/format';
import { useTableContext } from '@/lib/table';
import { orderingModes, useVenue, useVenueMenu } from '@/lib/venue';
import { TAP, colors, radius, spacing } from '@/theme';

type Tab = 'menu' | 'info' | 'events' | 'reviews' | 'photos';
const TABS: Tab[] = ['menu', 'info', 'events', 'reviews', 'photos'];

function Carousel({ venue }: { venue: VenueDetail }) {
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const images = [
    ...(venue.coverImage ? [venue.coverImage] : []),
    ...venue.photos.map((p) => p.image),
  ].slice(0, 10);
  if (!images.length) {
    return (
      <View style={[styles.carousel, { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }]}>
        <Icon name="cafe" size={48} color={colors.primary} />
      </View>
    );
  }
  return (
    <View style={styles.carousel}>
      <FlatList
        data={images}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(_, i) => String(i)}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item }) => (
          <Image source={{ uri: absoluteUrl(item.full) }} placeholder={{ uri: absoluteUrl(item.thumb) }} style={{ width, height: 260 }} contentFit="cover" cachePolicy="memory-disk" transition={150} />
        )}
      />
      {images.length > 1 ? (
        <View style={styles.dots}>
          {images.map((_, i) => (
            <View key={i} style={[styles.dot, i === index && { backgroundColor: '#fff', width: 16 }]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function VenueSkeleton() {
  return (
    <View style={{ gap: spacing.md }}>
      <Skeleton height={260} rounded={0} />
      <View style={{ padding: spacing.lg, gap: spacing.md }}>
        <Skeleton width="70%" height={26} />
        <Skeleton width="50%" />
        <Skeleton width="40%" />
        <Skeleton height={60} />
        <Skeleton height={60} />
      </View>
    </View>
  );
}

export default function VenueScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const insets = useSafeAreaInsets();
  const venueQ = useVenue(slug);
  const menuQ = useVenueMenu(slug);
  const venue = venueQ.data;
  const table = useTableContext(venue?.id);
  const [tab, setTab] = useState<Tab>('menu');
  const tracked = useRef<string | null>(null);

  const eventsQ = useQuery({
    queryKey: ['venueEvents', slug],
    queryFn: () => endpoints.venueEvents(slug as string),
    enabled: !!slug && tab === 'events',
  });

  useEffect(() => {
    if (venue && tracked.current !== venue.id) {
      tracked.current = venue.id;
      track({ venueId: venue.id, type: 'venue_view', tableId: table?.table?.id ?? null });
      track({ venueId: venue.id, type: 'menu_view', tableId: table?.table?.id ?? null });
    }
  }, [venue, table]);

  const refresh = async () => {
    await Promise.all([venueQ.refetch(), menuQ.refetch()]);
  };

  if (!venue) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {venueQ.isError ? (
          <View style={{ paddingTop: insets.top + spacing.xxl }}>
            {isApiError(venueQ.error) && venueQ.error.status === 404 ? (
              <EmptyState icon="alert-circle-outline" title={t('errors.notFound')} action={{ label: t('errors.goHome'), onPress: () => router.replace('/') }} />
            ) : (
              <ErrorState onRetry={() => void venueQ.refetch()} />
            )}
          </View>
        ) : (
          <VenueSkeleton />
        )}
        <View style={[styles.topButtons, { top: insets.top + spacing.sm }]}>
          <IconButton icon="arrow-back" label={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </View>
      </View>
    );
  }

  const modes = orderingModes(venue, table);
  const canOrder = modes.length > 0;
  const onItemPress = (item: MenuItemDto) => router.push(`/venue/${venue.slug}/item/${item.id}` as Href);
  const dist = distanceText(venue.distanceMeters, locale);
  const updated = menuUpdatedText(t, venue.menuUpdatedAt ?? menuQ.data?.updatedAt);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        testID="venue-scroll"
        stickyHeaderIndices={[2]}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={venueQ.isRefetching} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <Carousel venue={venue} />

        <View style={styles.head}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text variant="title" style={{ flexShrink: 1 }} accessibilityRole="header" testID="venue-name">
              {venue.name}
            </Text>
            {venue.verified ? <Icon name="checkmark-circle" size={22} color={colors.secondary} /> : null}
          </View>
          <Text variant="caption">
            {[venueTypes(venue.types, locale, 3), venue.neighborhood, priceLevelText(venue.priceLevel, locale)].filter(Boolean).join(' · ')}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
            {venue.reviewCount ? (
              <Pressable onPress={() => setTab('reviews')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityRole="button">
                <Icon name="star" size={16} color={colors.star} />
                <Text weight="800">{venue.avgRating.toFixed(1)}</Text>
                <Text variant="caption">({t('venue.reviewsCount', { count: venue.reviewCount })})</Text>
              </Pressable>
            ) : (
              <Text variant="caption">{t('venue.noReviews')}</Text>
            )}
            {dist ? <Text variant="caption">· {t('venue.distanceAway', { distance: dist })}</Text> : null}
          </View>
          <Text weight="700" color={venue.openStatus.isOpen ? colors.success : colors.destructive} testID="open-status">
            {openStatusText(t, venue)}
          </Text>
          {updated ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name="time-outline" size={14} color={colors.mutedForeground} />
              <Text variant="caption" testID="menu-updated">{updated}</Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {venue.ordering.enabled && venue.ordering.dineIn ? <Pill icon="qr-code-outline" label={t('venue.orderingAvailable')} tone="info" /> : null}
            {venue.ordering.enabled && venue.ordering.pickup ? <Pill icon="bag-handle-outline" label={t('venue.pickupAvailable')} tone="success" /> : null}
            <Pill icon="people-outline" label={t('mobile.followers', { count: venue.followerCount })} />
          </View>
        </View>

        <View style={styles.tabs} accessibilityRole="tablist">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.md }}>
            {TABS.map((k) => (
              <Pressable
                key={k}
                testID={`tab-${k}`}
                onPress={() => setTab(k)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === k }}
                style={[styles.tab, tab === k && styles.tabActive]}
              >
                <Text weight="700" color={tab === k ? colors.primary : colors.mutedForeground}>
                  {t(`venue.tabs.${k}`)}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <ActionBar venue={venue} />

        {table?.table ? (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.sm }}>
            <TableBanner venueId={venue.id} compact />
            <ServiceButtons qrToken={table.qrToken} />
          </View>
        ) : null}
        {venue.ordering.enabled && !canOrder && tab === 'menu' ? (
          <Text variant="caption" style={{ paddingHorizontal: spacing.lg }}>
            {t('cart.scanToOrder')}
          </Text>
        ) : null}

        {tab === 'menu' ? (
          menuQ.data ? (
            <MenuTab menus={menuQ.data.menus} onItemPress={onItemPress} updatedText={updated} />
          ) : menuQ.isError ? (
            <ErrorState onRetry={() => void menuQ.refetch()} />
          ) : (
            <View style={{ padding: spacing.lg, gap: spacing.md }}>
              <Skeleton height={64} />
              <Skeleton height={64} />
              <Skeleton height={64} />
            </View>
          )
        ) : null}
        {tab === 'info' ? <InfoTab venue={venue} /> : null}
        {tab === 'events' ? (
          <View style={{ padding: spacing.lg, gap: spacing.md }} testID="events-tab">
            {eventsQ.isLoading ? <Skeleton height={200} rounded={radius.lg} /> : null}
            {eventsQ.data && eventsQ.data.upcoming.length === 0 ? <EmptyState icon="calendar-outline" title={t('venue.noEvents')} /> : null}
            {eventsQ.data?.upcoming.map((e) => <EventCard key={e.id} event={e} width="100%" />)}
            {eventsQ.data?.past.length ? (
              <>
                <Text variant="subheading">{t('event.past')}</Text>
                {eventsQ.data.past.map((e) => (
                  <View key={e.id} style={{ opacity: 0.6 }}>
                    <EventCard event={e} width="100%" />
                  </View>
                ))}
              </>
            ) : null}
          </View>
        ) : null}
        {tab === 'reviews' ? <ReviewsTab slug={venue.slug} hasReviewed={venue.viewer?.hasReviewed} /> : null}
        {tab === 'photos' ? (
          venue.photos.length ? (
            <View style={styles.grid} testID="photos-tab">
              {venue.photos.map((p) => (
                <Image key={p.id} source={{ uri: absoluteUrl(p.image.card) }} style={styles.gridPhoto} contentFit="cover" cachePolicy="memory-disk" accessibilityLabel={p.caption ?? venue.name} />
              ))}
            </View>
          ) : (
            <EmptyState icon="images-outline" title={t('venue.noPhotos')} />
          )
        ) : null}
      </ScrollView>

      <View style={[styles.topButtons, { top: insets.top + spacing.sm }]}>
        <IconButton icon="arrow-back" label={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
      <CartBar venueId={venue.id} />
    </View>
  );
}

const styles = StyleSheet.create({
  carousel: { height: 260, backgroundColor: colors.muted },
  dots: { position: 'absolute', bottom: spacing.md, alignSelf: 'center', flexDirection: 'row', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)' },
  head: { padding: spacing.lg, gap: 6 },
  tabs: { backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  tab: { minHeight: TAP + 4, paddingHorizontal: spacing.md, justifyContent: 'center', borderBottomWidth: 3, borderColor: 'transparent' },
  tabActive: { borderColor: colors.primary },
  topButtons: { position: 'absolute', start: spacing.md, flexDirection: 'row', gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4 },
  gridPhoto: { width: '49%', aspectRatio: 1, borderRadius: radius.sm, backgroundColor: colors.muted },
});
