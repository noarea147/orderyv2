import { APP_NAME, SUPPORT_EMAIL } from '@ordery/shared';
import { Button } from '@ordery/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { DeleteAccountPanel } from '@/components/account/delete-account-panel';
import { getSession } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

/** Bullet keys of `accountDelete.*`: what deletion erases (`d*`) and what it keeps (`k*`). */
const DELETED = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'] as const;
const KEPT = ['k1', 'k2', 'k3', 'k4', 'k5'] as const;

const ACCOUNT_DELETE_PATH = '/account/delete';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('accountDelete');
  return {
    title: t('title'),
    description: t('metaDescription', { app: APP_NAME }),
    alternates: { canonical: ACCOUNT_DELETE_PATH },
  };
}

/**
 * Public account-deletion page (Google Play's "delete account" URL): what is deleted and kept
 * (mirrors `deleteAccount` in `server/public/account.ts`), and how to do it, in the app or here.
 * No login required to read it; signed-in visitors can delete from the page.
 */
export default async function AccountDeletePage() {
  const [t, auth] = await Promise.all([getTranslations(), getSession()]);
  const user = auth.user && !auth.user.banned ? auth.user : null;
  const loginHref = `/login?next=${encodeURIComponent(ACCOUNT_DELETE_PATH)}`;

  return (
    <div className="container py-12">
      <article className="mx-auto max-w-3xl space-y-10">
        <header className="space-y-3">
          <h1 className="font-display text-3xl font-extrabold sm:text-4xl">{t('accountDelete.title')}</h1>
          <p className="text-lg leading-relaxed">{t('accountDelete.intro', { app: APP_NAME })}</p>
        </header>

        <section aria-labelledby="deleted-title" className="space-y-3">
          <h2 id="deleted-title" className="font-display text-xl font-bold">
            {t('accountDelete.deletedTitle')}
          </h2>
          <ul className="list-disc space-y-2 ps-6 leading-relaxed text-muted-foreground">
            {DELETED.map((key) => (
              <li key={key}>{t(`accountDelete.${key}`)}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="kept-title" className="space-y-3">
          <h2 id="kept-title" className="font-display text-xl font-bold">
            {t('accountDelete.keptTitle')}
          </h2>
          <ul className="list-disc space-y-2 ps-6 leading-relaxed text-muted-foreground">
            {KEPT.map((key) => (
              <li key={key}>{t(`accountDelete.${key}`, { deletedUser: t('review.deletedUser') })}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="when-title" className="space-y-3">
          <h2 id="when-title" className="font-display text-xl font-bold">
            {t('accountDelete.whenTitle')}
          </h2>
          <p className="leading-relaxed text-muted-foreground">{t('accountDelete.whenBody')}</p>
          <p className="rounded-xl border-s-4 border-secondary bg-secondary/5 p-4 text-sm">
            {t('accountDelete.businessNote', { app: APP_NAME })}
          </p>
        </section>

        <section aria-labelledby="how-title" className="space-y-6">
          <h2 id="how-title" className="font-display text-xl font-bold">
            {t('accountDelete.howTitle')}
          </h2>
          <div className="space-y-2">
            <h3 className="font-bold">
              <span className="ltr-nums me-2 text-primary">1.</span>
              {t('accountDelete.appTitle', { app: APP_NAME })}
            </h3>
            <p className="leading-relaxed text-muted-foreground">
              {t('accountDelete.appBody', { tab: t('nav.profile'), button: t('profile.deleteAccount') })}
            </p>
          </div>
          <div className="space-y-3">
            <h3 className="font-bold">
              <span className="ltr-nums me-2 text-primary">2.</span>
              {t('accountDelete.webTitle')}
            </h3>
            <DeleteAccountPanel
              name={user?.name ?? null}
              businesses={user ? auth.memberships.businesses.map((b) => ({ id: b.id, displayName: b.displayName })) : []}
            >
              <div className="space-y-4 rounded-xl border bg-card p-5">
                <p className="text-sm">{t('accountDelete.signedOutBody')}</p>
                <Button asChild>
                  <Link href={loginHref} data-testid="account-delete-login">
                    {t('accountDelete.loginCta')}
                  </Link>
                </Button>
              </div>
            </DeleteAccountPanel>
          </div>
          <div className="space-y-2">
            <h3 className="font-bold">{t('accountDelete.contactTitle')}</h3>
            <p className="leading-relaxed text-muted-foreground">
              {t.rich('accountDelete.contactBody', {
                email: SUPPORT_EMAIL,
                mail: (chunks) => (
                  <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className="font-semibold text-primary hover:underline">
                    {chunks}
                  </a>
                ),
              })}
            </p>
          </div>
        </section>

        <footer className="border-t pt-6 text-sm">
          <Link href="/legal/privacy" className="font-semibold text-primary hover:underline">
            {t('accountDelete.privacyLink')}
          </Link>
        </footer>
      </article>
    </div>
  );
}
