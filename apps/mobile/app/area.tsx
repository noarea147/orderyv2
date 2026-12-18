import { GOVERNORATES, type Locale, NEIGHBORHOODS, governorateName, normalizeText } from '@ordery/shared';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, SectionList, StyleSheet, TextInput, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Divider } from '@/components/ui';
import { type ChosenArea, useLocation } from '@/lib/location';
import { TAP, colors, radius, spacing } from '@/theme';

/** Area picker: "use my location", popular neighborhoods, then every governorate. */
export default function AreaScreen() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language as Locale;
  const { setArea, area, requestPermission, permission } = useLocation();
  const [query, setQuery] = useState('');

  const sections = useMemo(() => {
    const q = normalizeText(query);
    const match = (...names: string[]) => !q || names.some((n) => normalizeText(n).includes(q));
    const hoods: ChosenArea[] = NEIGHBORHOODS.filter((n) =>
      match(n.name, n.nameAr, n.city),
    ).map((n) => ({
      governorate: n.governorate,
      neighborhood: n.name,
      label: locale === 'ar' ? n.nameAr : n.name,
      lat: n.lat,
      lng: n.lng,
    }));
    const govs: ChosenArea[] = GOVERNORATES.filter((g) => match(g.nameFr, g.nameAr, g.nameEn)).map(
      (g) => ({
        governorate: g.code,
        neighborhood: null,
        label: governorateName(g.code, locale),
        lat: g.lat,
        lng: g.lng,
      }),
    );
    return [
      { title: t('filters.neighborhood'), data: hoods },
      { title: t('filters.governorate'), data: govs },
    ].filter((s) => s.data.length);
  }, [query, locale, t]);

  const choose = (a: ChosenArea | null) => {
    setArea(a);
    router.back();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={styles.searchBox}>
        <Icon name="search" size={18} color={colors.mutedForeground} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('mobile.areaSearch')}
          placeholderTextColor={colors.mutedForeground}
          style={styles.input}
          accessibilityLabel={t('mobile.areaSearch')}
          autoCorrect={false}
        />
      </View>
      <Pressable
        testID="use-my-location"
        style={styles.row}
        accessibilityRole="button"
        onPress={async () => {
          if (permission !== 'granted') await requestPermission();
          choose(null);
        }}
      >
        <Icon name="navigate" size={20} color={colors.primary} />
        <Text weight="700" color={colors.primary} style={{ flex: 1 }}>
          {t('home.useMyLocation')}
        </Text>
        {!area ? <Icon name="checkmark" size={20} color={colors.primary} /> : null}
      </Pressable>
      <Divider />
      <SectionList
        sections={sections}
        keyExtractor={(a) => `${a.governorate}:${a.neighborhood ?? ''}`}
        keyboardShouldPersistTaps="handled"
        renderSectionHeader={({ section }) => (
          <Text variant="label" style={styles.sectionTitle}>
            {section.title.toUpperCase()}
          </Text>
        )}
        renderItem={({ item }) => {
          const selected =
            area?.governorate === item.governorate && area.neighborhood === item.neighborhood;
          return (
            <Pressable
              style={styles.row}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => choose(item)}
            >
              <Icon name={item.neighborhood ? 'location-outline' : 'business-outline'} size={18} color={colors.mutedForeground} />
              <View style={{ flex: 1 }}>
                <Text weight="600">{item.label}</Text>
                {item.neighborhood ? (
                  <Text variant="caption">{governorateName(item.governorate as never, locale)}</Text>
                ) : null}
              </View>
              {selected ? <Icon name="checkmark" size={20} color={colors.primary} /> : null}
            </Pressable>
          );
        }}
        stickySectionHeadersEnabled
      />
    </View>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    margin: spacing.lg,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  input: { flex: 1, minHeight: TAP, fontSize: 16, color: colors.foreground, textAlign: 'auto' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: TAP + 8,
    paddingHorizontal: spacing.lg,
  },
  sectionTitle: {
    backgroundColor: colors.background,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
});
