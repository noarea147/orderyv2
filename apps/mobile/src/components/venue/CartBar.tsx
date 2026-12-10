import { type Href, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cartCount, cartTotal, useCart } from '@/lib/cart';
import { money } from '@/lib/format';
import { colors, radius, shadow, spacing } from '@/theme';

import { Text } from '../Text';

/** Floating "View order (n) · total" bar when the cart holds items of this venue. */
export function CartBar({ venueId }: { venueId?: string }) {
  const { t, i18n } = useTranslation();
  const cart = useCart();
  const insets = useSafeAreaInsets();
  if (!cart.lines.length || (venueId && cart.venueId !== venueId)) return null;
  const count = cartCount(cart.lines);
  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, spacing.md) }]} pointerEvents="box-none">
      <Pressable
        testID="view-cart"
        onPress={() => router.push('/cart' as Href)}
        accessibilityRole="button"
        style={({ pressed }) => [styles.bar, pressed && { opacity: 0.9 }]}
      >
        <View style={styles.count}>
          <Text weight="800" color={colors.primary}>
            {count}
          </Text>
        </View>
        <Text weight="800" style={{ flex: 1, color: colors.primaryForeground, fontSize: 16 }}>
          {t('menu.viewOrder', { count })}
        </Text>
        <Text weight="800" style={{ color: colors.primaryForeground, fontSize: 16 }} testID="cart-bar-total">
          {money(cartTotal(cart.lines), i18n.language)}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', start: 0, end: 0, bottom: 0, paddingHorizontal: spacing.lg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    ...shadow,
    elevation: 6,
  },
  count: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primaryForeground,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
