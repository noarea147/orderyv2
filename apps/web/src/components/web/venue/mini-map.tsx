'use client';

import dynamic from 'next/dynamic';
import type { VenueMiniMapProps } from './venue-mini-map';

const VenueMiniMap = dynamic(() => import('./venue-mini-map'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-muted" aria-hidden="true" />,
});

/** Lazy (client-only) Leaflet mini map. */
export function MiniMap(props: VenueMiniMapProps) {
  return <VenueMiniMap {...props} />;
}
