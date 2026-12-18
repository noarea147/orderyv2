'use server';

import { prisma } from '@ordery/db';
import { isLocale } from '@ordery/shared/i18n';
import { cookies } from 'next/headers';
import { getSession } from '@/server/auth/session';
import { LOCALE_COOKIE } from './config';

/** Language switcher: remembers the choice in a cookie and on the signed-in user's profile. */
export async function setLocaleAction(locale: string): Promise<{ ok: boolean }> {
  if (!isLocale(locale)) return { ok: false };
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });
  const { user } = await getSession();
  if (user && user.locale !== locale) {
    await prisma.user.update({ where: { id: user.id }, data: { locale } }).catch(() => undefined);
  }
  return { ok: true };
}
