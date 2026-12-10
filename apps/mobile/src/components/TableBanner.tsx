import { type Href, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { clearTableContext, useTableContext } from '@/lib/table';
import { TAP, colors, radius, spacing } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';

export function tableLabel(
  t: (key: string, params?: Record<string, unknown>) => string,
  table: { label: string; zone: string | null },
): string {
  return table.zone
    ? t('venue.youAreAt', { table: table.label, zone: table.zone })
    : t('venue.youAreAtTable', { table: table.label });
}

/** "You are at T12 — Terrasse" (QR table context). `venueId` limits it to one venue. */
export function TableBanner({ venueId, compact }: { venueId?: string; compact?: boolean }) {
  const { t } = useTranslation();
  const ctx = useTableContext(venueId);
  if (!ctx?.table) return null;
  const text = tableLabel(t, ctx.table);
  return (
    <View style={[styles.banner, compact && { marginHorizontal: 0, marginTop: 0 }]} testID="table-banner">
      <Icon name="restaurant" size={20} color={colors.secondaryForeground} />
      <Pressable
        style={{ flex: 1, minHeight: TAP, justifyContent: 'center' }}
        onPress={() => (venueId ? undefined : router.push(`/venue/${ctx.venueSlug}` as Href))}
        accessibilityRole={venueId ? 'text' : 'link'}
      >
        <Text weight="700" style={{ color: colors.secondaryForeground }}>
          {text}
        </Text>
        {!venueId ? (
          <Text style={{ color: colors.secondaryForeground, fontSize: 13 }}>{ctx.venueName}</Text>
        ) : null}
      </Pressable>
      <Pressable
        onPress={clearTableContext}
        accessibilityRole="button"
        accessibilityLabel={t('mobile.leaveTable')}
        style={styles.close}
        hitSlop={6}
      >
        <Icon name="close" size={20} color={colors.secondaryForeground} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.secondary,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    paddingStart: spacing.md,
    borderRadius: radius.lg,
  },
  close: { width: TAP, height: TAP, alignItems: 'center', justifyContent: 'center' },
});
