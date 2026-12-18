import { type Locale, SPONSORED_LABEL, labelOf } from '@ordery/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Camera, Map as MapLibreMap, Marker, UserLocation } from '@maplibre/maplibre-react-native';

import { colors } from '@/theme';

import { Icon } from '../Icon';
import { SponsoredBadge } from '../ui';
import { VenueMapList } from './VenueMapList';
import type { MapRegion, VenueMapProps } from './types';

const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

/** No-Google-key Android map. Venue taps feed the same preview sheet as the native map. */
export function MapLibreVenueMap({
  venues,
  initialRegion,
  selectedId,
  onSelect,
  onRegionChange,
  showsUserLocation,
  testID,
}: VenueMapProps) {
  const { i18n, t } = useTranslation();
  const sponsoredLabel = labelOf(SPONSORED_LABEL, i18n.language as Locale);
  const [loadFailed, setLoadFailed] = useState(false);

  if (loadFailed) {
    return <VenueMapList venues={venues} testID={testID} message={t('mobile.mapUnavailable')} />;
  }

  const zoom = Math.max(2, Math.min(18, Math.log2(360 / Math.max(initialRegion.longitudeDelta, 0.0001))));

  return (
    <MapLibreMap
      testID={testID}
      style={StyleSheet.absoluteFill}
      mapStyle={OPENFREEMAP_STYLE}
      attribution
      attributionPosition={{ bottom: 8, left: 8 }}
      logo
      logoPosition={{ bottom: 8, right: 8 }}
      onPress={() => onSelect(null)}
      onRegionDidChange={(event) => {
        const { center, bounds } = event.nativeEvent;
        const region: MapRegion = {
          latitude: center[1],
          longitude: center[0],
          latitudeDelta: Math.max(0.001, bounds[3] - bounds[1]),
          longitudeDelta: Math.max(0.001, bounds[2] - bounds[0]),
        };
        onRegionChange?.(region);
      }}
      onDidFailLoadingMap={() => setLoadFailed(true)}
    >
      <Camera initialViewState={{ center: [initialRegion.longitude, initialRegion.latitude], zoom }} minZoom={3} maxZoom={19} />
      {showsUserLocation ? <UserLocation animated accuracy /> : null}
      {venues.map((venue) => {
        const highlighted = !!venue.highlightedPin;
        const selected = venue.id === selectedId;
        return (
          <Marker
            key={venue.id}
            id={venue.id}
            lngLat={[venue.lng, venue.lat]}
            anchor="bottom"
            onPress={() => onSelect(venue)}
            accessibilityLabel={highlighted ? `${venue.name} — ${sponsoredLabel}` : venue.name}
          >
            <View style={styles.pinWrap}>
              <View style={[styles.pin, highlighted && styles.pinBoosted, selected && styles.pinSelected]}>
                <Icon name={highlighted ? 'star' : 'cafe'} size={highlighted ? 16 : 14} color="#fff" />
              </View>
              {highlighted ? <SponsoredBadge style={styles.pinBadge} /> : null}
            </View>
          </Marker>
        );
      })}
    </MapLibreMap>
  );
}

const styles = StyleSheet.create({
  pin: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.secondary,
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinWrap: { alignItems: 'center' },
  pinBadge: { marginTop: 2 },
  pinBoosted: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primary },
  pinSelected: { transform: [{ scale: 1.25 }], borderColor: colors.warning },
});
