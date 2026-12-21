'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, priceLevelSymbols, readableTextOn, type Locale } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormError,
  FormField,
  Input,
  MoneyInput,
  NativeSelect,
  Switch,
  Textarea,
  toast,
} from '@ordery/ui';
import { ExternalLink, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ChecklistCard } from '@/components/dashboard/checklist-card';
import { dashKeys, useDashMutation, useErrorMessage, useVenue } from '@/components/dashboard/hooks';
import { ImageUpload } from '@/components/dashboard/image-upload';
import { PhotoGallery } from '@/components/dashboard/photo-gallery';
import { ToggleChips } from '@/components/dashboard/toggle-chips';
import type { BizVenueDto, ChecklistDto, ImageVariants, SettingsDto } from '@/components/dashboard/types';
import {
  VenueProfileFields,
  validateVenueProfile,
  venueProfileFromDto,
  venueProfilePayload,
  type VenueProfileValue,
} from '@/components/dashboard/venue-profile-form';
import { DeleteBusinessForm } from '@/components/account/delete-business-form';
import { api } from '@/lib/api-client';

export interface SettingsPermissions {
  update: boolean;
  publish: boolean;
  settings: boolean;
  photos: boolean;
  delete: boolean;
}

const THEME_PRESETS = ['#0F766E', '#C2410C', '#1D4ED8', '#7C3AED', '#BE123C', '#15803D', '#1F2937', '#B45309'];

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

export function SettingsScreen({
  initial,
  permissions,
  orderingFeature,
  business = null,
}: {
  initial: BizVenueDto;
  permissions: SettingsPermissions;
  orderingFeature: boolean;
  /** Set for the owner: the business can be deleted from here. */
  business?: { id: string; displayName: string } | null;
}) {
  const t = useTranslations('dashboard');
  const venue = useVenue(initial.id, initial);
  const v = venue.data ?? initial;
  return (
    <div className="space-y-6">
      <nav aria-label={t('settingsUi.jumpTo')} className="flex flex-wrap gap-2 text-sm">
        {[
          ['publish', t('settingsUi.publishTitle')],
          ['profile', t('settings.profile')],
          ['photos', t('onboarding.photos')],
          ['ordering', t('settings.ordering')],
          ['display', t('settingsUi.display')],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="rounded-full border px-3 py-1.5 font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {label}
          </a>
        ))}
      </nav>
      <PublishSection venue={v} canPublish={permissions.publish} />
      {permissions.update ? <ProfileSection key={v.id} venue={v} /> : null}
      {permissions.photos ? <PhotosSection venue={v} /> : null}
      {permissions.settings ? <OrderingSection venueId={v.id} settings={v.settings} orderingFeature={orderingFeature} /> : null}
      {permissions.settings ? <DisplaySection venue={v} canOverridePrice={permissions.update} /> : null}
      {permissions.delete ? <DangerSection venue={v} /> : null}
      {business ? <DeleteBusinessSection business={business} /> : null}
    </div>
  );
}

// ── Publish ─────────────────────────────────────────────────────────────────

