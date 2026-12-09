'use client';

import { Star } from 'lucide-react';
import * as React from 'react';
import { cn } from '../cn';

const SIZES = { sm: 'size-4', md: 'size-5', lg: 'size-8' } as const;

export interface StarRatingProps {
  /** 0–5; decimals are shown as partially filled stars in read-only mode. */
  value: number;
  /** Makes it an input (radio group): arrow keys and click change the value. */
  onChange?: (value: number) => void;
  size?: keyof typeof SIZES;
  /** Accessible name. Read-only: e.g. "4,3 sur 5". Input: the question, e.g. "Note globale". */
  label: string;
  /** Per-star label for the input mode, e.g. `(n) => t('review.stars', { count: n })`. */
  starLabel?: (stars: number) => string;
  disabled?: boolean;
  className?: string;
}

function StarIcon({ fill, size }: { fill: number; size: keyof typeof SIZES }) {
  const pct = Math.round(Math.max(0, Math.min(1, fill)) * 100);
  return (
    <span className={cn('relative inline-block shrink-0', SIZES[size])} aria-hidden="true">
      <Star className={cn('absolute inset-0 text-input', SIZES[size])} strokeWidth={1.5} />
      <span className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: `${pct}%` }}>
        <Star className={cn('fill-star text-star', SIZES[size])} strokeWidth={1.5} />
      </span>
    </span>
  );
}

/** Star display (read-only) or 1–5 star input (`onChange` set). Stars fill from the start edge in RTL too. */
export function StarRating({
  value,
  onChange,
  size = 'md',
  label,
  starLabel = (n) => String(n),
  disabled = false,
  className,
}: StarRatingProps) {
  if (!onChange) {
    return (
      <span role="img" aria-label={label} className={cn('inline-flex items-center gap-0.5', className)}>
        {[0, 1, 2, 3, 4].map((i) => (
          <StarIcon key={i} fill={value - i} size={size} />
        ))}
      </span>
    );
  }

  const current = Math.round(value);
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
    let next: number | null = null;
    if (event.key === forward || event.key === 'ArrowUp') next = Math.min(5, Math.max(1, current + 1));
    else if (event.key === backward || event.key === 'ArrowDown') next = Math.max(1, current - 1);
    else if (event.key === 'Home') next = 1;
    else if (event.key === 'End') next = 5;
    if (next === null) return;
    event.preventDefault();
    onChange(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-star="${next}"]`)?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={cn('inline-flex items-center gap-1', className)}
      onKeyDown={onKeyDown}
    >
      {[1, 2, 3, 4, 5].map((stars) => {
        const checked = current === stars;
        return (
          <button
            key={stars}
            type="button"
            role="radio"
            data-star={stars}
            aria-checked={checked}
            aria-label={starLabel(stars)}
            disabled={disabled}
            tabIndex={checked || (current === 0 && stars === 1) ? 0 : -1}
            onClick={() => onChange(stars)}
            className="inline-flex min-h-11 min-w-9 items-center justify-center rounded-md transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-55"
          >
            <StarIcon fill={stars <= current ? 1 : 0} size={size} />
          </button>
        );
      })}
    </div>
  );
}
