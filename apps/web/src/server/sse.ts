/**
 * Realtime over Server-Sent Events: an in-process pub/sub (`publish` / `subscribe`) and
 * `sseResponse()` that streams channels to a client with heartbeats.
 *
 * The bus lives in the Node process: with several web instances an event only reaches the
 * clients connected to the instance that published it — which is why every stream has a polling
 * fallback on the client (`useEventStream`, 5 s). Swap `setEventBus()` for a Postgres
 * LISTEN/NOTIFY or Redis bus to fan out across instances.
 */
import { log } from './logger';

export interface SseEvent<T = unknown> {
  /** Event name (`order.updated`, `order.created`, `notification`…). */
  event: string;
  data: T;
  /** Optional id, echoed by browsers as `Last-Event-ID` on reconnect. */
  id?: string;
}

export type SseListener = (event: SseEvent) => void;

export interface EventBus {
  publish(channel: string, event: SseEvent): void;
  /** Returns the unsubscribe function. */
  subscribe(channel: string, listener: SseListener): () => void;
  /** Listener count of a channel (tests, health). */
  listenerCount(channel: string): number;
}

export class MemoryEventBus implements EventBus {
  private readonly channels = new Map<string, Set<SseListener>>();

  publish(channel: string, event: SseEvent): void {
    const listeners = this.channels.get(channel);
    if (!listeners) return;
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (error) {
        log().warn({ err: error, channel }, 'sse listener failed');
      }
    }
  }

  subscribe(channel: string, listener: SseListener): () => void {
    let listeners = this.channels.get(channel);
    if (!listeners) {
      listeners = new Set();
      this.channels.set(channel, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.channels.delete(channel);
    };
  }

  listenerCount(channel: string): number {
    return this.channels.get(channel)?.size ?? 0;
  }
}

const globalForBus = globalThis as typeof globalThis & { __orderyEventBus?: EventBus };

export function getEventBus(): EventBus {
  globalForBus.__orderyEventBus ??= new MemoryEventBus();
  return globalForBus.__orderyEventBus;
}

export function setEventBus(bus: EventBus | null): void {
  globalForBus.__orderyEventBus = bus ?? undefined;
}

/** Channel names used across the app (keep them here so publishers and streams agree). */
export const channels = {
  /** One order: status changes for the customer / guest tracking page. */
  order: (orderId: string) => `order:${orderId}`,
  /** Order board of a venue: new orders and every status change. */
  venueOrders: (venueId: string) => `venue:${venueId}:orders`,
  /** A user's notification inbox. */
  user: (userId: string) => `user:${userId}`,
} as const;

/** Publishes an event to a channel (no-op when nobody listens). */
export function publish<T>(channel: string, event: string, data: T, id?: string): void {
  getEventBus().publish(channel, { event, data, id });
}

export function subscribe(channel: string, listener: SseListener): () => void {
  return getEventBus().subscribe(channel, listener);
}

/** Serialises one event in the SSE wire format. */
export function formatSse(event: SseEvent): string {
  const lines: string[] = [];
  if (event.id) lines.push(`id: ${event.id.replace(/[\r\n]/g, '')}`);
  lines.push(`event: ${event.event.replace(/[\r\n]/g, '')}`);
  for (const line of JSON.stringify(event.data ?? null).split('\n')) lines.push(`data: ${line}`);
  return `${lines.join('\n')}\n\n`;
}

export interface SseOptions {
  /** Channels to forward to this client. */
  channels: string[];
  /** Events sent right after connecting (e.g. the current order state, so no fetch is needed). */
  initial?: SseEvent[] | (() => Promise<SseEvent[]> | SseEvent[]);
  /** Comment line interval that keeps proxies from closing the connection (default 15 s). */
  heartbeatMs?: number;
  /** The stream is closed after this long and the browser reconnects (default 10 min). */
  maxDurationMs?: number;
  /** Drop events this client must not see (per-event authorization). */
  filter?: (event: SseEvent, channel: string) => boolean;
}

/**
 * Builds the streaming `Response` of an SSE endpoint. Return it from a `route()` handler:
 *
 *   export const GET = route({
 *     auth: 'public',
 *     params: z.object({ id: idSchema }),
 *     handler: async ({ params, request }) => {
 *       const order = await loadOrderForCaller(...);            // authorize first
 *       return sseResponse(request, {
 *         channels: [channels.order(order.id)],
 *         initial: [{ event: 'order.updated', data: toOrderDto(order) }],
 *       });
 *     },
 *   });
 *
 * Elsewhere: `publish(channels.order(order.id), 'order.updated', dto)`.
 */
export function sseResponse(request: Request, options: SseOptions): Response {
  const encoder = new TextEncoder();
  const heartbeatMs = options.heartbeatMs ?? 15_000;
  const maxDurationMs = options.maxDurationMs ?? 10 * 60_000;
  const bus = getEventBus();
  let cleanup: () => void = () => undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const unsubscribers: (() => void)[] = [];
      const timers: ReturnType<typeof setTimeout>[] = [];

      const close = () => {
        if (closed) return;
        closed = true;
        for (const off of unsubscribers) off();
        for (const timer of timers) clearTimeout(timer);
        request.signal.removeEventListener('abort', close);
        try {
          controller.close();
        } catch {
          // already closed by the runtime
        }
      };
      cleanup = close;

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      };

      if (request.signal.aborted) {
        close();
        return;
      }
      request.signal.addEventListener('abort', close);

      // Ask the browser to reconnect after 3 s when the connection drops.
      write('retry: 3000\n\n');

      // Subscribe before loading the initial state so no event falls in the gap.
      for (const channel of options.channels) {
        unsubscribers.push(
          bus.subscribe(channel, (event) => {
            if (options.filter && !options.filter(event, channel)) return;
            write(formatSse(event));
          }),
        );
      }

      try {
        const initial = typeof options.initial === 'function' ? await options.initial() : (options.initial ?? []);
        for (const event of initial) write(formatSse(event));
      } catch (error) {
        log().warn({ err: error }, 'sse initial state failed');
      }

      const heartbeat = setInterval(() => write(': ping\n\n'), heartbeatMs);
      timers.push(heartbeat as unknown as ReturnType<typeof setTimeout>);
      timers.push(setTimeout(close, maxDurationMs));
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  });
}
