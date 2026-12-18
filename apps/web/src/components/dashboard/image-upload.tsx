'use client';

import { IMAGE_MAX_BYTES } from '@ordery/shared';
import { Button, cn, Spinner, toast } from '@ordery/ui';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { api } from '@/lib/api-client';
import { useErrorMessage } from './hooks';
import type { ImageVariants } from './types';

export interface ImageUploadProps {
  value: ImageVariants | null;
  onChange: (value: ImageVariants | null) => void | Promise<void>;
  /** Upload kind (`uploadKindSchema`): cover, logo, photo, item, event… */
  kind: string;
  label: string;
  hint?: string;
  /** Tailwind aspect class of the preview, e.g. `aspect-[3/1]` for covers, `aspect-square` for logos. */
  aspect?: string;
  className?: string;
  disabled?: boolean;
}

const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

/** One image field: pick or drop a file, upload it (resized server-side), preview, replace or remove. */
export function ImageUpload({
  value,
  onChange,
  kind,
  label,
  hint,
  aspect = 'aspect-video',
  className,
  disabled,
}: ImageUploadProps) {
  const t = useTranslations('dashboard');
  const errorMessage = useErrorMessage();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function upload(file: File | undefined) {
    if (!file) return;
    if (file.size > IMAGE_MAX_BYTES) {
      toast.error(t('ui.imageTooBig'));
      return;
    }
    setBusy(true);
    try {
      const result = await api.upload(file, kind);
      await onChange({ thumb: result.thumb, card: result.card, full: result.full });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div
        className={cn(
          'relative overflow-hidden rounded-xl border-2 border-dashed bg-muted/40 transition-colors',
          aspect,
          dragging && 'border-primary bg-primary/5',
        )}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) void upload(e.dataTransfer.files[0]);
        }}
      >
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- uploaded variants are already resized WebP
          <img src={value.card} alt="" className="absolute inset-0 size-full object-cover" />
        ) : null}
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={disabled || busy}
          className={cn(
            'absolute inset-0 flex flex-col items-center justify-center gap-1 p-3 text-center text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value ? 'bg-black/0 text-transparent hover:bg-black/40 hover:text-white focus-visible:bg-black/40 focus-visible:text-white' : 'text-muted-foreground hover:text-foreground',
          )}
          aria-label={value ? t('ui.replaceImage', { label }) : t('ui.uploadImage', { label })}
        >
          {busy ? <Spinner /> : <ImagePlus className="size-6" aria-hidden="true" />}
          <span>{value ? t('ui.replace') : t('ui.dropOrPick')}</span>
        </button>
        {value && !busy && !disabled ? (
          <Button
            type="button"
            variant="destructive"
            size="icon-sm"
            className="absolute end-2 top-2"
            onClick={() => void onChange(null)}
            aria-label={t('ui.removeImage', { label })}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <input
        ref={input}
        id={id}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        disabled={disabled || busy}
        onChange={(e) => void upload(e.target.files?.[0])}
      />
    </div>
  );
}
