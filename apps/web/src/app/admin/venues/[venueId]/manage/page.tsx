import { prisma } from '@ordery/db';
import { hasFeature, toLocalDate } from '@ordery/shared';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { HoursScreen } from '@/app/dashboard/hours/_components/hours-screen';
import { MenuEditor } from '@/app/dashboard/menu/_components/menu-editor';
import { SettingsScreen } from '@/app/dashboard/settings/_components/settings-screen';
import type { BizVenueDto } from '@/components/dashboard/types';
import { requireRole } from '@/server/auth/session';
import { toBizVenueDto } from '@/server/biz/venues';
import { serverNow } from '@/server/clock';
import { getBusinessPlan } from '@/server/plan';
import { OwnerControls } from './owner-controls';

export default async function ManageVenue({
  params,
  searchParams,
}: {
  params: Promise<{ venueId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  await requireRole('admin', '/admin/venues');
  const { venueId } = await params;
  const { tab } = await searchParams;
  const active = tab === 'menu' || tab === 'hours' ? tab : 'settings';
  const row = await prisma.venue.findUnique({
    where: { id: venueId },
    include: {
      business: {
        select: {
          id: true,
          pendingOwnerEmail: true,
          owner: { select: { email: true } },
          subscription: { select: { adminTrial: true, currentPeriodEnd: true } },
          _count: { select: { venues: true } },
        },
      },
    },
  });
  if (!row) notFound();
  const { business, ...venue } = row;
  const [plan, nav, admin, now] = await Promise.all([
    getBusinessPlan(business.id),
    getTranslations('dashboard.nav'),
    getTranslations('admin.nav'),
    serverNow(),
  ]);
  const dto = JSON.parse(JSON.stringify(toBizVenueDto(venue, 'admin'))) as BizVenueDto;
  const base = '/admin/venues/' + venueId + '/manage';
  return (
    <div className="space-y-6">
      <Link className="text-sm underline" href="/admin/venues">
        {admin('venues')}
      </Link>
      <h1 className="page-title">{venue.name}</h1>
      <OwnerControls
        key={business.id}
        id={business.id}
        pending={!!business.pendingOwnerEmail}
        email={business.pendingOwnerEmail ?? business.owner.email}
        plan={plan.code}
        count={business._count.venues}
        until={
          business.subscription?.adminTrial
            ? business.subscription.currentPeriodEnd.toISOString()
            : null
        }
      />
      <nav className="flex flex-wrap gap-2">
        {(['settings', 'menu', 'hours'] as const).map((key) => (
          <Link
            key={key}
            href={base + '?tab=' + key}
            aria-current={active === key ? 'page' : undefined}
            className="rounded-full border px-4 py-2 text-sm font-semibold aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
          >
            {nav(key)}
          </Link>
        ))}
      </nav>
      {active === 'menu' ? (
        <MenuEditor
          inAdmin
          venueId={venueId}
          resetAtMidnight={dto.settings.resetAvailabilityAtMidnight}
          permissions={{
            write: true,
            bulk: true,
            import: true,
            translate: true,
            settings: true,
            swapGuide: false,
          }}
        />
      ) : active === 'hours' ? (
        <HoursScreen venueId={venueId} today={toLocalDate(now)} />
      ) : (
        <SettingsScreen
          initial={dto}
          orderingFeature={hasFeature(plan.limits, 'ordering')}
          permissions={{ update: true, publish: true, settings: true, photos: true, delete: false }}
        />
      )}
    </div>
  );
}
