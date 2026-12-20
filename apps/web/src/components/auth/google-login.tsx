'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { authClient, safeNextPath } from '@/lib/auth-client';

function GoogleIcon() {
  return <svg aria-hidden="true" viewBox="0 0 48 48" className="size-[18px] shrink-0">
    <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.6-4 6v5h6.5c3.8-3.5 6.1-8.7 6.1-14.7z" />
    <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.5-5c-1.8 1.2-4.1 1.9-7 1.9-5.4 0-10-3.7-11.7-8.7h-6.7v5.2A20 20 0 0024 44z" />
    <path fill="#FBBC05" d="M12.3 27.4a12 12 0 010-7.2V15H5.6a20 20 0 000 17.6z" />
    <path fill="#EA4335" d="M24 7.8c3 0 5.7 1 7.8 3l5.8-5.8A19.4 19.4 0 0024 0 20 20 0 005.6 15l6.7 5.2C14 13.2 18.6 7.8 24 7.8z" />
  </svg>;
}

export function GoogleLogin({ next }: { next: string | null }) {
  const t = useTranslations();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function start() {
    setPending(true);
    setFailed(false);
    try {
      const result = await authClient.signIn.social({ provider: 'google', callbackURL: safeNextPath(next) });
      if (result.error) setFailed(true);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  return <div className="space-y-3">
    <button type="button" onClick={start} disabled={pending} className="mx-auto flex h-11 w-full max-w-sm items-center justify-center gap-3 rounded-full border border-[#747775] bg-white px-4 text-sm font-medium text-[#3c4043] shadow-none transition-colors hover:bg-[#f8faff] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285f4] disabled:cursor-wait disabled:opacity-60">
      <GoogleIcon />{t('auth.continueWithGoogle')}
    </button>
    {failed && <p role="alert">{t('errors.validation')}</p>}
    <div className="flex items-center gap-3 text-xs uppercase text-muted-foreground">
      <span className="h-px flex-1 bg-border" />{t('common.or')}<span className="h-px flex-1 bg-border" />
    </div>
  </div>;
}
