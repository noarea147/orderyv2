'use client';

import { Button, FormError, Input } from '@ordery/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import {
  VenueProfileFields,
  emptyVenueProfile,
  validateVenueProfile,
  venueProfilePayload,
} from '@/components/dashboard/venue-profile-form';
import { api } from '@/lib/api-client';

export default function CreateBusinessPage() {
  const t = useTranslations('merchantSetup');
  const nav = useTranslations('admin.nav');
  const router = useRouter();
  const cache = useQueryClient();
  const message = useErrorMessage();
  const [value, setValue] = useState(emptyVenueProfile);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get('email');
    const found = validateVenueProfile(value);
    if (!value.phone.trim()) found.phone = 'required';
    setErrors(found);
    if (Object.keys(found).length) return setError(t('validation'));
    setBusy(true);
    setError('');
    try {
      const result = await api.post<{ venueId: string }>('/admin/businesses', {
        email,
        venue: venueProfilePayload(value),
      });
      void cache.invalidateQueries({ queryKey: ['admin', 'venues'] });
      router.replace('/admin/venues/' + result.venueId + '/manage');
    } catch (cause) {
      setError(message(cause));
      setBusy(false);
    }
  }

  return (
    <form className="mx-auto max-w-3xl space-y-6" onSubmit={submit}>
      <Link className="text-sm underline" href="/admin/venues">
        {nav('venues')}
      </Link>
      <div>
        <h1 className="page-title">{t('create')}</h1>
        <p className="page-subtitle">{t('draft')}</p>
      </div>
      <label className="block space-y-2 font-medium">
        {t('email')}
        <Input name="email" type="email" dir="ltr" autoComplete="off" required />
      </label>
      <VenueProfileFields
        value={value}
        onChange={setValue}
        errors={errors}
        sections={['identity', 'location', 'contact', 'amenities']}
      />
      <FormError>{error}</FormError>
      <Button type="submit" loading={busy}>
        {t('create')}
      </Button>
    </form>
  );
}
