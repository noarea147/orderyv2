import type { VenueCard } from '@ordery/shared';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { colors, radius, shadow, spacing } from '@/theme';

import { Button } from './Button';
import { VenueRow, openVenue } from './VenueCards';
import { IconButton } from './ui';

/** Bottom sheet preview shown when a map pin is tapped. */
export function VenuePreviewSheet({ venue, onClose }: { venue: VenueCard; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.sheet} testID="map-preview" accessibilityViewIsModal={false}>
      <View style={styles.handle} />
      <View style={{ position: 'absolute', top: 6, end: 6, zIndex: 2 }}>
        <IconButton icon="close" label={t('common.close')} onPress={onClose} background="transparent" />
      </View>
      <VenueRow card={venue} placement="map" />
      <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md }}>
        <Button label={t('mobile.viewPlace')} onPress={() => openVenue(venue, 'map')} full />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    start: spacing.md,
    end: spacing.md,
    bottom: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    paddingTop: spacing.sm,
    ...shadow,
    elevation: 6,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: 4,
  },
});
