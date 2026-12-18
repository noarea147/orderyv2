'use client';

import { cn } from '@ordery/ui';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';

export const ORDER_STEPS = ['template', 'content', 'style', 'material', 'kit', 'proof', 'shipping'] as const;
export type OrderStep = (typeof ORDER_STEPS)[number];

/** The 7 steps of the order flow (§8.3); the wizard covers 1–5, the order page 6–7. */
export function Stepper({
  current,
  onSelect,
  maxReachable,
}: {
  current: number;
  /** Lets the user jump back to a completed step. */
  onSelect?: (index: number) => void;
  maxReachable?: number;
}) {
  const t = useTranslations('physicalMenu.steps');
  return (
    <nav aria-label={t('label')} className="overflow-x-auto">
      <ol className="flex min-w-max items-center gap-1">
        {ORDER_STEPS.map((step, i) => {
          const done = i < current;
          const active = i === current;
          const clickable = !!onSelect && i <= (maxReachable ?? current) && i !== current;
          const content = (
            <>
              <span
                className={cn(
                  'ltr-nums inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold',
                  done && 'border-success bg-success text-success-foreground',
                  active && 'border-primary bg-primary text-primary-foreground',
                  !done && !active && 'border-border text-muted-foreground',
                )}
              >
                {done ? <Check aria-hidden className="size-3.5" /> : i + 1}
              </span>
              <span className={cn('text-sm', active ? 'font-bold' : 'text-muted-foreground')}>{t(step)}</span>
            </>
          );
          return (
            <li key={step} className="flex items-center gap-1" aria-current={active ? 'step' : undefined}>
              {clickable ? (
                <button
                  type="button"
                  onClick={() => onSelect?.(i)}
                  className="tap-target flex items-center gap-2 rounded-full px-2 py-1 hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {content}
                </button>
              ) : (
                <span className="flex items-center gap-2 px-2 py-1">{content}</span>
              )}
              {i < ORDER_STEPS.length - 1 ? <span aria-hidden className="h-px w-4 bg-border" /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
