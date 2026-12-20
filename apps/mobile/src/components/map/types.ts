import type { VenueCard } from '@ordery/shared';

export interface MapRegion {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

export interface VenueMapProps {
  venues: VenueCard[];
  initialRegion: MapRegion;
  recenterTarget?: { lat: number; lng: number };
  selectedId?: string | null;
  onSelect: (venue: VenueCard | null) => void;
  /** Called when the user stops moving the map. */
  onRegionChange?: (region: MapRegion) => void;
  showsUserLocation?: boolean;
  testID?: string;
}

/** `minLat,minLng,maxLat,maxLng` (shared bbox order) for `GET /venues?bbox=`. */
export function regionToBbox(r: MapRegion): string {
  const minLat = r.latitude - r.latitudeDelta / 2;
  const maxLat = r.latitude + r.latitudeDelta / 2;
  const minLng = r.longitude - r.longitudeDelta / 2;
  const maxLng = r.longitude + r.longitudeDelta / 2;
  return [minLat, minLng, maxLat, maxLng].map((n) => n.toFixed(4)).join(',');
}

export function regionAround(lat: number, lng: number, delta = 0.06): MapRegion {
  return { latitude: lat, longitude: lng, latitudeDelta: delta, longitudeDelta: delta };
}
