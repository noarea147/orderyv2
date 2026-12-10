import { useQuery } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { endpoints } from '@/api/endpoints';
import { Text } from '@/components/Text';
import { VenueRow } from '@/components/VenueCards';
import { Divider, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useLocation } from '@/lib/location';
import { TAP, colors, radius, spacing } from '@/theme';

type Tab = 'saved' | 'followed';

export default function FavoritesScreen() {
  const { t } = useTranslation();
  const { isSignedIn } = useAuth();
  const { coords } = useLocation();
  const [tab, setTab] = useState<Tab>('saved');
  const q = useQuery({
    queryKey: [tab === 'saved' ? 'favorites' : 'follows', coords?.lat, coords?.lng],
    queryFn: () => (tab === 'saved' ? endpoints.favorites(coords) : endpoints.follows(coords)),
    enabled: isSignedIn,
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <Text variant="title" style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md }} accessibilityRole="header">
        {t('favorites.title')}
      </Text>
      <View style={styles.segment} accessibilityRole="tablist">
        {(['saved', 'followed'] as const).map((k) => (
          <Pressable key={k} testID={`fav-tab-${k}`} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} style={[styles.segItem, tab === k && styles.segActive]}>
            <Text weight="700" color={tab === k ? colors.primaryForeground : colors.foreground}>
              {t(k === 'saved' ? 'favorites.saved' : 'favorites.followed')}
            </Text>
          </Pressable>
        ))}
      </View>
      {!isSignedIn ? (
        <EmptyState
          icon="heart-outline"
          title={t('auth.loginRequired')}
          body={t('onboarding.loginBody')}
          action={{ label: t('auth.login'), onPress: () => router.push('/login' as Href) }}
        />
      ) : (
        <FlatList
          data={q.data?.items ?? []}
          keyExtractor={(v) => v.id}
          renderItem={({ item }) => <VenueRow card={item} placement="favorites" />}
          ItemSeparatorComponent={Divider}
          refreshing={q.isRefetching}
          onRefresh={() => void q.refetch()}
          ListEmptyComponent={
            q.isLoading ? (
              <View style={{ padding: spacing.lg, gap: spacing.md }}>
                <Skeleton height={84} />
                <Skeleton height={84} />
              </View>
            ) : q.isError ? (
              <ErrorState onRetry={() => void q.refetch()} />
            ) : (
              <EmptyState
                icon={tab === 'saved' ? 'heart-outline' : 'notifications-outline'}
                title={t(tab === 'saved' ? 'favorites.emptySaved' : 'favorites.emptyFollowed')}
                action={{ label: t('mobile.explore'), onPress: () => router.push('/search' as Href) }}
              />
            )
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', margin: spacing.lg, backgroundColor: colors.muted, borderRadius: radius.pill, padding: 4 },
  segItem: { flex: 1, minHeight: TAP - 4, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  segActive: { backgroundColor: colors.primary },
});
