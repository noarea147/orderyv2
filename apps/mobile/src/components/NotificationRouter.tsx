import * as Notifications from 'expo-notifications';
import { type Href, router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

/** Push payload → screen (order status, new event, review reply). */
export function routeForPayload(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  if (typeof data.orderId === 'string') return `/order/${data.orderId}`;
  if (typeof data.eventId === 'string') return `/event/${data.eventId}`;
  if (typeof data.venueSlug === 'string') return `/venue/${data.venueSlug}`;
  return '/notifications';
}

/** Opens the right screen when the user taps a push notification. */
export function NotificationRouter() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const target = routeForPayload(
        response.notification.request.content.data as Record<string, unknown> | undefined,
      );
      if (target) router.push(target as Href);
    });
    return () => sub.remove();
  }, []);
  return null;
}
