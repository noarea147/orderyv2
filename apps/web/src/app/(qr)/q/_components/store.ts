'use client';

/**
 * Client-side state of the QR web menu, persisted in localStorage per venue:
 * - the cart (prices here are display estimates; the server recomputes everything),
 * - the orders placed from this device (so a guest can find the tracking page again),
 * - small UI flags ("Get the app" banner dismissed).
 */
import { idempotencySlotFor, readableTextOn, type IdempotencySlot } from '@ordery/shared';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

export interface CartLine {
  /** itemId + variant + options + note: identical choices merge into one line. */
  key: string;
  itemId: string;
  variantId: string | null;
  optionIds: string[];
  qty: number;
  note: string | null;
  /** Display data captured when added (localized name, "Grand · Lait d'avoine"). */
  name: string;
  detail: string;
  unitMillimes: number;
}

export interface DeviceOrder {
  id: string;
  token: string;
  number: string;
  at: string;
}

const listeners = new Set<() => void>();
function emit() {
  for (const l of listeners) l();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = () => listener();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function read<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode / quota: the cart simply does not persist
  }
  emit();
}

/** localStorage value as a React store (stable snapshot per raw string). */
function useStored<T>(key: string, fallback: T): [T, (value: T | null) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const value = useMemo<T>(() => {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw]);
  const set = useCallback((next: T | null) => write(key, next), [key]);
  return [value, set];
}

export function lineKey(itemId: string, variantId: string | null, optionIds: string[], note: string | null) {
  return [itemId, variantId ?? '', [...optionIds].sort().join('+'), (note ?? '').trim().toLowerCase()].join('|');
}

const EMPTY: CartLine[] = [];

export function useCart(venueId: string) {
  const key = `ordery.cart.${venueId}`;
  const [lines, setLines] = useStored<CartLine[]>(key, EMPTY);

  const add = useCallback(
    (line: Omit<CartLine, 'key'>) => {
      const k = lineKey(line.itemId, line.variantId, line.optionIds, line.note);
      const current = read<CartLine[]>(key, []);
      const existing = current.find((l) => l.key === k);
      const next = existing
        ? current.map((l) => (l.key === k ? { ...l, qty: Math.min(20, l.qty + line.qty) } : l))
        : [...current, { ...line, key: k }];
      setLines(next);
    },
    [key, setLines],
  );
  const setQty = useCallback(
    (k: string, qty: number) => {
      const current = read<CartLine[]>(key, []);
      setLines(qty <= 0 ? current.filter((l) => l.key !== k) : current.map((l) => (l.key === k ? { ...l, qty: Math.min(20, qty) } : l)));
    },
    [key, setLines],
  );
  const replace = useCallback((next: CartLine[]) => setLines(next.length ? next : null), [setLines]);
  const clear = useCallback(() => setLines(null), [setLines]);

  const count = lines.reduce((n, l) => n + l.qty, 0);
  const totalMillimes = lines.reduce((n, l) => n + l.unitMillimes * l.qty, 0);
  return { lines, add, setQty, replace, clear, count, totalMillimes };
}

export function useDeviceOrders(venueId: string) {
  const key = `ordery.orders.${venueId}`;
  const [orders, setOrders] = useStored<DeviceOrder[]>(key, []);
  const remember = useCallback(
    (order: DeviceOrder) => {
      const current = read<DeviceOrder[]>(key, []).filter((o) => o.id !== order.id);
      setOrders([order, ...current].slice(0, 10));
    },
    [key, setOrders],
  );
  return { orders, remember };
}

export function useFlag(name: string): [boolean, () => void] {
  const [value, setValue] = useStored<boolean>(`ordery.flag.${name}`, false);
  return [value, useCallback(() => setValue(true), [setValue])];
}

/** Stable per-checkout idempotency key: kept until the order succeeds, so retries never duplicate. */
export function useIdempotencyKey(venueId: string) {
  const storageKey = `ordery.idem.${venueId}`;
  /** Key for this request body: the same for an identical retry, a new one once the body changed. */
  const get = useCallback(
    (body: unknown) => {
      const stored = read<IdempotencySlot | string | null>(storageKey, null);
      const slot = idempotencySlotFor(typeof stored === 'object' ? stored : null, body, () => `qr-${crypto.randomUUID()}`);
      if (slot !== stored) write(storageKey, slot);
      return slot.key;
    },
    [storageKey],
  );
  const reset = useCallback(() => write(storageKey, null), [storageKey]);
  return { get, reset };
}

/** Ticks every `ms` (elapsed times, pickup slots). */
export function useTick(ms: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return tick;
}

/** Readable text color (#fff or near-black) on a background color: whichever contrasts more (WCAG). */
export function contrastOn(hex: string): string {
  return readableTextOn(hex);
}
