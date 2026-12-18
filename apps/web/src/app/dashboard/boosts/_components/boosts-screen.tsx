'use client';

import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PaymentReturnNotice } from '@/components/growth/payment-return';
import { BannersPanel } from './banners-panel';
import { BoostList } from './boost-list';
import { BuyBoost } from './buy-boost';
import { growthKeys } from './types';

export function BoostsScreen({
  venueId,
  venueName,
  published,
  canPurchase,
  canSubmitBanner,
  canReadBanners,
  initialTab,
}: {
  venueId: string;
  venueName: string;
  published: boolean;
  canPurchase: boolean;
  canSubmitBanner: boolean;
  canReadBanners: boolean;
  initialTab: 'boosts' | 'banners';
}) {
  const t = useTranslations('growth.boosts');
  const td = useTranslations('dashboard.boosts');
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTab] = useState(initialTab);

  return (
    <>
      <Suspense fallback={null}>
        <PaymentReturnNotice invalidate={[[...growthKeys.boosts(venueId)], [...growthKeys.banners(venueId)], [...growthKeys.boostOptions(venueId)]]} />
      </Suspense>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Badge variant="sponsored">{t('sponsoredLabel')}</Badge>
        {td('labelNotice')}
      </p>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const next = value === 'banners' ? 'banners' : 'boosts';
          setTab(next);
          router.replace(next === 'banners' ? `${pathname}?tab=banners` : pathname, { scroll: false });
        }}
      >
        <TabsList>
          <TabsTrigger value="boosts">{t('tabBoosts')}</TabsTrigger>
          {canReadBanners ? <TabsTrigger value="banners">{td('banners')}</TabsTrigger> : null}
        </TabsList>
        <TabsContent value="boosts" className="space-y-6 pt-4">
          {canPurchase ? (
            published ? (
              <BuyBoost venueId={venueId} venueName={venueName} />
            ) : (
              <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
                {t('publishFirst')}
              </p>
            )
          ) : null}
          <BoostList venueId={venueId} canPurchase={canPurchase} />
        </TabsContent>
        {canReadBanners ? (
          <TabsContent value="banners" className="pt-4">
            <BannersPanel venueId={venueId} venueName={venueName} canSubmit={canSubmitBanner} />
          </TabsContent>
        ) : null}
      </Tabs>
    </>
  );
}
