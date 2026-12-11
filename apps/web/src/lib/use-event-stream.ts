'use client';

import { useEffect, useRef, useState } from 'react';
import { startEventStream, type EventSourceLike, type StreamStatus } from './event-stream';

export type { StreamStatus } from './event-stream';

export interface EventStreamOptions<T> {
  /** SSE endpoint, e.g. `/api/v1/orders/<id>/stream`. `null` / `enabled: false` disconnects. */
  url: string | null;
  /** Event names to listen to (the server sends named events), e.g. `['order.updated']`. */
  events: string[];
  /** Called for every event with its parsed JSON data. */
  onEvent: (event: { type: string; data: T }) => void;
  /**
   * Fetch the current state and update your UI. Called every `pollIntervalMs` while SSE is
   * unavailable (proxy buffering, old browsers) and every `livePollIntervalMs` while it is open
   * (multi-instance deployments: an event published in another instance never reaches this stream).
   */
  poll?: () => Promise<void> | void;
  /** Default 5000 ms (spec: "fallback is 5 s polling"). */
  pollIntervalMs?: number;
  /** Safety poll while the stream is open and the tab visible. Default 5000 ms; 0 turns it off. */
  livePollIntervalMs?: number;
  enabled?: boolean;
}

/**
 * Subscribes to a Server-Sent Events endpoint, keeps a slow safety poll running next to it and
 * falls back to 5 s polling when the stream cannot be kept open (retrying SSE every 30 s). Returns
 * the connection status so the UI can show a "live" indicator.
 *
 *   const status = useEventStream<OrderDto>({
 *     url: `/api/v1/orders/${id}/stream`,
 *     events: ['order.updated'],
 *     onEvent: ({ data }) => setOrder(data),
 *     poll: async () => setOrder(await api.get(`/orders/${id}`)),
 *   });
 */
export function useEventStream<T = unknown>(options: EventStreamOptions<T>): StreamStatus {
  const { url, events, pollIntervalMs = 5000, livePollIntervalMs = 5000, enabled = true } = options;
  const [status, setStatus] = useState<StreamStatus>('connecting');

  // Latest callbacks without re-subscribing on every render.
  const onEventRef = useRef(options.onEvent);
  const pollRef = useRef(options.poll);
  onEventRef.current = options.onEvent;
  pollRef.current = options.poll;
  const eventsKey = events.join('|');

  useEffect(() => {
    if (!url || !enabled) {
      setStatus('closed');
      return;
    }

    const poll = () => pollRef.current?.();
    const stop = startEventStream({
      url,
      events: eventsKey === '' ? [] : eventsKey.split('|'),
      onEvent: (event) => onEventRef.current(event as { type: string; data: T }),
      poll,
      onStatus: setStatus,
      pollIntervalMs,
      livePollIntervalMs,
      createSource:
        typeof EventSource === 'undefined'
          ? null
          : (target) => new EventSource(target, { withCredentials: true }) as unknown as EventSourceLike,
      isVisible: () => document.visibilityState === 'visible',
    });

    // Coming back to a backgrounded tab: refresh immediately.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void Promise.resolve(poll()).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [url, enabled, eventsKey, pollIntervalMs, livePollIntervalMs]);

  return status;
}
