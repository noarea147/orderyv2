'use client';

import { phoneSchema } from '@ordery/shared';
import { Button, Input } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { authClient } from '@/lib/auth-client';

type Section = 'name' | 'phone' | 'email' | 'password';

export function Settings({ name, email, phone, loginPhone }: { name: string; email: string; phone: string | null; loginPhone: string | null }) {
  const t = useTranslations('accountSettings');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ section: Section; key: 'phoneInvalid' | 'saved' | 'sent' | 'invalid' | 'failed' }>();
  async function save(event: FormEvent<HTMLFormElement>, section: Section) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const field = (key: string) => String(data.get(key) ?? '');
    const value = section === 'password' ? field(section) : field(section).trim();
    if (section === 'phone' && value && !phoneSchema.safeParse(value).success) {
      setNotice({ section, key: 'phoneInvalid' });
      return;
    }
    if ((!value && section !== 'phone') || (section === 'password' && value !== field('confirm'))) {
      setNotice({ section, key: 'invalid' });
      return;
    }
    setBusy(true);
    setNotice(undefined);
    try {
      const result = section === 'phone'
        ? await authClient.updateUser({ contactPhone: value || null })
        : section === 'name'
        ? await authClient.updateUser({ name: value })
        : section === 'email'
          ? await authClient.changeEmail({ newEmail: value, callbackURL: '/account' })
          : await authClient.changePassword({ currentPassword: field('current'), newPassword: value, revokeOtherSessions: true });
      if (result.error) {
        setNotice({ section, key: 'failed' });
        return;
      }
      if (section === 'password') form.reset();
      setNotice({ section, key: section === 'email' ? 'sent' : 'saved' });
      router.refresh();
    } catch {
      setNotice({ section, key: 'failed' });
    } finally { setBusy(false); }
  }
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-10">
      <h1 className="text-3xl font-bold">{t('title')}</h1>
      {loginPhone && <p>{t("loginPhone")} <bdi dir="ltr">{loginPhone}</bdi></p>}
      {(['name', 'phone', 'email', 'password'] as const).map(section => (
        <form key={section} onSubmit={event => save(event, section)} className="space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
          {section === 'password' && <label className="block space-y-2 font-medium">{t('current')}
            <Input required type="password" name="current" autoComplete="current-password" />
          </label>}
          <label className="block space-y-2 font-medium">{t(section)}
            {section === 'phone' ? (
              <Input name="phone" type="tel" dir="ltr" autoComplete="tel" defaultValue={phone ?? ''}
                maxLength={20} placeholder="+216 20 123 456" />
            ) : <Input required name={section} type={section === 'name' ? 'text' : section}
              autoComplete={section === 'password' ? 'new-password' : section}
              defaultValue={section === 'name' ? name : section === 'email' ? email : undefined}
              minLength={section === 'password' ? 8 : 1} maxLength={section === 'email' ? 254 : 128} />}
          </label>
          {section === 'password' && <>
            <label className="block space-y-2 font-medium">{t('confirm')}
              <Input required name="confirm" type="password" autoComplete="new-password" />
            </label>
            <Link className="block text-sm underline" href="/forgot-password">{t('forgot')}</Link>
          </>}
          <Button disabled={busy} type="submit">{t('save')}</Button>
          {notice?.section === section && <p role="status" className="text-sm">{t(notice.key)}</p>}
        </form>
      ))}
      <Link href="/account/delete" className="inline-block text-sm text-destructive underline">{t('delete')}</Link>
    </main>
  );
}
