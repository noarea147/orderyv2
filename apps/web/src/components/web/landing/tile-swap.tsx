/**
 * Animated physical-menu board for the landing page. The tiles and the swap list come from the real
 * `priceToTiles` / `swapGuideDiff` of `@ordery/shared`, so the illustration is exactly what the Swap
 * Guide tells an owner. Pure CSS animation (no JS), static under `prefers-reduced-motion`.
 */
import { computeSlotWidth, priceToTiles, swapGuideDiff } from '@ordery/shared';
import { cn } from '@ordery/ui';
import styles from './tile-swap.module.css';

export interface TileSwapRow {
  name: string;
  oldMillimes: number;
  newMillimes: number;
}

export interface TileSwapProps {
  rows: TileSwapRow[];
  /** "DT" or "د.ت" printed after each slot. */
  currency: string;
  title: string;
  /** Formats one swap line: position (1-based tile), removed and added digit ('' = blank tile). */
  swapLabel: (swap: { position: number; remove: string; add: string; item: string }) => string;
  guideTitle: string;
}

function Tile({ old, next, delay }: { old: string; next: string; delay: number }) {
  if (old === ',') return <span className={styles.comma}>,</span>;
  const changed = old !== next;
  const cls = (c: string) => cn(styles.tile, c === '_' && styles.blank);
  if (!changed) {
    return (
      <span className={cls(old)} aria-hidden="true">
        {old === '_' ? '' : old}
      </span>
    );
  }
  const style = { animationDelay: `${delay}s` };
  return (
    <span className={cn(styles.tile, styles.changed)} style={style} aria-hidden="true">
      <span className={cn(styles.face, styles.old, old === '_' && styles.blank)} style={style}>
        {old === '_' ? '' : old}
      </span>
      <span className={cn(styles.face, styles.new)} style={style}>
        {next === '_' ? '' : next}
      </span>
    </span>
  );
}

export function TileSwap({ rows, currency, title, swapLabel, guideTitle }: TileSwapProps) {
  const width = computeSlotWidth(
    rows.flatMap((r) => [r.oldMillimes, r.newMillimes]),
    'full',
  );
  const diffs = rows.map((row) => {
    const oldTiles = priceToTiles(row.oldMillimes, 'full', width);
    return { row, oldTiles, diff: swapGuideDiff(oldTiles, row.newMillimes, 'full', width) };
  });
  return (
    <div className="grid gap-5 md:grid-cols-[1.3fr_1fr] md:items-center">
      <figure className={cn(styles.board, 'rounded-2xl p-5 text-[#f3ebdc] sm:p-7')} aria-label={title}>
        <figcaption className="mb-4 text-center font-display text-lg font-bold uppercase tracking-[0.2em] text-[#f3ebdc]/90">
          {title}
        </figcaption>
        <ul className="space-y-4">
          {diffs.map(({ row, oldTiles, diff }, rowIndex) => {
            let changedIndex = 0;
            return (
              <li key={row.name} className="flex items-end justify-between gap-3 border-b border-dashed border-white/15 pb-3 last:border-0">
                <span className="text-base font-semibold sm:text-lg">{row.name}</span>
                <span className="flex items-end gap-1.5">
                  <span className={styles.slot}>
                    {[...oldTiles].map((char, i) => {
                      const next = diff.newTiles[i] ?? char;
                      const delay = char !== next ? rowIndex * 0.9 + changedIndex++ * 0.35 : 0;
                      return <Tile key={i} old={char} next={next} delay={delay} />;
                    })}
                  </span>
                  <span className="pb-0.5 text-sm font-bold">{currency}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </figure>
      <div className="rounded-2xl border bg-card p-5 shadow-soft">
        <p className="mb-3 font-display font-bold">{guideTitle}</p>
        <ol className="space-y-2 text-sm">
          {diffs.flatMap(({ row, diff }) =>
            diff.swaps.map((swap) => (
              <li key={`${row.name}-${swap.position}`} className="flex gap-2">
                <span className="mt-1 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                <span>
                  {swapLabel({
                    position: swap.position,
                    remove: swap.remove === '_' ? '' : swap.remove,
                    add: swap.add === '_' ? '' : swap.add,
                    item: row.name,
                  })}
                </span>
              </li>
            )),
          )}
        </ol>
      </div>
    </div>
  );
}
