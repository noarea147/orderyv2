'use client';

/** Small non-interactive-by-default OpenStreetMap of one venue (client only, see `MiniMap`). */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

export interface VenueMiniMapProps {
  lat: number;
  lng: number;
  label: string;
}

export default function VenueMiniMap({ lat, lng, label }: VenueMiniMapProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const map = L.map(ref.current, {
      center: [lat, lng],
      zoom: 16,
      scrollWheelZoom: false,
      dragging: !L.Browser.mobile,
      attributionControl: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    L.marker([lat, lng], {
      title: label,
      keyboard: false,
      icon: L.divIcon({
        className: '',
        iconSize: [0, 0],
        html: '<span style="position:absolute;transform:translate(-50%,-100%);display:block;width:28px;height:28px;border-radius:50% 50% 50% 0;rotate:-45deg;background:hsl(var(--primary));border:3px solid #fff;box-shadow:0 2px 6px rgb(0 0 0/.3)"></span>',
      }),
    }).addTo(map);
    return () => {
      map.remove();
    };
  }, [lat, lng, label]);
  return (
    <div dir="ltr" className="h-full w-full">
      <div ref={ref} className="h-full w-full bg-muted" role="img" aria-label={label} />
    </div>
  );
}
