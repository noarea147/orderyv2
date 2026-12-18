import { prisma, readTranslations } from '@ordery/db';
import { canUseShortFormat } from '@ordery/shared';
import { EmptyState } from '@ordery/ui';
import { Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { getSession, requireCurrentVenue } from '@/server/auth/session';
import {
  materialMultiplierPercent,
  physicalMenuPricing,
  planDiscountPercent,
  sizeMultiplierPercent,
} from '@/server/physical-menu/pricing';
import { toTemplateDto } from '@/server/physical-menu/templates';
import { isAllowed } from '@/server/rbac';
import { OrderWizard, type WizardInitial, type WizardMenu } from '../_components/wizard';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('physicalMenu');
  return { title: t('order') };
}

export default async function NewPhysicalMenuPage({
  searchParams,
}: {
  searchParams: Promise<{ orderId?: string }>;
}) {
  const auth = await getSession();
  const venue = await requireCurrentVenue(auth);
  const resource = { venueId: venue.id, businessId: venue.businessId };
  if (!isAllowed(auth, 'physical_menu:order', resource)) {
    const te = await getTranslations('errors');
    return <EmptyState icon={<Lock aria-hidden />} title={te('forbidden')} />;
  }
  const { orderId } = await searchParams;
  const [venueRow, menus, templates, pricing, discountPercent, tableCount, draft] = await Promise.all([
    prisma.venue.findUniqueOrThrow({ where: { id: venue.id }, select: { themeColor: true, logo: true, name: true } }),
    prisma.menu.findMany({
      where: { venueId: venue.id },
      orderBy: [{ isDefault: 'desc' }, { order: 'asc' }, { createdAt: 'asc' }],
      include: {
        sections: {
          orderBy: [{ order: 'asc' }, { id: 'asc' }],
          include: {
            items: {
              orderBy: [{ order: 'asc' }, { id: 'asc' }],
              include: { variants: { orderBy: [{ order: 'asc' }, { id: 'asc' }] } },
            },
          },
        },
      },
    }),
    prisma.physicalMenuTemplate.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    physicalMenuPricing(),
    planDiscountPercent(venue.businessId),
    prisma.table.count({ where: { venueId: venue.id } }),
    orderId
      ? prisma.physicalMenuOrder.findFirst({
          where: { id: orderId, venueId: venue.id, kind: 'menu', status: { in: ['draft', 'proof_ready'] } },
        })
      : Promise.resolve(null),
  ]);

  const wizardMenus: WizardMenu[] = menus
    .map((m) => ({
      id: m.id,
      name: m.name,
      sections: m.sections
        .filter((s) => s.items.length > 0)
        .map((s) => {
          const n = readTranslations(s.name);
          return {
            id: s.id,
            name: { fr: n.fr ?? '', ar: n.ar ?? null, en: n.en ?? null },
            items: s.items.map((i) => {
              const iname = readTranslations(i.name);
              return {
                id: i.id,
                name: { fr: iname.fr ?? '', ar: iname.ar ?? null, en: iname.en ?? null },
                prices: i.variants.length > 0 ? i.variants.map((v) => v.priceMillimes) : [i.priceMillimes],
                variants: i.variants.map((v) => v.name),
              };
            }),
          };
        }),
    }))
    .filter((m) => m.sections.length > 0);

  const templateDtos = templates.map((row) => {
    const dto = toTemplateDto(row);
    const minSize = Math.min(...dto.sizes.map((s) => sizeMultiplierPercent(pricing, s, null)));
    const minMaterial = Math.min(...dto.materials.map((m) => materialMultiplierPercent(pricing, m)));
    return { ...dto, fromMillimes: Math.round((dto.basePriceMillimes * minSize * minMaterial) / 10_000) };
  });

  const initial: WizardInitial | null = draft
    ? {
        orderId: draft.id,
        templateId: draft.templateId ?? '',
        size: draft.size,
        customSizeMm: (draft.customSizeMm as { width: number; height: number } | null) ?? null,
        material: draft.material,
        quantity: draft.quantity,
        menuId: draft.menuId,
        sectionsIncluded: draft.sectionsIncluded,
        itemsIncluded: draft.itemsIncluded,
        language: draft.language,
        priceFormat: draft.priceFormat,
        headroom: draft.headroom,
        colorTheme: draft.colorTheme,
        logoPlacement: draft.logoPlacement,
        fontPair: draft.fontPair,
      }
    : null;

  const t = await getTranslations('physicalMenu');
  if (wizardMenus.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="page-title">{t('order')}</h1>
        <EmptyState title={t('wizard.noMenu')} />
      </div>
    );
  }
  const allPrices = wizardMenus.flatMap((m) => m.sections.flatMap((s) => s.items.flatMap((i) => i.prices)));
  return (
    <div className="space-y-4">
      <h1 className="page-title">{initial ? t('wizard.editTitle') : t('wizard.title')}</h1>
      <OrderWizard
        venueId={venue.id}
        venueName={venueRow.name}
        hasLogo={!!venueRow.logo}
        themeColor={venueRow.themeColor}
        tableCount={tableCount}
        menus={wizardMenus}
        templates={templateDtos}
        discountPercent={discountPercent}
        spareKit={pricing.spareKit}
        shortPossibleEverywhere={canUseShortFormat(allPrices)}
        initial={initial}
      />
    </div>
  );
}
