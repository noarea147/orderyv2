import { fetch as expoFetch } from 'expo/fetch';

import { NO_COOKIES } from '@/api/client';

export type StreamState = 'connecting' | 'live' | 'polling' | 'closed';

export interface SseMessage {
  event: string;
  data: string;
}

/** Parse a chunk buffer into complete SSE messages; returns the unparsed remainder. */
export function parseSse(buffer: string): { messages: SseMessage[]; rest: string } {
  const messages: SseMessage[] = [];
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (data.length) messages.push({ event, data: data.join('\n') });
  }
  return { messages, rest };
}

/**
 * Server-Sent Events over a streaming fetch (`expo/fetch` streams on iOS/Android/web; React
 * Native's built-in fetch does not). Reconnects with back-off; the caller polls while the state
 * is not `live` (5 s fallback from the spec).
 */
export function subscribeSse(
  url: string,
  headers: Record<string, string>,
  onMessage: (m: SseMessage) => void,
  onState: (s: StreamState) => void,
): () => void {
  let closed = false;
  let controller: AbortController | null = null;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = async () => {
    if (closed) return;
    controller = new AbortController();
    onState(attempt === 0 ? 'connecting' : 'polling');
    try {
      const res = await expoFetch(url, {
        ...NO_COOKIES,
        headers: { ...headers, Accept: 'text/event-stream' },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`SSE ${res.status}`);
      onState('live');
      attempt = 0;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done || closed) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseSse(buffer);
        buffer = parsed.rest;
        parsed.messages.forEach(onMessage);
      }
    } catch {
      // fall through to reconnect
    }
    if (closed) return;
    onState('polling');
    attempt += 1;
    retryTimer = setTimeout(() => void connect(), Math.min(30_000, 2000 * attempt));
  };

  void connect();
  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    controller?.abort();
    onState('closed');
  };
}
