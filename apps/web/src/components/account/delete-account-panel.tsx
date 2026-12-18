'use client';

import { APP_NAME } from '@ordery/shared/constants';
import { Button, FormError } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { api, errorMessageKey, isApiClientError } from '@/lib/api-client';
import { authClient } from '@/lib/auth-client';
import { DeleteBusinessForm } from './delete-business-form';

type Step = 'idle' | 'confirm' | 'done';

/**
 * Signed-in half of `/account/delete`: a button, then an explicit confirmation step that calls
 * `DELETE /api/v1/me` (same-origin fetch, so the CSRF origin check passes), then a done state.
 * The server already deleted the sessions; `signOut` only clears the stale cookie. Rendered for
 * signed-out visitors too (`name` null → `children`), so the done state survives the refresh that
 * re-renders the page signed out. An owner first deletes their business here (typing its name);
 * the page then re-renders with the account button.
 */
export function DeleteAccountPanel({
  name,
  businesses = [],
  children,
}: {
  name: string | null;
  /** Businesses the user owns: each has to be deleted before the account can be. */
  businesses?: { id: string; displayName: string }[];
  children: ReactNode;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [step, setStep] = useState<Step>('idle');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setPending(true);
    setError(null);
    try {
      await api.delete<{ deleted: true }>('/me', { body: { confirm: true } });
    } catch (e) {
      setPending(false);
      const reason = isApiClientError(e) ? (e.details as { reason?: string } | undefined)?.reason : undefined;
      setError(reason === 'owns_business' ? t('publicApi.accountHasBusiness') : t(errorMessageKey(e)));
      return;
    }
    await authClient.signOut().catch(() => undefined);
    setPending(false);
    setStep('done');
    router.refresh();
  };

  if (step === 'done') {
    return (
      <div role="status" data-testid="account-deleted" className="space-y-2 rounded-xl border bg-card p-5">
        <p className="font-display text-lg font-bold">{t('accountDelete.doneTitle')}</p>
        <p className="text-sm text-muted-foreground">{t('accountDelete.doneBody', { app: APP_NAME })}</p>
      </div>
    );
  }

  if (name === null) return children;

  if (businesses.length > 0) {
    return (
      <div className="space-y-5 rounded-xl border bg-card p-5">
        <p className="text-sm">{t('accountDelete.signedInAs', { name })}</p>
        <p className="font-bold">{t('accountDelete.businessTitle')}</p>
        {businesses.map((business) => (
          <DeleteBusinessForm key={business.id} business={business} onDeleted={() => router.refresh()} />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-xl border bg-card p-5">
      <p className="text-sm">{t('accountDelete.signedInAs', { name })}</p>
      <FormError>{error}</FormError>
      {step === 'idle' ? (
        <Button type="button" variant="destructive" onClick={() => setStep('confirm')}>
          {t('accountDelete.button')}
        </Button>
      ) : (
        <div role="alertdialog" aria-labelledby="delete-confirm-title" aria-describedby="delete-confirm-body" className="space-y-3">
          <p id="delete-confirm-title" className="font-bold">
            {t('accountDelete.confirmTitle')}
          </p>
          <p id="delete-confirm-body" className="text-sm text-muted-foreground">
            {t('accountDelete.confirmBody')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" loading={pending} onClick={remove}>
              {t('accountDelete.confirmButton')}
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setStep('idle')}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
