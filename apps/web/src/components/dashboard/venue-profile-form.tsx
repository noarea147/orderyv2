'use client';

import {
  DEFAULT_MAP_CENTER,
  GOVERNORATES,
  formatTunisianPhone,
  venueCreateSchema,
  type GovernorateCode,
  type Locale,
} from '@ordery/shared';
import { FormField, Input, NativeSelect, Textarea } from '@ordery/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { DEFAULT_CATALOG, catalogOptions } from '@/lib/catalog';
import { useCatalog } from '@/lib/use-catalog';
import { MapPinPicker } from './map-pin-picker';
import { ToggleChips } from './toggle-chips';
import type { BizVenueDto } from './types';

export interface VenueProfileValue {
  name: string;
  types: string[];
  governorate: GovernorateCode;
  city: string;
  neighborhood: string;
  address: string;
  lat: number;
  lng: number;
  phone: string;
  whatsapp: string;
  instagram: string;
  facebook: string;
  amenities: string[];
  description: { fr: string; ar: string; en: string };
}

export function emptyVenueProfile(): VenueProfileValue {
  return {
    name: '',
    types: [],
    governorate: 'tunis',
    city: '',
    neighborhood: '',
    address: '',
    lat: DEFAULT_MAP_CENTER.lat,
    lng: DEFAULT_MAP_CENTER.lng,
    phone: '',
    whatsapp: '',
    instagram: '',
    facebook: '',
    amenities: [],
    description: { fr: '', ar: '', en: '' },
  };
}

export function venueProfileFromDto(venue: BizVenueDto): VenueProfileValue {
  return {
    name: venue.name,
    types: venue.types,
    governorate: venue.governorate as GovernorateCode,
    city: venue.city,
    neighborhood: venue.neighborhood,
    address: venue.address,
    lat: venue.lat,
    lng: venue.lng,
    phone: venue.phone ?? '',
    whatsapp: venue.whatsapp ?? '',
    instagram: venue.instagram ?? '',
    facebook: venue.facebook ?? '',
    amenities: venue.amenities,
    description: {
      fr: venue.description?.fr ?? '',
      ar: venue.description?.ar ?? '',
      en: venue.description?.en ?? '',
    },
  };
}

/** API body (`venueCreateSchema` / `venueUpdateSchema`): empty optional fields become `null`. */
export function venueProfilePayload(value: VenueProfileValue) {
  const description = {
    fr: value.description.fr.trim() || undefined,
    ar: value.description.ar.trim() || undefined,
    en: value.description.en.trim() || undefined,
  };
  const hasDescription = Boolean(description.fr || description.ar || description.en);
  return {
    name: value.name.trim(),
    types: value.types,
    governorate: value.governorate,
    city: value.city.trim(),
    neighborhood: value.neighborhood.trim(),
    address: value.address.trim(),
    lat: value.lat,
    lng: value.lng,
    phone: value.phone.trim() || null,
    whatsapp: value.whatsapp.trim() || null,
    instagram: value.instagram.trim() || null,
    facebook: value.facebook.trim() || null,
    amenities: value.amenities,
    description: hasDescription ? description : null,
  };
}

/** Client-side check with the shared schema; returns one error key (namespace `errors`) per field. */
export function validateVenueProfile(value: VenueProfileValue): Record<string, string> {
  const parsed = venueCreateSchema.safeParse(venueProfilePayload(value));
  const errors: Record<string, string> = {};
  if (parsed.success) return errors;
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? 'form');
    if (errors[field]) continue;
    errors[field] = field === 'phone' || field === 'whatsapp' ? 'invalidPhone' : 'required';
  }
  return errors;
}

export interface VenueProfileFieldsProps {
  value: VenueProfileValue;
  onChange: (value: VenueProfileValue) => void;
  /** Error keys (namespace `errors`) by field, from `validateVenueProfile`. */
  errors?: Record<string, string>;
  /** Which groups to render (default: all). */
  sections?: ('identity' | 'location' | 'contact' | 'amenities' | 'description')[];
}

/**
 * The venue profile form used by the onboarding wizard and the settings page: name, types,
 * governorate / city / neighborhood with suggestions, address, map pin, phone / WhatsApp /
 * socials, amenities and the FR / AR / EN description.
 */
