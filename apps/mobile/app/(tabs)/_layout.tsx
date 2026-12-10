import { useQuery } from '@tanstack/react-query';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { endpoints } from '@/api/endpoints';
import { Icon, type IconName } from '@/components/Icon';
import { useAuth } from '@/lib/auth';
import { colors } from '@/theme';

function tabIcon(name: IconName, active: IconName) {
  return function TabIcon({ focused, color }: { focused: boolean; color: unknown }) {
    return <Icon name={focused ? active : name} size={24} color={String(color)} />;
  };
}

export default function TabsLayout() {
  const { t } = useTranslation();
  const { isSignedIn } = useAuth();
  const unread = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: endpoints.unreadCount,
    enabled: isSignedIn,
    refetchInterval: 60_000,
  });
  const badge = unread.data?.unread ? Math.min(unread.data.unread, 99) : undefined;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('nav.home'), tabBarIcon: tabIcon('home-outline', 'home'), tabBarButtonTestID: 'tab-home' }}
      />
      <Tabs.Screen
        name="map"
        options={{ title: t('nav.map'), tabBarIcon: tabIcon('map-outline', 'map'), tabBarButtonTestID: 'tab-map' }}
      />
      <Tabs.Screen
        name="scan"
        options={{
          title: t('nav.scan'),
          tabBarIcon: tabIcon('qr-code-outline', 'qr-code'),
          tabBarButtonTestID: 'tab-scan',
        }}
      />
      <Tabs.Screen
        name="favorites"
        options={{
          title: t('nav.favorites'),
          tabBarIcon: tabIcon('heart-outline', 'heart'),
          tabBarButtonTestID: 'tab-favorites',
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('nav.profile'),
          tabBarIcon: tabIcon('person-outline', 'person'),
          tabBarBadge: badge,
          tabBarButtonTestID: 'tab-profile',
        }}
      />
    </Tabs>
  );
}
