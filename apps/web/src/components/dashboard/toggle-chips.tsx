'use client';

import { cn } from '@ordery/ui';
import { Check } from 'lucide-react';

export interface ToggleChipsProps<T extends string> {
  options: readonly { value: T; label: string }[];
  value: readonly T[];
  onChange: (value: T[]) => void;
  /** Maximum number of selected chips (further chips are disabled). */
  max?: number;
  /** Accessible name of the group. */
  label: string;
  className?: string;
}

/** Multi-select as toggle chips (`aria-pressed` buttons): venue types, amenities, tags, allergens… */
export function ToggleChips<T extends string>({ options, value, onChange, max, label, className }: ToggleChipsProps<T>) {
  const selected = new Set(value);
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-2', className)}>
      {options.map((option) => {
        const on = selected.has(option.value);
        const blocked = !on && max !== undefined && selected.size >= max;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            disabled={blocked}
            onClick={() =>
              onChange(on ? value.filter((v) => v !== option.value) : [...value, option.value])
            }
            className={cn(
              'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
              on
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-input bg-card text-foreground hover:bg-muted',
            )}
          >
            {on ? <Check className="size-3.5" aria-hidden="true" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
