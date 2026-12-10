/** Tabs of the venue page (plain module: importable from server and client components). */
export const VENUE_TABS = ['menu', 'info', 'events', 'reviews', 'photos'] as const;
export type VenueTab = (typeof VENUE_TABS)[number];
