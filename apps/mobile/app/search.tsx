import { AMENITIES, AMENITY_LABELS, VENUE_TYPES, VENUE_TYPE_LABELS, DEFAULT_MAP_CENTER, labelOf } from '@ordery/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { endpoints } from '@/api/endpoints';
import { BannerAd } from '@/components/BannerAd';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { VenuePreviewSheet } from '@/components/VenuePreviewSheet';
import { VenueRow } from '@/components/VenueCards';
import { VenueMap } from '@/components/map/VenueMap';
import { regionAround } from '@/components/map/types';
import { Chip, Divider, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import {
  type SearchFilters,
  type Sort,
  RADIUS_CHOICES,
  RATING_CHOICES,
  activeFilterCount,
  filtersFromParams,
  toSearchParams,
  toggle,
} from '@/lib/filters';
import { areaQuery, useLocation } from '@/lib/location';
import { STORAGE_KEYS, getJson, setJson } from '@/lib/storage';
import { TAP, colors, radius, spacing } from '@/theme';

const SORTS: Sort[] = ['recommended', 'distance', 'rating', 'price'];
/** The sponsored inline banner comes after this many results (or after the last one). */
const BANNER_POSITION = 3;

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function FiltersModal({
  visible,
  value,
  onClose,
  onApply,
  hasLocation,
}: {
  visible: boolean;
  value: SearchFilters;
  onClose: () => void;
  onApply: (f: SearchFilters) => void;
  hasLocation: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (visible) setDraft(value);
  }, [visible, value]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={styles.modalHeader}>
          <Text variant="heading" style={{ flex: 1 }} accessibilityRole="header">
            {t('filters.title')}
          </Text>
          <Button label={t('filters.clearAll')} variant="ghost" size="sm" onPress={() => setDraft({ ...draft, openNow: false, radiusKm: null, priceLevel: [], minRating: null, types: [], amenities: [] })} />
        </View>
        <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }}>
          <View style={styles.switchRow}>
            <Text weight="700" style={{ flex: 1 }}>
              {t('filters.openNow')}
            </Text>
            <Switch
              testID="filter-open-now"
              value={draft.openNow}
              onValueChange={(openNow) => setDraft({ ...draft, openNow })}
              trackColor={{ true: colors.primary, false: colors.border }}
              accessibilityLabel={t('filters.openNow')}
            />
          </View>
          {hasLocation ? (
            <View style={{ gap: spacing.sm }}>
              <Text weight="700">{t('filters.distance')}</Text>
              <View style={styles.wrap}>
                {RADIUS_CHOICES.map((km) => (
                  <Chip
                    key={km}
                    label={t('filters.within', { km })}
                    selected={draft.radiusKm === km}
                    onPress={() => setDraft({ ...draft, radiusKm: draft.radiusKm === km ? null : km })}
                  />
                ))}
              </View>
            </View>
          ) : null}
          <View style={{ gap: spacing.sm }}>
            <Text weight="700">{t('filters.priceLevel')}</Text>
            <View style={styles.wrap}>
              {[1, 2, 3, 4].map((n) => (
                <Chip
                  key={n}
                  label={Array.from({ length: n }, () => (locale === 'ar' ? 'د.ت' : 'DT')).join(' ')}
                  selected={draft.priceLevel.includes(n)}
                  onPress={() => setDraft({ ...draft, priceLevel: toggle(draft.priceLevel, n) })}
                />
              ))}
            </View>
          </View>
          <View style={{ gap: spacing.sm }}>
            <Text weight="700">{t('mobile.rating')}</Text>
            <View style={styles.wrap}>
              {RATING_CHOICES.map((r) => (
                <Chip
                  key={r}
                  icon="star"
                  label={t('filters.minRating', { rating: r })}
                  selected={draft.minRating === r}
                  onPress={() => setDraft({ ...draft, minRating: draft.minRating === r ? null : r })}
                />
              ))}
            </View>
          </View>
          <View style={{ gap: spacing.sm }}>
            <Text weight="700">{t('filters.types')}</Text>
            <View style={styles.wrap}>
              {VENUE_TYPES.map((ty) => (
                <Chip
                  key={ty}
                  label={labelOf(VENUE_TYPE_LABELS[ty], locale)}
                  selected={draft.types.includes(ty)}
                  onPress={() => setDraft({ ...draft, types: toggle(draft.types, ty) })}
                />
              ))}
            </View>
          </View>
          <View style={{ gap: spacing.sm }}>
            <Text weight="700">{t('filters.amenities')}</Text>
            <View style={styles.wrap}>
              {AMENITIES.map((a) => (
                <Chip
                  key={a}
                  label={labelOf(AMENITY_LABELS[a], locale)}
                  selected={draft.amenities.includes(a)}
                  onPress={() => setDraft({ ...draft, amenities: toggle(draft.amenities, a) })}
                />
              ))}
            </View>
          </View>
        </ScrollView>
        <View style={styles.modalFooter}>
          <Button label={t('common.cancel')} variant="outline" onPress={onClose} style={{ flex: 1 }} />
          <Button
            testID="apply-filters"
            label={t('filters.showResults')}
            onPress={() => onApply(draft)}
            style={{ flex: 2 }}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export default function SearchScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Record<string, string>>();
  const loc = useLocation();
  const [filters, setFilters] = useState<SearchFilters>(() => filtersFromParams(params));
  const [text, setText] = useState(filters.q);
  const [showFilters, setShowFilters] = useState(false);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const q = useDebounced(text.trim(), 350);

  useEffect(() => {
    void getJson<string[]>(STORAGE_KEYS.recentSearches, []).then(setRecent);
  }, []);
  useEffect(() => {
    setFilters((f) => (f.q === q ? f : { ...f, q }));
  }, [q]);

  const remember = (term: string) => {
    const v = term.trim();
    if (v.length < 2) return;
    const next = [v, ...recent.filter((r) => r.toLowerCase() !== v.toLowerCase())].slice(0, 8);
    setRecent(next);
    void setJson(STORAGE_KEYS.recentSearches, next);
  };

  const area = areaQuery(loc);
  const searchParams = useMemo(() => toSearchParams(filters, area), [filters, area.lat, area.lng, area.governorate, area.neighborhood]); // eslint-disable-line react-hooks/exhaustive-deps

  const results = useInfiniteQuery({
    queryKey: ['search', searchParams],
    queryFn: ({ pageParam }) => endpoints.searchVenues({ ...searchParams, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (prev) => prev,
  });

  const suggest = useQuery({
    queryKey: ['suggest', q, loc.coords?.lat, loc.coords?.lng],
    queryFn: () => endpoints.suggest(q, loc.coords),
    enabled: q.length >= 2 && mode === 'list',
    staleTime: 60_000,
  });

  const items = useMemo(() => {
    const seen = new Set<string>();
    return (results.data?.pages ?? []).flatMap((p) => p.items).filter((v) => (seen.has(v.id) ? false : (seen.add(v.id), true)));
  }, [results.data]);
  const total = results.data?.pages[0]?.total ?? 0;
  const selected = items.find((item) => item.id === selectedId);
  useEffect(() => {
    setSelectedId(null);
  }, [searchParams]);
  const banner = results.data?.pages[0]?.banner ?? null;
  const count = activeFilterCount(filters);
  const center = loc.origin ?? DEFAULT_MAP_CENTER;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={styles.searchBar}>
        <Icon name="search" size={20} color={colors.mutedForeground} />
        <TextInput
          testID="search-input"
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => remember(text)}
          placeholder={t('search.placeholder')}
          placeholderTextColor={colors.mutedForeground}
          returnKeyType="search"
          autoFocus={!params.types && !params.amenities && !params.openNow && !params.sort}
          autoCorrect={false}
          style={styles.input}
          accessibilityLabel={t('search.placeholder')}
        />
        {text ? (
          <Pressable onPress={() => setText('')} accessibilityRole="button" accessibilityLabel={t('common.clear')} hitSlop={12}>
            <Icon name="close-circle" size={20} color={colors.mutedForeground} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        testID="search-filters"
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.filterStrip}
        contentContainerStyle={styles.toolbar}
      >
        <Chip
          testID="open-filters"
          icon="options-outline"
          label={count ? t('filters.active', { count }) : t('filters.title')}
          selected={count > 0}
          onPress={() => {
            Keyboard.dismiss();
            setShowFilters(true);
          }}
        />
        <Chip
          label={t('filters.openNow')}
          selected={filters.openNow}
          onPress={() => setFilters({ ...filters, openNow: !filters.openNow })}
        />
        {SORTS.map((s) => (
          <Chip
            key={s}
            testID={`sort-${s}`}
            label={t(`search.sort.${s}`)}
            selected={filters.sort === s}
            onPress={() => setFilters({ ...filters, sort: s })}
          />
        ))}
      </ScrollView>

      <View style={styles.summary}>
        <Text variant="caption" style={{ flex: 1 }} testID="results-count">
          {results.isFetching && !results.isFetchingNextPage ? t('common.loading') : t('search.results', { count: total })}
        </Text>
        <View style={styles.segment} accessibilityRole="tablist">
          {(['list', 'map'] as const).map((m) => (
            <Pressable
              key={m}
              testID={`view-${m}`}
              onPress={() => {
                Keyboard.dismiss();
                setSelectedId(null);
                setMode(m);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === m }}
              style={[styles.segmentItem, mode === m && styles.segmentActive]}
            >
              <Icon name={m === 'list' ? 'list' : 'map'} size={16} color={mode === m ? colors.primaryForeground : colors.foreground} />
              <Text weight="700" style={{ fontSize: 13, color: mode === m ? colors.primaryForeground : colors.foreground }}>
                {t(m === 'list' ? 'search.viewList' : 'search.viewMap')}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {mode === 'map' ? (
        <View style={{ flex: 1 }}>
          <VenueMap
            venues={items}
            initialRegion={regionAround(center.lat, center.lng, 0.12)}
            selectedId={selected?.id}
            onSelect={(venue) => setSelectedId(venue?.id ?? null)}
          />
          {results.isError || results.hasNextPage ? (
            <View style={styles.mapAction} pointerEvents="box-none">
              <Button
                testID="map-results-action"
                size="sm"
                variant="outline"
                loading={results.isFetching}
                label={t(results.isError ? 'common.retry' : 'common.loadMore')}
                onPress={() => {
                  if (results.isError && !results.isFetchNextPageError) void results.refetch();
                  else void results.fetchNextPage();
                }}
              />
            </View>
          ) : null}
          {selected ? <VenuePreviewSheet venue={selected} onClose={() => setSelectedId(null)} /> : null}
        </View>
      ) : (
        <FlatList
          testID="search-results"
          data={items}
          keyExtractor={(v) => v.id}
          renderItem={({ item, index }) => (
            <>
              <VenueRow card={item} placement="top_search" />
              {banner && index === Math.min(BANNER_POSITION, items.length) - 1 ? (
                <BannerAd banner={banner} testID="search-banner" />
              ) : null}
            </>
          )}
          ItemSeparatorComponent={Divider}
          keyboardShouldPersistTaps="handled"
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (results.hasNextPage && !results.isFetchingNextPage) void results.fetchNextPage();
          }}
          refreshing={false}
          onRefresh={() => void results.refetch()}
          ListHeaderComponent={
            !text && recent.length ? (
              <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.sm }}>
                <Text variant="label">{t('search.recent').toUpperCase()}</Text>
                <View style={styles.wrap}>
                  {recent.map((r) => (
                    <Chip key={r} icon="time-outline" label={r} onPress={() => setText(r)} />
                  ))}
                </View>
              </View>
            ) : suggest.data && (suggest.data.items.length || suggest.data.neighborhoods.length) ? (
              <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.sm }}>
                <View style={styles.wrap}>
                  {suggest.data.items.map((it) => (
                    <Chip key={`i-${it.name}`} icon="restaurant-outline" label={`${it.name} (${it.venueCount})`} onPress={() => { setText(it.name); remember(it.name); }} />
                  ))}
                  {suggest.data.neighborhoods.map((n) => (
                    <Chip key={`n-${n.slug}`} icon="location-outline" label={n.name} onPress={() => { setText(n.name); remember(n.name); }} />
                  ))}
                </View>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            results.isError ? (
              <ErrorState onRetry={() => void results.refetch()} />
            ) : results.isLoading ? (
              <View style={{ padding: spacing.lg, gap: spacing.lg }}>
                {[0, 1, 2, 3].map((i) => (
                  <View key={i} style={{ flexDirection: 'row', gap: spacing.md }}>
                    <Skeleton width={84} height={84} rounded={radius.md} />
                    <View style={{ flex: 1, gap: 8 }}>
                      <Skeleton width="70%" />
                      <Skeleton width="50%" />
                      <Skeleton width="40%" />
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <EmptyState icon="search" title={t('search.noResults')} />
            )
          }
          ListFooterComponent={results.isFetchingNextPage ? <ActivityIndicator style={{ margin: spacing.lg }} color={colors.primary} /> : undefined}
        />
      )}

      <FiltersModal
        visible={showFilters}
        value={filters}
        hasLocation={!!loc.coords}
        onClose={() => setShowFilters(false)}
        onApply={(f) => {
          setFilters(f);
          setShowFilters(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  input: { flex: 1, minHeight: 48, fontSize: 16, color: colors.foreground },
  filterStrip: { flexGrow: 0, flexShrink: 0 },
  mapAction: { position: 'absolute', top: spacing.sm, start: 0, end: 0, alignItems: 'center' },
  toolbar: { alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.sm },
  summary: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  segment: { flexDirection: 'row', backgroundColor: colors.muted, borderRadius: radius.pill, padding: 3 },
  segmentItem: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 36, borderRadius: radius.pill },
  segmentActive: { backgroundColor: colors.primary },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: TAP },
  modalHeader: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, gap: spacing.sm },
  modalFooter: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
