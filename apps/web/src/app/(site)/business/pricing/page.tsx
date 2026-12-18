import { getPricingConfig, prisma } from '@ordery/db';
import {
  BOOST_DURATIONS_DAYS,
  BOOST_TYPES,
  computePhysicalMenuPrice,
  formatTND,
  quoteBoost,
  type Locale,
} from '@ordery/shared';
import { Badge, Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@ordery/ui';
import { Check } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Image from 'next/image';
import Link from 'next/link';
import { PlanCards, loadPublicPlans } from '@/components/web/plan-cards';
import { pageLocale } from '@/server/web/site';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('pricing.title'),
    description: t('web.pricing.metaDescription'),
    alternates: { canonical: '/business/pricing' },
  };
}

function minOf(values: number[], fallback = 100): number {
  return values.length ? Math.min(...values) : fallback;
}

export default async function PricingPage() {
  const locale: Locale = await pageLocale();
  const t = await getTranslations();
  const [plans, templates, config] = await Promise.all([
    loadPublicPlans(locale),
    prisma.physicalMenuTemplate.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    getPricingConfig(prisma),
  ]);
  const pm = config.physicalMenu;
  const premiumDiscount = plans.find((p) => p.limits.physicalMenuDiscountPercent > 0);
  const money = (m: number) => formatTND(m, locale, { trimZeros: true });

  const physicalRows = templates.map((tpl) => {
    const from = computePhysicalMenuPrice({
      basePriceMillimes: tpl.basePriceMillimes,
      sizeMultiplierPercent: minOf(tpl.sizes.map((s) => pm.sizeMultiplierPercent[s] ?? 100)),
      materialMultiplierPercent: minOf(tpl.materials.map((m) => pm.materialMultiplierPercent[m] ?? 100)),
      quantity: 1,
    });
    return { tpl, from: from.unitMillimes };
  });

  return (
    <div className="container space-y-16 py-12">
      <header className="mx-auto max-w-3xl space-y-3 text-center">
        <Badge>{t('nav.forBusinesses')}</Badge>
        <h1 className="font-display text-4xl font-extrabold leading-tight sm:text-5xl">{t('pricing.title')}</h1>
        <p className="text-lg text-muted-foreground">{t('pricing.subtitle')}</p>
      </header>

      {plans.length > 0 ? <PlanCards plans={plans} locale={locale} detailed /> : null}

      <section className="space-y-6" aria-labelledby="physical-title">
        <div className="max-w-3xl space-y-2">
          <h2 id="physical-title" className="font-display text-3xl font-extrabold">
            {t('pricing.physicalMenuPrices')}
          </h2>
          <p className="text-muted-foreground">{t('web.pricing.physicalIntro')}</p>
        </div>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {physicalRows.map(({ tpl, from }) => (
            <li key={tpl.id} className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-soft">
              {tpl.previewImage ? (
                <div className="relative aspect-[4/3] bg-muted">
                  <Image src={tpl.previewImage} alt="" fill sizes="(min-width: 1024px) 25vw, 50vw" className="object-cover" />
                </div>
              ) : null}
              <div className="flex flex-1 flex-col gap-2 p-5">
                <h3 className="font-display text-lg font-bold">{t(`physicalMenu.formats.${tpl.format}`)}</h3>
                <p className="text-sm text-muted-foreground">{tpl.name}</p>
                <p className="ltr-nums text-sm">{tpl.sizes.filter((s) => s !== 'custom').join(' · ')}</p>
                <ul className="flex flex-wrap gap-1.5">
                  {tpl.materials.map((m) => (
                    <li key={m}>
                      <Badge variant="neutral">{t(`physicalMenu.materials.${m}`)}</Badge>
                    </li>
                  ))}
                </ul>
                <p className="mt-auto pt-2 font-display text-xl font-extrabold text-primary">
                  {t('pricing.fromPrice', { price: money(from) })}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <ul className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {[
            t('web.pricing.tilePrice', { price: formatTND(pm.tileUnitMillimes, locale) }),
            t('web.pricing.spareKit', { count: pm.spareKit }),
            t('web.pricing.shipping', { price: money(pm.shippingMillimes) }),
            premiumDiscount
              ? t('web.pricing.premiumDiscount', {
                  percent: premiumDiscount.limits.physicalMenuDiscountPercent,
                  plan: premiumDiscount.name,
                })
              : t('web.pricing.proof'),
          ].map((line) => (
            <li key={line} className="flex gap-2 rounded-xl bg-accent/50 p-3">
              <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-6" aria-labelledby="boost-title">
        <div className="max-w-3xl space-y-2">
          <h2 id="boost-title" className="font-display text-3xl font-extrabold">
            {t('web.pricing.boostTitle')}
          </h2>
          <p className="text-muted-foreground">{t('web.pricing.boostIntro')}</p>
        </div>
        <div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t('web.pricing.placement')}</TableHead>
                {BOOST_DURATIONS_DAYS.map((d) => (
                  <TableHead key={d} scope="col" className="text-end">
                    {t('common.days', { count: d })}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {BOOST_TYPES.map((type) => (
                <TableRow key={type}>
                  <TableCell>
                    <span className="font-semibold">{t(`dashboard.boosts.types.${type}`)}</span>
                    <span className="block text-xs text-muted-foreground">{t(`dashboard.boosts.typeHints.${type}`)}</span>
                  </TableCell>
                  {BOOST_DURATIONS_DAYS.map((d) => (
                    <TableCell key={d} className="ltr-nums whitespace-nowrap text-end font-medium">
                      {money(quoteBoost({ type, scopeKind: 'neighborhood', durationDays: d }, config.boost).priceMillimes)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-sm text-muted-foreground">
          {t('web.pricing.boostFoot', { percent: config.boost.governorateMultiplierPercent / 100 })}{' '}
          {t('dashboard.boosts.labelNotice')}
        </p>
      </section>

      <section className="space-y-4" aria-labelledby="faq-title">
        <h2 id="faq-title" className="font-display text-3xl font-extrabold">
          {t('web.pricing.faqTitle')}
        </h2>
        <div className="divide-y rounded-2xl border bg-card">
          {(['q1', 'q2', 'q3', 'q4', 'q5'] as const).map((q) => (
            <details key={q} className="group p-5">
              <summary className="cursor-pointer list-none font-semibold marker:hidden">
                {t(`web.pricing.faq.${q}`)}
              </summary>
              <p className="mt-2 leading-relaxed text-muted-foreground">{t(`web.pricing.faq.${q}a`)}</p>
            </details>
          ))}
        </div>
      </section>

      <div className="flex flex-col items-start gap-4 rounded-3xl bg-secondary p-8 text-secondary-foreground sm:flex-row sm:items-center sm:justify-between sm:p-10">
        <p className="font-display text-2xl font-extrabold">{t('web.landing.ctaTitle')}</p>
        <Button asChild size="xl" className="h-auto min-h-12 whitespace-normal py-3 text-center">
          <Link href="/signup?as=business">{t('landing.businessCta')}</Link>
        </Button>
      </div>
    </div>
  );
}
