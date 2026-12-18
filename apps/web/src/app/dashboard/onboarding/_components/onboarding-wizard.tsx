'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  VENUE_TYPE_LABELS,
  businessCreateSchema,
  formatTND,
  formatTunisianPhone,
  labelOf,
  type Locale,
} from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormError,
  FormField,
  Input,
  Skeleton,
  cn,
  toast,
} from '@ordery/ui';
import { Camera, Check, ExternalLink, FileSpreadsheet, PartyPopper, PencilLine } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ChecklistCard } from '@/components/dashboard/checklist-card';
import { dashKeys, useAiStatus, useErrorMessage } from '@/components/dashboard/hooks';
import { ImageUpload } from '@/components/dashboard/image-upload';
import { MenuImport } from '@/components/dashboard/menu-import';
import { PhotoGallery } from '@/components/dashboard/photo-gallery';
import { QuickMenuBuilder } from '@/components/dashboard/quick-menu-builder';
import type { BizVenueDto, ChecklistDto, HoursDto, ImageVariants, MenuTreeDto, RangeDto } from '@/components/dashboard/types';
import {
  VenueProfileFields,
  emptyVenueProfile,
  validateVenueProfile,
  venueProfileFromDto,
  venueProfilePayload,
  type VenueProfileValue,
} from '@/components/dashboard/venue-profile-form';
import { WEEK_ORDER, WeeklyHoursEditor, normalizeWeekly, weeklyIsValid } from '@/components/dashboard/weekly-hours-editor';
import { api, isApiClientError } from '@/lib/api-client';
import { switchVenueAction } from '../../actions';

export type WizardStep = 'account' | 'business' | 'venue' | 'hours' | 'menu' | 'photos' | 'publish';
const STEPS: WizardStep[] = ['account', 'business', 'venue', 'hours', 'menu', 'photos', 'publish'];
const STEP_LABEL: Record<WizardStep, string> = {
  account: 'stepAccount',
  business: 'stepBusiness',
  venue: 'stepVenue',
  hours: 'stepHours',
  menu: 'stepMenu',
  photos: 'stepPhotos',
  publish: 'stepPublish',
};

interface BusinessValue {
  id: string;
  legalName: string;
  displayName: string;
  taxId: string | null;
  phone: string;
  email: string;
}

export interface OnboardingWizardProps {
  user: { name: string; email: string; phone: string | null };
  business: BusinessValue | null;
  venue: BizVenueDto | null;
  initialStep: WizardStep;
  addingVenue: boolean;
}

function StepCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="space-y-6">{children}</CardContent>
    </Card>
  );
}

