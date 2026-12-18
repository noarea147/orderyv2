'use client';

/**
 * Leaflet + OpenStreetMap map of the explore page (client only — load it with `next/dynamic`,
 * `ssr: false`). Pins are clustered with supercluster; boosted `map_pin` venues (`highlightedPin`)
 * are never clustered, drawn bigger and labelled "Sponsorisé". After the visitor pans or zooms, a
 * "Search this area" button returns the viewport as a `minLat,minLng,maxLat,maxLng` bbox.
 */
import { DEFAULT_MAP_CENTER, type VenueCard } from '@ordery/shared';
import { Button } from '@ordery/ui';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import Supercluster from 'supercluster';

export interface ExploreMapProps {
  venues: VenueCard[];
  selectedId: string | null;
  hoveredId?: string | null;
  onSelect: (id: string | null) => void;
  onSearchArea: (bbox: string) => void;
  /** Re-fit the map to the venues whenever this key changes (new search, not a "search this area"). */
  fitKey: string;
  userLocation?: { lat: number; lng: number } | null;
  labels: { searchArea: string; sponsored: string; mapLabel: string; recenter: string };
}

type PinProps = { id: string; name: string; rating: number; reviewCount: number };

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function pinIcon(venue: PinProps, state: { selected: boolean; hovered: boolean }): L.DivIcon {
  const active = state.selected || state.hovered;
  const label = venue.reviewCount > 0 ? venue.rating.toFixed(1) : '•';
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    html: `<span class="ordery-pin${active ? ' ordery-pin--active' : ''}">${escapeHtml(label)}</span>`,
  });
}

function boostedIcon(venue: PinProps, sponsored: string, active: boolean): L.DivIcon {
  const label = venue.reviewCount > 0 ? `★ ${venue.rating.toFixed(1)}` : '★';
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    html: `<span class="ordery-pin ordery-pin--boosted${active ? ' ordery-pin--active' : ''}">${escapeHtml(label)}<small>${escapeHtml(sponsored)}</small></span>`,
  });
}

function clusterIcon(count: number): L.DivIcon {
  const size = count < 10 ? 34 : count < 50 ? 42 : 50;
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    html: `<span class="ordery-cluster" style="width:${size}px;height:${size}px">${count}</span>`,
  });
}

