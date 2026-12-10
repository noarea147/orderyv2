'use client';

/** Leaflet part of `MapPinPicker` (client only: loaded with `next/dynamic`, `ssr: false`). */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

export interface PinMapProps {
  lat: number;
  lng: number;
  /** Bumped by the parent to recenter the map on the pin (e.g. after picking a neighborhood). */
  focusKey: number;
  label: string;
  onMove: (lat: number, lng: number) => void;
}

const PIN_HTML =
  '<span style="position:absolute;transform:translate(-50%,-100%);display:block;width:32px;height:32px;border-radius:50% 50% 50% 0;rotate:-45deg;background:hsl(var(--primary));border:3px solid #fff;box-shadow:0 2px 8px rgb(0 0 0/.35)"></span>';

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

export default function PinMap({ lat, lng, focusKey, label, onMove }: PinMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, { center: [lat, lng], zoom: 16, scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(instance);
    const pin = L.marker([lat, lng], {
      draggable: true,
      title: label,
      icon: L.divIcon({ className: '', iconSize: [0, 0], html: PIN_HTML }),
    }).addTo(instance);
    pin.on('dragend', () => {
      const p = pin.getLatLng();
      onMoveRef.current(round(p.lat), round(p.lng));
    });
    instance.on('click', (e: L.LeafletMouseEvent) => {
      pin.setLatLng(e.latlng);
      onMoveRef.current(round(e.latlng.lat), round(e.latlng.lng));
    });
    map.current = instance;
    marker.current = pin;
    return () => {
      instance.remove();
      map.current = null;
      marker.current = null;
    };
    // The map is created once; position changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    marker.current?.setLatLng([lat, lng]);
  }, [lat, lng]);

  useEffect(() => {
    if (focusKey > 0) map.current?.setView([lat, lng], 16);
    // Only an explicit focus request recenters (dragging the pin must not move the map).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  return (
    <div dir="ltr" className="size-full">
      <div ref={container} className="size-full bg-muted" />
    </div>
  );
}
