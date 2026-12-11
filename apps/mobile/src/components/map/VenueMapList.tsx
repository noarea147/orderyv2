import { ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '../Text';
import { VenueRow } from '../VenueCards';
import type { VenueMapProps } from './types';

/** Shown where no native map can be rendered: the same venues as a list. */
export function VenueMapList({ venues, testID, message }: Pick<VenueMapProps, 'venues' | 'testID'> & { message: string }) {
  return (
    <View style={StyleSheet.absoluteFill} testID={testID}>
      <Text variant="caption" style={{ padding: 16 }}>
        {message}
      </Text>
      <ScrollView>
        {venues.map((v) => (
          <VenueRow key={v.id} card={v} placement="map" />
        ))}
      </ScrollView>
    </View>
  );
}
