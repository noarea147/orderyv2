import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GET as health } from '@/app/api/health/route';
import { ApiError, route } from '@/server/api';
import { decodeCursor, encodeCursor, paginate } from '@/server/pagination';
import { filePathToApiPath } from '@/server/openapi';
import { MemoryRateLimiter, setRateLimiter } from '@/server/rate-limit';
import { call, ORIGIN, type ErrorBody } from './helpers';

afterEach(() => setRateLimiter(null));

describe('error envelope', () => {
  it('ApiError → { error: { code, message, details } } with the mapped status', async () => {
    const handler = route({
      auth: 'public',
      handler: () => {
        throw new ApiError('CONFLICT', 'Already there', { details: { field: 'slug' } });
      },
    });
    const result = await call<ErrorBody>(handler, '/api/v1/x');
    expect(result.status).toBe(409);
    expect(result.body).toEqual({ error: { code: 'CONFLICT', message: 'Already there', details: { field: 'slug' } } });
    expect(result.headers.get('x-request-id')).toBeTruthy();
  });

  it('zod failures → 422 VALIDATION_ERROR with field errors', async () => {
    const handler = route({
      auth: 'public',
      body: z.object({ name: z.string().min(2), priceMillimes: z.number().int() }),
      handler: ({ body }) => body,
    });
    const result = await call<ErrorBody>(handler, '/api/v1/x', {
      method: 'POST',
      body: { name: 'a', priceMillimes: 1.5 },
    });
    expect(result.status).toBe(422);
    expect(result.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(result.body.error.details)).toContain('priceMillimes');
    expect(JSON.stringify(result.body.error.details)).toContain('name');
  });

  it('malformed JSON → 400 BAD_REQUEST', async () => {
    const handler = route({ auth: 'public', body: z.object({ a: z.string() }), handler: ({ body }) => body });
    const response = await handler(
      new Request(`${ORIGIN}/api/v1/x`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(400);
    expect(((await response.json()) as ErrorBody).error.code).toBe('BAD_REQUEST');
  });

  it('unexpected errors → 500 INTERNAL_ERROR without leaking the message', async () => {
    const handler = route({
      auth: 'public',
      handler: () => {
        throw new Error('secret database detail');
      },
    });
    const result = await call<ErrorBody>(handler, '/api/v1/x');
    expect(result.status).toBe(500);
    expect(result.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(result.body)).not.toContain('secret database detail');
  });

  it('query and params are validated and coerced', async () => {
    const handler = route({
      auth: 'public',
      params: z.object({ id: z.string().min(3) }),
      query: z.object({ limit: z.coerce.number().int().max(50).default(20) }),
      handler: ({ params, query }) => ({ id: params.id, limit: query.limit }),
    });
    expect((await call(handler, '/api/v1/x/abc?limit=5', { params: { id: 'abc' } })).body).toEqual({ id: 'abc', limit: 5 });
    expect((await call(handler, '/api/v1/x/abc?limit=500', { params: { id: 'abc' } })).status).toBe(422);
  });

  it('undefined → 204, custom status honoured', async () => {
    const empty = route({ auth: 'public', handler: () => undefined });
    expect((await call(empty, '/api/v1/x', { method: 'DELETE' })).status).toBe(204);
    const created = route({ auth: 'public', status: 201, handler: () => ({ ok: true }) });
    expect((await call(created, '/api/v1/x', { method: 'POST' })).status).toBe(201);
  });

  it('rate-limited routes answer 429 RATE_LIMITED with Retry-After', async () => {
    setRateLimiter(new MemoryRateLimiter());
    const handler = route({
      auth: 'public',
      rateLimit: { name: 'envelope-test', limit: 2, windowSec: 60 },
      handler: () => ({ ok: true }),
    });
    const headers = { 'x-forwarded-for': '203.0.113.9' };
    expect((await call(handler, '/api/v1/x', { headers })).status).toBe(200);
    expect((await call(handler, '/api/v1/x', { headers })).status).toBe(200);
    const blocked = await call<ErrorBody>(handler, '/api/v1/x', { headers });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    // Another client has its own budget.
    expect((await call(handler, '/api/v1/x', { headers: { 'x-forwarded-for': '203.0.113.10' } })).status).toBe(200);
  });
});

describe('health', () => {
  it('reports ok with a reachable database', async () => {
    const response = await health();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok', db: true });
  });
});

describe('pagination + openapi paths', () => {
  it('cursor round-trips and paginate() cuts the extra row', () => {
    expect(decodeCursor(encodeCursor({ id: 'a', n: 3 }))).toEqual({ id: 'a', n: 3 });
    const rows = [{ id: '1' }, { id: '2' }, { id: '3' }];
    const page = paginate(rows, 2, (row) => row.id);
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeTruthy();
    expect(paginate(rows, 3, (row) => row.id).nextCursor).toBeNull();
  });

  it('a tampered cursor is a 400', () => {
    expect(() => decodeCursor('%%%not-base64%%%')).toThrowError(ApiError);
  });

  it('derives API paths from route files', () => {
    expect(filePathToApiPath('./v1/venues/[slug]/menu/route.ts')).toBe('/api/v1/venues/{slug}/menu');
    expect(filePathToApiPath('./health/route.ts')).toBe('/api/health');
    expect(filePathToApiPath('./v1/(group)/me/route.ts')).toBe('/api/v1/me');
  });
});
