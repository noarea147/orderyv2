import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '../Text';
import { VenueRow } from '../VenueCards';
import type { VenueMapProps } from './types';

/** Web build: native maps are not available, show the same venues as a list. */
export function VenueMap({ venues, testID }: VenueMapProps) {
  const { t } = useTranslation();
  return (
    <View style={StyleSheet.absoluteFill} testID={testID}>
      <Text variant="caption" style={{ padding: 16 }}>
        {t('mobile.mapUnavailableWeb')}
      </Text>
      <ScrollView>
        {venues.map((v) => (
          <VenueRow key={v.id} card={v} placement="map" />
        ))}
      </ScrollView>
    </View>
  );
}
