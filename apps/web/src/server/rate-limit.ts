/**
 * Fixed-window rate limiting behind an interface. Driver from `RATE_LIMIT_DRIVER`:
 * `memory` (dev, single process), `postgres` (table `RateLimitBucket`, safe across instances) or
 * `upstash` (Redis REST). `RATE_LIMIT_DISABLED=1` switches every limit off.
 */
import { prisma, type PrismaClient } from '@ordery/db';
import { env } from './env';
import { ApiError } from './errors';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** When the current window ends. */
  resetAt: Date;
}

export interface RateLimiter {
  /** Counts one hit for `key` and tells whether it is within `limit` per `windowMs`. */
  hit(key: string, limit: number, windowMs: number, now?: Date): Promise<RateLimitResult>;
  /** Forgets a key (tests, "unlock after successful login"). */
  reset(key: string): Promise<void>;
}

function result(count: number, limit: number, resetAt: Date): RateLimitResult {
  return { allowed: count <= limit, limit, remaining: Math.max(0, limit - count), resetAt };
}

export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;

  async hit(key: string, limit: number, windowMs: number, now: Date = new Date()): Promise<RateLimitResult> {
    const t = now.getTime();
    this.sweep(t);
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= t) {
      bucket = { count: 0, resetAt: t + windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    return result(bucket.count, limit, new Date(bucket.resetAt));
  }

  async reset(key: string): Promise<void> {
    this.buckets.delete(key);
  }

  /** Drops expired buckets at most once a minute so the map cannot grow forever. */
  private sweep(t: number): void {
    if (t - this.lastSweep < 60_000) return;
    this.lastSweep = t;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= t) this.buckets.delete(key);
    }
  }
}

export class PostgresRateLimiter implements RateLimiter {
  constructor(private readonly db: PrismaClient = prisma) {}

  async hit(key: string, limit: number, windowMs: number, now: Date = new Date()): Promise<RateLimitResult> {
    const resetAt = new Date(now.getTime() + windowMs);
    // One atomic statement: start a new window when the stored one has expired, else increment.
    const rows = await this.db.$queryRaw<{ count: number; resetAt: Date }[]>`
      INSERT INTO "RateLimitBucket" ("key", "count", "resetAt", "updatedAt")
      VALUES (${key}, 1, ${resetAt}, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now} THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
        "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${resetAt} ELSE "RateLimitBucket"."resetAt" END,
        "updatedAt" = ${now}
      RETURNING "count", "resetAt"`;
    const row = rows[0];
    if (!row) return result(1, limit, resetAt);
    return result(Number(row.count), limit, new Date(row.resetAt));
  }

  async reset(key: string): Promise<void> {
    await this.db.rateLimitBucket.deleteMany({ where: { key } });
  }

  /** Housekeeping for a cron job: deletes expired buckets, returns how many. */
  async purgeExpired(now: Date = new Date()): Promise<number> {
    const res = await this.db.rateLimitBucket.deleteMany({ where: { resetAt: { lte: now } } });
    return res.count;
  }
}