function PublishSection({ venue, canPublish }: { venue: BizVenueDto; canPublish: boolean }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const router = useRouter();
  const pathname = usePathname();
  const checklist = useQuery({
    queryKey: dashKeys.checklist(venue.id),
    queryFn: () => api.get<ChecklistDto>(`/biz/venues/${venue.id}/checklist`),
  });
  const toggle = useDashMutation({
    mutationFn: (publish: boolean) => api.post<BizVenueDto>(`/biz/venues/${venue.id}/${publish ? 'publish' : 'unpublish'}`),
    success: (r) => (r.status === 'published' ? t('onboarding.published') : t('settingsUi.unpublished')),
    onSuccess: () => router.refresh(),
    invalidate: [dashKeys.venue(venue.id), dashKeys.checklist(venue.id), dashKeys.overview(venue.id)],
  });
  return (
    <Section id="publish" title={t('settingsUi.publishTitle')}>
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={venue.status === 'published' ? 'success' : venue.status === 'suspended' ? 'destructive' : 'warning'}>
          {t(`settingsUi.status.${venue.status}`)}
        </Badge>
        {venue.verified ? <Badge variant="secondary">{t('settingsUi.verified')}</Badge> : null}
        <span className="flex-1" />
        {venue.status === 'published' ? (
          <Button asChild variant="outline" size="sm">
            <a href={`/v/${venue.slug}`} target="_blank" rel="noopener">
              <ExternalLink aria-hidden="true" />
              {t('nav.viewPublicPage')}
            </a>
          </Button>
        ) : null}
        {canPublish && venue.status !== 'suspended' ? (
          venue.status === 'published' ? (
            <Button variant="outline" size="sm" loading={toggle.isPending} onClick={() => toggle.mutate(false)}>
              {tc('unpublish')}
            </Button>
          ) : (
            <Button size="sm" loading={toggle.isPending} disabled={!checklist.data?.ready} onClick={() => toggle.mutate(true)}>
              {t('onboarding.publishNow')}
            </Button>
          )
        ) : null}
      </div>
      {venue.status === 'suspended' ? <p className="text-sm text-destructive">{t('overview.suspendedBanner')}</p> : null}
      {checklist.data && checklist.data.score < 100 ? <ChecklistCard checklist={pathname.startsWith('/admin/') ? {
        ...checklist.data,
        items: checklist.data.items.map(item => ({ ...item, href: item.href.replace('/dashboard/', pathname + '?tab=') })),
      } : checklist.data} className="shadow-none" /> : null}
    </Section>
  );
}

// ── Profile ─────────────────────────────────────────────────────────────────

function ProfileSection({ venue }: { venue: BizVenueDto }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const [value, setValue] = useState<VenueProfileValue>(() => venueProfileFromDto(venue));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateVenueProfile(value);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError(te('validation'));
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const updated = await api.patch<BizVenueDto>(`/biz/venues/${venue.id}`, venueProfilePayload(value));
      queryClient.setQueryData(dashKeys.venue(venue.id), updated);
      await queryClient.invalidateQueries({ queryKey: dashKeys.checklist(venue.id) });
      toast.success(tc('saved'));
      setDirty(false);
      router.refresh();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section id="profile" title={t('settings.profile')} description={t('settingsUi.profileHint')}>
      <form onSubmit={submit} className="space-y-6" noValidate>
        <VenueProfileFields
          value={value}
          onChange={(next) => {
            setValue(next);
            setDirty(true);
          }}
          errors={errors}
        />
        <FormError>{formError}</FormError>
        <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t bg-card py-3">
          {dirty ? <span className="me-auto text-sm font-semibold text-warning-foreground">{t('ui.unsaved')}</span> : null}
          <Button type="submit" loading={saving} disabled={!dirty}>
            {t('ui.saveChanges')}
          </Button>
        </div>
      </form>
    </Section>
  );
}

// ── Photos ──────────────────────────────────────────────────────────────────

