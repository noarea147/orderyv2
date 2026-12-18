'use client';

import { BOOST_DURATIONS_DAYS, BOOST_TYPES, currencySymbol, type BoostType, type PlanFeature, type PlanLimits } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  ErrorState,
  FormField,
  Input,
  MoneyInput,
  Skeleton,
  Switch,
  toast,
} from '@ordery/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useGrowthFormat } from '@/components/growth/format';
import { api, isApiClientError } from '@/lib/api-client';
import type { AdminConfig, AdminPlan } from '@/server/admin/config';
import { useErrorToast } from '../_components/shared';

const FEATURES: PlanFeature[] = ['ordering', 'events', 'staff', 'csvExport', 'noBranding', 'priorityListing', 'boosts', 'banners'];

export function ConfigEditor() {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const config = useQuery({ queryKey: ['admin', 'config'], queryFn: () => api.get<AdminConfig>('/admin/config') });
  if (config.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (config.isError) return <ErrorState title={t('loadError')} action={<Button onClick={() => void config.refetch()}>{tc('retry')}</Button>} />;
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="plans-h">
        <h2 id="plans-h" className="text-lg font-bold">
          {t('plans.prices')}
        </h2>
        <div className="grid gap-4 xl:grid-cols-3">
          {config.data.plans.map((p) => (
            <PlanCard key={p.code} plan={p} />
          ))}
        </div>
      </section>
      <PricingForm config={config.data} />
      <BannerPricingForm config={config.data} />
    </div>
  );
}

// ── Plans ────────────────────────────────────────────────────────────────────

const LIMIT_KEYS = ['venues', 'menus', 'items', 'staff'] as const;

