import {
  ORDER_CUSTOMER_CANCELLABLE,
  type OrderStatus,
  type ReorderChange,
  orderItemName,
  orderOptionName,
  reorderChangeText,
} from '@ordery/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { apiUrl, authToken, isApiError } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import type { OrderView } from '@/api/types';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { tableLabel } from '@/components/TableBanner';
import { Text } from '@/components/Text';
import { Card, EmptyState, ErrorState, Pill, Skeleton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { cartFromReorder, cartStore } from '@/lib/cart';
import { money, timeText } from '@/lib/format';
import { tokenForOrder } from '@/lib/orders';
import { payOrder } from '@/lib/payment';
import { type StreamState, subscribeSse } from '@/lib/sse';
import { colors, radius, spacing } from '@/theme';

const STEPS: OrderStatus[] = ['pending', 'accepted', 'preparing', 'ready', 'served'];

function useOrderStream(id: string, token: string | null, onOrder: (o: OrderView) => void): StreamState {
  const [state, setState] = useState<StreamState>('connecting');
  const cb = useRef(onOrder);
  cb.current = onOrder;
  useEffect(() => {
    const headers: Record<string, string> = {};
    const bearer = authToken();
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    return subscribeSse(
      apiUrl(`/orders/${encodeURIComponent(id)}/stream`, { token: token ?? undefined }),
      headers,
      (m) => {
        if (m.event !== 'order.updated' && m.event !== 'order.created') return;
        try {
          const payload = JSON.parse(m.data) as { order?: OrderView };
          if (payload.order) cb.current(payload.order);
        } catch {
          // ignore malformed frames
        }
      },
      setState,
    );
  }, [id, token]);
  return state;
}

export default function OrderScreen() {
  const params = useLocalSearchParams<{ id: string; t?: string; payment?: string }>();
  const id = params.id;
  const token = params.t ?? tokenForOrder(id);
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const qc = useQueryClient();
  const { isSignedIn } = useAuth();
  const key = ['order', id];
  const prevStatus = useRef<OrderStatus | null>(null);
  const [paying, setPaying] = useState(false);
  const [reordering, setReordering] = useState(false);
  /** "Order again" found nothing that can be ordered now: why, line by line. */
  const [notOrderable, setNotOrderable] = useState<ReorderChange[] | null>(null);

  const stream = useOrderStream(id, token, (o) => qc.setQueryData(key, o));
  const q = useQuery({
    queryKey: key,
    queryFn: () => endpoints.order(id, token),
    // Polled every 5 s even while the stream is live: on a multi-instance server the change may be
    // published where our stream is not connected.
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s && ['served', 'cancelled', 'rejected'].includes(s) ? false : 5000;
    },
  });
  const order = q.data;

  // Returning from Konnect: reconcile the payment state.
  useEffect(() => {
    if (params.payment && order?.paymentId) {
      void endpoints.payment(order.paymentId, token).finally(() => void q.refetch());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.payment, order?.paymentId]);

  // "Ready" → haptic + local notification (signed-in customers also get a server push).
  useEffect(() => {
    const s = order?.status ?? null;
    if (prevStatus.current && s === 'ready' && prevStatus.current !== 'ready') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (!isSignedIn && Platform.OS !== 'web') {
        void Notifications.scheduleNotificationAsync({
          content: {
            title: t('order.status.ready'),
            body: order?.type === 'pickup' ? t('order.readyPickup') : t('order.readyDineIn'),
            data: { orderId: id },
          },
          trigger: null,
        }).catch(() => undefined);
      }
    }
    prevStatus.current = s;
  }, [order?.status, order?.type, id, isSignedIn, t]);

  if (!order) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, padding: spacing.lg, gap: spacing.md }}>
        {q.isError ? (
          isApiError(q.error) && q.error.status === 404 ? (
            <EmptyState icon="receipt-outline" title={t('errors.notFound')} />
          ) : (
            <ErrorState onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <Skeleton height={120} rounded={radius.lg} />
            <Skeleton height={200} rounded={radius.lg} />
          </>
        )}
      </View>
    );
  }

  const failed = order.status === 'cancelled' || order.status === 'rejected';
  const stepIndex = STEPS.indexOf(order.status);
  const canCancel = (ORDER_CUSTOMER_CANCELLABLE as readonly string[]).includes(order.status);
  const needsPayment = order.paymentMethod === 'konnect' && order.paymentStatus === 'pending' && !!order.paymentId && !failed;

  const cancel = () =>
    Alert.alert(t('order.cancel'), undefined, [
      { text: t('common.no'), style: 'cancel' },
      {
        text: t('common.yes'),
        style: 'destructive',
        onPress: () => void endpoints.cancelOrder(id, token).then((o) => qc.setQueryData(key, o)).catch(() => Alert.alert(t('errors.generic'))),
      },
    ]);

  const pay = async () => {
    if (!order.paymentId) return;
    setPaying(true);
    try {
      await payOrder({ id, paymentId: order.paymentId }, token);
    } catch {
      Alert.alert(t('errors.generic'));
    } finally {
      setPaying(false);
      void q.refetch();
    }
  };

  const orderAgain = async () => {
    setReordering(true);
    try {
      const plan = await endpoints.reorder(id, token);
      if (plan.lines.length === 0) {
        setNotOrderable(plan.changes);
        return;
      }
      cartStore.set(cartFromReorder(plan, locale));
      router.push('/cart');
    } catch (e) {
      Alert.alert(isApiError(e) && e.code === 'ORDERING_DISABLED' ? t('errors.orderingDisabled') : t('errors.generic'));
    } finally {
      setReordering(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.primary} />}
    >
      <Card style={{ gap: spacing.sm, alignItems: 'center' }}>
        <Text variant="label">{order.venueName}</Text>
        <Text variant="title" testID="order-number">
          {t('order.number', { number: order.number })}
        </Text>
        <View testID="order-status" accessibilityLiveRegion="polite" accessibilityLabel={t(`order.status.${order.status}`)}>
          <Pill
            label={t(`order.status.${order.status}`)}
            tone={failed ? 'danger' : order.status === 'ready' || order.status === 'served' ? 'success' : 'info'}
            icon={failed ? 'close-circle' : order.status === 'ready' ? 'checkmark-circle' : 'time'}
          />
        </View>
        {needsPayment && order.status === 'pending' ? (
          <Text weight="700" center testID="order-payment-required">
            {t('ordering.status.paymentRequired')}
          </Text>
        ) : null}
        {order.status === 'ready' ? (
          <Text weight="700" center color={colors.success}>
            {order.type === 'pickup' ? t('order.readyPickup') : t('order.readyDineIn')}
          </Text>
        ) : null}
        {order.rejectReason ? <Text center color={colors.destructive}>{t('order.rejectedReason', { reason: order.rejectReason })}</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <View style={[styles.liveDot, { backgroundColor: stream === 'live' ? colors.success : colors.warning }]} />
          <Text variant="caption">{t('order.liveUpdates')}</Text>
        </View>
      </Card>

      {!failed ? (
        <View style={styles.steps} accessibilityRole="progressbar">
          {STEPS.map((s, i) => {
            const done = i <= stepIndex;
            return (
              <View key={s} style={styles.step}>
                <View style={[styles.stepDot, done && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                  {done ? <Icon name="checkmark" size={14} color="#fff" /> : null}
                </View>
                <Text style={{ fontSize: 11, fontWeight: done ? '700' : '500', textAlign: 'center' }} color={done ? colors.foreground : colors.mutedForeground}>
                  {t(`order.status.${s}`)}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      <Card style={{ gap: spacing.sm }}>
        <Text weight="700">
          {order.type === 'dine_in' && order.table ? tableLabel(t, order.table) : t('order.type.pickup')}
          {order.pickupAt ? ` · ${timeText(order.pickupAt, locale)}` : ''}
        </Text>
        <Text variant="caption">{t('order.placedAt', { time: timeText(order.createdAt, locale) })}</Text>
        {order.items.map((it) => (
          <View key={it.id} style={[styles.item, it.unavailable && { opacity: 0.5 }]}>
            <Text weight="700">{it.qty}×</Text>
            <View style={{ flex: 1 }}>
              <Text style={it.unavailable ? { textDecorationLine: 'line-through' } : undefined}>{orderItemName(it, locale)}</Text>
              {it.options.length ? <Text variant="caption">{it.options.map((o) => orderOptionName(o, locale)).join(' · ')}</Text> : null}
              {it.note ? <Text variant="caption">“{it.note}”</Text> : null}
            </View>
            <Text>{money(it.unitMillimes * it.qty, locale)}</Text>
          </View>
        ))}
        <View style={styles.totalRow}>
          <Text weight="800" style={{ flex: 1 }}>
            {t('common.total')}
          </Text>
          <Text weight="800" testID="order-total">
            {money(order.totalMillimes, locale)}
          </Text>
        </View>
        <Text variant="caption">
          {order.paymentStatus === 'paid'
            ? t('order.paid')
            : order.paymentStatus === 'failed'
              ? t('order.paymentFailed')
              : order.paymentMethod === 'cash'
                ? t('order.payAtCounter')
                : t('order.paymentPending')}
        </Text>
        {(order.refundDueMillimes ?? 0) > 0 && order.paymentStatus === 'paid' ? (
          <Text variant="caption" testID="order-refund-due">
            {t('order.refundDue', { amount: money(order.refundDueMillimes ?? 0, locale) })}
          </Text>
        ) : null}
      </Card>

      {needsPayment ? <Button icon="card-outline" label={t('mobile.payNow')} loading={paying} onPress={() => void pay()} size="lg" /> : null}
      {canCancel ? <Button testID="cancel-order" label={t('order.cancel')} variant="outline" onPress={cancel} /> : null}
      {notOrderable ? (
        <Card style={{ gap: spacing.xs }} testID="reorder-none">
          <Text weight="700">{t('order.reorderNone')}</Text>
          {notOrderable.map((c, i) => (
            <Text key={i}>• {reorderChangeText(c, locale)}</Text>
          ))}
        </Card>
      ) : null}
      {failed || order.status === 'served' ? (
        <Button testID="order-again" icon="refresh-outline" label={t('order.reorder')} loading={reordering} onPress={() => void orderAgain()} size="lg" />
      ) : null}
      <Button label={t('mobile.backToMenu')} variant="ghost" onPress={() => router.push(`/venue/${order.venueSlug}` as Href)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  steps: { flexDirection: 'row', justifyContent: 'space-between' },
  step: { flex: 1, alignItems: 'center', gap: 4 },
  stepDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  item: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  totalRow: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingTop: spacing.sm },
});