export function OnboardingWizard({ user, business: loadedBusiness, venue, initialStep, addingVenue }: OnboardingWizardProps) {
  const t = useTranslations('dashboard');
  // Kept here too: the next step must not stay blank if the router drops the refresh after saving.
  const [savedBusiness, setSavedBusiness] = useState<BusinessValue | null>(null);
  const business = savedBusiness ?? loadedBusiness;
  const [step, setStep] = useState<WizardStep>(initialStep);
  const index = STEPS.indexOf(step);
  const reachable = (s: WizardStep) =>
    s === 'account' || s === 'business' || (s === 'venue' ? Boolean(business) : Boolean(business && venue));

  const go = (s: WizardStep) => {
    setStep(s);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="page-title">{addingVenue ? t('nav.addVenue') : t('onboarding.title')}</h1>
        <p className="page-subtitle">{t('wizard.subtitle')}</p>
      </div>
      <nav aria-label={t('wizard.progress')}>
        <ol className="flex gap-1 overflow-x-auto pb-1">
          {STEPS.map((s, i) => {
            const done = i < index || s === 'account';
            const current = s === step;
            return (
              <li key={s} className="min-w-[5.5rem] flex-1">
                <button
                  type="button"
                  disabled={!reachable(s) || s === 'account'}
                  aria-current={current ? 'step' : undefined}
                  aria-label={`${i + 1}. ${t(`onboarding.${STEP_LABEL[s]}`)}${done && !current ? ` (${t('ui.done')})` : ''}`}
                  onClick={() => go(s)}
                  className={cn(
                    'flex w-full flex-col items-start gap-1 rounded-lg border-t-4 px-1 pt-2 text-start text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
                    current ? 'border-primary text-foreground' : done ? 'border-success text-muted-foreground' : 'border-muted text-muted-foreground',
                  )}
                >
                  <span className="flex items-center gap-1">
                    {done && !current ? <Check className="size-3.5 text-success" aria-hidden="true" /> : <span className="ltr-nums">{i + 1}.</span>}
                    {t(`onboarding.${STEP_LABEL[s]}`)}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {step === 'account' || step === 'business' ? (
        <BusinessStep
          user={user}
          business={business}
          onDone={(saved) => {
            if (saved) setSavedBusiness(saved);
            go('venue');
          }}
        />
      ) : null}
      {step === 'venue' && business ? (
        <VenueStep venue={venue} addingVenue={addingVenue} onDone={() => go('hours')} />
      ) : null}
      {step === 'hours' && venue ? <HoursStep venueId={venue.id} onDone={() => go('menu')} onBack={() => go('venue')} /> : null}
      {step === 'menu' && venue ? <MenuStep venueId={venue.id} onDone={() => go('photos')} onBack={() => go('hours')} /> : null}
      {step === 'photos' && venue ? <PhotosStep venue={venue} onDone={() => go('publish')} onBack={() => go('menu')} /> : null}
      {step === 'publish' && venue ? <PublishStep venue={venue} onBack={() => go('photos')} onFix={go} /> : null}
    </div>
  );
}

// ── Step 2: business ─────────────────────────────────────────────────────────

function BusinessStep({
  user,
  business,
  onDone,
}: {
  user: OnboardingWizardProps['user'];
  business: BusinessValue | null;
  onDone: (saved?: BusinessValue) => void;
}) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [value, setValue] = useState({
    legalName: business?.legalName ?? '',
    displayName: business?.displayName ?? '',
    taxId: business?.taxId ?? '',
    phone: business?.phone ? formatTunisianPhone(business.phone) : user.phone ? formatTunisianPhone(user.phone) : '',
    email: business?.email ?? user.email,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = { ...value, taxId: value.taxId.trim() || null };
    const parsed = businessCreateSchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]);
        next[field] ??= field === 'phone' ? te('invalidPhone') : field === 'email' ? te('invalidEmail') : te('required');
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);
    setFormError(null);
    try {
      const saved = business
        ? await api.patch<BusinessValue>(`/biz/businesses/${business.id}`, parsed.data)
        : await api.post<BusinessValue>('/biz/businesses', parsed.data);
      router.refresh();
      onDone(saved);
    } catch (error) {
      if (isApiClientError(error) && error.code === 'CONFLICT') {
        router.refresh();
        onDone();
        return;
      }
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <StepCard title={t('onboarding.stepBusiness')} description={t('wizard.businessHint')}>
      <div className="flex items-center gap-2 rounded-xl bg-success/10 p-3 text-sm">
        <Check className="size-4 text-success" aria-hidden="true" />
        {t('wizard.signedInAs', { name: user.name, email: user.email })}
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('onboarding.displayName')} required error={errors.displayName} hint={t('wizard.displayNameHint')}>
            <Input value={value.displayName} maxLength={120} onChange={(e) => setValue({ ...value, displayName: e.target.value })} />
          </FormField>
          <FormField label={t('onboarding.legalName')} required error={errors.legalName} hint={t('wizard.legalNameHint')}>
            <Input value={value.legalName} maxLength={160} onChange={(e) => setValue({ ...value, legalName: e.target.value })} />
          </FormField>
          <FormField label={tc('phone')} required error={errors.phone} hint="+216 XX XXX XXX">
            <Input
              type="tel"
              className="ltr-nums"
              value={value.phone}
              onChange={(e) => setValue({ ...value, phone: e.target.value })}
              onBlur={() => setValue((v) => ({ ...v, phone: v.phone ? formatTunisianPhone(v.phone) : v.phone }))}
            />
          </FormField>
          <FormField label={tc('email')} required error={errors.email}>
            <Input type="email" dir="ltr" value={value.email} onChange={(e) => setValue({ ...value, email: e.target.value })} />
          </FormField>
          <FormField label={t('onboarding.taxId')} hint={t('wizard.taxIdHint')}>
            <Input value={value.taxId} maxLength={40} onChange={(e) => setValue({ ...value, taxId: e.target.value })} />
          </FormField>
        </div>
        <FormError>{formError}</FormError>
        <div className="flex justify-end">
          <Button type="submit" size="lg" loading={saving}>
            {tc('continue')}
          </Button>
        </div>
      </form>
    </StepCard>
  );
}

// ── Step 3: first venue ──────────────────────────────────────────────────────

function VenueStep({ venue, addingVenue, onDone }: { venue: BizVenueDto | null; addingVenue: boolean; onDone: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const router = useRouter();
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const [value, setValue] = useState<VenueProfileValue>(() => (venue && !addingVenue ? venueProfileFromDto(venue) : emptyVenueProfile()));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateVenueProfile(value);
    if (!value.phone.trim() && !value.whatsapp.trim()) found.phone ??= 'required';
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError(te('validation'));
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const body = venueProfilePayload(value);
      if (venue && !addingVenue) {
        await api.patch(`/biz/venues/${venue.id}`, body);
        await queryClient.invalidateQueries({ queryKey: dashKeys.venue(venue.id) });
        router.refresh();
        onDone();
      } else {
        const created = await api.post<BizVenueDto>('/biz/venues', body);
        await switchVenueAction(created.id);
        toast.success(t('wizard.venueCreated'));
        // The page re-renders on the new venue and resumes at the hours step.
        router.replace('/dashboard/onboarding?step=hours');
        router.refresh();
      }
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <StepCard title={t('onboarding.stepVenue')} description={t('wizard.venueHint')}>
      <form onSubmit={submit} className="space-y-6" noValidate>
        <VenueProfileFields
          value={value}
          onChange={setValue}
          errors={errors}
          sections={['identity', 'location', 'contact', 'amenities']}
        />
        <FormError>{formError}</FormError>
        <div className="flex justify-end">
          <Button type="submit" size="lg" loading={saving}>
            {venue && !addingVenue ? tc('continue') : t('wizard.createVenue')}
          </Button>
        </div>
      </form>
    </StepCard>
  );
}

// ── Step 4: hours ────────────────────────────────────────────────────────────

const DEFAULT_WEEK: RangeDto[] = WEEK_ORDER.map((weekday) => ({
  weekday,
  opens: '07:00',
  closes: '23:00',
  closesNextDay: false,
}));

function HoursStep({ venueId, onDone, onBack }: { venueId: string; onDone: () => void; onBack: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const hours = useQuery({
    queryKey: dashKeys.hours(venueId),
    queryFn: () => api.get<HoursDto>(`/biz/venues/${venueId}/hours`),
  });
  const [draft, setDraft] = useState<RangeDto[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = draft ?? (hours.data ? (hours.data.weekly.length > 0 ? hours.data.weekly : DEFAULT_WEEK) : null);

  async function save() {
    if (!value) return;
    setSaving(true);
    setError(null);
    try {
      await api.put(`/biz/venues/${venueId}/hours`, { ranges: normalizeWeekly(value) });
      await queryClient.invalidateQueries({ queryKey: dashKeys.hours(venueId) });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <StepCard title={t('onboarding.stepHours')} description={t('wizard.hoursHint')}>
      {value ? <WeeklyHoursEditor value={value} onChange={setDraft} /> : <Skeleton className="h-96 w-full" />}
      <FormError>{error}</FormError>
      <div className="flex justify-between gap-2">
        <Button variant="ghost" onClick={onBack}>
          {tc('back')}
        </Button>
        <Button size="lg" loading={saving} disabled={!value || value.length === 0 || !weeklyIsValid(value)} onClick={() => void save()}>
          {tc('continue')}
        </Button>
      </div>
    </StepCard>
  );
}

// ── Step 5: menu ─────────────────────────────────────────────────────────────

function MenuStep({ venueId, onDone, onBack }: { venueId: string; onDone: () => void; onBack: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const ai = useAiStatus();
  const [mode, setMode] = useState<'manual' | 'csv' | 'photo'>('manual');
  const tree = useQuery({
    queryKey: dashKeys.menus(venueId),
    queryFn: () => api.get<MenuTreeDto>(`/biz/venues/${venueId}/menus`),
  });
  const items = tree.data?.usage.items.count ?? 0;
  const modes = [
    { key: 'manual' as const, icon: <PencilLine aria-hidden="true" />, title: t('onboarding.menuManual'), hint: t('onboarding.menuManualHint') },
    { key: 'csv' as const, icon: <FileSpreadsheet aria-hidden="true" />, title: t('onboarding.menuCsv'), hint: t('onboarding.menuCsvHint') },
    ...(ai.data?.photoImport
      ? [{ key: 'photo' as const, icon: <Camera aria-hidden="true" />, title: t('onboarding.menuPhoto'), hint: t('onboarding.menuPhotoHint') }]
      : []),
  ];

  return (
    <StepCard title={t('onboarding.stepMenu')} description={t('wizard.menuHint')}>
      <div role="radiogroup" aria-label={t('onboarding.stepMenu')} className="grid gap-3 sm:grid-cols-3">
        {modes.map((m) => (
          <button
            key={m.key}
            type="button"
            role="radio"
            aria-checked={mode === m.key}
            onClick={() => setMode(m.key)}
            className={cn(
              'flex flex-col items-start gap-1 rounded-xl border-2 p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5',
              mode === m.key ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted',
            )}
          >
            <span className="flex items-center gap-2 font-bold">
              {m.icon}
              {m.title}
            </span>
            <span className="text-sm text-muted-foreground">{m.hint}</span>
          </button>
        ))}
      </div>
      {mode === 'manual' ? <QuickMenuBuilder venueId={venueId} /> : null}
      {mode === 'csv' || mode === 'photo' ? (
        <MenuImport
          venueId={venueId}
          mode={mode}
          onDone={() => {
            void queryClient.invalidateQueries({ queryKey: dashKeys.menus(venueId) });
            setMode('manual');
          }}
        />
      ) : null}
      <p className="text-sm text-muted-foreground">
        {t('wizard.menuFullEditor')}{' '}
        <Link href="/dashboard/menu" className="font-semibold text-secondary underline">
          {t('menuEditor.title')}
        </Link>
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack}>
          {tc('back')}
        </Button>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">{t('wizard.itemCount', { count: items })}</span>
          <Button size="lg" disabled={items === 0} onClick={onDone}>
            {tc('continue')}
          </Button>
        </div>
      </div>
    </StepCard>
  );
}

// ── Step 6: photos ───────────────────────────────────────────────────────────

function PhotosStep({ venue, onDone, onBack }: { venue: BizVenueDto; onDone: () => void; onBack: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [logo, setLogo] = useState<ImageVariants | null>(venue.logo);
  const [cover, setCover] = useState<ImageVariants | null>(venue.coverImage);

  async function save(field: 'logo' | 'coverImage', image: ImageVariants | null) {
    try {
      await api.patch(`/biz/venues/${venue.id}`, { [field]: image });
      if (field === 'logo') setLogo(image);
      else setCover(image);
      await queryClient.invalidateQueries({ queryKey: dashKeys.checklist(venue.id) });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <StepCard title={t('onboarding.stepPhotos')} description={t('wizard.photosHint')}>
      <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
        <ImageUpload kind="logo" label={t('onboarding.logo')} hint={t('wizard.logoHint')} aspect="aspect-square" value={logo} onChange={(v) => save('logo', v)} />
        <ImageUpload kind="cover" label={t('onboarding.cover')} hint={t('wizard.coverHint')} aspect="aspect-[16/9]" value={cover} onChange={(v) => save('coverImage', v)} />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold">{t('onboarding.photos')}</p>
        <PhotoGallery venueId={venue.id} />
      </div>
      <div className="flex justify-between gap-2">
        <Button variant="ghost" onClick={onBack}>
          {tc('back')}
        </Button>
        <Button size="lg" onClick={onDone}>
          {cover ? tc('continue') : tc('skip')}
        </Button>
      </div>
    </StepCard>
  );
}

// ── Step 7: preview + publish ────────────────────────────────────────────────

const FIX_STEP: Record<string, WizardStep> = {
  profile: 'venue',
  contact: 'venue',
  amenities: 'venue',
  hours: 'hours',
  menu: 'menu',
  cover: 'photos',
  logo: 'photos',
  photos: 'photos',
};

function PublishStep({
  venue,
  onBack,
  onFix,
}: {
  venue: BizVenueDto;
  onBack: () => void;
  onFix: (step: WizardStep) => void;
}) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const tg = useTranslations();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [published, setPublished] = useState(venue.status === 'published');
  const [publishing, setPublishing] = useState(false);
  const checklist = useQuery({
    queryKey: dashKeys.checklist(venue.id),
    queryFn: () => api.get<ChecklistDto>(`/biz/venues/${venue.id}/checklist`),
  });
  const fresh = useQuery({
    queryKey: dashKeys.venue(venue.id),
    queryFn: () => api.get<BizVenueDto>(`/biz/venues/${venue.id}`),
  });
  const tree = useQuery({
    queryKey: dashKeys.menus(venue.id),
    queryFn: () => api.get<MenuTreeDto>(`/biz/venues/${venue.id}/menus`),
  });
  const v = fresh.data ?? venue;
  const firstItems = (tree.data?.menus.find((m) => m.isDefault) ?? tree.data?.menus[0])?.sections
    .flatMap((s) => s.items)
    .slice(0, 5);

  async function publish() {
    setPublishing(true);
    try {
      await api.post(`/biz/venues/${venue.id}/publish`);
      setPublished(true);
      toast.success(t('onboarding.published'));
      router.refresh();
    } catch (error) {
      toast.error(errorMessage(error));
      await checklist.refetch();
    } finally {
      setPublishing(false);
    }
  }

  if (published) {
    return (
      <StepCard title={t('onboarding.published')} description={t('wizard.publishedHint')}>
        <div className="flex flex-col items-center gap-4 py-6 text-center">
          <PartyPopper className="size-12 text-primary" aria-hidden="true" />
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild size="lg">
              <a href={`/v/${v.slug}`} target="_blank" rel="noopener">
                <ExternalLink aria-hidden="true" />
                {t('nav.viewPublicPage')}
              </a>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/dashboard/tables">{t('wizard.nextTables')}</Link>
            </Button>
            <Button asChild variant="ghost" size="lg">
              <Link href="/dashboard">{t('wizard.goDashboard')}</Link>
            </Button>
          </div>
        </div>
      </StepCard>
    );
  }

  return (
    <StepCard title={t('onboarding.stepPublish')} description={t('wizard.publishHint')}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border bg-card">
          <div className="relative aspect-[16/9] bg-muted">
            {v.coverImage ? (
              // eslint-disable-next-line @next/next/no-img-element -- resized WebP variant
              <img src={v.coverImage.card} alt="" className="size-full object-cover" />
            ) : null}
            {v.logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- resized WebP variant
              <img src={v.logo.thumb} alt="" className="absolute bottom-2 start-2 size-14 rounded-xl border-2 border-white object-cover" />
            ) : null}
          </div>
          <div className="space-y-2 p-4">
            <p className="text-lg font-bold">{v.name}</p>
            <div className="flex flex-wrap gap-1">
              {v.types.map((type) => (
                <Badge key={type} variant="neutral">
                  {labelOf(VENUE_TYPE_LABELS[type as keyof typeof VENUE_TYPE_LABELS], locale)}
                </Badge>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {v.address} · {v.neighborhood}
            </p>
            {firstItems && firstItems.length > 0 ? (
              <ul className="divide-y border-t pt-2 text-sm">
                {firstItems.map((item) => (
                  <li key={item.id} className="flex justify-between py-1">
                    <span>{item.name[locale] || item.name.fr}</span>
                    <span className="ltr-nums font-semibold">{formatTND(item.priceMillimes, locale)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
        <div className="space-y-4">
          {checklist.data ? (
            <>
              <ChecklistCard checklist={checklist.data} linkItems={false} title={t('onboarding.missing')} />
              {checklist.data.missing.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">{t('wizard.fixFirst')}</p>
                  <div className="flex flex-wrap gap-2">
                    {checklist.data.missing.map((key) => (
                      <Button key={key} variant="outline" size="sm" onClick={() => onFix(FIX_STEP[key] ?? 'venue')}>
                        {tg(`bizApi.checklist.${key}`)}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <Skeleton className="h-64 w-full" />
          )}
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" onClick={onBack}>
          {tc('back')}
        </Button>
        <Button size="lg" loading={publishing} disabled={!checklist.data?.ready} onClick={() => void publish()}>
          {t('onboarding.publishNow')}
        </Button>
      </div>
    </StepCard>
  );
}
