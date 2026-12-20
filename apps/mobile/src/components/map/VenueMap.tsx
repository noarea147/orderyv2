import { type Locale, SPONSORED_LABEL, type VenueCard, labelOf } from '@ordery/shared';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, UrlTile } from 'react-native-maps';
import Supercluster from 'supercluster';

import { nativeMapsAvailable } from '@/lib/maps';
import { colors } from '@/theme';

import { Icon } from '../Icon';
import { Text } from '../Text';
import { SponsoredBadge } from '../ui';
import { MapControls, pinIcon } from './MapControls';
import { VenueMapList } from './VenueMapList';
import type { MapRegion, VenueMapProps } from './types';
import { MapLibreVenueMap } from './MapLibreVenueMap';

type PointProps = { venue: VenueCard };

function zoomOf(region: MapRegion): number {
  return Math.round(Math.log2(360 / Math.max(region.longitudeDelta, 0.0001)));
}

/**
 * OpenStreetMap-based venue map (react-native-maps, default provider) with client-side clustering.
 * Boosted `map_pin` venues get a highlighted orange pin with a star and the "Sponsorisé" label.
 */
export function VenueMap(props: VenueMapProps) {
  const { t } = useTranslation();
  if (!nativeMapsAvailable()) {
    if (Platform.OS === 'android') return <MapLibreVenueMap {...props} />;
    return <VenueMapList venues={props.venues} testID={props.testID} message={t('mobile.mapUnavailable')} />;
  }
  return <NativeVenueMap {...props} />;
}

function NativeVenueMap({
  venues,
  initialRegion,
  recenterTarget,
  selectedId,
  onSelect,
  onRegionChange,
  showsUserLocation,
  testID,
}: VenueMapProps) {
  const { i18n } = useTranslation();
  const sponsoredLabel = labelOf(SPONSORED_LABEL, i18n.language as Locale);
  const ref = useRef<MapView>(null);
  const [region, setRegion] = useState<MapRegion>(initialRegion);

  const index = useMemo(() => {
    const sc = new Supercluster<PointProps>({ radius: 50, maxZoom: 16 });
    sc.load(
      venues.map((venue) => ({
        type: 'Feature' as const,
        properties: { venue },
        geometry: { type: 'Point' as const, coordinates: [venue.lng, venue.lat] },
      })),
    );
    return sc;
  }, [venues]);

  const clusters = useMemo(() => {
    const west = region.longitude - region.longitudeDelta / 2;
    const east = region.longitude + region.longitudeDelta / 2;
    const south = region.latitude - region.latitudeDelta / 2;
    const north = region.latitude + region.latitudeDelta / 2;
    return index.getClusters([west, south, east, north], zoomOf(region));
  }, [index, region]);

  const latitude = recenterTarget?.lat ?? initialRegion.latitude;
  const longitude = recenterTarget?.lng ?? initialRegion.longitude;
  return (
    <MapControls
      hidden={!!selectedId}
      onRecenter={() => ref.current?.animateCamera({ center: { latitude, longitude } }, { duration: 400 })}
      onZoom={(step) => {
        const factor = 2 ** step;
        ref.current?.animateToRegion({
          ...region,
          latitudeDelta: Math.min(170, region.latitudeDelta / factor),
          longitudeDelta: Math.min(360, region.longitudeDelta / factor),
        }, 250);
      }}
    >
      <MapView
        ref={ref}
        testID={testID}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        mapType={Platform.OS === 'android' ? 'none' : 'standard'}
        showsUserLocation={showsUserLocation}
        showsMyLocationButton={false}
        zoomControlEnabled={false}
        showsPointsOfInterests={false}
        toolbarEnabled={false}
        onPress={() => onSelect(null)}
        onRegionChangeComplete={(r) => {
          setRegion(r);
          onRegionChange?.(r);
        }}
      >
        {Platform.OS === 'android' ? (
          <UrlTile urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maximumZ={19} flipY={false} />
        ) : null}
        {clusters.map((c) => {
          const [lng, lat] = c.geometry.coordinates as [number, number];
          const props = c.properties as PointProps & { cluster?: boolean; point_count?: number; cluster_id?: number };
          if (props.cluster) {
            return (
              <Marker
                key={`c-${props.cluster_id}`}
                coordinate={{ latitude: lat, longitude: lng }}
                tracksViewChanges={false}
                onPress={() => {
                  const zoom = Math.min(index.getClusterExpansionZoom(props.cluster_id as number), 18);
                  const delta = 360 / 2 ** zoom;
                  ref.current?.animateToRegion({
                    latitude: lat,
                    longitude: lng,
                    latitudeDelta: delta,
                    longitudeDelta: delta,
                  });
                }}
              >
                <View style={styles.cluster}>
                  <Text weight="800" style={{ color: '#fff', fontSize: 14 }}>
                    {props.point_count}
                  </Text>
                </View>
              </Marker>
            );
          }
          const v = props.venue;
          const highlighted = !!v.highlightedPin;
          const selected = v.id === selectedId;
          return (
            <Marker
              key={v.id}
              identifier={v.id}
              coordinate={{ latitude: v.lat, longitude: v.lng }}
              tracksViewChanges={selected}
              zIndex={highlighted ? 10 : selected ? 20 : 1}
              onPress={(e) => {
                e.stopPropagation();
                onSelect(v);
              }}
              accessibilityLabel={highlighted ? `${v.name} — ${sponsoredLabel}` : v.name}
            >
              <View style={styles.pinWrap}>
                <View
                  style={[
                    styles.pin,
                    highlighted && styles.pinBoosted,
                    selected && styles.pinSelected,
                  ]}
                >
                  <Icon name={pinIcon(v)} size={highlighted ? 16 : 14} color="#fff" />
                </View>
                {highlighted ? <SponsoredBadge style={styles.pinBadge} /> : null}
              </View>
            </Marker>
          );
        })}
      </MapView>
    </MapControls>
  );
}

const styles = StyleSheet.create({
  cluster: {
    minWidth: 38,
    height: 38,
    paddingHorizontal: 6,
    borderRadius: 19,
    backgroundColor: colors.secondary,
    borderWidth: 3,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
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