export function VenueProfileFields({
  value,
  onChange,
  errors = {},
  sections = ['identity', 'location', 'contact', 'amenities', 'description'],
}: VenueProfileFieldsProps) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const locale = useLocale() as Locale;
  const listId = useId();
  const [focusKey, setFocusKey] = useState(0);
  const show = new Set(sections);
  const set = <K extends keyof VenueProfileValue>(key: K, v: VenueProfileValue[K]) => onChange({ ...value, [key]: v });
  const err = (field: string) => (errors[field] ? te(errors[field] as 'required') : undefined);
  const catalog = useCatalog();
  const suggestions = catalog.neighborhoods.filter((h) => h.governorate === value.governorate);

  function pickNeighborhood(name: string) {
    const match = suggestions.find(
      (h) => h.name.toLowerCase() === name.trim().toLowerCase() || h.nameAr === name.trim(),
    );
    if (match) {
      onChange({ ...value, neighborhood: match.name, city: value.city || match.city, lat: match.lat, lng: match.lng });
      setFocusKey((n) => n + 1);
    } else {
      set('neighborhood', name);
    }
  }

  function pickGovernorate(code: GovernorateCode) {
    const gov = GOVERNORATES.find((g) => g.code === code);
    onChange({
      ...value,
      governorate: code,
      neighborhood: '',
      ...(gov ? { lat: gov.lat, lng: gov.lng } : {}),
    });
    setFocusKey((n) => n + 1);
  }

  return (
    <div className="space-y-6">
      {show.has('identity') ? (
        <div className="space-y-4">
          <FormField label={t('onboarding.venueName')} required error={err('name')}>
            <Input value={value.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />
          </FormField>
          <div className="space-y-2">
            <p className="text-sm font-semibold">
              {t('onboarding.venueTypes')} <span className="text-destructive" aria-hidden="true">*</span>
            </p>
            <ToggleChips
              label={t('onboarding.venueTypes')}
              options={catalogOptions(catalog.venueTypes, DEFAULT_CATALOG.venueTypes, value.types, locale)}
              value={value.types}
              max={4}
              onChange={(types) => set('types', types)}
            />
            <p className="text-xs text-muted-foreground">{t('ui.typesHint')}</p>
            {errors.types ? (
              <p role="alert" className="text-xs font-medium text-destructive">
                {err('types')}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {show.has('location') ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label={t('ui.governorate')} required error={err('governorate')}>
              <NativeSelect
                value={value.governorate}
                onChange={(e) => pickGovernorate(e.target.value as GovernorateCode)}
              >
                {catalogOptions(catalog.governorates, DEFAULT_CATALOG.governorates, [value.governorate], locale)
                  .sort((a, b) => a.label.localeCompare(b.label, locale))
                  .map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
              </NativeSelect>
            </FormField>
            <FormField label={t('ui.neighborhood')} required error={err('neighborhood')} hint={t('ui.neighborhoodHint')}>
              <Input
                list={listId}
                value={value.neighborhood}
                maxLength={80}
                onChange={(e) => pickNeighborhood(e.target.value)}
              />
            </FormField>
            <FormField label={t('ui.city')} required error={err('city')}>
              <Input value={value.city} maxLength={80} onChange={(e) => set('city', e.target.value)} />
            </FormField>
            <datalist id={listId}>
              {suggestions.map((h) => (
                <option key={h.slug} value={h.name}>
                  {locale === 'ar' && h.nameAr ? h.nameAr : h.city}
                </option>
              ))}
            </datalist>
          </div>
          <FormField label={tc('address')} required error={err('address')}>
            <Input value={value.address} maxLength={300} onChange={(e) => set('address', e.target.value)} />
          </FormField>
          <MapPinPicker
            lat={value.lat}
            lng={value.lng}
            focusKey={focusKey}
            onChange={(lat, lng) => onChange({ ...value, lat, lng })}
          />
        </div>
      ) : null}

      {show.has('contact') ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={tc('phone')} error={err('phone')} hint="+216 XX XXX XXX">
            <Input
              type="tel"
              inputMode="tel"
              className="ltr-nums"
              value={value.phone}
              onChange={(e) => set('phone', e.target.value)}
              onBlur={() => value.phone && set('phone', formatTunisianPhone(value.phone))}
            />
          </FormField>
          <FormField label="WhatsApp" error={err('whatsapp')} hint={t('ui.whatsappHint')}>
            <Input
              type="tel"
              inputMode="tel"
              className="ltr-nums"
              value={value.whatsapp}
              onChange={(e) => set('whatsapp', e.target.value)}
              onBlur={() => value.whatsapp && set('whatsapp', formatTunisianPhone(value.whatsapp))}
            />
          </FormField>
          <FormField label="Instagram" optionalLabel={tc('optional')} hint={t('ui.instagramHint')}>
            <Input dir="ltr" value={value.instagram} maxLength={200} onChange={(e) => set('instagram', e.target.value)} />
          </FormField>
          <FormField label="Facebook" optionalLabel={tc('optional')} hint={t('ui.facebookHint')}>
            <Input dir="ltr" value={value.facebook} maxLength={200} onChange={(e) => set('facebook', e.target.value)} />
          </FormField>
        </div>
      ) : null}

      {show.has('amenities') ? (
        <div className="space-y-2" id="amenities">
          <p className="text-sm font-semibold">{t('ui.amenities')}</p>
          <ToggleChips
            label={t('ui.amenities')}
            options={catalogOptions(catalog.amenities, DEFAULT_CATALOG.amenities, value.amenities, locale)}
            value={value.amenities}
            onChange={(amenities) => set('amenities', amenities)}
          />
        </div>
      ) : null}

      {show.has('description') ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold">{tc('description')}</p>
          <p className="text-xs text-muted-foreground">{t('ui.descriptionHint')}</p>
          <div className="grid gap-3 lg:grid-cols-3">
            {(['fr', 'ar', 'en'] as const).map((lang) => (
              <FormField key={lang} label={tc(`languages.${lang}`)}>
                <Textarea
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                  lang={lang}
                  rows={4}
                  maxLength={1000}
                  value={value.description[lang]}
                  onChange={(e) => set('description', { ...value.description, [lang]: e.target.value })}
                />
              </FormField>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
