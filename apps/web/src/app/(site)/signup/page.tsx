import { env } from '@/server/env';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/components/auth/auth-card';
import { SignupForm } from '@/components/auth/signup-form';
import { sameOriginPath } from '@/lib/safe-path';
import { getSession } from '@/server/auth/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav');
  return { title: t('signup') };
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; as?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawNext = first(params.next);
  const next = sameOriginPath(rawNext);
  const kind = first(params.as) === 'business' ? 'business' : 'customer';

  const session = await getSession();
  if (session.user) redirect(next ?? (kind === 'business' ? '/dashboard' : '/'));

  const t = await getTranslations('auth');
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : '/login';

  return (
    <AuthCard
      title={kind === 'business' ? t('ownerSignupTitle') : t('signupTitle')}
      footer={
        <>
          {t('haveAccount')}{' '}
          <Link href={loginHref} className="font-semibold text-secondary underline-offset-4 hover:underline">
            {t('login')}
          </Link>
        </>
      }
    >
      <SignupForm googleEnabled={env.googleEnabled} next={next} initialKind={kind} />
    </AuthCard>
  );
}
