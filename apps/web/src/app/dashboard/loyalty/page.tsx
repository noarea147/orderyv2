import { prisma } from '@ordery/db';
import { dashboardPage } from '@/server/dashboard/page';
import { Forbidden } from '@/components/dashboard/forbidden';
import { LoyaltyDesk } from './loyalty-desk';

export default async function LoyaltyPage() {
  const page = await dashboardPage();
  if (!page.can('order:board')) return <Forbidden />;
  const program = await prisma.loyaltyProgram.findUnique({ where: { venueId: page.venueId } });
  return <LoyaltyDesk key={page.venueId} venueId={page.venueId} name={page.venue.name} program={program} owner={page.role === 'owner'} />;
}