export default function ExploreMap({
  venues,
  selectedId,
  hoveredId,
  onSelect,
  onSearchArea,
  fitKey,
  userLocation,
  labels,
}: ExploreMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const indexRef = useRef<Supercluster<PinProps> | null>(null);
  const programmaticMove = useRef(false);
  const [moved, setMoved] = useState(false);
  const stateRef = useRef({ selectedId, hoveredId, venues, onSelect, labels });
  stateRef.current = { selectedId, hoveredId, venues, onSelect, labels };

  const render = useCallback(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    const index = indexRef.current;
    if (!map || !layer || !index) return;
    const { selectedId: sel, hoveredId: hov, venues: list, onSelect: select, labels: text } = stateRef.current;
    layer.clearLayers();
    const b = map.getBounds();
    const zoom = Math.round(map.getZoom());
    const clusters = index.getClusters([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom);
    for (const feature of clusters) {
      const [lng, lat] = feature.geometry.coordinates as [number, number];
      const props = feature.properties as PinProps & { cluster?: boolean; point_count?: number; cluster_id?: number };
      if (props.cluster && props.cluster_id !== undefined) {
        const clusterId = props.cluster_id;
        const marker = L.marker([lat, lng], {
          icon: clusterIcon(props.point_count ?? 0),
          keyboard: true,
          title: String(props.point_count ?? ''),
        });
        marker.on('click', () => {
          const target = Math.min(index.getClusterExpansionZoom(clusterId), 18);
          map.flyTo([lat, lng], target, { duration: 0.4 });
        });
        layer.addLayer(marker);
      } else {
        const marker = L.marker([lat, lng], {
          icon: pinIcon(props, { selected: props.id === sel, hovered: props.id === hov }),
          keyboard: true,
          title: props.name,
          alt: props.name,
          zIndexOffset: props.id === sel || props.id === hov ? 1000 : 0,
        });
        marker.on('click', () => select(props.id));
        layer.addLayer(marker);
      }
    }
    // Boosted pins: always visible, on top, labelled.
    for (const venue of list) {
      if (!venue.highlightedPin) continue;
      const props = { id: venue.id, name: venue.name, rating: venue.avgRating, reviewCount: venue.reviewCount };
      const marker = L.marker([venue.lat, venue.lng], {
        icon: boostedIcon(props, text.sponsored, venue.id === sel || venue.id === hov),
        keyboard: true,
        title: `${venue.name} — ${text.sponsored}`,
        alt: `${venue.name} — ${text.sponsored}`,
        zIndexOffset: 2000,
      });
      marker.on('click', () => select(venue.id));
      layer.addLayer(marker);
    }
  }, []);

  // Map creation (once).
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [DEFAULT_MAP_CENTER.lat, DEFAULT_MAP_CENTER.lng],
      zoom: 12,
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('moveend', () => {
      render();
      if (programmaticMove.current) {
        programmaticMove.current = false;
        return;
      }
      setMoved(true);
    });
    map.on('click', () => stateRef.current.onSelect(null));
    mapRef.current = map;
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(containerRef.current);
    return () => {
      resize.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [render]);

  // New data → rebuild the cluster index.
  useEffect(() => {
    const index = new Supercluster<PinProps>({ radius: 56, maxZoom: 16 });
    index.load(
      venues
        .filter((v) => !v.highlightedPin)
        .map((v) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [v.lng, v.lat] },
          properties: { id: v.id, name: v.name, rating: v.avgRating, reviewCount: v.reviewCount },
        })),
    );
    indexRef.current = index;
    render();
  }, [venues, render]);

  // Selection / hover → restyle.
  useEffect(() => {
    render();
  }, [selectedId, hoveredId, render]);

  // New search → fit to the results.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const points = stateRef.current.venues.map((v) => L.latLng(v.lat, v.lng));
    if (userLocation) points.push(L.latLng(userLocation.lat, userLocation.lng));
    if (points.length === 0) return;
    programmaticMove.current = true;
    if (points.length === 1) map.setView(points[0]!, 15);
    else map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 15 });
    setMoved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new search re-fits the view
  }, [fitKey]);

  // Selected venue → make sure it is on screen.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId) return;
    const venue = stateRef.current.venues.find((v) => v.id === selectedId);
    if (venue && !map.getBounds().pad(-0.1).contains([venue.lat, venue.lng])) {
      programmaticMove.current = true;
      map.panTo([venue.lat, venue.lng]);
    }
  }, [selectedId]);

  // User location dot.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;
    const dot = L.circleMarker([userLocation.lat, userLocation.lng], {
      radius: 7,
      color: '#ffffff',
      weight: 3,
      fillColor: '#1d507c',
      fillOpacity: 1,
      interactive: false,
    }).addTo(map);
    return () => {
      dot.remove();
    };
  }, [userLocation]);

  const searchArea = () => {
    const map = mapRef.current;
    if (!map) return;
    const b = map.getBounds();
    const round = (n: number) => Math.round(n * 1000) / 1000;
    onSearchArea([b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(round).join(','));
    setMoved(false);
  };

  const recenter = () => {
    const map = mapRef.current;
    if (!map || !userLocation) return;
    map.setView([userLocation.lat, userLocation.lng], 14);
  };

  return (
    <div className="relative h-full w-full" dir="ltr">
      <div ref={containerRef} className="ordery-map h-full w-full" role="region" aria-label={labels.mapLabel} />
      {moved ? (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-[500] flex justify-center">
          <Button size="sm" className="pointer-events-auto shadow-lift" onClick={searchArea}>
            <Search className="size-4" aria-hidden="true" />
            {labels.searchArea}
          </Button>
        </div>
      ) : null}
      {userLocation ? (
        <Button
          size="icon-sm"
          variant="outline"
          className="absolute bottom-6 end-3 z-[500] bg-card shadow-soft"
          onClick={recenter}
          aria-label={labels.recenter}
        >
          <LocateFixed className="size-4" aria-hidden="true" />
        </Button>
      ) : null}
      <style>{MAP_CSS}</style>
    </div>
  );
}

const MAP_CSS = `
.ordery-map { background: hsl(var(--muted)); font-family: inherit; }
.ordery-pin {
  position: absolute; transform: translate(-50%, -100%);
  display: inline-flex; align-items: center; gap: 2px; white-space: nowrap;
  padding: 3px 8px; border-radius: 999px; font: 700 12px/1.2 var(--font-sans), sans-serif;
  background: hsl(var(--card)); color: hsl(var(--foreground));
  border: 1.5px solid hsl(var(--primary)); box-shadow: 0 2px 6px rgb(0 0 0 / 0.25);
  transition: transform .15s ease;
}
.ordery-pin::after {
  content: ''; position: absolute; left: 50%; bottom: -6px; transform: translateX(-50%);
  border: 5px solid transparent; border-top-color: hsl(var(--primary)); border-bottom: 0;
}
.ordery-pin--active { background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); transform: translate(-50%, -100%) scale(1.15); }
.ordery-pin--boosted {
  flex-direction: column; gap: 0; padding: 4px 10px; font-size: 13px;
  background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); border-color: hsl(var(--primary-foreground));
}
.ordery-pin--boosted small {
  font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em;
  background: hsl(var(--sponsored)); color: hsl(var(--sponsored-foreground)); border-radius: 999px; padding: 0 5px; margin-top: 1px;
}
.ordery-cluster {
  position: absolute; transform: translate(-50%, -50%); display: flex; align-items: center; justify-content: center;
  border-radius: 999px; font: 800 13px/1 var(--font-sans), sans-serif; color: hsl(var(--secondary-foreground));
  background: hsl(var(--secondary) / 0.92); border: 3px solid hsl(var(--card)); box-shadow: 0 2px 8px rgb(0 0 0 / 0.3);
}
.leaflet-marker-icon:focus-visible .ordery-pin, .leaflet-marker-icon:focus-visible .ordery-cluster { outline: 3px solid hsl(var(--ring)); outline-offset: 2px; }
`;
