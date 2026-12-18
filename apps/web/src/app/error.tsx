'use client';

import { Button, ErrorState } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';

/** Error boundary of every route segment below the root layout (which keeps providing i18n). */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="container max-w-lg py-16">
      <ErrorState
        title={t('errors.generic')}
        description={error.digest ? <span className="ltr-nums font-mono text-xs">ref: {error.digest}</span> : undefined}
        action={<Button onClick={reset}>{t('common.retry')}</Button>}
      />
    </div>
  );
}
