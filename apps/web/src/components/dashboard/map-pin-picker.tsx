'use client';

import { Button, Input, Label, Skeleton, toast } from '@ordery/ui';
import { LocateFixed } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useId, useState } from 'react';

const PinMap = dynamic(() => import('./map-pin-picker-map'), {
  ssr: false,
  loading: () => <Skeleton className="size-full" />,
});

export interface MapPinPickerProps {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
  /** Bump to recenter the map on the current value (e.g. after choosing a neighborhood). */
  focusKey?: number;
}

/**
 * Map pin picker (OpenStreetMap / Leaflet): drag the pin or tap the map, use the device location,
 * or type coordinates (keyboard and screen-reader alternative to the map).
 */
export function MapPinPicker({ lat, lng, onChange, focusKey = 0 }: MapPinPickerProps) {
  const t = useTranslations('dashboard');
  const [localFocus, setLocalFocus] = useState(0);
  const [locating, setLocating] = useState(false);
  const latId = useId();
  const lngId = useId();

  function locate() {
    if (!navigator.geolocation) {
      toast.error(t('ui.locationUnavailable'));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        onChange(
          Math.round(position.coords.latitude * 1e6) / 1e6,
          Math.round(position.coords.longitude * 1e6) / 1e6,
        );
        setLocalFocus((n) => n + 1);
      },
      () => {
        setLocating(false);
        toast.error(t('ui.locationUnavailable'));
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">{t('onboarding.pinPicker')}</p>
        <Button type="button" variant="outline" size="sm" onClick={locate} loading={locating}>
          <LocateFixed aria-hidden="true" />
          {t('ui.useMyLocation')}
        </Button>
      </div>
      <div className="h-72 overflow-hidden rounded-xl border">
        <PinMap
          lat={lat}
          lng={lng}
          focusKey={focusKey + localFocus}
          label={t('onboarding.pinPicker')}
          onMove={onChange}
        />
      </div>
      <p className="text-xs text-muted-foreground">{t('ui.pinHint')}</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={latId} className="text-xs">
            {t('ui.latitude')}
          </Label>
          <Input
            id={latId}
            type="number"
            step="0.000001"
            inputMode="decimal"
            className="ltr-nums"
            value={lat}
            onChange={(e) => {
              const v = Number.parseFloat(e.target.value);
              if (Number.isFinite(v) && v >= -90 && v <= 90) onChange(v, lng);
            }}
            onBlur={() => setLocalFocus((n) => n + 1)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={lngId} className="text-xs">
            {t('ui.longitude')}
          </Label>
          <Input
            id={lngId}
            type="number"
            step="0.000001"
            inputMode="decimal"
            className="ltr-nums"
            value={lng}
            onChange={(e) => {
              const v = Number.parseFloat(e.target.value);
              if (Number.isFinite(v) && v >= -180 && v <= 180) onChange(lat, v);
            }}
            onBlur={() => setLocalFocus((n) => n + 1)}
          />
        </div>
      </div>
    </div>
  );
}
