import { DEFAULT_MAP_CENTER, type VenueCard } from '@ordery/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { endpoints } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { VenuePreviewSheet } from '@/components/VenuePreviewSheet';
import { VenueMap } from '@/components/map/VenueMap';
import { type MapRegion, regionAround, regionToBbox } from '@/components/map/types';
import { useLocation } from '@/lib/location';
import { colors, radius, spacing } from '@/theme';

export default function MapScreen() {
  const { t } = useTranslation();
  const { origin, coords, permission } = useLocation();
  const initial = useMemo(
    () => regionAround(origin?.lat ?? DEFAULT_MAP_CENTER.lat, origin?.lng ?? DEFAULT_MAP_CENTER.lng, 0.08),
    // Only the first position matters; afterwards the user drives the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [searched, setSearched] = useState<MapRegion>(initial);
  const [current, setCurrent] = useState<MapRegion>(initial);
  const interacted = useRef(false);
  const [selected, setSelected] = useState<VenueCard | null>(null);

  const bbox = regionToBbox(searched);
  const query = useQuery({
    queryKey: ['map', bbox, coords?.lat, coords?.lng],
    queryFn: () =>
      endpoints.searchVenues({ bbox, lat: coords?.lat, lng: coords?.lng, limit: 50, sort: 'recommended' }),
    placeholderData: (prev) => prev,
  });

  const moved = regionToBbox(current) !== bbox;

  return (
    <View
      testID="map-viewport"
      style={{ flex: 1, backgroundColor: colors.muted }}
      onTouchStart={() => { interacted.current = true; }}
    >
      <VenueMap
        testID="venue-map"
        venues={query.data?.items ?? []}
        initialRegion={initial}
        recenterTarget={coords ?? origin ?? DEFAULT_MAP_CENTER}
        selectedId={selected?.id}
        onSelect={setSelected}
        onRegionChange={(region) => {
          // Native maps can emit several layout and camera events before the first gesture.
          if (!interacted.current) {
            if (Math.abs(region.latitude - initial.latitude) > 0.01 ||
                Math.abs(region.longitude - initial.longitude) > 0.01) return;
            setSearched(region);
          }
          setCurrent(region);
        }}
        showsUserLocation={permission === 'granted'}
      />
      <SafeAreaView edges={['top']} style={styles.top} pointerEvents="box-none">
        {moved ? (
          <Button
            testID="search-this-area"
            label={t('search.searchThisArea')}
            icon="refresh"
            size="sm"
            variant="outline"
            onPress={() => {
              setSelected(null);
              setSearched(current);
            }}
            style={styles.areaButton}
          />
        ) : query.isFetching ? (
          <View style={styles.status}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : query.isError ? (
          <Button label={t('common.retry')} onPress={() => void query.refetch()} size="sm" variant="outline" />
        ) : query.data ? (
          <View style={styles.status}>
            <Text weight="700" style={{ fontSize: 13 }}>
              {t('search.results', { count: query.data.total })}
            </Text>
          </View>
        ) : null}
      </SafeAreaView>
      {selected ? <VenuePreviewSheet venue={selected} onClose={() => setSelected(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', top: 0, start: 0, end: 0, alignItems: 'center', paddingTop: spacing.sm },
  areaButton: { borderRadius: radius.pill, elevation: 4 },
  status: {
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    minHeight: 36,
    justifyContent: 'center',
    elevation: 3,
  },
});
