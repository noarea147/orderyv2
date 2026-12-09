'use client';

import { useEffect, useRef, useState } from 'react';

export type StreamStatus = 'connecting' | 'live' | 'polling' | 'closed';

export interface EventStreamOptions<T> {
  /** SSE endpoint, e.g. `/api/v1/orders/<id>/stream`. `null` / `enabled: false` disconnects. */
  url: string | null;
  /** Event names to listen to (the server sends named events), e.g. `['order.updated']`. */
  events: string[];
  /** Called for every event with its parsed JSON data. */
  onEvent: (event: { type: string; data: T }) => void;
  /**
   * Fallback used while SSE is unavailable (proxy buffering, multi-instance deployments, old
   * browsers): called every `pollIntervalMs`; fetch the current state and update your UI.
   */
  poll?: () => Promise<void> | void;
  /** Default 5000 ms (spec: "fallback is 5 s polling"). */
  pollIntervalMs?: number;
  enabled?: boolean;
}

const RETRY_SSE_AFTER_MS = 30_000;
const MAX_QUICK_FAILURES = 2;

/**
 * Subscribes to a Server-Sent Events endpoint and falls back to 5 s polling when the stream cannot
 * be kept open; while polling it retries SSE every 30 s. Returns the connection status so the UI
 * can show a "live" indicator.
 *
 *   const status = useEventStream<OrderDto>({
 *     url: `/api/v1/orders/${id}/stream`,
 *     events: ['order.updated'],
 *     onEvent: ({ data }) => setOrder(data),
 *     poll: async () => setOrder(await api.get(`/orders/${id}`)),
 *   });
 */
export function useEventStream<T = unknown>(options: EventStreamOptions<T>): StreamStatus {
  const { url, events, pollIntervalMs = 5000, enabled = true } = options;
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

    let disposed = false;
    let source: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    let polling = false;

    const runPoll = async () => {
      if (polling || disposed) return;
      polling = true;
      try {
        await pollRef.current?.();
      } catch {
        // keep polling; the next tick may succeed
      } finally {
        polling = false;
      }
    };

    const stopPolling = () => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
    };

    const startPolling = () => {
      if (disposed || pollTimer) return;
      setStatus('polling');
      void runPoll();
      pollTimer = setInterval(() => void runPoll(), pollIntervalMs);
      retryTimer = setTimeout(connect, RETRY_SSE_AFTER_MS);
    };

    const names = eventsKey === '' ? [] : eventsKey.split('|');

    function connect() {
      if (disposed) return;
      if (typeof EventSource === 'undefined') {
        startPolling();
        return;
      }
      source?.close();
      const es = new EventSource(url as string, { withCredentials: true });
      source = es;
      let opened = false;

      es.onopen = () => {
        opened = true;
        failures = 0;
        stopPolling();
        if (retryTimer) clearTimeout(retryTimer);
        setStatus('live');
      };
      for (const name of names) {
        es.addEventListener(name, (message) => {
          try {
            onEventRef.current({ type: name, data: JSON.parse((message as MessageEvent<string>).data) as T });
          } catch {
            // ignore malformed payloads
          }
        });
      }
      es.onerror = () => {
        // The browser reconnects by itself after a dropped connection. When it cannot connect at
        // all (never opened, or keeps failing), give up on SSE for a while and poll instead.
        failures += 1;
        if (!opened || failures > MAX_QUICK_FAILURES || es.readyState === EventSource.CLOSED) {
          es.close();
          if (source === es) source = null;
          startPolling();
        } else {
          setStatus('connecting');
          // Events may have been missed while disconnected.
          void runPoll();
        }
      };
    }

    setStatus('connecting');
    connect();

    // Coming back to a backgrounded tab: refresh immediately.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void runPoll();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      disposed = true;
      source?.close();
      stopPolling();
      if (retryTimer) clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [url, enabled, eventsKey, pollIntervalMs]);

  return status;
}
