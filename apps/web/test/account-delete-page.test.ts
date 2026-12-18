/**
 * Public account-deletion page (`/account/delete`): it calls `DELETE /api/v1/me` with the browser's
 * cookie session (so the CSRF origin check applies), it is listed in the sitemap, and its copy
 * exists in the three languages with the same placeholders.
 */
import { prisma } from '@ordery/db';
import { getMessages } from '@ordery/shared/i18n';
import { describe, expect, it } from 'vitest';
import { DELETE as meDelete, GET as meGet } from '@/app/api/v1/me/route';
import sitemap from '@/app/sitemap';
import { auth } from '@/server/auth/auth';
import { MemoryStorage, setStorage } from '@/server/storage';
import { ORIGIN, call } from './helpers';

/** Signs a fresh customer up and returns the `cookie` header of the session (what the browser sends). */
async function cookieSession(email: string): Promise<string> {
  const response = await auth.api.signUpEmail({
    body: { name: 'Leila Page', email, password: 'Delete1234!' },
    asResponse: true,
  });
  expect(response.status).toBe(200);
  const cookies = response.headers.getSetCookie().map((c) => c.split(';')[0]!);
  expect(cookies.some((c) => c.includes('session_token='))).toBe(true);
  return cookies.join('; ');
}

describe('/account/delete', () => {
  it('deletes the signed-in account with the cookie session from the page, never cross-site', async () => {
    const email = `delete-page-${Date.now()}@ordery.local`;
    const cookie = await cookieSession(email);
    expect((await call(meGet, '/api/v1/me', { headers: { cookie } })).status).toBe(200);

    const forged = await call(meDelete, '/api/v1/me', {
      method: 'DELETE',
      headers: { cookie, origin: 'https://evil.example' },
      body: { confirm: true },
    });
    expect(forged.status).toBe(403);
    expect(await prisma.user.findUnique({ where: { email } })).not.toBeNull();

    // What the page's fetch sends: same origin, `{ confirm: true }`.
    const deleted = await call(meDelete, '/api/v1/me', {
      method: 'DELETE',
      headers: { cookie, origin: ORIGIN, referer: `${ORIGIN}/account/delete` },
      body: { confirm: true },
    });
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ deleted: true });
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    // The sessions went with the user: the cookie no longer authenticates.
    expect((await call(meGet, '/api/v1/me', { headers: { cookie } })).status).toBe(401);
  });

  it('removes the avatar files it hosts along with the account', async () => {
    const storage = new MemoryStorage();
    setStorage(storage);
    try {
      const email = `delete-avatar-${Date.now()}@ordery.local`;
      const cookie = await cookieSession(email);
      const keys = ['thumb', 'card', 'full'].map((size) => `avatar/2026/12/abc123-${size}.webp`);
      for (const key of keys) await storage.put(key, Buffer.from('x'), { contentType: 'image/webp' });
      await storage.put('avatar/2026/12/other-card.webp', Buffer.from('x'), { contentType: 'image/webp' });
      const user = await prisma.user.update({ where: { email }, data: { image: '/api/files/avatar/2026/12/abc123-card.webp' } });
      // Only an avatar the person uploaded is removed: the upload record says so.
      await prisma.upload.create({ data: { keyBase: 'avatar/2026/12/abc123', userId: user.id } });

      const deleted = await call(meDelete, '/api/v1/me', {
        method: 'DELETE',
        headers: { cookie, origin: ORIGIN },
        body: { confirm: true },
      });
      expect(deleted.status).toBe(200);
      for (const key of keys) expect(await storage.get(key)).toBeNull();
      expect(await storage.get('avatar/2026/12/other-card.webp')).not.toBeNull();
    } finally {
      setStorage(null);
    }
  });

  it('is listed in the sitemap', async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain(`${ORIGIN}/account/delete`);
  });

  it('has the same keys and placeholders in French, Arabic and English', () => {
    const placeholders = (text: string) => [...text.matchAll(/[{<]\/?(\w+)/g)].map((m) => m[0]).sort();
    const copy = (locale: 'fr' | 'ar' | 'en') =>
      (getMessages(locale) as unknown as { accountDelete: Record<string, string> }).accountDelete;
    const fr = copy('fr');
    for (const locale of ['ar', 'en'] as const) {
      const other = copy(locale);
      expect(Object.keys(other).sort()).toEqual(Object.keys(fr).sort());
      for (const key of Object.keys(fr)) {
        expect(placeholders(other[key]!), `${locale}.accountDelete.${key}`).toEqual(placeholders(fr[key]!));
      }
    }
  });
});
