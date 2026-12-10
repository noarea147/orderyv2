import { ALLERGEN_LABELS, type Allergen, ORDER_MAX_QTY_PER_ITEM, labelOf, optionGroupName, pickTranslation } from '@tawla/shared';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { EmptyState, IconButton, Pill, Skeleton } from '@/components/ui';
import { track } from '@/lib/analytics';
import { lineTotal } from '@tawla/shared';
import { addLine, cartStore, unitPrice, useCart } from '@/lib/cart';
import { absoluteUrl } from '@/lib/config';
import { money, tagLabel } from '@/lib/format';
import { findItem, itemName, optionGroups, optionName, variantName } from '@/lib/menu';
import { useTableContext } from '@/lib/table';
import { orderingModes, useVenue, useVenueMenu } from '@/lib/venue';
import { TAP, colors, radius, spacing } from '@/theme';

export default function ItemScreen() {
  const { slug, itemId } = useLocalSearchParams<{ slug: string; itemId: string }>();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const insets = useSafeAreaInsets();
  const venueQ = useVenue(slug);
  const menuQ = useVenueMenu(slug);
  const venue = venueQ.data;
  const table = useTableContext(venue?.id);
  const cart = useCart();
  const found = useMemo(() => (menuQ.data ? findItem(menuQ.data.menus, itemId) : null), [menuQ.data, itemId]);
  const item = found?.item;

  const [variantId, setVariantId] = useState<string | null>(null);
  const [optionIds, setOptionIds] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (item && venue) track({ venueId: venue.id, type: 'item_view', tableId: table?.table?.id ?? null, meta: { itemId: item.id } });
    if (item?.variants.length && !variantId) setVariantId(item.variants[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, venue?.id]);

  if (!item || !venue) {
    return (
      <View style={{ flex: 1, padding: spacing.lg, gap: spacing.md, backgroundColor: colors.background }}>
        {menuQ.isLoading || venueQ.isLoading ? (
          <>
            <Skeleton height={220} rounded={radius.lg} />
            <Skeleton width="60%" height={24} />
          </>
        ) : (
          <EmptyState icon="alert-circle-outline" title={t('errors.notFound')} />
        )}
      </View>
    );
  }

  const groups = optionGroups(item.options);
  const variant = item.variants.find((v) => v.id === variantId) ?? null;
  const options = item.options.filter((o) => optionIds.includes(o.id));
  const unit = unitPrice(item, variant, options);
  const modes = orderingModes(venue, table);
  const menuActive = found?.menu.activeNow !== false || !found?.menu.activeFrom;
  const canAdd = modes.length > 0 && item.available && menuActive;
  const desc = item.description ? pickTranslation(item.description, locale) : '';

  const toggleOption = (id: string, group: string, max: number) => {
    setOptionIds((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      const inGroup = item.options.filter((o) => o.group === group && cur.includes(o.id)).map((o) => o.id);
      if (max === 1) return [...cur.filter((x) => !inGroup.includes(x)), id];
      if (inGroup.length >= max) return cur;
      return [...cur, id];
    });
  };

  const add = () => {
    const doAdd = () => {
      cartStore.set((c) =>
        addLine(c, { id: venue.id, slug: venue.slug, name: venue.name }, {
          itemId: item.id,
          name: itemName(item, locale),
          variantId: variant?.id ?? null,
          variantName: variant ? variantName(variant, locale) : null,
          optionIds,
          optionNames: options.map((o) => optionName(o, locale)),
          unitMillimes: unit,
          qty,
          note: note.trim() || null,
        }),
      );
      router.back();
    };
    if (cart.venueId && cart.venueId !== venue.id && cart.lines.length) {
      Alert.alert(t('cart.differentVenue'), undefined, [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.continue'), onPress: doAdd },
      ]);
    } else doAdd();
  };

  const photo = absoluteUrl(item.photo?.full);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 140 }}>
        {photo ? <Image source={{ uri: photo }} placeholder={{ uri: absoluteUrl(item.photo?.thumb) }} style={styles.photo} contentFit="cover" cachePolicy="memory-disk" /> : null}
        <View style={{ padding: spacing.lg, gap: spacing.sm }}>
          <Text variant="heading" accessibilityRole="header" testID="item-name">
            {itemName(item, locale)}
          </Text>
          {desc ? <Text variant="caption" style={{ fontSize: 15 }}>{desc}</Text> : null}
          <Text weight="800" color={colors.primary} style={{ fontSize: 18 }}>
            {money(variant ? variant.priceMillimes : item.priceMillimes, locale)}
          </Text>
          {!item.available ? <Pill label={t('menu.soldOut')} tone="danger" /> : null}
          {item.tags.length ? (
            <View style={styles.wrap}>
              {item.tags.map((tag) => <Pill key={tag} label={tagLabel(tag, locale)} tone="info" />)}
            </View>
          ) : null}
          {item.allergens.length ? (
            <Text variant="caption">
              {t('menu.allergens')}: {item.allergens.map((a) => labelOf(ALLERGEN_LABELS[a as Allergen], locale)).join(', ')}
            </Text>
          ) : null}
        </View>

        {item.variants.length ? (
          <View style={styles.group}>
            <View style={styles.groupHead}>
              <Text variant="subheading">{t('menu.variants')}</Text>
              <Pill label={t('ordering.qr.required')} tone="warning" />
            </View>
            {item.variants.map((v) => {
              const selected = v.id === variantId;
              return (
                <Pressable key={v.id} testID={`variant-${v.id}`} onPress={() => setVariantId(v.id)} accessibilityRole="radio" accessibilityState={{ selected }} style={styles.choice}>
                  <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? colors.primary : colors.mutedForeground} />
                  <Text style={{ flex: 1 }}>{variantName(v, locale)}</Text>
                  <Text weight="700">{money(v.priceMillimes, locale)}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {groups.map(([group, opts]) => {
          const max = Math.max(1, opts[0]?.maxSelectable ?? 1);
          return (
            <View key={group} style={styles.group}>
              <View style={styles.groupHead}>
                <Text variant="subheading">{optionGroupName(opts[0] ?? { group }, locale)}</Text>
                <Text variant="caption">{t('menu.chooseUpTo', { count: max })}</Text>
              </View>
              {opts.map((o) => {
                const selected = optionIds.includes(o.id);
                return (
                  <Pressable key={o.id} testID={`option-${o.id}`} onPress={() => toggleOption(o.id, group, max)} accessibilityRole={max === 1 ? 'radio' : 'checkbox'} accessibilityState={{ checked: selected }} style={styles.choice}>
                    <Icon name={selected ? (max === 1 ? 'radio-button-on' : 'checkbox') : max === 1 ? 'radio-button-off' : 'square-outline'} size={22} color={selected ? colors.primary : colors.mutedForeground} />
                    <Text style={{ flex: 1 }}>{optionName(o, locale)}</Text>
                    {o.extraMillimes ? <Text weight="600">+{money(o.extraMillimes, locale)}</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          );
        })}

        {canAdd ? (
          <View style={[styles.group, { gap: spacing.sm }]}>
            <Text variant="subheading">{t('cart.itemNote')}</Text>
            <TextInput
              testID="item-note"
              value={note}
              onChangeText={setNote}
              placeholder={t('ordering.qr.notePlaceholder')}
              placeholderTextColor={colors.mutedForeground}
              maxLength={200}
              style={styles.note}
              accessibilityLabel={t('cart.itemNote')}
            />
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        {canAdd ? (
          <>
            <View style={styles.qty}>
              <IconButton icon="remove" label={t('ordering.qr.decrease')} onPress={() => setQty(Math.max(1, qty - 1))} background={colors.muted} />
              <Text weight="800" style={{ minWidth: 28, fontSize: 18 }} center testID="item-qty">
                {qty}
              </Text>
              <IconButton icon="add" label={t('ordering.qr.increase')} onPress={() => setQty(Math.min(ORDER_MAX_QTY_PER_ITEM, qty + 1))} background={colors.muted} />
            </View>
            <Button testID="add-to-order" label={`${t('menu.addToOrder')} · ${money(lineTotal(unit, qty), locale)}`} onPress={add} size="lg" style={{ flex: 1 }} />
          </>
        ) : (
          <Text variant="caption" center style={{ flex: 1 }}>
            {!item.available
              ? t('menu.soldOut')
              : !menuActive && found?.menu.activeFrom
                ? t('menu.availableFromTo', { from: found.menu.activeFrom, to: found.menu.activeTo })
                : venue.ordering.enabled
                  ? t('cart.scanToOrder')
                  : t('ordering.qr.browseOnly')}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', height: 240, backgroundColor: colors.muted },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  group: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs },
  choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TAP + 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  note: { minHeight: TAP, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 15, color: colors.foreground, backgroundColor: colors.card },
  footer: { position: 'absolute', start: 0, end: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  qty: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
