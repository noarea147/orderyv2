import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startEventStream, type EventSourceLike, type StreamStatus } from '@/lib/event-stream';

class FakeSource implements EventSourceLike {
  onopen: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readyState = 0;
  closed = false;
  listeners = new Map<string, (message: { data: string }) => void>();
  addEventListener(type: string, listener: (message: { data: string }) => void) {
    this.listeners.set(type, listener);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
}

function setup(options: { livePollIntervalMs?: number; visible?: () => boolean; noSse?: boolean } = {}) {
  const sources: FakeSource[] = [];
  const statuses: StreamStatus[] = [];
  const events: { type: string; data: unknown }[] = [];
  const poll = vi.fn(async () => undefined);
  const stop = startEventStream({
    url: '/stream',
    events: ['order.updated'],
    onEvent: (event) => events.push(event),
    poll,
    onStatus: (status) => statuses.push(status),
    pollIntervalMs: 5000,
    livePollIntervalMs: options.livePollIntervalMs ?? 5000,
    createSource: options.noSse
      ? null
      : () => {
          const source = new FakeSource();
          sources.push(source);
          return source;
        },
    isVisible: options.visible ?? (() => true),
  });
  return { sources, statuses, events, poll, stop };
}

describe('startEventStream', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps a safety poll running while the stream is open', async () => {
    const { sources, statuses, events, poll, stop } = setup();
    sources[0]!.open();
    expect(statuses.at(-1)).toBe('live');
    sources[0]!.listeners.get('order.updated')!({ data: '{"order":{"id":"o1"}}' });
    expect(events).toEqual([{ type: 'order.updated', data: { order: { id: 'o1' } } }]);
    expect(poll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(poll).toHaveBeenCalledTimes(3);
    expect(statuses.at(-1)).toBe('live');
    stop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(poll).toHaveBeenCalledTimes(3);
    expect(sources[0]!.closed).toBe(true);
  });

  it('pauses the safety poll while the page is hidden and honours its own interval', async () => {
    let visible = false;
    const { sources, poll, stop } = setup({ livePollIntervalMs: 8000, visible: () => visible });
    sources[0]!.open();
    await vi.advanceTimersByTimeAsync(16_000);
    expect(poll).not.toHaveBeenCalled();
    visible = true;
    await vi.advanceTimersByTimeAsync(8000);
    expect(poll).toHaveBeenCalledTimes(1);
    stop();
  });

  it('falls back to fast polling when the stream cannot open, then retries SSE', async () => {
    const { sources, statuses, poll, stop } = setup();
    sources[0]!.onerror?.({});
    expect(statuses.at(-1)).toBe('polling');
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(poll).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sources).toHaveLength(2);
    sources[1]!.open();
    expect(statuses.at(-1)).toBe('live');
    const before = poll.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    // Only the safety poll is left: one call in 5 s.
    expect(poll.mock.calls.length).toBe(before + 1);
    stop();
  });

  it('polls only when the browser has no EventSource', async () => {
    const { statuses, poll, stop } = setup({ noSse: true });
    expect(statuses.at(-1)).toBe('polling');
    await vi.advanceTimersByTimeAsync(5000);
    expect(poll).toHaveBeenCalledTimes(2);
    stop();
  });
});
