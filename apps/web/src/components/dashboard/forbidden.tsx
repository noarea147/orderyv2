import { EmptyState } from '@ordery/ui';
import { Lock } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

/** Shown instead of a dashboard page the caller's staff role cannot open. */
export async function Forbidden() {
  const te = await getTranslations('errors');
  const t = await getTranslations('dashboard');
  return <EmptyState icon={<Lock aria-hidden="true" />} title={te('forbidden')} description={t('ui.forbiddenHint')} />;
}
