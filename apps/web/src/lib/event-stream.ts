export type StreamStatus = 'connecting' | 'live' | 'polling' | 'closed';

/** The part of `EventSource` the controller uses (a fake one is passed in tests). */
export interface EventSourceLike {
  onopen: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  readyState: number;
  addEventListener(type: string, listener: (message: { data: string }) => void): void;
  close(): void;
}

export interface EventStreamControllerOptions {
  url: string;
  events: string[];
  onEvent: (event: { type: string; data: unknown }) => void;
  poll?: () => Promise<void> | void;
  onStatus: (status: StreamStatus) => void;
  /** Polling interval while the stream is unavailable. */
  pollIntervalMs: number;
  /** Safety polling interval while the stream is open; 0 turns it off. */
  livePollIntervalMs: number;
  /** `null` when the browser has no EventSource: polling only. */
  createSource: ((url: string) => EventSourceLike) | null;
  /** Is the page on screen? The safety poll waits while it is not. */
  isVisible: () => boolean;
}

const RETRY_SSE_AFTER_MS = 30_000;
const MAX_QUICK_FAILURES = 2;
const CLOSED = 2;

/**
 * Keeps a view up to date from an SSE endpoint. Two kinds of polling back the stream up:
 * - fallback (`pollIntervalMs`) while the stream cannot be kept open, retrying SSE every 30 s;
 * - safety (`livePollIntervalMs`) while the stream IS open: on a multi-instance / serverless
 *   deployment the event may be published in another instance than the one holding the stream,
 *   so an open stream alone does not prove the view is current. Paused while the page is hidden.
 * Returns the function that stops everything.
 */
export function startEventStream(options: EventStreamControllerOptions): () => void {
  const { url, events, pollIntervalMs, livePollIntervalMs, createSource, isVisible } = options;
  let disposed = false;
  let source: EventSourceLike | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let safetyTimer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let polling = false;

  const runPoll = async () => {
    if (polling || disposed) return;
    polling = true;
    try {
      await options.poll?.();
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

  const stopSafetyPoll = () => {
    if (safetyTimer) clearInterval(safetyTimer);
    safetyTimer = null;
  };

  const startSafetyPoll = () => {
    if (disposed || safetyTimer || livePollIntervalMs <= 0) return;
    safetyTimer = setInterval(() => {
      if (isVisible()) void runPoll();
    }, livePollIntervalMs);
  };

  const startPolling = () => {
    if (disposed || pollTimer) return;
    stopSafetyPoll();
    options.onStatus('polling');
    void runPoll();
    pollTimer = setInterval(() => void runPoll(), pollIntervalMs);
    retryTimer = setTimeout(connect, RETRY_SSE_AFTER_MS);
  };

  function connect() {
    if (disposed) return;
    if (!createSource) {
      startPolling();
      return;
    }
    source?.close();
    const es = createSource(url);
    source = es;
    let opened = false;

    es.onopen = () => {
      opened = true;
      failures = 0;
      stopPolling();
      if (retryTimer) clearTimeout(retryTimer);
      startSafetyPoll();
      options.onStatus('live');
    };
    for (const name of events) {
      es.addEventListener(name, (message) => {
        try {
          options.onEvent({ type: name, data: JSON.parse(message.data) as unknown });
        } catch {
          // ignore malformed payloads
        }
      });
    }
    es.onerror = () => {
      // The browser reconnects by itself after a dropped connection. When it cannot connect at
      // all (never opened, or keeps failing), give up on SSE for a while and poll instead.
      failures += 1;
      if (!opened || failures > MAX_QUICK_FAILURES || es.readyState === CLOSED) {
        es.close();
        if (source === es) source = null;
        startPolling();
      } else {
        options.onStatus('connecting');
        // Events may have been missed while disconnected.
        void runPoll();
      }
    };
  }

  options.onStatus('connecting');
  connect();

  return () => {
    disposed = true;
    source?.close();
    stopPolling();
    stopSafetyPoll();
    if (retryTimer) clearTimeout(retryTimer);
  };
}

