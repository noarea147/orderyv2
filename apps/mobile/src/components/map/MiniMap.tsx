import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, UrlTile } from 'react-native-maps';

import { nativeMapsAvailable } from '@/lib/maps';
import { colors } from '@/theme';

import { Icon } from '../Icon';

/** Small non-interactive map with one pin (venue Info tab). */
export function MiniMap({ lat, lng, title }: { lat: number; lng: number; title: string }) {
  // The address and the Directions button are enough when this build cannot draw maps.
  if (!nativeMapsAvailable()) return null;
  return (
    <View style={styles.wrap} accessibilityLabel={title}>
      <MapView
        style={StyleSheet.absoluteFill}
        initialRegion={{ latitude: lat, longitude: lng, latitudeDelta: 0.008, longitudeDelta: 0.008 }}
        mapType={Platform.OS === 'android' ? 'none' : 'standard'}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
      >
        {Platform.OS === 'android' ? (
          <UrlTile urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maximumZ={19} />
        ) : null}
        <Marker coordinate={{ latitude: lat, longitude: lng }} title={title} tracksViewChanges={false}>
          <View style={styles.pin}>
            <Icon name="cafe" size={16} color="#fff" />
          </View>
        </Marker>
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: 150, backgroundColor: colors.muted },
  pin: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