function PlanCard({ plan }: { plan: AdminPlan }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [price, setPrice] = useState<number | null>(plan.priceMillimesMonthly);
  const [limits, setLimits] = useState<PlanLimits>(plan.limits);
  const [active, setActive] = useState(plan.active);
  const [name, setName] = useState({ fr: plan.name.fr ?? '', ar: plan.name.ar ?? '', en: plan.name.en ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    setPrice(plan.priceMillimesMonthly);
    setLimits(plan.limits);
    setActive(plan.active);
  }, [plan]);

  const save = useMutation({
    mutationFn: () =>
      api.patch<AdminPlan>(`/admin/plans/${plan.code}`, {
        name: { fr: name.fr, ar: name.ar || null, en: name.en || null },
        priceMillimesMonthly: price ?? 0,
        limits,
        active,
      }),
    onSuccess: () => {
      toast.success(t('plans.saved', { plan: name.fr || plan.code }));
      setErrors({});
      void qc.invalidateQueries({ queryKey: ['admin', 'config'] });
    },
    onError: (e) => {
      if (isApiClientError(e)) setErrors(e.fieldErrors);
      onError(e);
    },
  });

  const num = (key: keyof PlanLimits, value: string, nullable: boolean) => {
    const n = value.trim() === '' ? null : Number.parseInt(value, 10);
    setLimits((l) => ({ ...l, [key]: n === null || Number.isNaN(n) ? (nullable ? null : 0) : n }));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span>{t(`plans.names.${plan.code}`)}</span>
          <Badge variant="neutral">{t('plans.businesses', { count: plan.businesses })}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid grid-cols-3 gap-2">
            {(['fr', 'ar', 'en'] as const).map((l) => (
              <FormField key={l} label={`${tc('name')} ${l.toUpperCase()}`} error={errors[`name.${l}`]}>
                <Input value={name[l]} dir={l === 'ar' ? 'rtl' : 'ltr'} onChange={(e) => setName((n) => ({ ...n, [l]: e.target.value }))} />
              </FormField>
            ))}
          </div>
          <FormField label={t('plans.monthlyPrice')} error={errors.priceMillimesMonthly}>
            <MoneyInput value={price} onValueChange={setPrice} suffix={currencySymbol(fmt.locale)} disabled={plan.code === 'free'} />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            {LIMIT_KEYS.map((k) => (
              <FormField key={k} label={t(`plans.limit.${k}`)} hint={t('plans.emptyUnlimited')}>
                <Input inputMode="numeric" className="ltr-nums" value={limits[k] ?? ''} onChange={(e) => num(k, e.target.value, true)} placeholder="∞" />
              </FormField>
            ))}
            <FormField label={t('plans.limit.analyticsDays')}>
              <Input inputMode="numeric" className="ltr-nums" value={limits.analyticsDays} onChange={(e) => num('analyticsDays', e.target.value, false)} />
            </FormField>
            <FormField label={t('plans.limit.freeBoostDays')}>
              <Input
                inputMode="numeric"
                className="ltr-nums"
                value={limits.monthlyFreeFeaturedBoostDays}
                onChange={(e) => num('monthlyFreeFeaturedBoostDays', e.target.value, false)}
              />
            </FormField>
            <FormField label={t('plans.limit.physicalDiscount')}>
              <Input
                inputMode="numeric"
                className="ltr-nums"
                value={limits.physicalMenuDiscountPercent}
                onChange={(e) => num('physicalMenuDiscountPercent', e.target.value, false)}
              />
            </FormField>
            <FormField label={t('plans.limit.priority')}>
              <Input inputMode="numeric" className="ltr-nums" value={limits.priority} onChange={(e) => num('priority', e.target.value, false)} />
            </FormField>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">{t('plans.features')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {FEATURES.map((f) => (
                <label key={f} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={limits.features[f]}
                    onCheckedChange={(v) => setLimits((l) => ({ ...l, features: { ...l.features, [f]: v === true } }))}
                  />
                  {t(`plans.featureNames.${f}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center justify-between gap-2 text-sm">
            {t('plans.active')}
            <Switch checked={active} onCheckedChange={setActive} disabled={plan.code === 'free'} aria-label={t('plans.active')} />
          </label>
          {Object.keys(errors).some((k) => k.startsWith('limits')) ? <p className="text-sm text-destructive">{t('plans.invalidLimits')}</p> : null}
          <Button type="submit" loading={save.isPending} className="w-full">
            {tc('save')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

// ── Boost + physical menu pricing ────────────────────────────────────────────

function PricingForm({ config }: { config: AdminConfig }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const tPm = useTranslations('physicalMenu');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [value, setValue] = useState(config.pricing);
  useEffect(() => setValue(config.pricing), [config.pricing]);
  const suffix = currencySymbol(fmt.locale);

  const save = useMutation({
    mutationFn: () => api.put('/admin/config/pricing', value),
    onSuccess: () => {
      toast.success(t('plans.pricingSaved'));
      void qc.invalidateQueries({ queryKey: ['admin', 'config'] });
    },
    onError,
  });
  const setPrice = (type: BoostType, days: (typeof BOOST_DURATIONS_DAYS)[number], m: number | null) =>
    setValue((v) => ({
      ...v,
      boost: { ...v.boost, prices: { ...v.boost.prices, [type]: { ...v.boost.prices[type], [days]: m ?? 0 } } },
    }));
  const intOf = (s: string) => {
    const n = Number.parseInt(s, 10);
    return Number.isNaN(n) ? 0 : n;
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="space-y-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>{t('plans.boostPrices')}</CardTitle>
          <CardDescription>{t('plans.boostPricesHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="pb-2 text-start font-medium">{t('boosts.type')}</th>
                  {BOOST_DURATIONS_DAYS.map((d) => (
                    <th key={d} className="ltr-nums pb-2 text-start font-medium">
                      {tc('days', { count: d })}
                    </th>
                  ))}
                  <th className="pb-2 text-start font-medium">{t('plans.boostCaps')}</th>
                </tr>
              </thead>
              <tbody>
                {BOOST_TYPES.map((type) => (
                  <tr key={type} className="border-t">
                    <td className="py-2 pe-2 font-medium">{t(`boosts.types.${type}`)}</td>
                    {BOOST_DURATIONS_DAYS.map((d) => (
                      <td key={d} className="py-2 pe-2">
                        <MoneyInput
                          aria-label={`${t(`boosts.types.${type}`)} ${tc('days', { count: d })}`}
                          value={value.boost.prices[type][d]}
                          onValueChange={(m) => setPrice(type, d, m)}
                          suffix={suffix}
                        />
                      </td>
                    ))}
                    <td className="py-2">
                      <Input
                        aria-label={`${t('plans.boostCaps')} ${t(`boosts.types.${type}`)}`}
                        inputMode="numeric"
                        className="ltr-nums w-20"
                        value={value.boost.caps[type]}
                        onChange={(e) => setValue((v) => ({ ...v, boost: { ...v.boost, caps: { ...v.boost.caps, [type]: intOf(e.target.value) } } }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <FormField label={t('plans.governorateMultiplier')} hint={t('plans.percentHint')}>
            <Input
              inputMode="numeric"
              className="ltr-nums max-w-40"
              value={value.boost.governorateMultiplierPercent}
              onChange={(e) => setValue((v) => ({ ...v, boost: { ...v.boost, governorateMultiplierPercent: intOf(e.target.value) } }))}
            />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('plans.physicalPricing')}</CardTitle>
          <CardDescription>{t('plans.physicalPricingHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label={t('plans.tileUnit')}>
              <MoneyInput
                value={value.physicalMenu.tileUnitMillimes}
                onValueChange={(m) => setValue((v) => ({ ...v, physicalMenu: { ...v.physicalMenu, tileUnitMillimes: m ?? 0 } }))}
                suffix={suffix}
              />
            </FormField>
            <FormField label={t('plans.shipping')}>
              <MoneyInput
                value={value.physicalMenu.shippingMillimes}
                onValueChange={(m) => setValue((v) => ({ ...v, physicalMenu: { ...v.physicalMenu, shippingMillimes: m ?? 0 } }))}
                suffix={suffix}
              />
            </FormField>
            <FormField label={t('plans.spareKit')} hint={t('plans.spareKitHint')}>
              <Input
                inputMode="numeric"
                className="ltr-nums"
                value={value.physicalMenu.spareKit}
                onChange={(e) => setValue((v) => ({ ...v, physicalMenu: { ...v.physicalMenu, spareKit: intOf(e.target.value) } }))}
              />
            </FormField>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">{t('plans.sizeMultipliers')}</legend>
              <div className="grid grid-cols-2 gap-2">
                {config.known.sizes.map((s) => (
                  <FormField key={s} label={s === 'custom' ? t('plans.customSize') : s}>
                    <Input
                      inputMode="numeric"
                      className="ltr-nums"
                      value={value.physicalMenu.sizeMultiplierPercent[s] ?? ''}
                      onChange={(e) =>
                        setValue((v) => ({
                          ...v,
                          physicalMenu: { ...v.physicalMenu, sizeMultiplierPercent: { ...v.physicalMenu.sizeMultiplierPercent, [s]: intOf(e.target.value) } },
                        }))
                      }
                    />
                  </FormField>
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">{t('plans.materialPrices')}</legend>
              <div className="grid grid-cols-2 gap-2">
                {config.known.materials.map((m) => (
                  <FormField key={m} label={tPm.has(`materials.${m}`) ? tPm(`materials.${m}`) : m}>
                    <Input
                      inputMode="numeric"
                      className="ltr-nums"
                      value={value.physicalMenu.materialMultiplierPercent[m] ?? ''}
                      onChange={(e) =>
                        setValue((v) => ({
                          ...v,
                          physicalMenu: {
                            ...v.physicalMenu,
                            materialMultiplierPercent: { ...v.physicalMenu.materialMultiplierPercent, [m]: intOf(e.target.value) },
                          },
                        }))
                      }
                    />
                  </FormField>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t('plans.percentHint')}</p>
            </fieldset>
          </div>
        </CardContent>
      </Card>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setValue(config.defaults.pricing)}>
          {t('plans.restoreDefaults')}
        </Button>
        <Button type="submit" loading={save.isPending}>
          {t('plans.savePricing')}
        </Button>
      </div>
    </form>
  );
}

function BannerPricingForm({ config }: { config: AdminConfig }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [value, setValue] = useState(config.bannerPricing);
  useEffect(() => setValue(config.bannerPricing), [config.bannerPricing]);
  const save = useMutation({
    mutationFn: () => api.put('/admin/config/banner-pricing', value),
    onSuccess: () => {
      toast.success(t('plans.pricingSaved'));
      void qc.invalidateQueries({ queryKey: ['admin', 'config'] });
    },
    onError,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('plans.bannerPricing')}</CardTitle>
        <CardDescription>{t('plans.bannerPricingHelp')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid items-end gap-3 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {(['home_top', 'search_inline'] as const).map((p) => (
            <FormField key={p} label={t('plans.perDay', { placement: t(`boosts.placements.${p}`) })}>
              <MoneyInput
                value={value.perDayMillimes[p]}
                onValueChange={(m) => setValue((v) => ({ ...v, perDayMillimes: { ...v.perDayMillimes, [p]: m ?? 0 } }))}
                suffix={currencySymbol(fmt.locale)}
              />
            </FormField>
          ))}
          <FormField label={t('plans.governorateMultiplier')}>
            <Input
              inputMode="numeric"
              className="ltr-nums"
              value={value.governorateMultiplierPercent}
              onChange={(e) => setValue((v) => ({ ...v, governorateMultiplierPercent: Number.parseInt(e.target.value, 10) || 0 }))}
            />
          </FormField>
          <Button type="submit" loading={save.isPending}>
            {tc('save')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
