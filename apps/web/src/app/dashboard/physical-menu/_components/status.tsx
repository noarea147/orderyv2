'use client';

import type { PhysicalMenuStatus } from '@ordery/shared';
import { Badge } from '@ordery/ui';
import { AlertTriangle, CheckCircle2, LayoutTemplate } from 'lucide-react';
import { useTranslations } from 'next-intl';

const VARIANT: Record<PhysicalMenuStatus, 'success' | 'warning' | 'destructive' | 'neutral' | 'default' | 'secondary'> = {
  draft: 'neutral',
  proof_ready: 'warning',
  approved: 'secondary',
  paid: 'default',
  in_production: 'default',
  shipped: 'secondary',
  delivered: 'success',
  cancelled: 'destructive',
};

export function StatusBadge({ status }: { status: PhysicalMenuStatus }) {
  const t = useTranslations('physicalMenu.statuses');
  return <Badge variant={VARIANT[status]}>{t(status)}</Badge>;
}

export function SyncBadge({
  tracked,
  outOfSyncCount,
  layoutChanged,
}: {
  tracked: boolean;
  outOfSyncCount: number;
  layoutChanged: boolean;
}) {
  const t = useTranslations('physicalMenu');
  if (!tracked) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {outOfSyncCount > 0 ? (
        <Badge variant="warning">
          <AlertTriangle aria-hidden />
          {t('outOfSync', { count: outOfSyncCount })}
        </Badge>
      ) : (
        <Badge variant="success">
          <CheckCircle2 aria-hidden />
          {t('inSync')}
        </Badge>
      )}
      {layoutChanged ? (
        <Badge variant="outline">
          <LayoutTemplate aria-hidden />
          {t('ui.layoutChangedShort')}
        </Badge>
      ) : null}
    </span>
  );
}
