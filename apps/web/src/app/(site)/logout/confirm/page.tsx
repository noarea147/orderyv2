import { Button } from '@ordery/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { AuthCard } from '@/components/auth/auth-card';

export const metadata: Metadata = { robots: { index: false } };

/** Landing spot of `GET /logout`: one button that posts to `/logout`. */
export default async function LogoutConfirmPage() {
  const t = await getTranslations();
  return (
    <AuthCard title={t('nav.logout')}>
      <form method="post" action="/logout" className="grid gap-2">
        <Button type="submit">{t('nav.logout')}</Button>
        <Button asChild variant="ghost">
          <Link href="/">{t('common.cancel')}</Link>
        </Button>
      </form>
    </AuthCard>
  );
}
