import { AsyncLocalStorage } from 'node:async_hooks';
import type { Logger } from 'pino';

/** Per-request values available anywhere below `route()` without passing them around. */
export interface RequestContext {
  requestId: string;
  /** Mocked "now" for this request (tests only), otherwise undefined. */
  nowOverride?: Date;
  log: Logger;
}

// On globalThis so every bundle chunk (and Next hot reloads) share one store.
const globalForContext = globalThis as typeof globalThis & {
  __orderyRequestContext?: AsyncLocalStorage<RequestContext>;
};

export const requestContext: AsyncLocalStorage<RequestContext> =
  globalForContext.__orderyRequestContext ?? new AsyncLocalStorage<RequestContext>();
globalForContext.__orderyRequestContext = requestContext;

export function currentRequest(): RequestContext | undefined {
  return requestContext.getStore();
}
