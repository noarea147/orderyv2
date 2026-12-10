import { VenueCardSkeleton } from '@/components/web/venue-card';

export default function ExploreLoading() {
  return (
    <div className="container grid gap-6 py-6 lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,1fr)]" aria-busy="true">
      <div className="hidden space-y-3 lg:block">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-10 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
      <div className="grid gap-4">
        {Array.from({ length: 5 }, (_, i) => (
          <VenueCardSkeleton key={i} layout="row" />
        ))}
      </div>
      <div className="hidden h-[70dvh] animate-pulse rounded-2xl bg-muted lg:block" />
    </div>
  );
}
