'use client';

import { Button, FormError, Input } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { api, errorMessageKey, isApiClientError } from '@/lib/api-client';

/**
 * Deletes a business the user owns (`DELETE /api/v1/biz/businesses/:id`) after they typed its name.
 * Shown on `/account/delete` (an owner must do this before the account can go) and in the
 * dashboard settings.
 */
export function DeleteBusinessForm({
  business,
  onDeleted,
}: {
  business: { id: string; displayName: string };
  onDeleted: () => void;
}) {
  const t = useTranslations();
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `delete-business-${business.id}`;
  const matches = typed.trim().toLocaleLowerCase() === business.displayName.trim().toLocaleLowerCase();

  const remove = async () => {
    setPending(true);
    setError(null);
    try {
      await api.delete(`/biz/businesses/${business.id}`, { body: { confirm: typed.trim() } });
    } catch (e) {
      setPending(false);
      const reason = isApiClientError(e) ? (e.details as { reason?: string } | undefined)?.reason : undefined;
      setError(reason === 'business_has_open_purchases' ? t('bizApi.businessDelete.blocked') : t(errorMessageKey(e)));
      return;
    }
    setPending(false);
    onDeleted();
  };

  return (
    <div className="space-y-3" data-testid="delete-business">
      <p className="text-sm text-muted-foreground">
        {t('accountDelete.businessBody', { name: business.displayName })}
      </p>
      <label htmlFor={inputId} className="block text-sm font-semibold">
        {t('accountDelete.businessConfirm', { name: business.displayName })}
      </label>
      <Input
        id={inputId}
        aria-label={t('accountDelete.businessConfirmLabel')}
        autoComplete="off"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      <FormError>{error}</FormError>
      <Button type="button" variant="destructive" disabled={!matches} loading={pending} onClick={remove}>
        {t('accountDelete.businessButton')}
      </Button>
    </div>
  );
}