function PhotosSection({ venue }: { venue: BizVenueDto }) {
  const t = useTranslations('dashboard');
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  async function save(field: 'logo' | 'coverImage', image: ImageVariants | null) {
    try {
      const updated = await api.patch<BizVenueDto>(`/biz/venues/${venue.id}`, { [field]: image });
      queryClient.setQueryData(dashKeys.venue(venue.id), updated);
      await queryClient.invalidateQueries({ queryKey: dashKeys.checklist(venue.id) });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }
  return (
    <Section id="photos" title={t('onboarding.photos')} description={t('wizard.photosHint')}>
      <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
        <ImageUpload kind="logo" label={t('onboarding.logo')} hint={t('wizard.logoHint')} aspect="aspect-square" value={venue.logo} onChange={(v) => save('logo', v)} />
        <ImageUpload kind="cover" label={t('onboarding.cover')} hint={t('wizard.coverHint')} aspect="aspect-[16/9]" value={venue.coverImage} onChange={(v) => save('coverImage', v)} />
      </div>
      <PhotoGallery venueId={venue.id} />
    </Section>
  );
}

// ── Ordering ────────────────────────────────────────────────────────────────

function OrderingSection({ venueId, settings, orderingFeature }: { venueId: string; settings: SettingsDto; orderingFeature: boolean }) {
  const inAdmin = usePathname().startsWith('/admin/');
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const [value, setValue] = useState(settings);
  const [dirty, setDirty] = useState(false);
  const set = <K extends keyof SettingsDto>(key: K, v: SettingsDto[K]) => {
    setValue((s) => ({ ...s, [key]: v }));
    setDirty(true);
  };
  const save = useDashMutation({
    mutationFn: () =>
      api.patch<SettingsDto>(`/biz/venues/${venueId}/settings`, {
        acceptOrders: value.acceptOrders,
        acceptDineIn: value.acceptDineIn,
        acceptPickup: value.acceptPickup,
        minOrderMillimes: value.minOrderMillimes,
        pickupPrepMinutes: value.pickupPrepMinutes,
        taxServiceNote: value.taxServiceNote?.trim() || null,
      }),
    success: tc('saved'),
    onSuccess: () => setDirty(false),
    invalidate: [dashKeys.venue(venueId)],
  });
  const toggles: [keyof SettingsDto, string][] = [
    ['acceptOrders', t('orders.acceptOrders')],
    ['acceptDineIn', t('orders.acceptDineIn')],
    ['acceptPickup', t('orders.acceptPickup')],
  ];
  return (
    <Section id="ordering" title={t('settings.ordering')} description={t('settingsUi.orderingHint')}>
      {!orderingFeature ? (
        <p className="flex flex-wrap items-center gap-2 rounded-xl border border-warning bg-warning/10 p-3 text-sm font-semibold">
          {t('orders.planRequired')}
          <Link href={inAdmin ? '#premium' : '/dashboard/billing'} className="underline">
            {t('ui.upgrade')}
          </Link>
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-3">
        {toggles.map(([key, label]) => (
          <label key={key} className="flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 text-sm font-semibold">
            {label}
            <Switch
              checked={Boolean(value[key])}
              disabled={!orderingFeature && !value[key] && key !== 'acceptDineIn'}
              onCheckedChange={(on) => set(key, on as never)}
            />
          </label>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('settings.minOrder')} hint={t('settingsUi.minOrderHint')}>
          <MoneyInput value={value.minOrderMillimes} onValueChange={(v) => set('minOrderMillimes', v ?? 0)} />
        </FormField>
        <FormField label={t('settings.prepTime')}>
          <Input
            type="number"
            min={0}
            max={240}
            className="ltr-nums"
            value={value.pickupPrepMinutes}
            onChange={(e) => set('pickupPrepMinutes', Math.min(240, Math.max(0, Number.parseInt(e.target.value, 10) || 0)))}
          />
        </FormField>
      </div>
      <FormField label={t('settings.taxNote')} hint={t('settingsUi.taxNoteHint')}>
        <Textarea rows={2} maxLength={200} value={value.taxServiceNote ?? ''} onChange={(e) => set('taxServiceNote', e.target.value)} />
      </FormField>
      <div className="flex justify-end">
        <Button loading={save.isPending} disabled={!dirty} onClick={() => save.mutate(undefined)}>
          {t('ui.saveChanges')}
        </Button>
      </div>
    </Section>
  );
}

// ── Display: languages, theme color, price level ────────────────────────────

function DisplaySection({ venue, canOverridePrice }: { venue: BizVenueDto; canOverridePrice: boolean }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [languages, setLanguages] = useState<string[]>(venue.settings.languages);
  const [color, setColor] = useState(venue.settings.themeColor);
  const [level, setLevel] = useState<string>(venue.priceLevelOverride ? String(venue.priceLevelOverride) : 'auto');
  const validColor = /^#[0-9a-fA-F]{6}$/.test(color);
  // Same text colour as the QR menu picks on this background.
  const previewColor = validColor ? color : '#0F766E';
  const previewStyle = { background: previewColor, color: readableTextOn(previewColor) };
  const save = useDashMutation({
    mutationFn: async () => {
      await api.patch(`/biz/venues/${venue.id}/settings`, { languages, themeColor: color });
      if (canOverridePrice) {
        await api.patch(`/biz/venues/${venue.id}`, { priceLevelOverride: level === 'auto' ? null : Number(level) });
      }
    },
    success: tc('saved'),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: dashKeys.venue(venue.id) }),
  });
  return (
    <Section id="display" title={t('settingsUi.display')} description={t('settingsUi.displayHint')}>
      <div className="space-y-2">
        <p className="text-sm font-semibold">{t('settings.languagesShown')}</p>
        <ToggleChips
          label={t('settings.languagesShown')}
          options={LOCALES.map((l) => ({ value: l, label: tc(`languages.${l}`) }))}
          value={languages}
          onChange={(next) => next.length > 0 && setLanguages(next)}
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-sm font-semibold">{t('settings.themeColor')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {THEME_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-label={preset}
                aria-pressed={color.toLowerCase() === preset.toLowerCase()}
                onClick={() => setColor(preset)}
                className="size-9 rounded-full border-2 border-white shadow ring-offset-2 aria-pressed:ring-2 aria-pressed:ring-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{ background: preset }}
              />
            ))}
            <input
              type="color"
              aria-label={t('settingsUi.customColor')}
              value={validColor ? color : '#0F766E'}
              onChange={(e) => setColor(e.target.value.toUpperCase())}
              className="size-9 cursor-pointer rounded-full border"
            />
            <Input aria-label={t('settings.themeColor')} dir="ltr" className="w-28 font-mono" value={color} maxLength={7} onChange={(e) => setColor(e.target.value)} />
          </div>
          <div className="overflow-hidden rounded-xl border" aria-hidden="true">
            <div className="p-3 font-bold" style={previewStyle}>
              {venue.name}
            </div>
            <div className="flex items-center justify-between p-3 text-sm">
              <span>{t('settingsUi.previewItem')}</span>
              <span className="rounded-full px-3 py-1 text-xs font-semibold" style={previewStyle}>
                {t('settingsUi.previewAdd')}
              </span>
            </div>
          </div>
        </div>
        {canOverridePrice ? (
          <FormField label={t('settings.priceLevel')} hint={t('settingsUi.priceLevelHint')}>
            <NativeSelect value={level} onChange={(e) => setLevel(e.target.value)}>
              <option value="auto">
                {t('settings.priceLevelAuto', {
                  level: venue.priceLevelDerived ? priceLevelSymbols(venue.priceLevelDerived as 1 | 2 | 3 | 4, locale) : '—',
                })}
              </option>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={String(n)}>
                  {priceLevelSymbols(n as 1 | 2 | 3 | 4, locale)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        ) : null}
      </div>
      <div className="flex justify-end">
        <Button loading={save.isPending} disabled={!validColor || languages.length === 0} onClick={() => save.mutate(undefined)}>
          {t('ui.saveChanges')}
        </Button>
      </div>
    </Section>
  );
}

// ── Danger zone ─────────────────────────────────────────────────────────────

function DangerSection({ venue }: { venue: BizVenueDto }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const remove = useDashMutation({
    mutationFn: () => api.delete(`/biz/venues/${venue.id}`, { query: { confirm: venue.slug } }),
    success: t('settingsUi.deleted'),
    onSuccess: () => {
      router.replace('/dashboard');
      router.refresh();
    },
  });
  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="text-base text-destructive">{t('settings.dangerZone')}</CardTitle>
        <CardDescription>{t('settingsUi.deleteHint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="destructive" onClick={() => setOpen(true)}>
          <Trash2 aria-hidden="true" />
          {t('settings.deleteVenue')}
        </Button>
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('settings.deleteVenue')}</DialogTitle>
            <DialogDescription>{t('settingsUi.deleteConfirm', { slug: venue.slug })}</DialogDescription>
          </DialogHeader>
          <Input dir="ltr" aria-label={t('settingsUi.typeSlug')} value={typed} onChange={(e) => setTyped(e.target.value)} />
          <FormError>{null}</FormError>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button variant="destructive" disabled={typed.trim() !== venue.slug} loading={remove.isPending} onClick={() => remove.mutate(undefined)}>
              {tc('delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function DeleteBusinessSection({ business }: { business: { id: string; displayName: string } }) {
  const t = useTranslations('dashboard');
  const ta = useTranslations('accountDelete');
  const router = useRouter();
  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="text-base text-destructive">{t('settingsUi.deleteBusiness')}</CardTitle>
        <CardDescription>{t('settingsUi.deleteBusinessHint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <DeleteBusinessForm
          business={business}
          onDeleted={() => {
            toast.success(ta('businessDeleted'));
            router.replace('/dashboard');
            router.refresh();
          }}
        />
      </CardContent>
    </Card>
  );
}
