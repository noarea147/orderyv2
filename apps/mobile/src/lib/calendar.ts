import type { EventDto } from '@ordery/shared';
import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';

/**
 * Add an event to the phone calendar. Opens the system "new event" sheet (the user confirms there,
 * no permission needed); falls back to writing into a writable calendar after asking permission.
 */
export async function addEventToCalendar(event: EventDto): Promise<'added' | 'cancelled' | 'denied'> {
  const details = {
    title: event.title,
    startDate: new Date(event.startsAt),
    endDate: new Date(event.endsAt),
    location: `${event.venue.name}, ${event.venue.neighborhood}`,
    notes: event.description ?? undefined,
    timeZone: 'Africa/Tunis',
  };
  if (Platform.OS === 'web') return 'denied';
  try {
    const res = await Calendar.createEventInCalendarAsync(details);
    return res.action === 'canceled' ? 'cancelled' : 'added';
  } catch {
    const perm = await Calendar.requestCalendarPermissionsAsync();
    if (!perm.granted) return 'denied';
    const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    const target =
      calendars.find((c) => c.allowsModifications && c.isPrimary) ??
      calendars.find((c) => c.allowsModifications);
    if (!target) return 'denied';
    await Calendar.createEventAsync(target.id, details);
    return 'added';
  }
}
