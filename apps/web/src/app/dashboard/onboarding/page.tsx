import { prisma } from '@ordery/db';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { BizVenueDto } from '@/components/dashboard/types';
import { getCurrentVenue, requireUser } from '@/server/auth/session';
import { toBizVenueDto, venueChecklist } from '@/server/biz/venues';
import { OnboardingWizard, type WizardStep } from './_components/onboarding-wizard';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.onboarding');
  return { title: t('title') };
}

const STEPS: WizardStep[] = ['account', 'business', 'venue', 'hours', 'menu', 'photos', 'publish'];

/**
 * Onboarding wizard (spec §6.1). Resumable: the starting step is derived from what already exists
 * on the server (business → venue → hours → menu → cover → publish). `?new=venue` adds a venue to
 * an existing business; `?step=` opens a given step.
 */
export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; step?: string }>;
}) {
  const ctx = await requireUser('/dashboard/onboarding');
  const params = await searchParams;
  const business = await prisma.business.findFirst({
    where: { ownerId: ctx.user.id },
    orderBy: { createdAt: 'asc' },
  });
  const addingVenue = params.new === 'venue';

  // The venue the wizard works on: the selected venue when it belongs to the caller's business.
  const current = await getCurrentVenue(ctx);
  const venueRow =
    !addingVenue && business && current?.businessId === business.id
      ? await prisma.venue.findUnique({ where: { id: current.id } })
      : null;
  const venue = venueRow ? (JSON.parse(JSON.stringify(toBizVenueDto(venueRow, 'owner'))) as BizVenueDto) : null;
  const checklist = venue ? JSON.parse(JSON.stringify(await venueChecklist(venue.id))) : null;

  let initialStep: WizardStep = 'business';
  if (business) initialStep = 'venue';
  if (business && venue && checklist) {
    const missing = new Set<string>(checklist.missing);
    if (missing.has('profile') || missing.has('contact')) initialStep = 'venue';
    else if (missing.has('hours')) initialStep = 'hours';
    else if (missing.has('menu')) initialStep = 'menu';
    else if (missing.has('cover')) initialStep = 'photos';
    else initialStep = 'publish';
  }
  const requested = STEPS.find((step) => step === params.step);
  if (requested && requested !== 'account' && (requested === 'business' || (business && (venue || requested === 'venue')))) {
    initialStep = requested;
  }

  return (
    <OnboardingWizard
      key={`${venue?.id ?? 'new'}-${addingVenue ? 'add' : 'resume'}`}
      user={{ name: ctx.user.name, email: ctx.user.email, phone: ctx.user.phone ?? null }}
      business={
        business
          ? {
              id: business.id,
              legalName: business.legalName,
              displayName: business.displayName,
              taxId: business.taxId,
              phone: business.phone,
              email: business.email,
            }
          : null
      }
      venue={venue}
      initialStep={initialStep}
      addingVenue={addingVenue}
    />
  );
}
