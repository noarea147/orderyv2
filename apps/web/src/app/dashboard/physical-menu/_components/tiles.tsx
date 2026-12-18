'use client';

import { cn } from '@ordery/ui';

export type TileTone = 'default' | 'remove' | 'add' | 'muted';

/**
 * A price slot drawn like the physical board: one box per digit tile, the printed comma and the
 * printed "DT" suffix. Positions are 1-based and count the comma (same as the Swap Guide).
 */
export function TileStrip({
  tiles,
  tone,
  size = 'md',
  suffix = 'DT',
  label,
  blankLabel,
}: {
  tiles: string;
  /** Tone per 1-based position. */
  tone?: (position: number) => TileTone;
  size?: 'sm' | 'md' | 'lg';
  suffix?: string | null;
  /** Accessible label of the whole slot (e.g. "4,500 DT"). */
  label?: string;
  blankLabel?: string;
}) {
  const box = {
    sm: 'h-7 w-5 text-sm',
    md: 'h-10 w-7 text-xl',
    lg: 'h-14 w-10 text-3xl',
  }[size];
  return (
    <span
      dir="ltr"
      role="img"
      aria-label={label ?? tiles.replaceAll('_', ' ')}
      className="inline-flex items-end gap-1 align-middle"
    >
      {[...tiles].map((ch, i) => {
        const position = i + 1;
        if (ch === ',') {
          return (
            <span key={position} aria-hidden className={cn('font-bold leading-none', size === 'lg' ? 'text-3xl' : 'text-xl')}>
              ,
            </span>
          );
        }
        const t = tone?.(position) ?? 'default';
        return (
          <span
            key={position}
            aria-hidden
            title={ch === '_' ? blankLabel : undefined}
            className={cn(
              'inline-flex items-center justify-center rounded-md border-2 font-mono font-extrabold tabular-nums leading-none shadow-sm transition-colors',
              box,
              t === 'default' && 'border-foreground/70 bg-foreground text-background',
              t === 'muted' && 'border-border bg-muted text-muted-foreground',
              t === 'remove' && 'border-dashed border-destructive bg-destructive/10 text-destructive line-through',
              t === 'add' && 'border-success bg-success text-success-foreground ring-2 ring-success/30 ring-offset-1',
              ch === '_' && t !== 'add' && t !== 'remove' && 'border-dashed bg-transparent text-transparent',
            )}
          >
            {ch === '_' ? '·' : ch}
          </span>
        );
      })}
      {suffix ? (
        <span aria-hidden className={cn('ms-1 font-semibold text-muted-foreground', size === 'lg' ? 'text-lg' : 'text-sm')}>
          {suffix}
        </span>
      ) : null}
    </span>
  );
}

/** A single tile (digit kit tables). */
export function Tile({ value, className }: { value: string; className?: string }) {
  return (
    <span
      dir="ltr"
      className={cn(
        'inline-flex h-9 w-7 items-center justify-center rounded-md border-2 font-mono text-lg font-extrabold leading-none',
        value === '_' ? 'border-dashed border-foreground/50 text-transparent' : 'border-foreground/70 bg-foreground text-background',
        className,
      )}
      aria-hidden
    >
      {value === '_' ? '·' : value}
    </span>
  );
}
