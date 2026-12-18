'use client';

import type { ImageVariants } from '@ordery/shared';
import { Button, Dialog, DialogContent, DialogTitle, EmptyState, cn } from '@ordery/ui';
import { ChevronLeft, ChevronRight, Images, ImageOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { useCallback, useState } from 'react';

export interface GalleryPhoto {
  id: string;
  image: ImageVariants;
  caption: string | null;
}

function Lightbox({
  photos,
  index,
  onIndex,
  name,
}: {
  photos: GalleryPhoto[];
  index: number | null;
  onIndex: (index: number | null) => void;
  name: string;
}) {
  const t = useTranslations();
  const photo = index !== null ? photos[index] : undefined;
  const step = useCallback(
    (delta: number) => {
      if (index === null) return;
      onIndex((index + delta + photos.length) % photos.length);
    },
    [index, onIndex, photos.length],
  );
  return (
    <Dialog open={index !== null} onOpenChange={(open) => !open && onIndex(null)}>
      <DialogContent
        className="max-w-5xl bg-black/95 p-2 text-white sm:p-4"
        onKeyDown={(e) => {
          const rtl = document.dir === 'rtl';
          if (e.key === 'ArrowRight') step(rtl ? -1 : 1);
          if (e.key === 'ArrowLeft') step(rtl ? 1 : -1);
        }}
      >
        <DialogTitle className="sr-only">{photo?.caption || name}</DialogTitle>
        {photo ? (
          <figure className="space-y-2">
            <div className="relative aspect-[3/2] w-full">
              <Image src={photo.image.full} alt={photo.caption || name} fill sizes="(min-width: 1024px) 1000px, 100vw" className="object-contain" />
            </div>
            <figcaption className="flex items-center justify-between gap-2 text-sm">
              <span>{photo.caption}</span>
              <span className="ltr-nums text-white/70">
                {(index ?? 0) + 1} / {photos.length}
              </span>
            </figcaption>
          </figure>
        ) : null}
        {photos.length > 1 ? (
          <div className="flex justify-between">
            <Button variant="ghost" size="icon" className="text-white hover:bg-white/10" onClick={() => step(-1)} aria-label={t('common.previous')}>
              <ChevronLeft className="size-5 rtl-flip" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon" className="text-white hover:bg-white/10" onClick={() => step(1)} aria-label={t('common.next')}>
              <ChevronRight className="size-5 rtl-flip" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Hero mosaic (cover + up to 4 photos) with a "see all photos" button and a lightbox. */
export function HeroGallery({ photos, name }: { photos: GalleryPhoto[]; name: string }) {
  const t = useTranslations();
  const [index, setIndex] = useState<number | null>(null);
  if (photos.length === 0) {
    return (
      <div className="flex aspect-[21/9] items-center justify-center rounded-2xl bg-gradient-to-br from-secondary to-primary text-white/80">
        <ImageOff className="size-10" aria-hidden="true" />
      </div>
    );
  }
  const shown = photos.slice(0, 5);
  return (
    <div className="relative">
      <div
        className={cn(
          'grid h-56 gap-2 overflow-hidden rounded-2xl sm:h-80 lg:h-[26rem]',
          shown.length >= 5 ? 'sm:grid-cols-4 sm:grid-rows-2' : shown.length >= 3 ? 'sm:grid-cols-3 sm:grid-rows-2' : 'sm:grid-cols-2',
        )}
      >
        {shown.map((photo, i) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setIndex(i)}
            className={cn(
              'relative overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-inset',
              i === 0 ? (shown.length >= 3 ? 'sm:col-span-2 sm:row-span-2' : '') : 'hidden sm:block',
            )}
            aria-label={photo.caption || t('web.venue.photoOf', { name, index: i + 1 })}
          >
            <Image
              src={i === 0 ? photo.image.full : photo.image.card}
              alt=""
              fill
              priority={i === 0}
              sizes={i === 0 ? '(min-width: 640px) 50vw, 100vw' : '25vw'}
              className="object-cover transition-transform duration-500 hover:scale-[1.03]"
            />
          </button>
        ))}
      </div>
      {photos.length > 1 ? (
        <Button
          variant="outline"
          size="sm"
          className="absolute bottom-3 end-3 bg-card/95 shadow-soft"
          onClick={() => setIndex(0)}
        >
          <Images className="size-4" aria-hidden="true" />
          {t('web.venue.allPhotos', { count: photos.length })}
        </Button>
      ) : null}
      <Lightbox photos={photos} index={index} onIndex={setIndex} name={name} />
    </div>
  );
}

/** Photos tab grid. */
export function PhotoGrid({ photos, name }: { photos: GalleryPhoto[]; name: string }) {
  const t = useTranslations();
  const [index, setIndex] = useState<number | null>(null);
  if (photos.length === 0) {
    return <EmptyState icon={<ImageOff className="size-6" aria-hidden="true" />} title={t('venue.noPhotos')} />;
  }
  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {photos.map((photo, i) => (
          <li key={photo.id}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              className="group relative block aspect-square w-full overflow-hidden rounded-xl bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Image
                src={photo.image.card}
                alt={photo.caption || t('web.venue.photoOf', { name, index: i + 1 })}
                fill
                sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                className="object-cover transition-transform duration-500 group-hover:scale-105"
                loading="lazy"
              />
              {photo.caption ? (
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 p-2 text-start text-xs text-white">
                  {photo.caption}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      <Lightbox photos={photos} index={index} onIndex={setIndex} name={name} />
    </>
  );
}
