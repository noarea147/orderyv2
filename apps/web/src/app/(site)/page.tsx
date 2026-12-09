import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@tawla/ui';
import { BarChart3, LayoutTemplate, Megaphone, QrCode, UtensilsCrossed } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

/**
 * Landing page — core placeholder built with the design system (hero for the two audiences +
 * feature grid). The public-site feature replaces it with the full landing (search, app links,
 * pricing teaser, physical menu showcase).
 */
export default async function LandingPage() {
  const t = await getTranslations();
  const features = [
    { icon: UtensilsCrossed, title: t('landing.featureMenuTitle'), body: t('landing.featureMenuBody') },
    { icon: QrCode, title: t('landing.featureQrTitle'), body: t('landing.featureQrBody') },
    { icon: LayoutTemplate, title: t('landing.featurePhysicalTitle'), body: t('landing.featurePhysicalBody') },
    { icon: Megaphone, title: t('landing.featureBoostTitle'), body: t('landing.featureBoostBody') },
    { icon: BarChart3, title: t('landing.featureAnalyticsTitle'), body: t('landing.featureAnalyticsBody') },
  ];
  const steps = [t('landing.step1'), t('landing.step2'), t('landing.step3')];

  return (
    <>
      <section className="relative overflow-hidden bg-secondary text-secondary-foreground">
        <div className="absolute inset-0 bg-zellige opacity-70" aria-hidden="true" />
        <div className="container relative grid gap-8 py-16 md:py-24">
          <div className="max-w-2xl space-y-5">
            <h1 className="font-display text-4xl font-extrabold leading-[1.1] sm:text-5xl">{t('landing.heroTitle')}</h1>
            <p className="text-lg text-secondary-foreground/90">{t('landing.heroSubtitle')}</p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button asChild size="lg">
                <Link href="/explore">{t('landing.findCta')}</Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="border-white/40 bg-white/10 text-white hover:bg-white/20 hover:text-white"
              >
                <Link href="#business">{t('nav.forBusinesses')}</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section id="business" className="container scroll-mt-20 space-y-10 py-16">
        <div className="max-w-3xl space-y-3">
          <Badge variant="default">{t('nav.forBusinesses')}</Badge>
          <h2 className="font-display text-3xl font-extrabold leading-tight">{t('landing.businessTitle')}</h2>
          <p className="text-lg text-muted-foreground">{t('landing.businessSubtitle')}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, body }) => (
            <Card key={title}>
              <CardHeader>
                <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-accent text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <CardTitle>{title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="rounded-2xl border bg-card p-6 shadow-soft sm:p-8">
          <h3 className="font-display text-xl font-bold">{t('landing.howItWorks')}</h3>
          <ol className="mt-5 grid gap-5 md:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="ltr-nums flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                  {index + 1}
                </span>
                <p className="pt-1.5 text-sm font-medium leading-relaxed">{step}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/signup?as=business">{t('landing.businessCta')}</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/business/pricing">{t('nav.pricing')}</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
