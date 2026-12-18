import { Badge, Button, ErrorState } from '@ordery/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { AcceptInviteButton } from '@/components/auth/accept-invite-button';
import { AuthCard } from '@/components/auth/auth-card';
import { getSession } from '@/server/auth/session';
import { serverNow } from '@/server/clock';
import { getInvite } from '@/server/staff-invites';

export const metadata: Metadata = { robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/**
 * Staff invitation landing page (`/invite/<token>`, the link sent by email / SMS):
 * shows the venue and role, asks guests to sign in or create an account, then accepts.
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations();
  const invite = /^[\w-]{10,200}$/.test(token) ? await getInvite(token, await serverNow()) : null;

  if (!invite || invite.state !== 'pending') {
    return (
      <div className="container max-w-lg py-16">
        <ErrorState
          title={t('errors.notFound')}
          description={t('errors.notFoundBody')}
          action={
            <Button asChild variant="outline">
              <Link href="/">{t('errors.goHome')}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { user } = await getSession();
  const next = `/invite/${invite.token}`;

  return (
    <AuthCard
      title={t('dashboard.staff.acceptTitle', { venue: invite.venue.name })}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{t(`dashboard.staff.roles.${invite.role}`)}</Badge>
          <span>{t(`dashboard.staff.roleHints.${invite.role}`)}</span>
        </span>
      }
    >
      {user ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            <span className="ltr-nums font-semibold text-foreground">{user.email}</span>
            {invite.recipient ? <span className="ltr-nums"> → {invite.recipient}</span> : null}
          </p>
          <AcceptInviteButton token={invite.token} label={t('dashboard.staff.accept')} />
        </div>
      ) : (
        <div className="grid gap-2">
          <p className="mb-2 text-sm text-muted-foreground">{t('auth.loginRequired')}</p>
          <Button asChild size="lg">
            <Link href={`/login?next=${encodeURIComponent(next)}`}>{t('auth.login')}</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href={`/signup?next=${encodeURIComponent(next)}`}>{t('auth.signup')}</Link>
          </Button>
        </div>
      )}
    </AuthCard>
  );
}
