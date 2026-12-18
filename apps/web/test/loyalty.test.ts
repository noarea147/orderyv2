import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@ordery/db';
import QRCode from 'qrcode';
import { POST as scan, PUT as configure } from '@/app/api/v1/biz/loyalty/route';
import { GET as wallet, POST as issue } from '@/app/api/v1/me/loyalty/route';
import { call, seededUserId, type UserKey } from './helpers';

const venueId = 'seed_venue_01';
const biz = '/api/v1/biz/loyalty';
const me = '/api/v1/me/loyalty';
const reward = 'Free coffee';

function configureProgram(as: UserKey = 'owner1', visits = 2) {
  return call(configure, biz, { method: 'PUT', as, body: { venueId, visits, reward } });
}

async function issuePass(as: UserKey = 'customer') {
  const render = vi.spyOn(QRCode, 'toDataURL');
  try {
    const result = await call<{ id: string; qr: string }>(issue, me, { method: 'POST', as });
    expect(result.status).toBe(200);
    expect(result.body.qr.startsWith('data:image/png;base64,')).toBe(true);
    const token = render.mock.calls.at(-1)?.[0];
    expect(typeof token).toBe('string');
    return { id: result.body.id, token: String(token) };
  } finally {
    render.mockRestore();
  }
}

function scanPass(token: string, action: 'stamp' | 'redeem' = 'stamp', as: UserKey = 'owner1') {
  return call<{ balance: number; id: string }>(scan, biz, {
    method: 'POST',
    as,
    body: { venueId, token, action },
  });
}

describe('loyalty', () => {
  beforeEach(async () => {
    await prisma.loyaltyPass.deleteMany();
    await prisma.loyaltyProgram.deleteMany();
  });

  it('requires authentication and restricts configuration to this cafe owner', async () => {
    expect((await call(wallet, me)).status).toBe(401);
    expect((await call(issue, me, { method: 'POST' })).status).toBe(401);
    expect((await configureProgram('manager')).status).toBe(403);
    expect((await configureProgram('owner2')).status).toBe(404);
    expect((await configureProgram('owner1', 0)).status).toBe(422);
    expect((await configureProgram()).status).toBe(200);
    const pass = await issuePass();
    expect((await scanPass(pass.token, 'stamp', 'customer')).status).toBe(404);
    expect((await scanPass(pass.token, 'stamp', 'waiter')).status).toBe(200);
  });

  it('earns and redeems while preserving unused stamps, with a private receipt', async () => {
    await configureProgram();
    const first = await issuePass();
    expect(first.id).not.toContain(first.token.split(':')[1]!);
    expect((await scanPass(first.token, 'redeem')).status).toBe(409);
    expect((await scanPass(first.token)).body).toMatchObject({ id: first.id, balance: 1 });
    expect((await scanPass(first.token)).status).toBe(409);
    expect((await scanPass((await issuePass()).token)).body.balance).toBe(2);
    expect((await scanPass((await issuePass()).token)).body.balance).toBe(3);
    const pass = await issuePass();
    expect((await scanPass(pass.token, 'redeem')).body.balance).toBe(1);
    expect((await call(wallet, me, { as: 'customer' })).body).toMatchObject({
      cards: [{ balance: 1, program: { venueId, visits: 2, reward } }],
      result: { id: pass.id, action: 'redeem', balance: 1 },
    });
    expect((await call(wallet, me, { as: 'owner1' })).body).toEqual({ cards: [], result: null });
  });

  it('rejects expired and superseded passes and accepts only one concurrent scan', async () => {
    await configureProgram();
    const expired = await issuePass();
    await prisma.loyaltyPass.update({
      where: { userId: await seededUserId('customer') },
      data: { expiresAt: new Date(0) },
    });
    expect((await scanPass(expired.token)).status).toBe(409);
    const old = await issuePass();
    const current = await issuePass();
    expect((await scanPass(old.token)).status).toBe(409);
    const results = await Promise.all([scanPass(current.token), scanPass(current.token)]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect((await call(wallet, me, { as: 'customer' })).body).toMatchObject({
      cards: [{ balance: 1 }],
    });
  });

  it('retains earned stamps when the owner updates the reward goal', async () => {
    await configureProgram();
    expect((await scanPass((await issuePass()).token)).body.balance).toBe(1);
    expect((await configureProgram('owner1', 5)).status).toBe(200);
    expect((await call(wallet, me, { as: 'customer' })).body).toMatchObject({
      cards: [{ balance: 1, program: { visits: 5 } }],
    });
  });
});
