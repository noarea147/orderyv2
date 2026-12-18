import { prisma } from '@ordery/db';
import { afterAll, describe, expect, it } from 'vitest';
import { GET as authGet, POST as authPost } from '@/app/api/v1/auth/[...all]/route';
import { clearMailbox, latestEmailTo } from '@/server/email';
import { ORIGIN } from './helpers';

const EMAIL = 'reset-me@ordery.local';
const OLD = 'old-password-1';
const NEW = 'new-password-2';

const post = (path: string, body: unknown) =>
  authPost(
    new Request(`${ORIGIN}/api/v1/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify(body),
    }),
  );
const signIn = async (password: string) => (await post('/sign-in/email', { email: EMAIL, password })).status;

/** Opens the emailed link: Better Auth checks the token and redirects to the reset page. */
async function followEmailLink(): Promise<URL> {
  const text = latestEmailTo(EMAIL)?.text ?? '';
  const link = /https?:\/\/\S+\/reset-password\/\S+/.exec(text)?.[0];
  expect(link).toBeTruthy();
  const res = await authGet(new Request(link as string));
  expect(res.status).toBe(302);
  return new URL(res.headers.get('location') as string);
}

describe('forgot / reset password', () => {
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: EMAIL } });
  });

  it('emails a one-time link in the user language, changes the password and signs every device out', async () => {
    expect((await post('/sign-up/email', { name: 'Rania', email: EMAIL, password: OLD, locale: 'ar' })).status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);

    // Without `redirectTo` too (other clients), the link ends on the reset page.
    expect((await post('/request-password-reset', { email: EMAIL })).status).toBe(200);
    expect(latestEmailTo(EMAIL)?.html).toContain('dir="rtl"');
    const page = await followEmailLink();
    expect(page.origin).toBe(ORIGIN);
    expect(page.pathname).toBe('/reset-password');
    const token = page.searchParams.get('token');
    expect(token).toBeTruthy();

    expect((await post('/reset-password', { token, newPassword: 'short' })).status).toBe(400);
    expect((await post('/reset-password', { token, newPassword: NEW })).status).toBe(200);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await signIn(OLD)).toBe(401);
    expect(await signIn(NEW)).toBe(200);

    // Used once: the same link and token are refused.
    const again = await post('/reset-password', { token, newPassword: 'another-password' });
    expect(again.status).toBe(400);
    expect(((await again.json()) as { code: string }).code).toBe('INVALID_TOKEN');
    expect((await followEmailLink()).searchParams.get('error')).toBe('INVALID_TOKEN');
  });

  it('answers the same for unknown addresses, without sending anything, and never links to another site', async () => {
    clearMailbox();
    const unknown = await post('/request-password-reset', { email: 'nobody@ordery.local', redirectTo: '/reset-password' });
    expect(unknown.status).toBe(200);
    expect(latestEmailTo('nobody@ordery.local')).toBeUndefined();
    // Better Auth refuses foreign origins outside of tests; the emailed link ignores them in any case.
    await post('/request-password-reset', { email: EMAIL, redirectTo: 'https://evil.example/x' });
    expect(latestEmailTo(EMAIL)?.html).not.toContain('evil.example');
    expect((await followEmailLink()).href).toMatch(new RegExp(`^${ORIGIN}/reset-password\\?token=`));
  });
});
