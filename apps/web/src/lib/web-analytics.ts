'use client';

/**
 * Browser-side analytics for the public web (`source: 'web'`): events are queued and flushed in one
 * `POST /api/v1/analytics` batch (≤ 50) shortly after, or immediately when the page is hidden.
 * Fire-and-forget: failures are ignored, nothing personal is sent.
 */
import type { AnalyticsEventType } from '@ordery/shared';

export interface WebAnalyticsEvent {
  venueId: string;
  type: AnalyticsEventType;
  tableId?: string;
  meta?: Record<string, string | number | boolean>;
}

const FLUSH_DELAY_MS = 1500;
const MAX_BATCH = 50;

const queue: (WebAnalyticsEvent & { source: 'web'; at: string })[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

function flush(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  while (queue.length > 0) {
    const events = queue.splice(0, MAX_BATCH);
    void fetch('/api/v1/analytics', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ events }),
      credentials: 'same-origin',
      keepalive: true,
    }).catch(() => undefined);
  }
}

/** Queues analytics events (deduplicated per page load by the callers that need it). */
export function trackWeb(...events: WebAnalyticsEvent[]): void {
  if (typeof window === 'undefined' || events.length === 0) return;
  const at = new Date().toISOString();
  for (const event of events) queue.push({ ...event, source: 'web', at });
  if (!listening) {
    listening = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('pagehide', flush);
  }
  if (!timer) timer = setTimeout(flush, FLUSH_DELAY_MS);
}
