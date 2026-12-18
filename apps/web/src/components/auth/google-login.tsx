'use client';
import { Button } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { authClient, safeNextPath } from '@/lib/auth-client';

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
    <Button type="button" variant="outline" className="w-full" onClick={start} disabled={pending}>
      <GoogleIcon />{t('auth.continueWithGoogle')}
    </Button>
    {failed && <p role="alert">{t('errors.validation')}</p>}
    <div className="flex items-center gap-3 text-xs uppercase text-muted-foreground">
      <span className="h-px flex-1 bg-border" />{t('common.or')}<span className="h-px flex-1 bg-border" />
    </div>
  </div>;
}
