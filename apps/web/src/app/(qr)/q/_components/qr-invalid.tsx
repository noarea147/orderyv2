import { buttonVariants, EmptyState } from '@ordery/ui';
import { QrCode } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

/** Unknown, regenerated or unpublished QR code. */
export async function QrInvalid() {
  const t = await getTranslations('qrMenu');
  const tc = await getTranslations('errors');
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md items-center px-4">
      <EmptyState
        icon={<QrCode aria-hidden />}
        title={t('invalid')}
        description={t('askStaff')}
        action={
          <Link href="/explore" className={buttonVariants({ variant: 'outline' })}>
            {tc('goHome')}
          </Link>
        }
      />
    </main>
  );
}
