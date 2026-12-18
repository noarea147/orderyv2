import { localWeekday } from '@ordery/shared';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, Share, StyleSheet, View } from 'react-native';

import { endpoints } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Card, EmptyState, Pill, Skeleton, SponsoredBadge } from '@/components/ui';
import { addEventToCalendar } from '@/lib/calendar';
import { APP_URL, absoluteUrl } from '@/lib/config';
import { categoryLabel, dateTimeText, money, timeText } from '@/lib/format';
import { colors, radius, spacing } from '@/theme';

export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const q = useQuery({ queryKey: ['event', id], queryFn: () => endpoints.event(id) });
  const event = q.data;

  if (!event) {
    return (
      <View style={{ flex: 1, padding: spacing.lg, gap: spacing.md, backgroundColor: colors.background }}>
        {q.isError ? (
          <EmptyState icon="calendar-outline" title={t('errors.notFound')} />
        ) : (
          <>
            <Skeleton height={220} rounded={radius.lg} />
            <Skeleton width="70%" height={24} />
          </>
        )}
      </View>
    );
  }

  const past = new Date(event.endsAt).getTime() < Date.now() || event.status === 'archived';
  const cover = absoluteUrl(event.coverImage?.full);
  const recurring = event.rrule?.includes('FREQ=WEEKLY')
    ? t('event.recurringWeekly', { day: t(`weekdays.long.${localWeekday(new Date(event.startsAt))}`) })
    : event.rrule?.includes('FREQ=DAILY')
      ? t('event.recurringDaily')
      : null;

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={{ paddingBottom: spacing.xxl }}>
      {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" cachePolicy="memory-disk" /> : null}
      <View style={{ padding: spacing.lg, gap: spacing.md }}>
        {event.sponsored ? <SponsoredBadge /> : null}
        <Text variant="title" accessibilityRole="header" testID="event-title">
          {event.title}
        </Text>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <Pill label={categoryLabel(event.category, locale)} tone="info" />
          {past ? <Pill label={t('event.past')} tone="muted" /> : null}
          {recurring ? <Pill icon="repeat" label={recurring} tone="success" /> : null}
        </View>
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.row}>
            <Icon name="calendar-outline" size={20} color={colors.primary} />
            <Text weight="700" style={{ flex: 1 }}>
              {dateTimeText(event.startsAt, locale)} – {timeText(event.endsAt, locale)}
            </Text>
          </View>
          <View style={styles.row}>
            <Icon name="pricetag-outline" size={20} color={colors.primary} />
            <Text weight="700">{event.priceMillimes ? money(event.priceMillimes, locale) : t('event.free')}</Text>
          </View>
          <View style={styles.row}>
            <Icon name="location-outline" size={20} color={colors.primary} />
            <Text style={{ flex: 1 }}>
              {event.venue.name} · {event.venue.neighborhood}
            </Text>
          </View>
        </Card>
        {event.description ? <Text>{event.description}</Text> : null}
        {!past ? (
          <Button
            testID="add-to-calendar"
            icon="calendar"
            label={t('event.addToCalendar')}
            onPress={async () => {
              const r = await addEventToCalendar(event).catch(() => 'denied' as const);
              if (r === 'added') Alert.alert(t('event.addedToCalendar'));
              else if (r === 'denied') Alert.alert(t('mobile.calendarDenied'));
            }}
          />
        ) : null}
        {event.bookingUrl && !past ? (
          <Button icon="ticket-outline" label={t('event.book')} variant="secondary" onPress={() => void WebBrowser.openBrowserAsync(event.bookingUrl as string)} />
        ) : null}
        <Button
          icon="share-social-outline"
          label={t('common.share')}
          variant="outline"
          onPress={() =>
            void Share.share({
              message: `${event.title} — ${event.venue.name}, ${dateTimeText(event.startsAt, locale)}\n${APP_URL}/v/${event.venue.slug}`,
            })
          }
        />
        <Button icon="storefront-outline" label={t('event.seeVenue')} variant="ghost" onPress={() => router.push(`/venue/${event.venue.slug}` as Href)} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cover: { width: '100%', height: 230, backgroundColor: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
