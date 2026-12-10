import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient, focusManager } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

import { isApiError } from '@/api/client';

import { STORAGE_KEYS } from './storage';

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: WEEK_MS,
        retry: (count, error) => {
          if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
          return count < 2;
        },
        networkMode: 'offlineFirst',
      },
      mutations: { networkMode: 'online' },
    },
  });
}

/** Offline cache: the last viewed venues / menus / home feed survive restarts (7 days). */
export const persister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: STORAGE_KEYS.queryCache,
  throttleTime: 2000,
});

const PERSISTED_ROOTS = new Set(['home', 'venue', 'menu', 'venueEvents', 'event']);

export function shouldPersistQuery(queryKey: readonly unknown[], status: string): boolean {
  return status === 'success' && PERSISTED_ROOTS.has(String(queryKey[0]));
}

let focusWired = false;
export function wireFocusManager(): void {
  if (focusWired || Platform.OS === 'web') return;
  focusWired = true;
  AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
}
