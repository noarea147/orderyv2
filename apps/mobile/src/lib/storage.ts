import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Keys used by the app (AsyncStorage unless noted). */
export const STORAGE_KEYS = {
  token: 'tawla.token', // SecureStore on native
  locale: 'tawla.locale',
  onboarded: 'tawla.onboarded',
  area: 'tawla.area',
  cart: 'tawla.cart',
  table: 'tawla.table',
  recentSearches: 'tawla.recentSearches',
  guest: 'tawla.guest',
  guestOrders: 'tawla.guestOrders',
  pushToken: 'tawla.pushToken',
  queryCache: 'tawla.queryCache',
} as const;

export async function getJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function setJson(key: string, value: unknown): Promise<void> {
  try {
    if (value === undefined || value === null) await AsyncStorage.removeItem(key);
    else await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full / unavailable: the app keeps working in memory
  }
}

/** Secrets (the bearer token): Keychain / Keystore on device, AsyncStorage on web. */
export const secure = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') return AsyncStorage.getItem(key);
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string | null): Promise<void> {
    if (Platform.OS === 'web') {
      if (value) await AsyncStorage.setItem(key, value);
      else await AsyncStorage.removeItem(key);
      return;
    }
    if (value) await SecureStore.setItemAsync(key, value);
    else await SecureStore.deleteItemAsync(key);
  },
};
