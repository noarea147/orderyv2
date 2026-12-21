'use client';

import { AMENITIES, AMENITY_LABELS, GOVERNORATES, VENUE_TYPES, VENUE_TYPE_LABELS, labelOf, priceLevelLabel } from '@ordery/shared';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  NativeSelect,
  toast,
} from '@ordery/ui';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useGrowthFormat } from '@/components/growth/format';
import { api, isApiClientError } from '@/lib/api-client';
import type { AdminVenueOverview } from '@/server/admin/venues';
import { ConfirmDialog, useErrorToast } from '../../_components/shared';

type Venue = AdminVenueOverview['venue'];

interface EditState {
  name: string;
  types: string[];
  governorate: string;
  city: string;
  neighborhood: string;
  address: string;
  lat: string;
  lng: string;
  phone: string;
  whatsapp: string;
  instagram: string;
  facebook: string;
  amenities: string[];
  priceLevelOverride: string;
}

function toState(v: Venue): EditState {
  return {
    name: v.name,
    types: v.types,
    governorate: v.governorate,
    city: v.city,
    neighborhood: v.neighborhood,
    address: v.address,
    lat: String(v.lat),
    lng: String(v.lng),
    phone: v.phone ?? '',
    whatsapp: v.whatsapp ?? '',
    instagram: v.instagram ?? '',
    facebook: v.facebook ?? '',
    amenities: v.amenities,
    priceLevelOverride: v.priceLevelOverride ? String(v.priceLevelOverride) : '',
  };
}

/** Admin-only controls of the venue page (audited mutations, kept apart from the read-only owner view). */
export function VenueAdminActions({ venue }: { venue: Venue }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const router = useRouter();
  const onError = useErrorToast();
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState<EditState>(() => toState(venue));
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch(`/admin/venues/${venue.id}`, body),
    onSuccess: () => {
      toast.success(t('venues.saved', { name: form.name || venue.name }));
      setSuspendOpen(false);
      setEditOpen(false);
      setErrors({});
      router.refresh();
    },
    onError: (error) => {
      if (isApiClientError(error)) setErrors(error.fieldErrors);
      onError(error);
    },
  });

  const set = <K extends keyof EditState>(key: K, value: EditState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const toggle = (key: 'types' | 'amenities', code: string) =>
    setForm((f) => ({ ...f, [key]: f[key].includes(code) ? f[key].filter((c) => c !== code) : [...f[key], code] }));

  const save = () => {
    const lat = Number(form.lat.replace(',', '.'));
    const lng = Number(form.lng.replace(',', '.'));
    patch.mutate({
      name: form.name,
      types: form.types,
      governorate: form.governorate,
      city: form.city,
      neighborhood: form.neighborhood,
      address: form.address,
      lat: Number.isFinite(lat) ? lat : form.lat,
      lng: Number.isFinite(lng) ? lng : form.lng,
      phone: form.phone.trim() || null,
      whatsapp: form.whatsapp.trim() || null,
      instagram: form.instagram.trim() || null,
      facebook: form.facebook.trim() || null,
      amenities: form.amenities,
      priceLevelOverride: form.priceLevelOverride ? Number(form.priceLevelOverride) : null,
    });
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant={venue.verified ? 'outline' : 'soft'} loading={patch.isPending && !editOpen && !suspendOpen} onClick={() => patch.mutate({ verified: !venue.verified })}>
        {venue.verified ? t('venues.unverify') : t('venues.verify')}
      </Button>
      {venue.status === 'suspended' ? (
        <Button variant="outline" onClick={() => patch.mutate({ status: 'published' })}>
          {t('venues.unsuspend')}
        </Button>
      ) : (
        <Button variant="destructive" onClick={() => setSuspendOpen(true)}>
          {t('venues.suspend')}
        </Button>
      )}
      <Button
        variant="primary"
        onClick={() => {
          setForm(toState(venue));
          setErrors({});
          setEditOpen(true);
        }}
      >
        {t('venues.edit')}
      </Button>

      <ConfirmDialog
        open={suspendOpen}
        onOpenChange={setSuspendOpen}
        title={t('venues.suspendTitle', { name: venue.name })}
        description={t('venues.suspendHelp')}
        confirmLabel={t('venues.suspend')}
        destructive
        reason={{ label: t('moderation.reason'), required: true }}
        loading={patch.isPending}
        onConfirm={(reason) => patch.mutate({ status: 'suspended', reason })}
      />

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('venues.editTitle', { name: venue.name })}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={tc('name')} error={errors.name} required>
                <Input value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />
              </FormField>
              <FormField label={t('venues.priceLevelOverride')} error={errors.priceLevelOverride}>
                <NativeSelect value={form.priceLevelOverride} onChange={(e) => set('priceLevelOverride', e.target.value)}>
                  <option value="">{t('venues.automatic')}</option>
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {priceLevelLabel(n, fmt.locale)}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label={t('venues.governorate')} error={errors.governorate} required>
                <NativeSelect value={form.governorate} onChange={(e) => set('governorate', e.target.value)}>
                  {GOVERNORATES.map((g) => (
                    <option key={g.code} value={g.code}>
                      {fmt.governorate(g.code)}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label={t('venues.city')} error={errors.city} required>
                <Input value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={80} />
              </FormField>
              <FormField label={t('venues.neighborhood')} error={errors.neighborhood} required>
                <Input value={form.neighborhood} onChange={(e) => set('neighborhood', e.target.value)} maxLength={80} />
              </FormField>
              <FormField label={t('venues.address')} error={errors.address} required>
                <Input value={form.address} onChange={(e) => set('address', e.target.value)} maxLength={300} />
              </FormField>
              <FormField label={t('venues.lat')} error={errors.lat} required>
                <Input inputMode="decimal" className="ltr-nums" value={form.lat} onChange={(e) => set('lat', e.target.value)} />
              </FormField>
              <FormField label={t('venues.lng')} error={errors.lng} required>
                <Input inputMode="decimal" className="ltr-nums" value={form.lng} onChange={(e) => set('lng', e.target.value)} />
              </FormField>
              <FormField label={t('venues.phone')} error={errors.phone} hint="+216 XX XXX XXX">
                <Input type="tel" dir="ltr" value={form.phone} onChange={(e) => set('phone', e.target.value)} />
              </FormField>
              <FormField label="WhatsApp" error={errors.whatsapp}>
                <Input type="tel" dir="ltr" value={form.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} />
              </FormField>
              <FormField label="Instagram" error={errors.instagram}>
                <Input dir="ltr" value={form.instagram} onChange={(e) => set('instagram', e.target.value)} />
              </FormField>
              <FormField label="Facebook" error={errors.facebook}>
                <Input dir="ltr" value={form.facebook} onChange={(e) => set('facebook', e.target.value)} />
              </FormField>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">{t('venues.types')}</legend>
              {errors.types ? <p className="text-sm text-destructive">{errors.types}</p> : null}
              <div className="grid gap-2 sm:grid-cols-3">
                {VENUE_TYPES.map((code) => (
                  <label key={code} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={form.types.includes(code)} onCheckedChange={() => toggle('types', code)} />
                    {labelOf(VENUE_TYPE_LABELS[code], fmt.locale)}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">{t('venues.amenities')}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {AMENITIES.map((code) => (
                  <label key={code} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={form.amenities.includes(code)} onCheckedChange={() => toggle('amenities', code)} />
                    {labelOf(AMENITY_LABELS[code], fmt.locale)}
                  </label>
                ))}
              </div>
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditOpen(false)}>
                {tc('cancel')}
              </Button>
              <Button type="submit" loading={patch.isPending}>
                {tc('save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