export class UpstashRateLimiter implements RateLimiter {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async pipeline(commands: (string | number)[][]): Promise<{ result?: unknown; error?: string }[]> {
    const res = await this.fetchImpl(`${this.url}/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(commands),
    });
    if (!res.ok) throw new Error(`Upstash responded ${res.status}`);
    return (await res.json()) as { result?: unknown; error?: string }[];
  }

  async hit(key: string, limit: number, windowMs: number, now: Date = new Date()): Promise<RateLimitResult> {
    const redisKey = `rl:${key}`;
    const [incr, , ttl] = await this.pipeline([
      ['INCR', redisKey],
      ['PEXPIRE', redisKey, windowMs, 'NX'],
      ['PTTL', redisKey],
    ]);
    const count = Number(incr?.result ?? 1);
    const remainingMs = Number(ttl?.result ?? windowMs);
    return result(count, limit, new Date(now.getTime() + (remainingMs > 0 ? remainingMs : windowMs)));
  }

  async reset(key: string): Promise<void> {
    await this.pipeline([['DEL', `rl:${key}`]]);
  }
}

const globalForLimiter = globalThis as typeof globalThis & {
  __orderyRateLimiter?: { driver: string; limiter: RateLimiter };
};

/** The process-wide limiter for the configured driver. */
export function getRateLimiter(): RateLimiter {
  const driver = env.rateLimitDriver;
  const cached = globalForLimiter.__orderyRateLimiter;
  if (cached && cached.driver === driver) return cached.limiter;
  let limiter: RateLimiter;
  if (driver === 'postgres') limiter = new PostgresRateLimiter();
  else if (driver === 'upstash' && env.upstash.url && env.upstash.token) {
    limiter = new UpstashRateLimiter(env.upstash.url, env.upstash.token);
  } else limiter = new MemoryRateLimiter();
  globalForLimiter.__orderyRateLimiter = { driver, limiter };
  return limiter;
}

/** Replaces the limiter (tests). Pass `null` to go back to the configured driver. */
export function setRateLimiter(limiter: RateLimiter | null): void {
  globalForLimiter.__orderyRateLimiter = limiter ? { driver: env.rateLimitDriver, limiter } : undefined;
}

export interface RateLimitRule {
  /** Bucket name; defaults to `METHOD path` in `route()`. Share a name to share a budget. */
  name?: string;
  /** Max requests per window. */
  limit: number;
  /** Window length in seconds. */
  windowSec: number;
  /** What identifies the caller: signed-in user when there is one, else IP (`auto`, default). */
  by?: 'auto' | 'ip' | 'user';
}

/** Ready-made budgets for the route groups the spec rate-limits (§11). */
export const RATE_LIMITS = {
  auth: { name: 'auth', limit: 10, windowSec: 60, by: 'ip' },
  otp: { name: 'otp', limit: 5, windowSec: 600, by: 'ip' },
  reviews: { name: 'reviews', limit: 10, windowSec: 600, by: 'auto' },
  /**
   * Ceiling per caller. Guests are counted by IP, and a whole café (or a mobile carrier) shares
   * one, so the budget that stops one person is `ordersPlace`, counted per table.
   */
  orders: { name: 'orders', limit: 60, windowSec: 600, by: 'auto' },
  /** One table QR (dine-in) or one venue (pickup) within an IP; one signed-in customer. */
  ordersPlace: { name: 'orders_place', limit: 12, windowSec: 600 },
  ordersCancel: { name: 'orders_cancel', limit: 30, windowSec: 600, by: 'auto' },
  analytics: { name: 'analytics', limit: 120, windowSec: 60, by: 'ip' },
  uploads: { name: 'uploads', limit: 40, windowSec: 600, by: 'auto' },
  payments: { name: 'payments', limit: 30, windowSec: 600, by: 'auto' },
  search: { name: 'search', limit: 120, windowSec: 60, by: 'ip' },
  ai: { name: 'ai', limit: 10, windowSec: 3600, by: 'user' },
} as const satisfies Record<string, RateLimitRule>;

/**
 * Client IP for rate limiting, from headers the client cannot forge:
 * - `CLIENT_IP_HEADER` (e.g. `fly-client-ip`, `cf-connecting-ip`, `x-real-ip` set by your nginx):
 *   that header only;
 * - otherwise `X-Forwarded-For`, read from the RIGHT: our own proxies append to it, so the entry
 *   `TRUSTED_PROXY_HOPS` (default 1) from the right is the address our outermost proxy saw.
 *   Entries to its left are whatever the client sent and are ignored.
 */
export function clientIp(
  headers: Headers,
  options: { header?: string; hops?: number } = {},
): string {
  const header = options.header ?? env.clientIpHeader;
  if (header) return headers.get(header)?.split(',')[0]?.trim() || 'unknown';
  const hops = options.hops ?? env.trustedProxyHops;
  if (hops <= 0) return 'unknown';
  const chain = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (chain.length === 0) return 'unknown';
  // Fewer entries than proxies: the leftmost one was still written by one of our proxies.
  return chain[Math.max(0, chain.length - hops)] ?? 'unknown';
}

/** Request header carrying `clientIp()` to Better Auth (any client-sent value is overwritten). */
export const CLIENT_IP_FORWARD_HEADER = 'x-ordery-client-ip';

/**
 * Counts a hit and throws `ApiError('RATE_LIMITED')` (429 + `Retry-After`) when over the limit.
 * Returns the state so callers can expose `X-RateLimit-*` headers.
 */
export async function enforceRateLimit(
  rule: RateLimitRule & { name: string },
  identity: string,
  now: Date = new Date(),
): Promise<RateLimitResult | null> {
  if (env.rateLimitDisabled) return null;
  const state = await getRateLimiter().hit(`${rule.name}:${identity}`, rule.limit, rule.windowSec * 1000, now);
  if (!state.allowed) {
    const retryAfter = Math.max(1, Math.ceil((state.resetAt.getTime() - now.getTime()) / 1000));
    throw new ApiError('RATE_LIMITED', undefined, {
      details: { retryAfterSeconds: retryAfter },
      headers: {
        'retry-after': String(retryAfter),
        'x-ratelimit-limit': String(state.limit),
        'x-ratelimit-remaining': '0',
      },
    });
  }
  return state;
}

/**
 * Copy of `request` whose `x-ordery-client-ip` is `clientIp()` (any client-sent value removed).
 * Better Auth reads the IP for its rate limits and session records from that header only.
 */
export function withTrustedClientIp(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_IP_FORWARD_HEADER);
  const ip = clientIp(request.headers);
  if (ip !== 'unknown') headers.set(CLIENT_IP_FORWARD_HEADER, ip);
  return new Request(request, { headers });
}
