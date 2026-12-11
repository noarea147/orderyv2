import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/auth-card';
import { ResetPasswordForm } from '@/components/auth/reset-password-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  // The address carries the reset token: never send it to other sites.
  return { title: t('resetTitle'), robots: { index: false }, referrer: 'no-referrer' };
}

/**
 * Step 2: the link of the email goes through Better Auth (`/api/v1/auth/reset-password/<token>`),
 * which checks the token and lands here with `?token=…`, or `?error=INVALID_TOKEN`.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[]; error?: string | string[] }>;
}) {
  const { token, error } = await searchParams;
  const t = await getTranslations('auth');
  return (
    <AuthCard title={t('resetTitle')}>
      <ResetPasswordForm token={typeof token === 'string' && token !== '' && !error ? token : null} />
    </AuthCard>
  );
}
