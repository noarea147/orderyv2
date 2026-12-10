import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, View } from 'react-native';

import { endpoints } from '@/api/endpoints';
import { isApiError } from '@/api/client';
import type { ServiceRequestDto } from '@/api/types';
import { colors, radius, spacing } from '@/theme';

import { Button } from '../Button';
import { Icon } from '../Icon';
import { Text } from '../Text';

/** "Call the waiter" / "Request the bill" from a table QR context. Polls until a waiter acknowledges. */
export function ServiceButtons({ qrToken }: { qrToken: string }) {
  const { t } = useTranslation();
  const [request, setRequest] = useState<ServiceRequestDto | null>(null);

  const status = useQuery({
    queryKey: ['service-request', request?.id],
    queryFn: () => endpoints.serviceRequestStatus(request?.id as string, qrToken),
    enabled: !!request && request.status === 'open',
    refetchInterval: 5000,
  });
  const current = status.data ?? request;

  const send = useMutation({
    mutationFn: (body: { type: 'call_waiter' | 'bill'; paymentPreference?: 'cash' | 'card' }) =>
      endpoints.serviceRequest({ qrToken, ...body }),
    onSuccess: setRequest,
    onError: (e) => Alert.alert(isApiError(e) && e.code === 'RATE_LIMITED' ? t('errors.rateLimited') : t('errors.generic')),
  });

  const askBill = () =>
    Alert.alert(t('ordering.qr.payBy'), undefined, [
      { text: t('ordering.qr.cash'), onPress: () => send.mutate({ type: 'bill', paymentPreference: 'cash' }) },
      { text: t('ordering.qr.card'), onPress: () => send.mutate({ type: 'bill', paymentPreference: 'card' }) },
      { text: t('common.cancel'), style: 'cancel' },
    ]);

  return (
    <View style={{ gap: spacing.sm }}>
      <View style={styles.row}>
        <Button
          testID="call-waiter"
          icon="hand-left-outline"
          label={t('ordering.qr.callWaiter')}
          variant="outline"
          size="sm"
          loading={send.isPending && send.variables?.type === 'call_waiter'}
          onPress={() => send.mutate({ type: 'call_waiter' })}
          style={{ flex: 1 }}
        />
        <Button
          testID="request-bill"
          icon="receipt-outline"
          label={t('ordering.qr.requestBill')}
          variant="outline"
          size="sm"
          loading={send.isPending && send.variables?.type === 'bill'}
          onPress={askBill}
          style={{ flex: 1 }}
        />
      </View>
      {current ? (
        <View style={[styles.notice, current.status === 'acknowledged' && { backgroundColor: colors.successSoft }]} testID="service-status">
          <Icon name={current.status === 'acknowledged' ? 'checkmark-circle' : 'time-outline'} size={18} color={current.status === 'acknowledged' ? colors.success : colors.secondary} />
          <Text style={{ flex: 1, fontSize: 14 }}>
            {current.status === 'acknowledged'
              ? t('ordering.qr.serviceAck')
              : current.type === 'bill'
                ? t('ordering.qr.billRequested')
                : t('ordering.qr.waiterCalled')}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.secondarySoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
});
