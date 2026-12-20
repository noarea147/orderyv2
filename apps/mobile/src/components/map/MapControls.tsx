import type { VenueCard } from '@ordery/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { colors, radius, shadow, spacing } from '@/theme';

import type { IconName } from '../Icon';
import { Divider, IconButton } from '../ui';

const icons: Record<string, IconName> = {
  restaurant: 'restaurant',
  fast_food: 'fast-food',
  patisserie: 'ice-cream',
  lounge: 'wine',
  rooftop: 'sunny',
  brunch: 'egg',
  salon_de_the: 'leaf',
};

export function pinIcon(venue: VenueCard): IconName {
  return venue.highlightedPin ? 'star' : icons[venue.types[0] ?? ''] ?? 'cafe';
}

interface Props {
  children: ReactNode;
  onRecenter: () => void;
  onZoom: (step: 1 | -1) => void;
  hidden: boolean;
}

export function MapControls({ children, onRecenter, onZoom, hidden }: Props) {
  const { t } = useTranslation();
  return (
    <>
      {children}
      {!hidden && (
        <View style={styles.controls} pointerEvents="box-none">
          <View style={styles.group}>
            <IconButton testID="map-zoom-in" icon="add" label={t('mobile.zoomIn')} onPress={() => onZoom(1)} />
            <Divider />
            <IconButton testID="map-zoom-out" icon="remove" label={t('mobile.zoomOut')} onPress={() => onZoom(-1)} />
          </View>
          <View style={styles.group}>
            <IconButton testID="map-recenter" icon="locate" color={colors.primary} label={t('mobile.recenter')} onPress={onRecenter} />
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  controls: { position: 'absolute', end: spacing.md, bottom: 56, gap: spacing.sm },
  group: { backgroundColor: colors.card, borderRadius: radius.pill, ...shadow, elevation: 4 },
});
