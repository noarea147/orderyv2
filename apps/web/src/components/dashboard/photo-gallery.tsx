'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input, Skeleton, Spinner, toast } from '@ordery/ui';
import { ArrowLeft, ArrowRight, ImagePlus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { api } from '@/lib/api-client';
import { dashKeys, useDashMutation, useErrorMessage } from './hooks';
import type { PhotoDto } from './types';

const MAX_PHOTOS = 30;

/** Venue photo gallery: multi-upload, captions, reorder (earlier / later) and delete. */
export function PhotoGallery({ venueId, onChanged }: { venueId: string; onChanged?: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const inputId = useId();
  const [uploading, setUploading] = useState(0);
  const key = dashKeys.photos(venueId);
  const photos = useQuery({
    queryKey: key,
    queryFn: () => api.get<{ items: PhotoDto[] }>(`/biz/venues/${venueId}/photos`).then((r) => r.items),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: key });
    await queryClient.invalidateQueries({ queryKey: dashKeys.checklist(venueId) });
    onChanged?.();
  };

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    const list = Array.from(files).slice(0, MAX_PHOTOS - (photos.data?.length ?? 0));
    setUploading(list.length);
    for (const file of list) {
      try {
        const image = await api.upload(file, 'photo');
        await api.post(`/biz/venues/${venueId}/photos`, {
          image: { thumb: image.thumb, card: image.card, full: image.full },
        });
      } catch (error) {
        toast.error(`${file.name}: ${errorMessage(error)}`);
      }
      setUploading((n) => n - 1);
    }
    await refresh();
  }

  const remove = useDashMutation({
    mutationFn: (id: string) => api.delete(`/biz/photos/${id}`),
    invalidate: [key, dashKeys.checklist(venueId)],
    onSuccess: () => onChanged?.(),
  });
  const caption = useDashMutation({
    mutationFn: ({ id, value }: { id: string; value: string }) =>
      api.patch(`/biz/photos/${id}`, { caption: value.trim() || null }),
    success: tc('saved'),
  });
  const reorder = useDashMutation({
    mutationFn: (ids: string[]) => api.post(`/biz/venues/${venueId}/photos/reorder`, { ids }),
    onMutate: (ids) => {
      const current = queryClient.getQueryData<PhotoDto[]>(key) ?? [];
      queryClient.setQueryData(
        key,
        ids.map((id) => current.find((p) => p.id === id)).filter((p): p is PhotoDto => Boolean(p)),
      );
    },
    invalidate: [key],
  });

  function move(index: number, delta: number) {
    const list = [...(photos.data ?? [])];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    const [moved] = list.splice(index, 1);
    if (moved) list.splice(target, 0, moved);
    reorder.mutate(list.map((p) => p.id));
  }

  const count = photos.data?.length ?? 0;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t('ui.photosHint', { count, max: MAX_PHOTOS })}</p>
        <Button asChild variant="soft" disabled={count >= MAX_PHOTOS}>
          <label htmlFor={inputId} className="cursor-pointer">
            {uploading > 0 ? <Spinner /> : <ImagePlus aria-hidden="true" />}
            {uploading > 0 ? t('ui.uploading', { count: uploading }) : t('ui.addPhotos')}
          </label>
        </Button>
        <input
          id={inputId}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/heic,.heic"
          className="sr-only"
          onChange={(e) => {
            void upload(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {photos.isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="aspect-[4/3] rounded-xl" />
          ))}
        </div>
      ) : count === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{t('ui.noPhotos')}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.data?.map((photo, index) => (
            <li key={photo.id} className="space-y-1.5">
              <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- resized WebP variant */}
                <img src={photo.image.card} alt={photo.caption ?? ''} className="size-full object-cover" />
                <div className="absolute inset-x-1 top-1 flex justify-between">
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="secondary"
                      disabled={index === 0}
                      aria-label={t('ui.moveEarlier')}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowLeft className="rtl-flip" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="secondary"
                      disabled={index === count - 1}
                      aria-label={t('ui.moveLater')}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowRight className="rtl-flip" aria-hidden="true" />
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="destructive"
                    aria-label={tc('delete')}
                    loading={remove.isPending && remove.variables === photo.id}
                    onClick={() => remove.mutate(photo.id)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
                {index === 0 ? (
                  <span className="absolute bottom-1 start-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
                    {t('ui.firstPhoto')}
                  </span>
                ) : null}
              </div>
              <Input
                aria-label={t('ui.caption')}
                placeholder={t('ui.caption')}
                defaultValue={photo.caption ?? ''}
                maxLength={160}
                onBlur={(e) => {
                  if (e.target.value !== (photo.caption ?? '')) caption.mutate({ id: photo.id, value: e.target.value });
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
