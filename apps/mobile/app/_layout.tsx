import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { type Locale } from '@ordery/shared';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { wireAnalytics } from '@/lib/analytics';
import { AuthProvider } from '@/lib/auth';
import { boot } from '@/lib/boot';
import { i18n } from '@/lib/i18n';
import { LocaleProvider } from '@/lib/locale';
import { LocationProvider } from '@/lib/location';
import { configureNotificationHandler } from '@/lib/push';
import { WEEK_MS, createQueryClient, persister, shouldPersistQuery, wireFocusManager } from '@/lib/query';
import { NotificationRouter } from '@/components/NotificationRouter';
import { colors } from '@/theme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = createQueryClient();

function AppStack({ onboarded }: { onboarded: boolean }) {
  const { t } = useTranslation();
  useEffect(() => {
    if (!onboarded) router.replace('/onboarding');
  }, [onboarded]);
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false, title: t('nav.home') }} />
      <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="venue/[slug]/index" options={{ headerShown: false, title: '' }} />
      <Stack.Screen
        name="venue/[slug]/item/[itemId]"
        options={{ presentation: 'modal', title: '' }}
      />
      <Stack.Screen name="venue/[slug]/review" options={{ presentation: 'modal', title: t('review.write') }} />
      <Stack.Screen name="search" options={{ title: t('search.title') }} />
      <Stack.Screen name="area" options={{ presentation: 'modal', title: t('home.chooseArea') }} />
      <Stack.Screen name="cart" options={{ title: t('cart.title') }} />
      <Stack.Screen name="order/[id]" options={{ title: t('order.trackTitle') }} />
      <Stack.Screen name="event/[id]" options={{ title: t('event.title') }} />
      <Stack.Screen name="login" options={{ presentation: 'modal', title: t('nav.login') }} />
      <Stack.Screen name="notifications" options={{ title: t('notifications.title') }} />
      <Stack.Screen name="orders" options={{ title: t('order.history') }} />
      <Stack.Screen name="my-reviews" options={{ title: t('review.mine') }} />
      <Stack.Screen name="settings" options={{ title: t('profile.notificationSettings') }} />
      <Stack.Screen name="q/[token]" options={{ headerShown: false }} />
      <Stack.Screen name="v/[slug]" options={{ headerShown: false }} />
      <Stack.Screen name="+not-found" options={{ title: '' }} />
    </Stack>
  );
}

export default function RootLayout() {
  const [state, setState] = useState<{ locale: Locale; onboarded: boolean } | null>(null);

  useEffect(() => {
    configureNotificationHandler();
    wireAnalytics();
    wireFocusManager();
    void boot()
      .then(setState)
      .catch(() => setState({ locale: 'fr', onboarded: true }))
      .finally(() => void SplashScreen.hideAsync().catch(() => undefined));
  }, []);

  if (!state) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{
            persister,
            maxAge: WEEK_MS,
            buster: 'v1',
            dehydrateOptions: {
              shouldDehydrateQuery: (q) => shouldPersistQuery(q.queryKey, q.state.status),
            },
          }}
        >
          <I18nextProvider i18n={i18n}>
            <LocaleProvider initial={state.locale}>
              <AuthProvider>
                <LocationProvider>
                  <StatusBar style="dark" />
                  <NotificationRouter />
                  <AppStack onboarded={state.onboarded} />
                </LocationProvider>
              </AuthProvider>
            </LocaleProvider>
          </I18nextProvider>
        </PersistQueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
