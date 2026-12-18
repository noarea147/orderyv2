'use client';

import { describeOpenStatus, type OpenReason } from '@ordery/shared';
import { useTranslations } from 'next-intl';

export interface OpenStatusWire {
  isOpen: boolean;
  closesAt: string | null;
  opensAt: string | null;
  reason: string;
  note: string | null;
}

/** "Open · closes 01:00" / "Closed · opens tomorrow 08:00" from the wire open status. */
export function useOpenStatusText() {
  const tg = useTranslations();
  return (status: OpenStatusWire, now: Date = new Date()): string => {
    const label = describeOpenStatus(
      {
        isOpen: status.isOpen,
        closesAt: status.closesAt ? new Date(status.closesAt) : null,
        opensAt: status.opensAt ? new Date(status.opensAt) : null,
        reason: status.reason as OpenReason,
        note: status.note ?? undefined,
      },
      now,
    );
    const params: Record<string, string> = {};
    if (label.params.time) params.time = label.params.time;
    if (label.params.weekday !== undefined) params.day = tg(`weekdays.long.${label.params.weekday}`);
    return tg(label.key as 'venue.status.open', params);
  };
}
