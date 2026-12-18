import type { EventDto } from '@ordery/shared';
import { Image } from 'expo-image';
import { type Href, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { track } from '@/lib/analytics';
import { absoluteUrl } from '@/lib/config';
import { categoryLabel, dateTimeText, money } from '@/lib/format';
import { colors, radius, shadow, spacing } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';
import { SponsoredBadge } from './ui';

export function openEvent(event: EventDto) {
  if (event.sponsored && event.boostId) {
    track({ venueId: event.venue.id, type: 'boost_click', meta: { boostId: event.boostId, placement: 'event' } });
  }
  router.push(`/event/${event.id}` as Href);
}

export function EventCard({ event, width = 260 }: { event: EventDto; width?: number | '100%' }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const uri = absoluteUrl(event.coverImage?.card ?? event.venue.logo?.card);
  return (
    <Pressable
      testID="event-card"
      onPress={() => openEvent(event)}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${event.venue.name}`}
      style={({ pressed }) => [styles.card, { width }, pressed && { opacity: 0.9 }]}
    >
      <View style={styles.cover}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <View style={styles.fallback}>
            <Icon name="musical-notes" size={30} color={colors.secondary} />
          </View>
        )}
        <View style={styles.dateBadge}>
          <Text style={styles.dateText}>{dateTimeText(event.startsAt, locale)}</Text>
        </View>
        {event.sponsored ? <SponsoredBadge style={styles.sponsored} /> : null}
      </View>
      <View style={{ padding: spacing.md, gap: 3 }}>
        <Text weight="700" numberOfLines={1} style={{ fontSize: 16 }}>
          {event.title}
        </Text>
        <Text variant="caption" numberOfLines={1}>
          {t('event.atVenue', { venue: event.venue.name })} · {event.venue.neighborhood}
        </Text>
        <Text variant="caption" numberOfLines={1} style={{ color: colors.secondary, fontWeight: '600' }}>
          {categoryLabel(event.category, locale)} ·{' '}
          {event.priceMillimes ? money(event.priceMillimes, locale) : t('event.free')}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, overflow: 'hidden', ...shadow },
  cover: { height: 130, backgroundColor: colors.secondarySoft },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dateBadge: {
    position: 'absolute',
    bottom: spacing.sm,
    start: spacing.sm,
    backgroundColor: 'rgba(29,80,124,0.92)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  dateText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  sponsored: { position: 'absolute', top: spacing.sm, start: spacing.sm },
});
