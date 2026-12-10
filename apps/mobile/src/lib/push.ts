import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { authToken } from '@/api/client';
import { endpoints } from '@/api/endpoints';

import { STORAGE_KEYS, getJson, setJson } from './storage';

let handlerSet = false;

/** Show notifications while the app is open (order "ready" banners). */
export function configureNotificationHandler(): void {
  if (handlerSet || Platform.OS === 'web') return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    void Notifications.setNotificationChannelAsync('default', {
      name: 'Tawla',
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#A5411D',
    });
    void Notifications.setNotificationChannelAsync('orders', {
      name: 'Orders',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#A5411D',
    });
  }
}

/**
 * Ask for permission and register the Expo push token with `POST /push-tokens`.
 * Silently skipped on simulators, on web, and when the user declines.
 */
export async function registerForPush(askPermission = false): Promise<string | null> {
  if (Platform.OS === 'web' || !Device.isDevice || !authToken()) return null;
  try {
    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    if (!granted && askPermission && current.canAskAgain) {
      granted = (await Notifications.requestPermissionsAsync()).granted;
    }
    if (!granted) return null;
    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
        ?.projectId ?? Constants.easConfig?.projectId;
    const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : {});
    await endpoints.registerPushToken(data, Platform.OS === 'ios' ? 'ios' : 'android');
    await setJson(STORAGE_KEYS.pushToken, data);
    return data;
  } catch (e) {
    console.warn('[push] registration failed', (e as Error).message);
    return null;
  }
}

export async function unregisterPush(): Promise<void> {
  const token = await getJson<string | null>(STORAGE_KEYS.pushToken, null);
  if (!token) return;
  await endpoints.removePushToken(token).catch(() => undefined);
  await setJson(STORAGE_KEYS.pushToken, null);
}

export function notificationsPermission(): Promise<Notifications.NotificationPermissionsStatus> {
  return Notifications.getPermissionsAsync();
}
