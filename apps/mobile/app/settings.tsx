import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, Platform, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { endpoints } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { Card, Divider } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { notificationsPermission, registerForPush } from '@/lib/push';
import { TAP, colors, spacing } from '@/theme';

type Prefs = { orders: boolean; events: boolean; replies: boolean };

export default function SettingsScreen() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const qc = useQueryClient();
  const [prefs, setPrefs] = useState<Prefs>(me?.notificationPrefs ?? { orders: true, events: true, replies: true });
  const [pushOn, setPushOn] = useState<boolean | null>(null);

  useEffect(() => {
    if (me) setPrefs(me.notificationPrefs);
  }, [me]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const read = () => void notificationsPermission().then((p) => setPushOn(p.granted)).catch(() => setPushOn(false));
    read();
    // Coming back from the system settings.
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      read();
      void registerForPush();
    });
    return () => sub.remove();
  }, []);

  const enablePush = async () => {
    const before = await notificationsPermission();
    // Declined for good: the system no longer shows its question, only its settings can change it.
    if (!before.granted && !before.canAskAgain) return Linking.openSettings();
    await registerForPush(true);
    setPushOn((await notificationsPermission()).granted);
  };

  const save = useMutation({
    mutationFn: (next: Prefs) => endpoints.updateMe({ notificationPrefs: next }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['me'] }),
  });

  const toggle = (k: keyof Prefs, v: boolean) => {
    const next = { ...prefs, [k]: v };
    setPrefs(next);
    save.mutate(next);
  };

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }}>
      {pushOn === false ? (
        <Card style={{ gap: spacing.sm, backgroundColor: colors.accent }}>
          <Text>{t('mobile.pushOff')}</Text>
          <Button label={t('mobile.enablePush')} icon="notifications" onPress={() => void enablePush().catch(() => undefined)} />
        </Card>
      ) : null}
      <Card style={{ paddingVertical: 0 }}>
        {(
          [
            ['orders', 'profile.notifyOrders'],
            ['events', 'profile.notifyEvents'],
            ['replies', 'profile.notifyReplies'],
          ] as const
        ).map(([k, label], i) => (
          <View key={k}>
            {i ? <Divider /> : null}
            <View style={styles.row}>
              <Text weight="600" style={{ flex: 1 }}>
                {t(label)}
              </Text>
              <Switch value={prefs[k]} onValueChange={(v) => toggle(k, v)} trackColor={{ true: colors.primary, false: colors.border }} accessibilityLabel={t(label)} />
            </View>
          </View>
        ))}
      </Card>
      {save.isError ? <Text color={colors.destructive}>{t('errors.generic')}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', minHeight: TAP + 12 } });
