import type { VenueDetail } from '@ordery/shared';
import { localWeekday, pickTranslation } from '@ordery/shared';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { amenityLabel, dateText } from '@/lib/format';
import { TAP, colors, radius, spacing } from '@/theme';

import { Icon, type IconName } from '../Icon';
import { Text } from '../Text';
import { MiniMap } from '../map/MiniMap';
import { Card, Divider } from '../ui';

const WEEK = [1, 2, 3, 4, 5, 6, 0];

const AMENITY_ICONS: Record<string, IconName> = {
  wifi: 'wifi',
  terrace: 'sunny-outline',
  air_conditioning: 'snow-outline',
  family_friendly: 'people-outline',
  work_friendly: 'laptop-outline',
  non_smoking_area: 'ban-outline',
  smoking_area: 'cloud-outline',
  parking: 'car-outline',
  sea_view: 'boat-outline',
  tv_screens: 'tv-outline',
  card_payment: 'card-outline',
  delivery: 'bicycle-outline',
  takeaway: 'bag-handle-outline',
  wheelchair_access: 'accessibility-outline',
  prayer_room: 'moon-outline',
};

export function InfoTab({ venue }: { venue: VenueDetail }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const today = localWeekday(new Date());
  const description = venue.description ? pickTranslation(venue.description, locale) : '';
  const upcomingSpecial = venue.specialHours.slice(0, 6);

  return (
    <View style={{ padding: spacing.lg, gap: spacing.lg }} testID="info-tab">
      {description ? <Text>{description}</Text> : null}

      <Card>
        <Text variant="subheading" accessibilityRole="header" style={{ marginBottom: spacing.sm }}>
          {t('venue.hours')}
        </Text>
        {venue.hours.length === 0 ? <Text variant="caption">{t('venue.status.noHours')}</Text> : null}
        {venue.hours.length
          ? WEEK.map((d) => {
              const ranges = venue.hours.filter((h) => h.weekday === d);
              const isToday = d === today;
              return (
                <View key={d} style={[styles.hourRow, isToday && styles.today]} testID={isToday ? 'hours-today' : undefined}>
                  <Text weight={isToday ? '800' : '500'} style={{ flex: 1 }}>
                    {t(`weekdays.long.${d}`)}
                    {isToday ? ` · ${t('common.today')}` : ''}
                  </Text>
                  <Text weight={isToday ? '800' : '500'} color={ranges.length ? colors.foreground : colors.destructive}>
                    {ranges.length
                      ? ranges.map((r) => `${r.opens} – ${r.closes}`).join(', ')
                      : t('venue.closedAllDay')}
                  </Text>
                </View>
              );
            })
          : null}
        {venue.ramadan ? (
          <View style={{ marginTop: spacing.md, gap: 2 }}>
            <Text weight="700">🌙 {t('venue.ramadanHours')}</Text>
            <Text variant="caption">
              {dateText(venue.ramadan.start, locale)} → {dateText(venue.ramadan.end, locale)} · {venue.ramadan.opens} – {venue.ramadan.closes}
              {venue.ramadan.note ? ` · ${venue.ramadan.note}` : ''}
            </Text>
          </View>
        ) : null}
        {upcomingSpecial.length ? (
          <View style={{ marginTop: spacing.md, gap: 4 }}>
            <Text weight="700">{t('venue.specialHours')}</Text>
            {upcomingSpecial.map((s) => (
              <Text key={s.date} variant="caption">
                {dateText(s.date, locale)} ·{' '}
                {s.closed ? t('venue.closedAllDay') : `${s.opens ?? ''} – ${s.closes ?? ''}`}
                {s.note ? ` · ${s.note}` : ''}
              </Text>
            ))}
          </View>
        ) : null}
      </Card>

      {venue.amenities.length ? (
        <Card>
          <Text variant="subheading" accessibilityRole="header" style={{ marginBottom: spacing.sm }}>
            {t('venue.amenities')}
          </Text>
          <View style={styles.amenities}>
            {venue.amenities.map((a) => (
              <View key={a} style={styles.amenity}>
                <Icon name={AMENITY_ICONS[a] ?? 'checkmark-circle-outline'} size={18} color={colors.secondary} />
                <Text style={{ fontSize: 14 }}>{amenityLabel(a, locale)}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {Platform.OS !== 'web' ? <MiniMap lat={venue.lat} lng={venue.lng} title={venue.name} /> : null}
        <View style={{ padding: spacing.lg, gap: spacing.sm }}>
          <Text variant="subheading" accessibilityRole="header">
            {t('venue.address')}
          </Text>
          <Text>
            {[venue.address, venue.neighborhood, venue.city].filter(Boolean).join(', ')}
          </Text>
        </View>
        {venue.instagram || venue.facebook ? <Divider /> : null}
        {venue.instagram ? (
          <LinkRow icon="logo-instagram" label="Instagram" url={venue.instagram.startsWith('http') ? venue.instagram : `https://instagram.com/${venue.instagram.replace('@', '')}`} />
        ) : null}
        {venue.facebook ? (
          <LinkRow icon="logo-facebook" label="Facebook" url={venue.facebook.startsWith('http') ? venue.facebook : `https://facebook.com/${venue.facebook}`} />
        ) : null}
      </Card>
    </View>
  );
}

function LinkRow({ icon, label, url }: { icon: IconName; label: string; url: string }) {
  return (
    <Pressable
      onPress={() => void Linking.openURL(url)}
      accessibilityRole="link"
      accessibilityLabel={label}
      style={styles.link}
    >
      <Icon name={icon} size={20} color={colors.secondary} />
      <Text weight="600" style={{ flex: 1 }}>
        {label}
      </Text>
      <Icon name="open-outline" size={16} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hourRow: { flexDirection: 'row', paddingVertical: 6, paddingHorizontal: 8, borderRadius: radius.sm },
  today: { backgroundColor: colors.primarySoft },
  amenities: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  amenity: { flexDirection: 'row', alignItems: 'center', gap: 6, width: '46%' },
  link: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TAP + 4, paddingHorizontal: spacing.lg },
});
