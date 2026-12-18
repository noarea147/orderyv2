'use client';

import {
  REVIEW_MAX_PHOTOS,
  REVIEW_MAX_TEXT_LENGTH,
  type ImageVariants,
  type ReviewDto,
} from '@ordery/shared';
import { Button, FormField, Input, StarRating, Textarea, toast } from '@ordery/ui';
import { ImagePlus, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { api, errorMessageKey, isApiClientError } from '@/lib/api-client';

const SUB_RATINGS = ['food', 'service', 'ambiance', 'value'] as const;
type SubKey = (typeof SUB_RATINGS)[number];

export interface ReviewFormProps {
  venueId: string;
  existing: ReviewDto | null;
  /** `YYYY-MM-DD` (Africa/Tunis) — visit dates cannot be in the future. */
  today: string;
  onDone: () => void;
}

interface WriteResult {
  review: ReviewDto;
  moderation: null | 'profanity' | 'burst';
}

/** Write / edit my review: stars, optional sub-ratings, text, visit date and up to 5 photos. */
export function ReviewForm({ venueId, existing, today, onDone }: ReviewFormProps) {
  const t = useTranslations();
  const router = useRouter();
  const [reviewId, setReviewId] = useState(existing?.id ?? null);
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [subs, setSubs] = useState<Record<SubKey, number | null>>({
    food: existing?.food ?? null,
    service: existing?.service ?? null,
    ambiance: existing?.ambiance ?? null,
    value: existing?.value ?? null,
  });
  const [text, setText] = useState(existing?.text ?? '');
  const [visitDate, setVisitDate] = useState(existing?.visitDate ?? '');
  const [photos, setPhotos] = useState<ImageVariants[]>(existing?.photos ?? []);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = REVIEW_MAX_PHOTOS - photos.length;
    const selected = Array.from(files).slice(0, room);
    setUploading(true);
    try {
      for (const file of selected) {
        const uploaded = await api.upload(file, 'review');
        setPhotos((current) => [...current, { thumb: uploaded.thumb, card: uploaded.card, full: uploaded.full }]);
      }
    } catch (err) {
      toast.error(t(errorMessageKey(err)));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (rating < 1) {
      setError(t('web.review.ratingRequired'));
      return;
    }
    setError(null);
    setSaving(true);
    const body = {
      rating,
      ...subs,
      text: text.trim() || null,
      visitDate: visitDate || null,
      photos,
    };
    try {
      let result: WriteResult;
      try {
        result = reviewId
          ? await api.patch<WriteResult>(`/reviews/${reviewId}`, body)
          : await api.post<WriteResult>('/reviews', { ...body, venueId });
      } catch (err) {
        // Already reviewed (another tab): switch to editing that review.
        const existingId = (isApiClientError(err) && err.code === 'CONFLICT'
          ? (err.details as { reviewId?: string } | undefined)?.reviewId
          : undefined) ?? null;
        if (!existingId) throw err;
        setReviewId(existingId);
        result = await api.patch<WriteResult>(`/reviews/${existingId}`, body);
      }
      if (result.moderation === 'profanity') toast({ title: t('review.profanity'), variant: 'default' });
      else if (result.moderation === 'burst' || result.review.status === 'flagged') toast.success(t('review.underReview'));
      else toast.success(t('review.thanks'));
      onDone();
      router.refresh();
    } catch (err) {
      setError(t(errorMessageKey(err)));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!reviewId || !window.confirm(t('common.confirmDelete'))) return;
    setDeleting(true);
    try {
      await api.delete(`/reviews/${reviewId}`);
      toast.success(t('web.review.deleted'));
      onDone();
      router.refresh();
    } catch (err) {
      toast.error(t(errorMessageKey(err)));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5 rounded-2xl border bg-card p-4 shadow-soft sm:p-6" noValidate>
      <h3 className="font-display text-lg font-bold">{t(reviewId ? 'review.editMine' : 'review.write')}</h3>

      <div className="space-y-2">
        <p className="text-sm font-semibold" id="review-rating-label">
          {t('review.yourRating')} <span className="text-destructive">*</span>
        </p>
        <StarRating
          value={rating}
          onChange={setRating}
          size="lg"
          label={t('review.yourRating')}
          starLabel={(n) => t('review.stars', { count: n })}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {SUB_RATINGS.map((key) => (
          <div key={key} className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2">
            <span className="text-sm font-medium">{t(`review.${key}`)}</span>
            <span className="flex items-center gap-1">
              <StarRating
                value={subs[key] ?? 0}
                onChange={(value) => setSubs((s) => ({ ...s, [key]: value }))}
                size="sm"
                label={t(`review.${key}`)}
                starLabel={(n) => t('review.stars', { count: n })}
              />
              {subs[key] ? (
                <button
                  type="button"
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                  onClick={() => setSubs((s) => ({ ...s, [key]: null }))}
                  aria-label={`${t('common.clear')} — ${t(`review.${key}`)}`}
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </span>
          </div>
        ))}
      </div>

      <FormField label={t('review.textPlaceholder')} hint={`${text.length}/${REVIEW_MAX_TEXT_LENGTH}`}>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={REVIEW_MAX_TEXT_LENGTH}
          rows={5}
        />
      </FormField>

      <FormField label={t('review.visitDate')}>
        <Input type="date" value={visitDate} max={today} onChange={(e) => setVisitDate(e.target.value)} className="w-auto" />
      </FormField>

      <div className="space-y-2">
        <p className="text-sm font-semibold">{t('review.addPhotos', { count: REVIEW_MAX_PHOTOS })}</p>
        <div className="flex flex-wrap gap-2">
          {photos.map((photo, index) => (
            <div key={photo.thumb} className="relative">
              <Image src={photo.thumb} alt="" width={80} height={80} className="size-20 rounded-lg object-cover" />
              <button
                type="button"
                onClick={() => setPhotos((p) => p.filter((_, i) => i !== index))}
                className="absolute -end-1.5 -top-1.5 rounded-full bg-foreground p-1 text-background shadow"
                aria-label={t('common.delete')}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))}
          {photos.length < REVIEW_MAX_PHOTOS ? (
            <Button
              type="button"
              variant="outline"
              className="size-20 flex-col gap-1 text-xs"
              loading={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus className="size-5" aria-hidden="true" />
              {t('common.add')}
            </Button>
          ) : null}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => addPhotos(e.target.files)}
          />
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={saving} disabled={uploading}>
          {t(reviewId ? 'common.update' : 'review.submit')}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        {reviewId ? (
          <Button type="button" variant="ghost" className="ms-auto text-destructive" onClick={remove} loading={deleting}>
            <Trash2 className="size-4" aria-hidden="true" />
            {t('review.delete')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
