/** Geography helpers: distances, privacy-preserving coordinate coarsening, formatting. */
import { TUNISIA_BOUNDS } from './constants/geography';

export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function haversineKm(a: LatLng, b: LatLng): number {
  return haversineMeters(a, b) / 1000;
}

/**
 * Rounds coordinates to 2 decimals (~1.1 km). Clients MUST coarsen the user's location before
 * sending it to the API (spec §12 privacy); the API coarsens again defensively.
 */
export function coarsenCoordinates<T extends LatLng>(point: T, decimals = 2): LatLng {
  const f = 10 ** decimals;
  return { lat: Math.round(point.lat * f) / f, lng: Math.round(point.lng * f) / f };
}

export function isValidLatLng(point: Partial<LatLng> | null | undefined): point is LatLng {
  return (
    !!point &&
    typeof point.lat === 'number' &&
    typeof point.lng === 'number' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lng >= -180 &&
    point.lng <= 180
  );
}

export function isInTunisia(point: LatLng): boolean {
  return (
    point.lat >= TUNISIA_BOUNDS.minLat &&
    point.lat <= TUNISIA_BOUNDS.maxLat &&
    point.lng >= TUNISIA_BOUNDS.minLng &&
    point.lng <= TUNISIA_BOUNDS.maxLng
  );
}

export interface BoundingBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/** Bounding box around a point — a cheap SQL prefilter before the exact Haversine check. */
export function boundingBox(center: LatLng, radiusKm: number): BoundingBox {
  const dLat = radiusKm / 111.32;
  const cos = Math.max(0.01, Math.cos(toRad(center.lat)));
  const dLng = radiusKm / (111.32 * cos);
  return {
    minLat: center.lat - dLat,
    maxLat: center.lat + dLat,
    minLng: center.lng - dLng,
    maxLng: center.lng + dLng,
  };
}

/** `350` → `"350 m"`, `1240` → `"1,2 km"` (fr/ar) or `"1.2 km"` (en), `14800` → `"15 km"`. */
export function formatDistance(meters: number, locale: string = 'fr'): string {
  if (!Number.isFinite(meters) || meters < 0) return '';
  const unitM = locale === 'ar' ? 'م' : 'm';
  const unitKm = locale === 'ar' ? 'كم' : 'km';
  if (meters < 950) return `${Math.max(10, Math.round(meters / 10) * 10)} ${unitM}`;
  const km = meters / 1000;
  if (km >= 10) return `${Math.round(km)} ${unitKm}`;
  const fixed = (Math.round(km * 10) / 10).toFixed(1);
  return `${locale === 'en' ? fixed : fixed.replace('.', ',')} ${unitKm}`;
}

/** Deep link for turn-by-turn directions (opens Google Maps or the platform's default handler). */
export function directionsUrl(
  dest: LatLng,
  provider: 'google' | 'waze' | 'apple' = 'google',
): string {
  const ll = `${dest.lat},${dest.lng}`;
  if (provider === 'waze') return `https://waze.com/ul?ll=${ll}&navigate=yes`;
  if (provider === 'apple') return `https://maps.apple.com/?daddr=${ll}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${ll}`;
}
