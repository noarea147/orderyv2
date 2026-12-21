import { prisma } from '@ordery/db';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/auth-card';
import { getSession } from '@/server/auth/session';
import { Claim } from './claim';

export default async function ClaimBusiness({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  const { user } = await getSession();
  const t = await getTranslations('merchantSetup');
  const invitation = user
    ? await prisma.business.findFirst({
        where: { id: businessId, pendingOwnerEmail: user.email.toLowerCase() },
        select: { venues: { take: 1, select: { name: true } } },
      })
    : null;
  return (
    <AuthCard title={t('accept')} subtitle={invitation?.venues[0]?.name}>
      <Claim businessId={businessId} email={user?.email ?? null} />
    </AuthCard>
  );
}
