'use client';

import { Badge, Card, CardContent, CardHeader, CardTitle, cn } from '@ordery/ui';
import { CheckCircle2, Circle, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ChecklistDto } from './types';

/** Profile completeness: score bar + the checklist (required first), each item linking to its fix. */
export function ChecklistCard({
  checklist,
  title,
  linkItems = true,
  className,
}: {
  checklist: ChecklistDto;
  title?: string;
  linkItems?: boolean;
  className?: string;
}) {
  const t = useTranslations('dashboard');
  const tg = useTranslations();
  const items = [...checklist.items].sort(
    (a, b) => Number(a.done) - Number(b.done) || Number(b.required) - Number(a.required),
  );
  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{title ?? t('home.completeness')}</CardTitle>
          <span className="ltr-nums text-sm font-bold">{checklist.score}%</span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={checklist.score}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t('home.completeness')}
        >
          <div
            className={cn('h-full rounded-full', checklist.score === 100 ? 'bg-success' : 'bg-primary')}
            style={{ width: `${checklist.score}%` }}
          />
        </div>
      </CardHeader>
      <CardContent>
        <ul className="space-y-1">
          {items.map((item) => {
            const content = (
              <>
                {item.done ? (
                  <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden="true" />
                ) : (
                  <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                )}
                <span className={cn('flex-1', item.done && 'text-muted-foreground line-through')}>
                  {tg(item.labelKey as 'bizApi.checklist.profile')}
                </span>
                {!item.done && item.required ? <Badge variant="warning">{t('ui.required')}</Badge> : null}
                {!item.done && linkItems ? (
                  <ChevronRight className="size-4 text-muted-foreground rtl-flip" aria-hidden="true" />
                ) : null}
              </>
            );
            return (
              <li key={item.key}>
                {!item.done && linkItems ? (
                  <Link
                    href={item.href}
                    className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {content}
                    <span className="sr-only">{item.done ? t('ui.done') : t('ui.todo')}</span>
                  </Link>
                ) : (
                  <div className="flex min-h-11 items-center gap-2 px-2 text-sm">
                    {content}
                    <span className="sr-only">{item.done ? t('ui.done') : t('ui.todo')}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
