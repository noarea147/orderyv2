import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { type Href, router, useIsFocused } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { resolveScan } from '@/lib/qr';
import { colors, radius, spacing } from '@/theme';

export default function ScanScreen() {
  const { t } = useTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const focused = useIsFocused();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef<{ data: string; at: number } | null>(null);

  const onScan = async (data: string) => {
    const now = Date.now();
    if (busy || (last.current && last.current.data === data && now - last.current.at < 3000)) return;
    last.current = { data, at: now };
    setBusy(true);
    setError(null);
    const res = await resolveScan(data);
    setBusy(false);
    if (res.kind === 'venue') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      router.push(`/venue/${res.slug}` as Href);
    } else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      setError(res.kind === 'invalid' ? t('scan.notOrdery') : t('scan.notFound'));
    }
  };

  if (!permission) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.center, { padding: spacing.xl, gap: spacing.md }]}>
        <View style={styles.bigIcon}>
          <Icon name="camera" size={40} color={colors.primary} />
        </View>
        <Text variant="heading" center>
          {t('scan.permissionTitle')}
        </Text>
        <Text center variant="caption" style={{ fontSize: 15 }}>
          {t('scan.permissionBody')}
        </Text>
        <Button
          testID="allow-camera"
          label={t('scan.allowCamera')}
          onPress={() => (permission.canAskAgain ? void requestPermission() : void Linking.openSettings())}
        />
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {focused ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={busy ? undefined : (r) => void onScan(r.data)}
        />
      ) : null}
      <SafeAreaView style={styles.overlay} pointerEvents="box-none">
        <View style={styles.hint}>
          <Text weight="800" style={{ color: '#fff', fontSize: 18 }} center>
            {t('scan.title')}
          </Text>
          <Text style={{ color: '#fff' }} center>
            {t('scan.hint')}
          </Text>
        </View>
        <View style={styles.frame} accessibilityElementsHidden>
          {busy ? <ActivityIndicator size="large" color="#fff" /> : null}
        </View>
        {error ? (
          <View style={styles.error} testID="scan-error" accessibilityLiveRegion="assertive">
            <Icon name="alert-circle" size={20} color={colors.destructive} />
            <Text style={{ flex: 1 }}>{error}</Text>
          </View>
        ) : (
          <View style={{ height: 56 }} />
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  bigIcon: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'space-between', padding: spacing.xl },
  hint: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.lg, padding: spacing.md, gap: 4 },
  frame: { width: 250, height: 250, borderRadius: radius.xl, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.md, alignSelf: 'stretch' },
});
