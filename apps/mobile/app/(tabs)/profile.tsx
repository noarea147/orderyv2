import { LOCALES, type Locale } from '@ordery/shared';
import { useMutation } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isApiError } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Card, Chip, Divider } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { APP_URL, APP_VERSION } from '@/lib/config';
import { useLocale } from '@/lib/locale';
import { TAP, colors, spacing } from '@/theme';

const LANG_NAMES: Record<Locale, string> = { fr: 'Français', ar: 'العربية', en: 'English' };

function Row({ icon, label, onPress, testID, danger }: { icon: IconName; label: string; onPress: () => void; testID?: string; danger?: boolean }) {
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.muted }]}>
      <Icon name={icon} size={21} color={danger ? colors.destructive : colors.secondary} />
      <Text weight="600" style={{ flex: 1 }} color={danger ? colors.destructive : colors.foreground}>
        {label}
      </Text>
      <Icon name="chevron-forward" size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

export default function ProfileScreen() {
  const { t } = useTranslation();
  const { locale, setLocale } = useLocale();
  const { isSignedIn, me, signOut, forget, requireAuth } = useAuth();

  const del = useMutation({
    mutationFn: endpoints.deleteMe,
    onSuccess: async () => {
      await forget();
      Alert.alert(t('mobile.accountDeleted'));
    },
    onError: (e) => {
      const reason = isApiError(e) ? (e.details as { reason?: string } | undefined)?.reason : undefined;
      Alert.alert(reason === 'owns_business' ? t('publicApi.accountHasBusiness') : t('errors.generic'));
    },
  });

  const confirmDelete = () =>
    Alert.alert(t('profile.deleteAccount'), t('profile.deleteAccountConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: () => del.mutate() },
    ]);

  const go = (path: string, needsAuth = false) => {
    if (needsAuth && !requireAuth(path)) return;
    router.push(path as Href);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }}>
        <Text variant="title" accessibilityRole="header">
          {t('profile.title')}
        </Text>

        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={styles.avatar}>
            <Icon name="person" size={26} color={colors.primary} />
          </View>
          {isSignedIn ? (
            <View style={{ flex: 1 }}>
              <Text weight="800" style={{ fontSize: 18 }} testID="profile-name">
                {me?.name ?? '…'}
              </Text>
              <Text variant="caption">{me?.email ?? me?.phone ?? ''}</Text>
            </View>
          ) : (
            <View style={{ flex: 1, gap: spacing.sm }}>
              <Text weight="700">{t('profile.guestTitle')}</Text>
              <Button testID="profile-login" label={t('auth.login')} size="sm" onPress={() => router.push('/login' as Href)} />
            </View>
          )}
        </Card>

        <View style={{ gap: spacing.sm }}>
          <Text variant="label">{t('profile.language').toUpperCase()}</Text>
          <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
            {LOCALES.map((l) => (
              <Chip key={l} testID={`profile-lang-${l}`} label={LANG_NAMES[l]} selected={locale === l} onPress={() => void setLocale(l)} />
            ))}
          </View>
        </View>

        <Card style={{ padding: 0 }}>
          <Row icon="gift-outline" label="Fidélité" onPress={() => go("/loyalty", true)} />
          <Row icon="receipt-outline" label={t('profile.myOrders')} onPress={() => go('/orders')} testID="profile-orders" />
          <Divider />
          <Row icon="chatbubble-ellipses-outline" label={t('profile.myReviews')} onPress={() => go('/my-reviews', true)} />
          <Divider />
          <Row icon="notifications-outline" label={t('notifications.title')} onPress={() => go('/notifications', true)} />
          <Divider />
          <Row icon="options-outline" label={t('profile.notificationSettings')} onPress={() => go('/settings', true)} />
        </Card>

        <Card style={{ padding: 0 }}>
          <Row icon="storefront-outline" label={t('profile.ownACafe')} onPress={() => void WebBrowser.openBrowserAsync(`${APP_URL}/signup?as=business`)} testID="own-a-cafe" />
          <Divider />
          <Row icon="document-text-outline" label={t('profile.legal')} onPress={() => void WebBrowser.openBrowserAsync(`${APP_URL}/legal/privacy`)} />
        </Card>

        {isSignedIn ? (
          <Card style={{ padding: 0 }}>
            <Row icon="log-out-outline" label={t('profile.logout')} onPress={() => void signOut()} testID="logout" />
            <Divider />
            <Row icon="trash-outline" label={t('profile.deleteAccount')} onPress={confirmDelete} danger />
          </Card>
        ) : null}

        <Text variant="caption" center>
          {t('profile.version', { version: APP_VERSION })}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TAP + 8, paddingHorizontal: spacing.lg },
});
