/**
 * Request-level helpers of the public API: response locale, analytics source and the viewer's
 * area (governorate / neighborhood) derived from explicit params or coarse coordinates.
 */
import {
  GOVERNORATES,
  NEIGHBORHOODS,
  findNeighborhood,
  getNeighborhoodBySlug,
  governorateName,
  haversineKm,
  isGovernorateCode,
  isLocale,
  localeFromAcceptLanguage,
  normalizeText,
  type GovernorateCode,
  type LatLng,
  type Locale,
  type NeighborhoodSuggestion,
} from '@ordery/shared';
import { LOCALE_COOKIE } from '@/i18n/config';
import type { AuthContext } from '../auth/context';

/** `?locale=` → `ordery_locale` cookie → signed-in user's locale → `Accept-Language` → `fr`. */
export function requestLocale(request: Request, auth?: AuthContext | null): Locale {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get('locale');
  if (isLocale(fromQuery)) return fromQuery;
  const cookie = request.headers.get('cookie') ?? '';
  const match = new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]+)`).exec(cookie);
  if (match && isLocale(match[1])) return match[1];
  if (auth?.user && isLocale(auth.user.locale)) return auth.user.locale;
  return localeFromAcceptLanguage(request.headers.get('accept-language'));
}

export type AnalyticsSourceCode = 'app' | 'web' | 'qr';

/** `?source=app|web|qr`, else `app` for bearer (mobile) callers and `web` otherwise. */
export function requestSource(request: Request): AnalyticsSourceCode {
  const value = new URL(request.url).searchParams.get('source');
  if (value === 'app' || value === 'web' || value === 'qr') return value;
  return request.headers.get('authorization')?.startsWith('Bearer ') ? 'app' : 'web';
}

export interface Area {
  governorate: GovernorateCode | null;
  /** Canonical display name (`Venue.neighborhood` value) when known. */
  neighborhood: string | null;
}

/** Radius within which coordinates are attributed to the nearest known neighborhood. */
const NEIGHBORHOOD_SNAP_KM = 2.5;
/** Beyond this distance from every governorate center the location is treated as unknown. */
const GOVERNORATE_SNAP_KM = 60;

/** Resolves a neighborhood given as display name or slug (optionally inside a governorate). */
export function resolveNeighborhood(
  input: string | null | undefined,
  governorate?: GovernorateCode | null,
): NeighborhoodSuggestion | undefined {
  if (!input) return undefined;
  if (governorate) {
    const found = findNeighborhood(governorate, input);
    if (found) return found;
  }
  const bySlug = getNeighborhoodBySlug(input.trim().toLowerCase());
  if (bySlug && (!governorate || bySlug.governorate === governorate)) return bySlug;
  const needle = normalizeText(input);
  return NEIGHBORHOODS.find(
    (h) => normalizeText(h.name) === needle && (!governorate || h.governorate === governorate),
  );
}

/** Area of a point: nearest neighborhood within 2.5 km, else nearest governorate center. */
export function areaOfPoint(point: LatLng): Area {
  let bestHood: NeighborhoodSuggestion | null = null;
  let bestHoodKm = Number.POSITIVE_INFINITY;
  for (const h of NEIGHBORHOODS) {
    const km = haversineKm(point, h);
    if (km < bestHoodKm) {
      bestHoodKm = km;
      bestHood = h;
    }
  }
  if (bestHood && bestHoodKm <= NEIGHBORHOOD_SNAP_KM) {
    return { governorate: bestHood.governorate, neighborhood: bestHood.name };
  }
  let bestGov: GovernorateCode | null = null;
  let bestGovKm = Number.POSITIVE_INFINITY;
  for (const g of GOVERNORATES) {
    const km = haversineKm(point, g);
    if (km < bestGovKm) {
      bestGovKm = km;
      bestGov = g.code;
    }
  }
  // The nearest neighborhood's governorate is more reliable than the nearest center when close.
  if (bestHood && bestHoodKm <= 15)
    return { governorate: bestHood.governorate, neighborhood: null };
  return { governorate: bestGovKm <= GOVERNORATE_SNAP_KM ? bestGov : null, neighborhood: null };
}

/** Explicit `governorate` / `neighborhood` params win over coordinates. */
export function resolveArea(input: {
  governorate?: string | null;
  neighborhood?: string | null;
  lat?: number | null;
  lng?: number | null;
}): Area {
  const gov = input.governorate && isGovernorateCode(input.governorate) ? input.governorate : null;
  if (input.neighborhood) {
    const hood = resolveNeighborhood(input.neighborhood, gov);
    if (hood) return { governorate: hood.governorate, neighborhood: hood.name };
    return { governorate: gov, neighborhood: input.neighborhood.trim() };
  }
  if (gov) return { governorate: gov, neighborhood: null };
  if (input.lat != null && input.lng != null)
    return areaOfPoint({ lat: input.lat, lng: input.lng });
  return { governorate: null, neighborhood: null };
}

/** Human label of an area in `locale` ("La Marsa", "Tunis", or `fallback`). */
export function areaLabel(area: Area, locale: Locale, fallback: string): string {
  if (area.neighborhood) {
    const hood = resolveNeighborhood(area.neighborhood, area.governorate);
    if (hood && locale === 'ar' && hood.nameAr) return hood.nameAr;
    return hood?.name ?? area.neighborhood;
  }
  if (area.governorate && isGovernorateCode(area.governorate))
    return governorateName(area.governorate, locale);
  return fallback;
}
