import { Button } from '@ordery/ui';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Logo } from '@/components/logo';

export default async function NotFound() {
  const t = await getTranslations('errors');
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <Logo />
      <div className="space-y-2">
        <p className="ltr-nums font-display text-6xl font-extrabold text-primary">404</p>
        <h1 className="font-display text-2xl font-bold">{t('notFound')}</h1>
        <p className="mx-auto max-w-md text-muted-foreground">{t('notFoundBody')}</p>
      </div>
      <Button asChild>
        <Link href="/">{t('goHome')}</Link>
      </Button>
    </main>
  );
}
