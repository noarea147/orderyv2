/**
 * Plan cards built from the `Plan` table (prices and limits are never hardcoded — admins edit them).
 * Used by the landing page (teaser) and `/business/pricing` (full comparison).
 */
import { prisma } from '@ordery/db';
import {
  formatTND,
  pickTranslation,
  resolvePlanLimits,
  type Locale,
  type PlanCode,
  type PlanLimits,
} from '@ordery/shared';
import { Badge, Button, cn } from '@ordery/ui';
import { Check, Minus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

export interface PublicPlan {
  code: PlanCode;
  name: string;
  priceMillimesMonthly: number;
  limits: PlanLimits;
}

export async function loadPublicPlans(locale: Locale): Promise<PublicPlan[]> {
  const rows = await prisma.plan.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: 'asc' }, { priceMillimesMonthly: 'asc' }],
  });
  return rows.map((row) => ({
    code: row.code as PlanCode,
    name: pickTranslation(row.name, locale),
    priceMillimesMonthly: row.priceMillimesMonthly,
    limits: resolvePlanLimits(row.code as PlanCode, row.limits),
  }));
}

type Line = { text: string; included: boolean };

function planLines(plan: PublicPlan, t: ReturnType<typeof useTranslations>, detailed: boolean): Line[] {
  const l = plan.limits;
  const lines: Line[] = [
    {
      text: l.venues === null ? t('pricing.venuesUnlimited') : t('pricing.venues', { count: l.venues }),
      included: true,
    },
    {
      text:
        l.menus === null && l.items === null
          ? t('pricing.unlimitedMenus')
          : t('pricing.menusItems', { menus: l.menus ?? '∞', items: l.items ?? '∞' }),
      included: true,
    },
    { text: t('pricing.ordering'), included: l.features.ordering },
    { text: t('pricing.events'), included: l.features.events },
    { text: t('pricing.staff'), included: l.features.staff },
    { text: t('pricing.analyticsDays', { count: l.analyticsDays }), included: true },
    { text: t(l.features.noBranding ? 'pricing.noBranding' : 'pricing.branding'), included: true },
    { text: t('pricing.priorityListing'), included: l.features.priorityListing },
    { text: t('pricing.freeBoost'), included: l.monthlyFreeFeaturedBoostDays > 0 },
    { text: t('pricing.csvExport'), included: l.features.csvExport },
  ];
  if (l.physicalMenuDiscountPercent > 0) {
    lines.push({ text: t('pricing.physicalDiscount', { percent: l.physicalMenuDiscountPercent }), included: true });
  }
  return detailed ? lines : lines.filter((line) => line.included);
}

export function PlanCards({
  plans,
  locale,
  detailed = false,
}: {
  plans: PublicPlan[];
  locale: Locale;
  detailed?: boolean;
}) {
  const t = useTranslations();
  return (
    <ul className="grid gap-5 md:grid-cols-3">
      {plans.map((plan) => {
        const featured = plan.code === 'pro';
        return (
          <li
            key={plan.code}
            className={cn(
              'relative flex flex-col gap-5 rounded-2xl border bg-card p-6 shadow-soft',
              featured && 'border-2 border-primary shadow-lift',
            )}
          >
            {featured ? (
              <Badge className="absolute -top-3 start-6 bg-primary text-primary-foreground">{t('web.pricing.popular')}</Badge>
            ) : null}
            <div className="space-y-1">
              <h3 className="font-display text-xl font-extrabold">{plan.name || t(`pricing.plans.${plan.code}`)}</h3>
              <p className="text-sm text-muted-foreground">{t(`web.pricing.tagline.${plan.code}`)}</p>
            </div>
            <p className="flex items-baseline gap-1">
              {plan.priceMillimesMonthly === 0 ? (
                <span className="font-display text-4xl font-extrabold">{t('common.free')}</span>
              ) : (
                <>
                  <span className="ltr-nums font-display text-4xl font-extrabold">
                    {formatTND(plan.priceMillimesMonthly, locale, { trimZeros: true })}
                  </span>
                  <span className="text-sm text-muted-foreground">{t('common.perMonth')}</span>
                </>
              )}
            </p>
            <ul className="flex-1 space-y-2 text-sm">
              {planLines(plan, t, detailed).map((line) => (
                <li key={line.text} className={cn('flex gap-2', !line.included && 'text-muted-foreground')}>
                  {line.included ? (
                    <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                  ) : (
                    <Minus className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {!line.included ? <span className="sr-only">{t('web.pricing.notIncluded')} </span> : null}
                    {line.text}
                  </span>
                </li>
              ))}
            </ul>
            <Button asChild variant={featured ? 'primary' : 'outline'} size="lg">
              <Link href={`/signup?as=business&plan=${plan.code}`}>
                {plan.priceMillimesMonthly === 0 ? t('web.pricing.startFree') : t('pricing.choose', { plan: plan.name })}
              </Link>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
