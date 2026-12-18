import { cn } from '@ordery/ui';
import type { BoostType } from './types';

/**
 * Tiny phone sketch of the customer app showing where a boost appears (the highlighted block).
 * Decorative: the text next to it carries the meaning.
 */
export function PlacementPreview({ type, active, sponsoredLabel }: { type: BoostType; active: boolean; sponsoredLabel: string }) {
  const hi = active ? 'bg-primary' : 'bg-primary/70';
  const block = 'rounded-sm bg-muted-foreground/20';
  return (
    <div aria-hidden className="mx-auto flex h-28 w-16 flex-col gap-1 rounded-xl border-2 border-foreground/20 bg-background p-1.5">
      <div className="h-1.5 w-8 self-center rounded-full bg-muted-foreground/20" />
      {type === 'map_pin' ? (
        <div className="relative flex-1 rounded-sm bg-success/15">
          <span className="absolute start-2 top-3 size-1.5 rounded-full bg-muted-foreground/50" />
          <span className="absolute end-3 top-8 size-1.5 rounded-full bg-muted-foreground/50" />
          <span className="absolute start-4 bottom-3 size-1.5 rounded-full bg-muted-foreground/50" />
          <span className={cn('absolute start-6 top-5 size-3.5 rounded-full ring-2 ring-background', hi)} />
        </div>
      ) : type === 'top_search' ? (
        <>
          <div className="h-2 rounded-full bg-muted-foreground/20" />
          <div className={cn('h-4 rounded-sm', hi)} />
          <div className={cn('h-4', block)} />
          <div className={cn('h-4', block)} />
          <div className={cn('h-4', block)} />
        </>
      ) : type === 'featured_home' ? (
        <>
          <div className="h-2 rounded-full bg-muted-foreground/20" />
          <div className="flex gap-0.5">
            <div className={cn('h-7 flex-[2] rounded-sm', hi)} />
            <div className={cn('h-7 flex-1', block)} />
          </div>
          <div className={cn('h-3', block)} />
          <div className={cn('h-3', block)} />
        </>
      ) : (
        <>
          <div className="h-2 rounded-full bg-muted-foreground/20" />
          <div className={cn('h-5', block)} />
          <div className="flex gap-0.5">
            <div className={cn('h-6 flex-1 rounded-sm', hi)} />
            <div className={cn('h-6 flex-1', block)} />
          </div>
          <div className={cn('h-3', block)} />
        </>
      )}
      <span className="sr-only">{sponsoredLabel}</span>
    </div>
  );
}
