'use client';

import { Button, FormError } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { switchVenueAction } from '@/app/dashboard/actions';
import { api } from '@/lib/api-client';

export function Claim({ businessId, email }: { businessId: string; email: string | null }) {
  const router = useRouter();
  const t = useTranslations('merchantSetup');
  const auth = useTranslations('auth');
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = 'ownerInvite:' + businessId;
  const next = encodeURIComponent('/claim-business/' + businessId);
  useEffect(() => {
    const fragment = location.hash.slice(1);
    if (fragment) {
      sessionStorage.setItem(key, /^[a-f0-9]{64}$/.test(fragment) ? fragment : '');
      history.replaceState(history.state, '', location.pathname);
    }
    setToken(sessionStorage.getItem(key) ?? '');
  }, [key]);

  async function claim() {
    setBusy(true);
    try {
      const result = await api.post<{ venue: { id: string } }>('/owner-invites/accept', {
        businessId,
        token,
      });
      sessionStorage.removeItem(key);
      await switchVenueAction(result.venue.id);
      router.replace('/dashboard');
      router.refresh();
    } catch {
      setError(t('invalid'));
      setBusy(false);
    }
  }

  if (token === null) return null;
  if (!token) return <FormError>{t('invalid')}</FormError>;
  return (
    <div className="space-y-4">
      <p>{t('intro')}</p>
      {email ? (
        <>
          <p dir="ltr" className="break-all font-medium">
            {email}
          </p>
          <Button className="w-full" loading={busy} onClick={claim}>
            {t('accept')}
          </Button>
        </>
      ) : (
        <>
          <Button className="w-full" asChild>
            <Link href={'/signup?as=business&next=' + next}>{auth('signup')}</Link>
          </Button>
          <Button className="w-full" variant="outline" asChild>
            <Link href={'/login?next=' + next}>{auth('login')}</Link>
          </Button>
        </>
      )}
      <FormError>{error}</FormError>
    </div>
  );
}
