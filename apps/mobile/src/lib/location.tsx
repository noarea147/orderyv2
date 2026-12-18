import { coarsenCoordinates, isInTunisia } from '@ordery/shared';
import * as Location from 'expo-location';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { STORAGE_KEYS, getJson, setJson } from './storage';

export interface Coords {
  lat: number;
  lng: number;
}

/** A manually chosen area (governorate / neighborhood). */
export interface ChosenArea {
  governorate: string;
  neighborhood: string | null;
  label: string;
  lat: number;
  lng: number;
}

export type PermissionState = 'unknown' | 'granted' | 'denied';

interface LocationValue {
  /** Coarse (≈1 km) device position — used only for queries, never stored server-side. */
  coords: Coords | null;
  permission: PermissionState;
  area: ChosenArea | null;
  /** Position used for distances: chosen area centre, else device position. */
  origin: Coords | null;
  requestPermission: () => Promise<boolean>;
  refresh: () => Promise<void>;
  setArea: (area: ChosenArea | null) => void;
}

const Ctx = createContext<LocationValue | null>(null);

async function readPosition(): Promise<Coords | null> {
  try {
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 });
    const pos =
      last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    const c = coarsenCoordinates({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    return c;
  } catch {
    return null;
  }
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const [coords, setCoords] = useState<Coords | null>(null);
  const [permission, setPermission] = useState<PermissionState>('unknown');
  const [area, setAreaState] = useState<ChosenArea | null>(null);

  const refresh = useCallback(async () => {
    const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
    if (!perm) return;
    setPermission(perm.granted ? 'granted' : perm.canAskAgain ? 'unknown' : 'denied');
    if (perm.granted) setCoords(await readPosition());
  }, []);

  useEffect(() => {
    void getJson<ChosenArea | null>(STORAGE_KEYS.area, null).then(setAreaState);
    void refresh();
  }, [refresh]);

  const requestPermission = useCallback(async () => {
    const res = await Location.requestForegroundPermissionsAsync().catch(() => null);
    const granted = !!res?.granted;
    setPermission(granted ? 'granted' : 'denied');
    if (granted) setCoords(await readPosition());
    return granted;
  }, []);

  const setArea = useCallback((next: ChosenArea | null) => {
    setAreaState(next);
    void setJson(STORAGE_KEYS.area, next);
  }, []);

  const value = useMemo<LocationValue>(() => {
    // Outside Tunisia (emulators default to California) the device position is useless.
    const usable = coords && isInTunisia(coords) ? coords : null;
    return {
      coords: usable,
      permission,
      area,
      origin: area ? { lat: area.lat, lng: area.lng } : usable,
      requestPermission,
      refresh,
      setArea,
    };
  }, [coords, permission, area, requestPermission, refresh, setArea]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocation(): LocationValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLocation outside LocationProvider');
  return v;
}

/** Query params for area-aware endpoints (`/home`, `/events`, `/venues`). */
export function areaQuery(loc: Pick<LocationValue, 'area' | 'coords'>): {
  lat?: number;
  lng?: number;
  governorate?: string;
  neighborhood?: string;
} {
  if (loc.area) {
    return {
      governorate: loc.area.governorate,
      neighborhood: loc.area.neighborhood ?? undefined,
      lat: loc.coords?.lat,
      lng: loc.coords?.lng,
    };
  }
  return loc.coords ? { lat: loc.coords.lat, lng: loc.coords.lng } : {};
}
