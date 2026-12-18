import type { AnalyticsEventInput } from '@ordery/shared';
import { ANALYTICS_MAX_BATCH } from '@ordery/shared';
import { AppState } from 'react-native';

import { endpoints } from '@/api/endpoints';

type TrackInput = Omit<AnalyticsEventInput, 'source' | 'at'> & {
  source?: AnalyticsEventInput['source'];
};

const FLUSH_MS = 8000;
const MAX_QUEUE = 500;
let queue: AnalyticsEventInput[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;

/** Queue an analytics event; batches go to `POST /analytics` every 8 s or 50 events. No user id. */
export function track(event: TrackInput): void {
  queue.push({ ...event, source: event.source ?? 'app', at: new Date() });
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  if (queue.length >= ANALYTICS_MAX_BATCH) void flush();
  else if (!timer) timer = setTimeout(() => void flush(), FLUSH_MS);
}

export async function flush(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (flushing || queue.length === 0) return;
  flushing = true;
  const batch = queue.slice(0, ANALYTICS_MAX_BATCH);
  queue = queue.slice(batch.length);
  try {
    await endpoints.analytics(batch);
  } catch (e) {
    // Network down: keep the events for the next flush (dropped on validation errors).
    const status = (e as { status?: number }).status ?? 0;
    if (status === 0 || status >= 500 || status === 429) queue = [...batch, ...queue];
  } finally {
    flushing = false;
    if (queue.length) timer = setTimeout(() => void flush(), FLUSH_MS);
  }
}

let wired = false;
/** Flush when the app goes to the background. */
export function wireAnalytics(): void {
  if (wired) return;
  wired = true;
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') void flush();
  });
}

/** For tests. */
export function pendingAnalytics(): AnalyticsEventInput[] {
  return queue;
}
