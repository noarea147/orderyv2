import {
  type IdempotencySlot,
  idempotencySlotFor,
  normalizeTunisianPhone,
  orderErrorNeedsNewKey,
  reorderChangeText,
} from '@ordery/shared';
import * as Crypto from 'expo-crypto';
import { type Href, router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isApiError } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { Icon, type IconName } from '@/components/Icon';
import { tableLabel } from '@/components/TableBanner';
import { Text } from '@/components/Text';
import { Card, EmptyState, IconButton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { EMPTY_CART, cartStore, cartTotal, setLineQty, useCart } from '@/lib/cart';
import { money, timeText } from '@/lib/format';
import { guestStore, pickupSlots, rememberOrder } from '@/lib/orders';
import { NEW_ORDER_RETURN_URL, payOrder } from '@/lib/payment';
import { registerForPush } from '@/lib/push';
import { useStore } from '@/lib/store';
import { useTableContext } from '@/lib/table';
import { type OrderMode, orderingModes, useVenue } from '@/lib/venue';
import { TAP, colors, radius, spacing } from '@/theme';

function Choice({ icon, label, selected, onPress, testID }: { icon: IconName; label: string; selected: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} style={[styles.choice, selected && styles.choiceOn]}>
      <Icon name={icon} size={20} color={selected ? colors.primary : colors.mutedForeground} />
      <Text weight="700" style={{ flex: 1 }}>
        {label}
      </Text>
      <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? colors.primary : colors.mutedForeground} />
    </Pressable>
  );
}

/** Translate an order API error into a user message. */
export function orderErrorMessage(e: unknown, t: (k: string, p?: Record<string, unknown>) => string, locale: string): string {
  if (!isApiError(e)) return t('errors.generic');
  const d = (e.details ?? {}) as Record<string, unknown>;
  switch (e.code) {
    case 'VENUE_CLOSED':
      return t('errors.venueClosed');
    case 'ORDERING_DISABLED':
      return t('errors.orderingDisabled');
    case 'ITEM_UNAVAILABLE':
      return t('errors.itemUnavailable', { item: (d.item as string) ?? '' });
    case 'RATE_LIMITED':
      return t('errors.rateLimited');
    case 'PAYMENT_FAILED':
      return t('ordering.checkout.onlinePaymentUnavailable');
    case 'NETWORK':
      return t('errors.network');
    default:
      if (d.reason === 'min_order' && typeof d.minOrderMillimes === 'number') return t('cart.minOrder', { amount: money(d.minOrderMillimes, locale) });
      if ((d.fieldErrors as Record<string, unknown> | undefined)?.pickupAt) return t('mobile.pickupTooEarly');
      if ((d.fieldErrors as Record<string, unknown> | undefined)?.guestPhone) return t('errors.invalidPhone');
      return e.message || t('errors.generic');
  }
}

