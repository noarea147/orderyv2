import { useSyncExternalStore } from 'react';

import { getJson, setJson } from './storage';

export interface Store<T> {
  get: () => T;
  set: (next: T | ((prev: T) => T)) => void;
  subscribe: (listener: () => void) => () => void;
  /** Load the persisted value (no-op without a storage key). */
  hydrate: () => Promise<void>;
}

/** Minimal observable store, optionally persisted to AsyncStorage. */
export function createStore<T>(initial: T, storageKey?: string): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    get: () => state,
    set(next) {
      state = typeof next === 'function' ? (next as (prev: T) => T)(state) : next;
      emit();
      if (storageKey) void setJson(storageKey, state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async hydrate() {
      if (!storageKey) return;
      state = await getJson<T>(storageKey, state);
      emit();
    },
  };
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
