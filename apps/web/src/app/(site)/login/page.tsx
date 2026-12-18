import { hasDashboardAccess } from '@ordery/shared';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/components/auth/auth-card';
import { LoginForm } from '@/components/auth/login-form';
import { sameOriginPath } from '@/lib/safe-path';
import { getSession } from '@/server/auth/session';
import { env } from '@/server/env';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav');
  return { title: t('login'), robots: { index: false } };
}

function safeNext(next: string | string[] | undefined): string | null {
  const value = Array.isArray(next) ? next[0] : next;
  return sameOriginPath(value);
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const next = safeNext((await searchParams).next);
  const session = await getSession();
  if (session.user && !session.user.banned) {
    redirect(next ?? (session.isAdmin ? '/admin' : hasDashboardAccess(session.actor) ? '/dashboard' : '/'));
  }
  const t = await getTranslations('auth');
  const signupHref = next ? `/signup?next=${encodeURIComponent(next)}` : '/signup';

  return (
    <AuthCard
      title={t('loginTitle')}
      subtitle={next ? t('loginRequired') : undefined}
      footer={
        <>
          {t('noAccount')}{' '}
          <Link href={signupHref} className="font-semibold text-secondary underline-offset-4 hover:underline">
            {t('signup')}
          </Link>
        </>
      }
    >
      <LoginForm next={next} googleEnabled={env.googleEnabled} />
    </AuthCard>
  );
}