export default function CartScreen() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const insets = useSafeAreaInsets();
  const cart = useCart();
  const guest = useStore(guestStore);
  const { isSignedIn, me } = useAuth();
  const venueQ = useVenue(cart.venueSlug ?? undefined);
  const venue = venueQ.data;
  const table = useTableContext(cart.venueId);
  const modes = orderingModes(venue, table);
  const [mode, setMode] = useState<OrderMode | null>(null);
  const activeMode: OrderMode | null = mode && modes.includes(mode) ? mode : (modes[0] ?? null);
  const [pickupAt, setPickupAt] = useState<string | null>(null);
  const [payment, setPayment] = useState<'cash' | 'konnect'>('cash');
  const [name, setName] = useState(guest.name);
  const [phone, setPhone] = useState(guest.phone || me?.phone || '');
  const [placing, setPlacing] = useState(false);
  const idem = useRef<IdempotencySlot | null>(null);

  const total = cartTotal(cart.lines);
  const slots = useMemo(() => pickupSlots(new Date(), venue?.ordering.pickupPrepMinutes ?? 15), [venue?.ordering.pickupPrepMinutes]);
  const minOrder = venue?.ordering.minOrderMillimes ?? 0;
  const belowMin = minOrder > 0 && total < minOrder;

  if (!cart.lines.length) {
    return <EmptyState icon="bag-outline" title={t('cart.empty')} action={{ label: t('errors.goHome'), onPress: () => router.replace('/') }} />;
  }

  const place = async () => {
    if (!venue || !activeMode) return;
    const normalized = activeMode === 'pickup' ? normalizeTunisianPhone(phone) : null;
    if (activeMode === 'pickup' && !isSignedIn) {
      if (name.trim().length < 2) return Alert.alert(t('cart.yourName'), t('errors.required'));
      if (!normalized) return Alert.alert(t('cart.yourPhone'), t('errors.invalidPhone'));
      guestStore.set({ name: name.trim(), phone });
    }
    setPlacing(true);
    try {
      const body = {
        venueId: venue.id,
        type: activeMode,
        qrToken: activeMode === 'dine_in' ? table?.qrToken : undefined,
        items: cart.lines.map((l) => ({ itemId: l.itemId, variantId: l.variantId, optionIds: l.optionIds, qty: l.qty, note: l.note })),
        note: cart.note.trim() || undefined,
        paymentMethod: payment,
        returnUrl: payment === 'konnect' ? NEW_ORDER_RETURN_URL : undefined,
        pickupAt: activeMode === 'pickup' && pickupAt ? new Date(pickupAt) : undefined,
        guestName: activeMode === 'pickup' && !isSignedIn ? name.trim() : undefined,
        guestPhone: normalized ?? undefined,
      };
      // Same key for an identical retry only: another cart, mode or payment method is a new order.
      idem.current = idempotencySlotFor(idem.current, body, () => Crypto.randomUUID());
      const order = await endpoints.createOrder({ ...body, idempotencyKey: idem.current.key }, idem.current.key);
      const token = order.accessToken ?? null;
      rememberOrder({ id: order.id, number: order.number, venueName: order.venueName, accessToken: token, createdAt: order.createdAt });
      cartStore.set(EMPTY_CART);
      idem.current = null;
      const target = `/order/${order.id}${token ? `?t=${encodeURIComponent(token)}` : ''}`;
      // The order exists from here on: its page offers "Pay now" if the payment page cannot open.
      router.replace(target as Href);
      if (payment === 'konnect' && order.paymentId) {
        await payOrder({ id: order.id, paymentId: order.paymentId, paymentUrl: order.paymentUrl }, token).catch(() =>
          Alert.alert(t('errors.generic')),
        );
      }
      // Now the question makes sense to the customer: "tell me when it is ready".
      void registerForPush(true);
    } catch (e) {
      // A final answer: the next attempt is a new order. (Network errors keep the key.)
      if (isApiError(e) && orderErrorNeedsNewKey(e)) idem.current = null;
      Alert.alert(t('mobile.orderFailed'), orderErrorMessage(e, t, locale));
    } finally {
      setPlacing(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
        <Text variant="heading">{cart.venueName}</Text>

        {cart.changes?.length ? (
          <Card style={{ backgroundColor: colors.accent, gap: spacing.xs }} testID="reorder-changes">
            <Text weight="700">{t('order.reorderTitle')}</Text>
            {cart.changes.map((c, i) => (
              <Text key={i}>• {reorderChangeText(c, locale)}</Text>
            ))}
          </Card>
        ) : null}

        <Card style={{ gap: spacing.md }}>
          {cart.lines.map((l) => (
            <View key={l.key} style={styles.line} testID="cart-line">
              <View style={{ flex: 1, gap: 2 }}>
                <Text weight="700">{l.name}</Text>
                {l.variantName || l.optionNames.length ? <Text variant="caption">{[l.variantName, ...l.optionNames].filter(Boolean).join(' · ')}</Text> : null}
                {l.note ? <Text variant="caption">“{l.note}”</Text> : null}
                <Text weight="700" color={colors.primary}>
                  {money(l.unitMillimes * l.qty, locale)}
                </Text>
              </View>
              <View style={styles.qty}>
                <IconButton icon={l.qty === 1 ? 'trash-outline' : 'remove'} label={l.qty === 1 ? t('cart.remove') : t('ordering.qr.decrease')} onPress={() => cartStore.set((c) => setLineQty(c, l.key, l.qty - 1))} background={colors.muted} size={18} />
                <Text weight="800" style={{ minWidth: 22 }} center>
                  {l.qty}
                </Text>
                <IconButton icon="add" label={t('ordering.qr.increase')} onPress={() => cartStore.set((c) => setLineQty(c, l.key, l.qty + 1))} background={colors.muted} size={18} />
              </View>
            </View>
          ))}
          <View style={styles.totalRow}>
            <Text weight="800" style={{ flex: 1, fontSize: 17 }}>
              {t('common.total')}
            </Text>
            <Text weight="800" style={{ fontSize: 17 }} testID="cart-total">
              {money(total, locale)}
            </Text>
          </View>
          {venue?.ordering.taxServiceNote ? <Text variant="caption">{venue.ordering.taxServiceNote}</Text> : null}
          {belowMin ? <Text color={colors.destructive}>{t('cart.minOrder', { amount: money(minOrder, locale) })}</Text> : null}
        </Card>

        {venue && modes.length === 0 ? (
          <Card style={{ backgroundColor: colors.accent }}>
            <Text>{venue.ordering.enabled ? t('cart.scanToOrder') : t('cart.orderingClosed')}</Text>
          </Card>
        ) : null}

        {modes.length ? (
          <View style={{ gap: spacing.sm }}>
            {modes.includes('dine_in') && table?.table ? (
              <Choice testID="mode-dine-in" icon="restaurant-outline" label={`${t('cart.dineIn')} · ${tableLabel(t, table.table)}`} selected={activeMode === 'dine_in'} onPress={() => setMode('dine_in')} />
            ) : null}
            {modes.includes('pickup') ? (
              <Choice testID="mode-pickup" icon="bag-handle-outline" label={t('cart.pickup')} selected={activeMode === 'pickup'} onPress={() => setMode('pickup')} />
            ) : null}
          </View>
        ) : null}

        {activeMode === 'pickup' ? (
          <View style={{ gap: spacing.sm }}>
            <Text weight="700">{t('cart.pickupTime')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
              {[null, ...slots].map((s) => {
                const iso = s ? s.toISOString() : null;
                const selected = pickupAt === iso;
                return (
                  <Pressable key={iso ?? 'asap'} onPress={() => setPickupAt(iso)} accessibilityRole="radio" accessibilityState={{ selected }} style={[styles.slot, selected && styles.slotOn]}>
                    <Text weight="700" color={selected ? colors.primaryForeground : colors.foreground}>
                      {iso ? timeText(iso, locale) : t('cart.asap')}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {!isSignedIn && activeMode === 'pickup' ? (
          <View style={{ gap: spacing.sm }}>
            <TextInput testID="guest-name" value={name} onChangeText={setName} placeholder={t('cart.yourName')} placeholderTextColor={colors.mutedForeground} style={styles.input} accessibilityLabel={t('cart.yourName')} autoComplete="name" />
            <TextInput testID="guest-phone" value={phone} onChangeText={setPhone} placeholder={t('auth.phoneHint')} placeholderTextColor={colors.mutedForeground} style={styles.input} keyboardType="phone-pad" accessibilityLabel={t('cart.yourPhone')} autoComplete="tel" />
            <Pressable onPress={() => router.push({ pathname: '/login', params: { next: '/cart' } } as Href)} accessibilityRole="link" style={{ minHeight: TAP, justifyContent: 'center' }}>
              <Text weight="700" color={colors.primary}>
                {t('mobile.loginToTrack')}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {modes.length ? (
          <>
            <TextInput value={cart.note} onChangeText={(note) => cartStore.set((c) => ({ ...c, note }))} placeholder={t('cart.orderNote')} placeholderTextColor={colors.mutedForeground} style={[styles.input, { minHeight: 70, textAlignVertical: 'top', paddingTop: 12 }]} multiline maxLength={500} accessibilityLabel={t('cart.orderNote')} />
            <View style={{ gap: spacing.sm }}>
              <Text weight="700">{t('cart.payment')}</Text>
              <Choice testID="pay-cash" icon="cash-outline" label={t('cart.payCash')} selected={payment === 'cash'} onPress={() => setPayment('cash')} />
              <Choice testID="pay-konnect" icon="card-outline" label={t('cart.payKonnect')} selected={payment === 'konnect'} onPress={() => setPayment('konnect')} />
            </View>
          </>
        ) : null}
      </ScrollView>

      {modes.length ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <Button testID="place-order" label={`${t('cart.placeOrder')} · ${money(total, locale)}`} size="lg" loading={placing} disabled={belowMin || !activeMode} onPress={() => void place()} full />
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  qty: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  totalRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingTop: spacing.md },
  choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TAP + 8, paddingHorizontal: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  choiceOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  slot: { minHeight: TAP, paddingHorizontal: spacing.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center', backgroundColor: colors.card },
  slotOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  input: { minHeight: TAP + 4, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 16, color: colors.foreground, backgroundColor: colors.card },
  footer: { position: 'absolute', start: 0, end: 0, bottom: 0, padding: spacing.lg, backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
