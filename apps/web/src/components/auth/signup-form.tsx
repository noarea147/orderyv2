'use client';

import { signUpSchema } from '@ordery/shared';
import { Button, FormError, FormField, Input, cn, firstFieldErrors } from '@ordery/ui';
import { Store, UserRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { GoogleLogin } from './google-login';
import { useState, type FormEvent } from 'react';
import { authClient, safeNextPath } from '@/lib/auth-client';

export type SignupKind = 'customer' | 'business';

/**
 * One form for both audiences. Accounts are identical (role `customer`); a business owner simply
 * continues to the onboarding wizard, where creating the business makes them an owner.
 */
export function SignupForm({ next, initialKind, googleEnabled }: { googleEnabled?: boolean; next: string | null; initialKind: SignupKind }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [kind, setKind] = useState<SignupKind>(initialKind);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = signUpSchema.safeParse({
      name: form.get('name'),
      email: form.get('email'),
      password: form.get('password'),
      locale,
    });
    if (!parsed.success) {
      const fields = firstFieldErrors(parsed.error.flatten().fieldErrors);
      setErrors({
        ...(fields.name ? { name: t('errors.required') } : {}),
        ...(fields.email ? { email: t('errors.invalidEmail') } : {}),
        ...(fields.password ? { password: t('auth.passwordHint') } : {}),
      });
      setFormError(t('errors.validation'));
      return;
    }
    setErrors({});
    setFormError(null);
    setPending(true);
    const result = await authClient.signUp.email(parsed.data);
    if (result.error) {
      setPending(false);
      if (result.error.status === 429) setFormError(t('errors.rateLimited'));
      else if (result.error.status === 422 || /exist/i.test(result.error.message ?? '')) {
        setErrors({ email: t('auth.haveAccount') });
        setFormError(t('errors.validation'));
      } else setFormError(t('errors.generic'));
      return;
    }
    const destination = next ? safeNextPath(next) : kind === 'business' ? '/dashboard/onboarding' : '/';
    router.replace(destination);
    router.refresh();
  };

  const options: { value: SignupKind; label: string; icon: typeof Store }[] = [
    { value: 'customer', label: t('landing.findCta'), icon: UserRound },
    { value: 'business', label: t('nav.forBusinesses'), icon: Store },
  ];

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div role="radiogroup" aria-label={t('auth.signupTitle')} className="grid grid-cols-2 gap-2">
        {options.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={kind === value}
            onClick={() => setKind(value)}
            className={cn(
              'flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-center text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              kind === value
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-input bg-card text-muted-foreground hover:bg-accent',
            )}
          >
            <Icon className="size-5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {googleEnabled && <GoogleLogin next={next ?? (kind === 'business' ? '/dashboard/onboarding' : '/')} />}
      <FormError>{formError}</FormError>
      <FormField label={t('auth.name')} error={errors.name} required>
        <Input name="name" autoComplete="name" required />
      </FormField>
      <FormField label={t('auth.email')} error={errors.email} required>
        <Input type="email" name="email" autoComplete="email" inputMode="email" dir="ltr" required />
      </FormField>
      <FormField label={t('auth.password')} error={errors.password} hint={t('auth.passwordHint')} required>
        <Input type="password" name="password" autoComplete="new-password" dir="ltr" minLength={8} required />
      </FormField>
      <Button type="submit" className="w-full" loading={pending}>
        {kind === 'business' ? t('landing.businessCta') : t('auth.signup')}
      </Button>
      <p className="text-center text-xs text-muted-foreground">{t('auth.acceptTerms')}</p>
    </form>
  );
}
