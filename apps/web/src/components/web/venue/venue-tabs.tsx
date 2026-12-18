'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@ordery/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { trackWeb } from '@/lib/web-analytics';

import type { VenueTab } from './tabs';

export interface VenueTabsProps {
  venueId: string;
  initialTab: VenueTab;
  tabs: { value: VenueTab; label: string; count?: number; content: ReactNode }[];
  label: string;
}

/**
 * Venue page tabs. Every panel is server-rendered and kept in the DOM (hidden when inactive) so the
 * menu, hours and reviews are indexable. Records `venue_view` once and `menu_view` the first time
 * the menu tab is shown; the active tab is mirrored in `?tab=` for shareable links.
 */
export function VenueTabs({ venueId, initialTab, tabs, label }: VenueTabsProps) {
  const [tab, setTab] = useState<VenueTab>(initialTab);
  const menuTracked = useRef(false);
  const viewTracked = useRef(false);

  useEffect(() => {
    if (viewTracked.current) return;
    viewTracked.current = true;
    trackWeb({ venueId, type: 'venue_view' });
  }, [venueId]);

  useEffect(() => {
    if (tab === 'menu' && !menuTracked.current) {
      menuTracked.current = true;
      trackWeb({ venueId, type: 'menu_view' });
    }
  }, [tab, venueId]);

  const change = (value: string) => {
    const next = value as VenueTab;
    setTab(next);
    const url = new URL(window.location.href);
    if (next === 'menu') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    window.history.replaceState(window.history.state, '', url);
  };

  return (
    <Tabs value={tab} onValueChange={change} className="w-full">
      <div className="sticky top-16 z-20 -mx-4 border-b bg-background/95 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:px-2">
        <TabsList aria-label={label} className="w-full justify-start bg-transparent p-0 sm:w-auto">
          {tabs.map((item) => (
            <TabsTrigger key={item.value} value={item.value}>
              {item.label}
              {item.count ? <span className="ltr-nums ms-1.5 text-xs text-muted-foreground">{item.count}</span> : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {tabs.map((item) => (
        <TabsContent
          key={item.value}
          value={item.value}
          forceMount
          className="mt-6 data-[state=inactive]:hidden"
        >
          {item.content}
        </TabsContent>
      ))}
    </Tabs>
  );
}
