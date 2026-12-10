import { STORAGE_KEYS } from './storage';
import { createStore, useStore } from './store';

/** Orders placed from this device (guests track them with their access token). */
export interface LocalOrder {
  id: string;
  number: string;
  venueName: string;
  accessToken: string | null;
  createdAt: string;
}

export const localOrdersStore = createStore<LocalOrder[]>([], STORAGE_KEYS.guestOrders);

export function rememberOrder(o: LocalOrder): void {
  localOrdersStore.set((list) => [o, ...list.filter((x) => x.id !== o.id)].slice(0, 30));
}

export function tokenForOrder(id: string): string | null {
  return localOrdersStore.get().find((o) => o.id === id)?.accessToken ?? null;
}

export function useLocalOrders(): LocalOrder[] {
  return useStore(localOrdersStore);
}

export interface GuestInfo {
  name: string;
  phone: string;
}
export const guestStore = createStore<GuestInfo>({ name: '', phone: '' }, STORAGE_KEYS.guest);

/** 15-minute pickup slots from now + prep time (next 3 hours). */
export function pickupSlots(now: Date, prepMinutes: number, count = 12): Date[] {
  const step = 15 * 60_000;
  const earliest = now.getTime() + Math.max(prepMinutes, 5) * 60_000;
  const first = Math.ceil(earliest / step) * step;
  return Array.from({ length: count }, (_, i) => new Date(first + i * step));
}
