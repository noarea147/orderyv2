'use client';

import { Button, FormError, Input } from '@ordery/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { api } from '@/lib/api-client';

export function OwnerControls({
  id,
  pending,
  email,
  plan,
  until,
  count,
}: {
  id: string;
  pending: boolean;
  email: string;
  plan: string;
  until: string | null;
  count: number;
}) {
  const t = useTranslations('merchantSetup');
  const locale = useLocale();
  const router = useRouter();
  const cache = useQueryClient();
  const message = useErrorMessage();
  const [address, setAddress] = useState(email);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [url, setUrl] = useState('');
  const paid = !until && plan !== 'free';
  async function run(action: 'email' | 'copy' | 'premium') {
    setBusy(action);
    setError('');
    const base = '/admin/businesses/' + id;
    try {
      if (action === 'premium') {
        await api.post(base + '/premium', { enabled: !until });
        void cache.invalidateQueries({ queryKey: ['biz'] });
      } else {
        setUrl('');
        setNotice('');
        const result = await api.post<{ url?: string; sent?: boolean }>(base + '/invite', {
          email: address.trim(),
          delivery: action,
          locale,
        });
        if (result.url) {
          try {
            await navigator.clipboard.writeText(result.url);
            setNotice(t('copied'));
          } catch {
            setUrl(result.url);
          }
        } else if (result.sent) setNotice(t('sent'));
        else setError(t('failed'));
      }
      void cache.invalidateQueries({ queryKey: ['admin', 'venues'] });
      router.refresh();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="space-y-3 rounded-2xl border bg-card p-5">
        <h2 className="font-bold">{t('email')}</h2>
        {pending ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run('email');
            }}
          >
            <Input
              type="email"
              aria-label={t('email')}
              dir="ltr"
              required
              value={address}
              disabled={!!busy}
              onChange={(e) => {
                setAddress(e.target.value);
                setUrl('');
                setNotice('');
              }}
            />
            <p className="text-sm text-muted-foreground">{t('expiry')}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!!busy} loading={busy === 'email'}>
                {t('send')}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!!busy || !address.trim()}
                loading={busy === 'copy'}
                onClick={() => void run('copy')}
              >
                {t('copy')}
              </Button>
            </div>
            {url && (
              <Input
                aria-label={t('copy')}
                dir="ltr"
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
              />
            )}
            <p role="status" className="text-sm">
              {notice}
            </p>
          </form>
        ) : (
          <p className="break-all" dir="ltr">
            {email}
          </p>
        )}
      </section>
      <section id="premium" className="space-y-3 rounded-2xl border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold">{t('trial')}</h2>
          <button
            type="button"
            role="switch"
            aria-label={t('trial')}
            aria-checked={!!until}
            disabled={paid || !!busy}
            onClick={() => void run('premium')}
            className="flex h-7 w-12 shrink-0 items-center rounded-full bg-muted-foreground p-1 aria-checked:justify-end aria-checked:bg-primary disabled:opacity-40"
          >
            <span className="size-5 rounded-full bg-white shadow" />
          </button>
        </div>
        <p className="text-sm text-muted-foreground">
          {paid
            ? t('paid')
            : until
              ? t('until', {
                  date: new Date(until).toLocaleDateString(locale, { timeZone: 'Africa/Tunis' }),
                })
              : t('free')}
        </p>
        {count > 1 && <p className="text-sm font-semibold">{t('all', { count })}</p>}
      </section>
      <FormError>{error}</FormError>
    </div>
  );
}
