'use client';

import { passwordSchema } from '@ordery/shared';
import { Button, FormError, FormField, Input } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { authClient } from '@/lib/auth-client';

export function ResetPasswordForm({ token }: { token: string | null }) {
  const t = useTranslations();
  const [state, setState] = useState<'form' | 'invalid' | 'done'>(token ? 'form' : 'invalid');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [pending, setPending] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = passwordSchema.safeParse(form.get('password'));
    if (!parsed.success) {
      setErrors({ password: t('auth.passwordHint') });
      return;
    }
    if (form.get('confirm') !== parsed.data) {
      setErrors({ confirm: t('auth.passwordMismatch') });
      return;
    }
    setErrors({});
    setPending(true);
    const result = await authClient.resetPassword({ newPassword: parsed.data, token: token ?? '' });
    setPending(false);
    if (!result.error) setState('done');
    else if (result.error.code === 'INVALID_TOKEN') setState('invalid');
    else setErrors({ form: result.error.status === 429 ? t('errors.rateLimited') : t('errors.generic') });
  };

  if (state !== 'form') {
    const done = state === 'done';
    return (
      <div className="space-y-5">
        <p role="status" className="text-sm" data-testid={done ? 'reset-done' : 'reset-invalid'}>
          {done ? t('auth.resetDone') : t('auth.resetLinkInvalid')}
        </p>
        <Button asChild className="w-full">
          <Link href={done ? '/login' : '/forgot-password'}>{done ? t('auth.login') : t('auth.resetNewLink')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <FormError>{errors.form}</FormError>
      <FormField label={t('auth.newPassword')} error={errors.password} hint={t('auth.passwordHint')} required>
        <Input type="password" name="password" autoComplete="new-password" dir="ltr" minLength={8} required />
      </FormField>
      <FormField label={t('auth.confirmPassword')} error={errors.confirm} required>
        <Input type="password" name="confirm" autoComplete="new-password" dir="ltr" minLength={8} required />
      </FormField>
      <Button type="submit" className="w-full" loading={pending}>
        {t('auth.resetSubmit')}
      </Button>
    </form>
  );
}
