import type { VenueCard } from '@ordery/shared';
import { Image } from 'expo-image';
import { type Href, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { track } from '@/lib/analytics';
import { absoluteUrl } from '@/lib/config';
import {
  distanceText,
  money,
  openStatusText,
  priceLevelText,
  venueTypes,
} from '@/lib/format';
import { colors, radius, shadow, spacing } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';
import { SponsoredBadge } from './ui';

export function openVenue(card: Pick<VenueCard, 'slug' | 'id' | 'sponsored' | 'boostId'>, placement?: string) {
  if (card.sponsored && card.boostId) {
    track({ venueId: card.id, type: 'boost_click', meta: { boostId: card.boostId, placement: placement ?? null } });
  }
  router.push(`/venue/${card.slug}` as Href);
}

function Rating({ card }: { card: VenueCard }) {
  const { t } = useTranslation();
  if (!card.reviewCount) return <Text variant="caption">{t('venue.noReviews')}</Text>;
  return (
    <View style={styles.inline}>
      <Icon name="star" size={13} color={colors.star} />
      <Text weight="700" style={{ fontSize: 13 }}>
        {card.avgRating.toFixed(1)}
      </Text>
      <Text variant="caption" style={{ fontSize: 13 }}>
        ({card.reviewCount})
      </Text>
    </View>
  );
}

function StatusLine({ card }: { card: VenueCard }) {
  const { t } = useTranslation();
  return (
    <Text
      numberOfLines={1}
      style={{ fontSize: 13, fontWeight: '600', color: card.openStatus.isOpen ? colors.success : colors.destructive }}
    >
      {openStatusText(t, card)}
    </Text>
  );
}

function Cover({ card, height }: { card: VenueCard; height: number }) {
  const uri = absoluteUrl(card.coverImage?.card ?? card.logo?.card);
  return (
    <View style={{ height, backgroundColor: colors.muted }}>
      {uri ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={150}
          cachePolicy="memory-disk"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View style={styles.coverFallback}>
          <Icon name="cafe" size={32} color={colors.primary} />
        </View>
      )}
    </View>
  );
}

/** Carousel card (home rails). */
export function VenueTile({ card, placement, width = 250 }: { card: VenueCard; placement?: string; width?: number }) {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  const dist = distanceText(card.distanceMeters, locale);
  return (
    <Pressable
      testID="venue-tile"
      onPress={() => openVenue(card, placement)}
      accessibilityRole="button"
      accessibilityLabel={card.name}
      style={({ pressed }) => [styles.tile, { width }, pressed && { opacity: 0.9 }]}
    >
      <Cover card={card} height={140} />
      {card.sponsored ? <SponsoredBadge style={styles.badgeOnImage} /> : null}
      <View style={styles.tileBody}>
        <View style={styles.inline}>
          <Text weight="700" numberOfLines={1} style={{ flex: 1, fontSize: 16 }}>
            {card.name}
          </Text>
          {card.verified ? <Icon name="checkmark-circle" size={16} color={colors.secondary} /> : null}
        </View>
        <Text variant="caption" numberOfLines={1}>
          {[venueTypes(card.types, locale, 1), card.neighborhood, priceLevelText(card.priceLevel, locale)]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <View style={[styles.inline, { justifyContent: 'space-between' }]}>
          <Rating card={card} />
          {dist ? <Text variant="caption">{dist}</Text> : null}
        </View>
        <StatusLine card={card} />
      </View>
    </Pressable>
  );
}

/** List row (search results, favorites). */
export function VenueRow({ card, placement }: { card: VenueCard; placement?: string }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const dist = distanceText(card.distanceMeters, locale);
  const uri = absoluteUrl(card.coverImage?.thumb ?? card.logo?.thumb);
  return (
    <Pressable
      testID="venue-row"
      onPress={() => openVenue(card, placement)}
      accessibilityRole="button"
      accessibilityLabel={card.name}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.muted }]}
    >
      <View style={styles.thumb}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <Icon name="cafe" size={26} color={colors.primary} />
        )}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        {card.sponsored ? <SponsoredBadge /> : null}
        <View style={styles.inline}>
          <Text weight="700" numberOfLines={1} style={{ flexShrink: 1, fontSize: 16 }}>
            {card.name}
          </Text>
          {card.verified ? <Icon name="checkmark-circle" size={15} color={colors.secondary} /> : null}
        </View>
        <Text variant="caption" numberOfLines={1}>
          {[venueTypes(card.types, locale), card.neighborhood, priceLevelText(card.priceLevel, locale)]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <View style={[styles.inline, { gap: spacing.sm }]}>
          <Rating card={card} />
          {dist ? <Text variant="caption">· {dist}</Text> : null}
        </View>
        <StatusLine card={card} />
        {card.matchedItems?.length ? (
          <View style={{ marginTop: 4, gap: 2 }}>
            {card.matchedItems.map((m) => (
              <Text
                key={m.id}
                variant="caption"
                numberOfLines={1}
                style={{ color: m.available ? colors.secondary : colors.mutedForeground }}
              >
                {t(m.hasVariants ? 'publicApi.matchedItemFrom' : 'publicApi.matchedItem', {
                  item: m.name,
                  price: money(m.priceMillimes, locale),
                })}
                {m.available ? '' : ` · ${t('menu.soldOut')}`}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tile: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    overflow: 'hidden',
    ...shadow,
  },
  tileBody: { padding: spacing.md, gap: 3 },
  badgeOnImage: { position: 'absolute', top: spacing.sm, start: spacing.sm },
  coverFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 96,
  },
  thumb: {
    width: 84,
    height: 84,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
