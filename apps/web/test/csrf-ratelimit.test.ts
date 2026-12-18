import { prisma } from '@ordery/db';
import { describe, expect, it } from 'vitest';
import { checkCsrf } from '@/server/csrf';
import { route } from '@/server/api';
import { MemoryRateLimiter, PostgresRateLimiter, type RateLimiter } from '@/server/rate-limit';
import { call, ORIGIN, type ErrorBody } from './helpers';

function request(method: string, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}/api/v1/x`, { method, headers });
}

describe('checkCsrf', () => {
  it('safe methods always pass', () => {
    expect(checkCsrf(request('GET', { cookie: 'a=b', origin: 'https://evil.example' })).ok).toBe(true);
    expect(checkCsrf(request('HEAD', { cookie: 'a=b' })).ok).toBe(true);
  });

  it('bearer-authenticated and cookie-less requests pass (nothing ambient to abuse)', () => {
    expect(checkCsrf(request('POST', { authorization: 'Bearer token', cookie: 'a=b' })).ok).toBe(true);
    expect(checkCsrf(request('POST')).ok).toBe(true);
  });

  it('cookie requests need a same-origin Origin (or Referer)', () => {
    expect(checkCsrf(request('POST', { cookie: 'a=b', origin: ORIGIN })).ok).toBe(true);
    expect(checkCsrf(request('DELETE', { cookie: 'a=b', referer: `${ORIGIN}/dashboard/menu` })).ok).toBe(true);
    const cross = checkCsrf(request('POST', { cookie: 'a=b', origin: 'https://evil.example' }));
    expect(cross).toMatchObject({ ok: false, reason: 'cross_origin' });
    const missing = checkCsrf(request('PATCH', { cookie: 'a=b' }));
    expect(missing).toMatchObject({ ok: false, reason: 'missing_origin' });
  });

  it('route() rejects cross-site cookie writes with 403 before running the handler', async () => {
    let ran = false;
    const handler = route({
      auth: 'public',
      handler: () => {
        ran = true;
        return { ok: true };
      },
    });
    const blocked = await call<ErrorBody>(handler, '/api/v1/x', {
      method: 'POST',
      headers: { cookie: 'ordery.session_token=abc', origin: 'https://evil.example' },
    });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
    expect(String(blocked.body.error.details?.reason)).toMatch(/^csrf_/);
    expect(ran).toBe(false);

    const allowed = await call(handler, '/api/v1/x', {
      method: 'POST',
      headers: { cookie: 'ordery.session_token=abc', origin: ORIGIN },
    });
    expect(allowed.status).toBe(200);
  });

  it('routes can opt out (webhooks)', async () => {
    const webhook = route({ auth: 'public', csrf: false, handler: () => ({ ok: true }) });
    const result = await call(webhook, '/api/v1/x', {
      method: 'POST',
      headers: { cookie: 'a=b', origin: 'https://provider.example' },
    });
    expect(result.status).toBe(200);
  });
});

function limiterSuite(name: string, make: () => RateLimiter) {
  describe(name, () => {
    it('allows up to the limit, then blocks until the window ends', async () => {
      const limiter = make();
      const key = `test:${name}:${Math.random().toString(36).slice(2)}`;
      const t0 = new Date('2026-11-18T10:00:00.000Z');
      const first = await limiter.hit(key, 3, 60_000, t0);
      expect(first).toMatchObject({ allowed: true, remaining: 2, limit: 3 });
      expect(first.resetAt.getTime()).toBe(t0.getTime() + 60_000);
      expect((await limiter.hit(key, 3, 60_000, new Date(t0.getTime() + 1_000))).allowed).toBe(true);
      expect((await limiter.hit(key, 3, 60_000, new Date(t0.getTime() + 2_000))).remaining).toBe(0);
      const blocked = await limiter.hit(key, 3, 60_000, new Date(t0.getTime() + 3_000));
      expect(blocked.allowed).toBe(false);
      // The window is fixed: later hits do not push its end back.
      expect(blocked.resetAt.getTime()).toBe(t0.getTime() + 60_000);

      const afterWindow = await limiter.hit(key, 3, 60_000, new Date(t0.getTime() + 60_001));
      expect(afterWindow).toMatchObject({ allowed: true, remaining: 2 });
      await limiter.reset(key);
    });

    it('keys are independent and reset() forgets a key', async () => {
      const limiter = make();
      const a = `test:${name}:a:${Math.random().toString(36).slice(2)}`;
      const b = `test:${name}:b:${Math.random().toString(36).slice(2)}`;
      const t0 = new Date('2026-11-18T11:00:00.000Z');
      expect((await limiter.hit(a, 1, 60_000, t0)).allowed).toBe(true);
      expect((await limiter.hit(a, 1, 60_000, t0)).allowed).toBe(false);
      expect((await limiter.hit(b, 1, 60_000, t0)).allowed).toBe(true);
      await limiter.reset(a);
      expect((await limiter.hit(a, 1, 60_000, t0)).allowed).toBe(true);
      await limiter.reset(a);
      await limiter.reset(b);
    });
  });
}

limiterSuite('MemoryRateLimiter', () => new MemoryRateLimiter());
limiterSuite('PostgresRateLimiter', () => new PostgresRateLimiter(prisma));

describe('PostgresRateLimiter concurrency', () => {
  it('counts parallel hits atomically', async () => {
    const limiter = new PostgresRateLimiter(prisma);
    const key = `test:pg:parallel:${Math.random().toString(36).slice(2)}`;
    const t0 = new Date('2026-11-18T12:00:00.000Z');
    const results = await Promise.all(Array.from({ length: 12 }, () => limiter.hit(key, 5, 60_000, t0)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    await limiter.reset(key);
  });
});
