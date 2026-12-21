import { prisma } from '@ordery/db';
import { describe, expect, it } from 'vitest';
import { POST as create } from '@/app/api/v1/admin/businesses/route';
import { POST as invite } from '@/app/api/v1/admin/businesses/[businessId]/invite/route';
import { POST as premium } from '@/app/api/v1/admin/businesses/[businessId]/premium/route';
import { POST as accept } from '@/app/api/v1/owner-invites/accept/route';
import { POST as resume } from '@/app/api/v1/biz/subscription/resume/route';
import { PATCH as edit } from '@/app/api/v1/biz/venues/[venueId]/route';
import { runSubscriptionRenewals } from '@/server/billing/service';
import { auth } from '@/server/auth/auth';
import { latestEmailTo } from '@/server/email';
import { VENUE_INPUT, bearer, newOwner, signUp } from './biz-helpers';
import { call } from './helpers';

const base = '/api/v1/admin/businesses';
const admin = { as: 'admin', method: 'POST' } as const;
const headers = { 'x-ordery-now': '2026-01-31T12:00:00.000Z' };

async function draft(email: string) {
  const r = await call<{ businessId: string; venueId: string }>(create, base, {
    ...admin,
    body: { email, venue: VENUE_INPUT },
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}

function toggle(businessId: string, enabled: boolean) {
  return call(premium, base + '/' + businessId + '/premium', {
    ...admin,
    params: { businessId },
    body: { enabled },
    headers,
  });
}

describe('Admin business setup', () => {
  it('rejects ordinary users on all three admin operations', async () => {
    for (const handler of [create, invite, premium]) {
      expect((await call(handler, base, { method: 'POST', as: 'customer' })).status).toBe(403);
    }
  });

  it('creates a draft, supports editing and hands it over once without changing credentials', async () => {
    const user = await signUp();
    const { businessId, venueId } = await draft(user.email);
    const params = { businessId };
    const path = base + '/' + businessId + '/invite';
    const body = { email: user.email, locale: 'fr', delivery: 'copy' };
    const issue = async () => {
      const result = await call<{ url: string }>(invite, path, { ...admin, params, body });
      expect(result.status).toBe(200);
      return new URL(result.body.url).hash.slice(1);
    };
    expect(await prisma.menu.count({ where: { venueId, isDefault: true } })).toBe(1);
    const patch = () =>
      call(edit, '/api/v1/biz/venues/' + venueId, {
        as: 'admin',
        method: 'PATCH',
        params: { venueId },
        body: { name: 'Café Medina' },
      });
    expect((await patch()).status).toBe(200);
    const mail = await call(invite, path, {
      ...admin,
      params,
      body: { ...body, delivery: 'email' },
    });
    expect(mail.body).toMatchObject({ sent: true });
    expect(latestEmailTo(user.email)?.html).toContain('/claim-business/' + businessId + '#');
    const first = await issue();
    const token = await issue();
    const claim = (secret: string, login = user.token) =>
      call(
        accept,
        '/api/v1/owner-invites/accept',
        bearer(login)({ method: 'POST', body: { businessId, token: secret } }),
      );
    expect((await claim(first)).status).toBe(403);
    expect((await claim(token, (await signUp()).token)).status).toBe(403);
    const accounts = () => prisma.account.findMany({ where: { userId: user.userId } });
    const before = await accounts();
    const claims = await Promise.all([claim(token), claim(token)]);
    expect(claims.filter((c) => c.status === 200)).toHaveLength(1);
    expect(await accounts()).toEqual(before);
    expect(await prisma.business.findUnique({ where: { id: businessId } })).toMatchObject({
      ownerId: user.userId,
      pendingOwnerEmail: null,
      ownerInviteHash: null,
    });
    expect((await call(invite, path, { ...admin, params, body })).status).toBe(409);
    expect((await patch()).status).toBe(200);
  });

  it('accepts an invitation after a new owner sets their own password', async () => {
    const email = 'new-' + crypto.randomUUID() + '@test.ordery.local';
    const { businessId } = await draft(email);
    const r = await call<{ url: string }>(invite, base + '/' + businessId + '/invite', {
      ...admin,
      params: { businessId },
      body: { email, locale: 'en', delivery: 'copy' },
    });
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    const account = await auth.api.signUpEmail({
      body: { name: 'New owner', email, password: 'Owner1234!' },
    });
    if (!account.token) throw new Error('No session');
    const accepted = await call(
      accept,
      '/api/v1/owner-invites/accept',
      bearer(account.token)({
        method: 'POST',
        body: { businessId, token: new URL(r.body.url).hash.slice(1) },
      }),
    );
    expect(accepted.status).toBe(200);
    expect(await prisma.business.findUnique({ where: { id: businessId } })).toMatchObject({
      ownerId: account.user.id,
    });
  });

  it('rejects expired links and supports ending a trial early', async () => {
    const user = await signUp();
    const { businessId } = await draft(user.email);
    const r = await call<{ url: string }>(invite, base + '/' + businessId + '/invite', {
      ...admin,
      headers,
      params: { businessId },
      body: { email: user.email, locale: 'ar', delivery: 'copy' },
    });
    const token = new URL(r.body.url).hash.slice(1);
    const expired = await call(
      accept,
      '/api/v1/owner-invites/accept',
      bearer(user.token)({
        method: 'POST',
        headers: { 'x-ordery-now': '2026-02-02T12:00:00.000Z' },
        body: { businessId, token },
      }),
    );
    expect(expired.status).toBe(403);
    expect((await toggle(businessId, true)).status).toBe(200);
    expect((await toggle(businessId, false)).body).toMatchObject({ code: 'free' });
  });

  it('protects paid plans and returns trials to Free on the last day of February', async () => {
    const paid = await newOwner('premium');
    expect((await toggle(paid.businessId, true)).status).toBe(409);
    expect((await toggle(paid.businessId, false)).status).toBe(409);
    const { businessId, as } = await newOwner('free');
    expect((await toggle(businessId, true)).body).toMatchObject({
      code: 'premium',
      expiresAt: '2026-02-28T12:00:00.000Z',
    });
    expect((await toggle(businessId, true)).status).toBe(409);
    expect(
      (
        await call(
          resume,
          '/api/v1/biz/subscription/resume',
          as({ method: 'POST', body: { businessId } }),
        )
      ).status,
    ).toBe(409);
    await runSubscriptionRenewals(new Date('2026-02-28T12:00:00.000Z'));
    expect(
      await prisma.subscription.findUnique({ where: { businessId }, include: { plan: true } }),
    ).toMatchObject({ adminTrial: false, plan: { code: 'free' }, pendingPlanCode: null });
    expect(await prisma.payment.count({ where: { businessId } })).toBe(0);
  });
});
