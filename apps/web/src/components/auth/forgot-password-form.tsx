'use client';

import { emailSchema } from '@ordery/shared';
import { Button, FormError, FormField, Input } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { authClient } from '@/lib/auth-client';

/** The answer is the same whether or not the account exists, so it cannot be used to find accounts. */
export function ForgotPasswordForm() {
  const t = useTranslations();
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = emailSchema.safeParse(new FormData(event.currentTarget).get('email'));
    if (!parsed.success) {
      setError(t('errors.invalidEmail'));
      return;
    }
    setPending(true);
    setError(null);
    const result = await authClient.requestPasswordReset({ email: parsed.data });
    setPending(false);
    if (result.error) {
      setError(result.error.status === 429 ? t('errors.rateLimited') : t('errors.generic'));
      return;
    }
    setSentTo(parsed.data);
  };

  if (sentTo) {
    return (
      <p role="status" className="text-sm" data-testid="forgot-sent">
        {t('auth.forgotSent', { email: sentTo })}
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <FormError>{error}</FormError>
      <FormField label={t('auth.email')} required>
        <Input type="email" name="email" autoComplete="email" inputMode="email" dir="ltr" required />
      </FormField>
      <Button type="submit" className="w-full" loading={pending}>
        {t('auth.forgotSubmit')}
      </Button>
    </form>
  );
}
