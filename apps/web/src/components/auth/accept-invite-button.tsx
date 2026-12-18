'use client';

import { Button, FormError } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { switchVenueAction } from '@/app/dashboard/actions';
import { api, errorMessageKey, isApiClientError } from '@/lib/api-client';

/** Accepts the invitation, selects the joined venue and opens the dashboard. */
export function AcceptInviteButton({ token, label }: { token: string; label: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await api.post<{ venue: { id: string } }>('/staff-invites/accept', { token });
      await switchVenueAction(result.venue.id);
      router.replace('/dashboard');
      router.refresh();
    } catch (cause) {
      setPending(false);
      // The server message says precisely why (wrong account, expired…): show it when there is one.
      setError(isApiClientError(cause) && cause.status < 500 ? cause.message : t(errorMessageKey(cause)));
    }
  };

  return (
    <div className="space-y-3">
      <FormError>{error}</FormError>
      <Button className="w-full" size="lg" loading={pending} onClick={accept}>
        {label}
      </Button>
    </div>
  );
}
