import type { MenuDto, MenuItemDto } from '@ordery/shared';
import { pickTranslation } from '@ordery/shared';
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { absoluteUrl } from '@/lib/config';
import { money, tagLabel } from '@/lib/format';
import { displayPrice, filterMenu, itemName } from '@/lib/menu';
import { TAP, colors, radius, spacing } from '@/theme';

import { Icon } from '../Icon';
import { Text } from '../Text';
import { Chip, EmptyState, Pill } from '../ui';

export function MenuItemRow({
  item,
  onPress,
}: {
  item: MenuItemDto;
  onPress?: (item: MenuItemDto) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const price = displayPrice(item);
  const priceText = money(price.millimes, locale);
  const name = itemName(item, locale);
  const desc = item.description ? pickTranslation(item.description, locale) : '';
  const photo = absoluteUrl(item.photo?.thumb);
  return (
    <Pressable
      testID="menu-item"
      onPress={onPress ? () => onPress(item) : undefined}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${name}, ${price.from ? t('menu.from', { price: priceText }) : priceText}${item.available ? '' : `, ${t('menu.soldOut')}`}`}
      accessibilityState={{ disabled: !item.available }}
      style={({ pressed }) => [styles.item, !item.available && styles.soldOut, pressed && { backgroundColor: colors.muted }]}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text weight="700" style={{ fontSize: 16 }}>
          {name}
        </Text>
        {desc ? (
          <Text variant="caption" numberOfLines={2}>
            {desc}
          </Text>
        ) : null}
        <View style={styles.inline}>
          <Text weight="800" color={colors.primary} testID="menu-item-price">
            {price.from ? t('menu.from', { price: priceText }) : priceText}
          </Text>
          {!item.available ? <Pill label={t('menu.soldOut')} tone="danger" /> : null}
        </View>
        {item.tags.length ? (
          <View style={[styles.inline, { flexWrap: 'wrap' }]}>
            {item.tags.map((tag) => (
              <Pill key={tag} label={tagLabel(tag, locale)} tone={tag === 'spicy' ? 'warning' : tag === 'vegetarian' ? 'success' : 'info'} />
            ))}
          </View>
        ) : null}
      </View>
      {photo ? (
        <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" cachePolicy="memory-disk" />
      ) : null}
    </Pressable>
  );
}

/** Menu tab: menu switcher (time windows), search, section chips, items (sold-out greyed). */
export function MenuTab({
  menus,
  onItemPress,
  updatedText,
}: {
  menus: MenuDto[];
  onItemPress?: (item: MenuItemDto) => void;
  updatedText?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const [menuId, setMenuId] = useState<string | null>(menus[0]?.id ?? null);
  const [query, setQuery] = useState('');
  const menu = menus.find((m) => m.id === menuId) ?? menus[0];
  const filtered = useMemo(() => (menu ? filterMenu(menu, query, locale) : null), [menu, query, locale]);

  if (!menu || !filtered) return <EmptyState icon="book-outline" title={t('menu.empty')} />;

  return (
    <View testID="menu-tab">
      {menus.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {menus.map((m) => (
            <Chip
              key={m.id}
              label={m.activeFrom && m.activeTo ? `${m.name} · ${m.activeFrom}–${m.activeTo}` : m.name}
              selected={m.id === menu.id}
              icon={m.activeNow ? 'time' : undefined}
              onPress={() => setMenuId(m.id)}
            />
          ))}
        </ScrollView>
      ) : null}
      {!menu.activeNow && menu.activeFrom && menu.activeTo ? (
        <Text variant="caption" style={{ paddingHorizontal: spacing.lg }}>
          {t('menu.availableFromTo', { from: menu.activeFrom, to: menu.activeTo })}
        </Text>
      ) : null}
      <View style={styles.search}>
        <Icon name="search" size={18} color={colors.mutedForeground} />
        <TextInput
          testID="menu-search"
          value={query}
          onChangeText={setQuery}
          placeholder={t('menu.searchPlaceholder')}
          placeholderTextColor={colors.mutedForeground}
          style={styles.input}
          accessibilityLabel={t('menu.searchPlaceholder')}
        />
      </View>
      {updatedText ? (
        <View style={[styles.inline, { paddingHorizontal: spacing.lg, marginBottom: spacing.sm }]}>
          <Icon name="shield-checkmark" size={15} color={colors.success} />
          <Text variant="caption" style={{ color: colors.success, fontWeight: '600' }}>
            {t('menu.livePrices')} · {updatedText}
          </Text>
        </View>
      ) : null}
      {filtered.sections.length === 0 ? (
        <EmptyState icon="search" title={t('menu.noMatch', { query })} />
      ) : (
        filtered.sections.map((s) => (
          <View key={s.id}>
            <Text variant="subheading" style={styles.sectionTitle} accessibilityRole="header">
              {pickTranslation(s.name, locale)}
            </Text>
            {s.items.map((item) => (
              <MenuItemRow key={item.id} item={item} onPress={onItemPress} />
            ))}
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.sm },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    margin: spacing.lg,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  input: { flex: 1, minHeight: TAP, fontSize: 15, color: colors.foreground },
  sectionTitle: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  item: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    minHeight: 64,
  },
  soldOut: { opacity: 0.45 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  photo: { width: 84, height: 84, borderRadius: radius.md, backgroundColor: colors.muted },
});
