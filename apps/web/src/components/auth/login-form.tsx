'use client';

import { normalizeTunisianPhone } from '@ordery/shared';
import { Button, FormError, FormField, Input, Tabs, TabsContent, TabsList, TabsTrigger } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api-client';
import { authClient, safeNextPath } from '@/lib/auth-client';

interface MeLite {
  role: 'customer' | 'admin';
  businesses: unknown[];
  venues: unknown[];
}

/** Where a user lands after signing in when no `next` was requested. */
async function defaultDestination(): Promise<string> {
  try {
    const me = await api.get<MeLite>('/me');
    if (me.role === 'admin') return '/admin';
    if (me.businesses.length > 0 || me.venues.length > 0) return '/dashboard';
  } catch {
    // fall through to the home page
  }
  return '/';
}

function GoogleIcon() {
  return (
    <span
      aria-hidden="true"
      className="flex size-5 items-center justify-center rounded-full bg-white text-[13px] font-extrabold leading-none text-[#4285F4] ring-1 ring-border"
    >
      G
    </span>
  );
}

export function LoginForm({ next, googleEnabled }: { next: string | null; googleEnabled: boolean }) {
  const t = useTranslations();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [phone, setPhone] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);

  const finish = async () => {
    const destination = next ? safeNextPath(next) : await defaultDestination();
    router.replace(destination);
    router.refresh();
  };

  const onEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await authClient.signIn.email({
      email: String(form.get('email') ?? '').trim(),
      password: String(form.get('password') ?? ''),
    });
    if (result.error) {
      setPending(false);
      setError(result.error.status === 429 ? t('errors.rateLimited') : t('auth.invalidCredentials'));
      return;
    }
    await finish();
  };

  const onSendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = normalizeTunisianPhone(phone);
    if (!normalized) {
      setError(t('errors.invalidPhone'));
      return;
    }
    setPending(true);
    setError(null);
    const result = await authClient.phoneNumber.sendOtp({ phoneNumber: normalized });
    setPending(false);
    if (result.error) {
      setError(result.error.status === 429 ? t('errors.rateLimited') : t('errors.generic'));
      return;
    }
    setCodeSentTo(normalized);
  };

  const onVerifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!codeSentTo) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await authClient.phoneNumber.verify({
      phoneNumber: codeSentTo,
      code: String(form.get('code') ?? '').trim(),
    });
    if (result.error) {
      setPending(false);
      setError(t('errors.validation'));
      return;
    }
    await finish();
  };

  const onGoogle = async () => {
    setPending(true);
    await authClient.signIn.social({ provider: 'google', callbackURL: next ? safeNextPath(next) : '/' });
  };

  return (
    <div className="space-y-5">
      {googleEnabled ? (
        <>
          <Button variant="outline" className="w-full" onClick={onGoogle} disabled={pending}>
            <GoogleIcon />
            {t('auth.continueWithGoogle')}
          </Button>
          <div className="flex items-center gap-3 text-xs uppercase text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            {t('common.or')}
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      ) : null}

      <Tabs
        defaultValue="email"
        onValueChange={() => {
          setError(null);
        }}
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="email">{t('auth.email')}</TabsTrigger>
          <TabsTrigger value="phone">{t('common.phone')}</TabsTrigger>
        </TabsList>

        <TabsContent value="email">
          <form onSubmit={onEmailSubmit} className="space-y-4" noValidate>
            <FormError>{error}</FormError>
            <FormField label={t('auth.email')} required>
              <Input type="email" name="email" autoComplete="email" inputMode="email" dir="ltr" required />
            </FormField>
            <FormField label={t('auth.password')} required>
              <Input type="password" name="password" autoComplete="current-password" dir="ltr" required />
            </FormField>
            <p className="text-end text-sm">
              <Link href="/forgot-password" className="font-semibold text-secondary underline-offset-4 hover:underline">
                {t('auth.forgotPassword')}
              </Link>
            </p>
            <Button type="submit" className="w-full" loading={pending}>
              {t('auth.login')}
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="phone">
          {codeSentTo ? (
            <form onSubmit={onVerifyCode} className="space-y-4" noValidate>
              <FormError>{error}</FormError>
              <p className="text-sm text-muted-foreground">{t('auth.codeSent', { phone: codeSentTo })}</p>
              <FormField label={t('auth.verifyCode')} required>
                <Input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={6}
                  dir="ltr"
                  className="text-center text-lg tracking-[0.5em]"
                  required
                />
              </FormField>
              <Button type="submit" className="w-full" loading={pending}>
                {t('auth.verifyCode')}
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => setCodeSentTo(null)} disabled={pending}>
                {t('common.back')}
              </Button>
            </form>
          ) : (
            <form onSubmit={onSendCode} className="space-y-4" noValidate>
              <FormError>{error}</FormError>
              <FormField label={t('auth.phone')} hint={t('auth.phoneHint')} required>
                <Input
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  inputMode="tel"
                  dir="ltr"
                  placeholder="+216 20 123 456"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  required
                />
              </FormField>
              <Button type="submit" className="w-full" loading={pending}>
                {t('auth.sendCode')}
              </Button>
            </form>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
