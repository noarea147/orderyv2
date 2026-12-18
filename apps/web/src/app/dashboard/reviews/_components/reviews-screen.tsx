'use client';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  FormField,
  NativeSelect,
  Skeleton,
  StarRating,
  Textarea,
  toast,
} from '@ordery/ui';
import { Flag, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { dashKeys, useDashMutation, useErrorMessage } from '@/components/dashboard/hooks';
import type { ReviewDto, ReviewSummaryDto } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

const RatingTrendChart = dynamic(() => import('./rating-trend-chart'), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full" />,
});

type Replied = 'all' | 'true' | 'false';

function formatDate(iso: string, locale: string) {
  return new Date(iso).toLocaleDateString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, { dateStyle: 'medium', timeZone: 'Africa/Tunis' });
}

export function ReviewsScreen({ venueId, initialReplied, canReport }: { venueId: string; initialReplied: Replied; canReport: boolean }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const [rating, setRating] = useState<string>('all');
  const [replied, setReplied] = useState<Replied>(initialReplied);
  const filters = { rating, replied };
  const summary = useQuery({
    queryKey: dashKeys.reviewSummary(venueId),
    queryFn: () => api.get<ReviewSummaryDto>(`/biz/venues/${venueId}/reviews/summary`),
  });
  const reviews = useInfiniteQuery({
    queryKey: dashKeys.reviews(venueId, filters),
    queryFn: ({ pageParam }) =>
      api.get<{ items: ReviewDto[]; nextCursor: string | null }>(`/biz/venues/${venueId}/reviews`, {
        query: {
          rating: rating === 'all' ? undefined : rating,
          replied: replied === 'all' ? undefined : replied,
          cursor: pageParam ?? undefined,
          limit: 20,
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = reviews.data?.pages.flatMap((p) => p.items) ?? [];
  const s = summary.data;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('reviews.summary')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!s ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <>
                <div className="flex items-center gap-4">
                  <p className="ltr-nums text-5xl font-bold">{s.avgRating.toFixed(1)}</p>
                  <div>
                    <StarRating value={s.avgRating} label={t('reviewsUi.ratingLabel', { rating: s.avgRating.toFixed(1) })} />
                    <p className="text-sm text-muted-foreground">{t('reviewsUi.count', { count: s.reviewCount })}</p>
                  </div>
                </div>
                <ul className="space-y-1">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = s.distribution[star - 1] ?? 0;
                    const pct = s.reviewCount > 0 ? Math.round((count / s.reviewCount) * 100) : 0;
                    return (
                      <li key={star} className="flex items-center gap-2 text-sm">
                        <span className="ltr-nums w-6">{star}★</span>
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <span className="block h-full rounded-full bg-warning" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="ltr-nums w-10 text-end text-muted-foreground">{count}</span>
                      </li>
                    );
                  })}
                </ul>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  {(['food', 'service', 'ambiance', 'value'] as const).map((k) => (
                    <div key={k} className="flex justify-between rounded-lg bg-muted/50 px-2 py-1">
                      <dt>{t(`reviewsUi.sub.${k}`)}</dt>
                      <dd className="ltr-nums font-semibold">{s.subRatings[k] === null ? '—' : s.subRatings[k]?.toFixed(1)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-sm text-muted-foreground">
                  {t('reviewsUi.replyRate', { rate: s.replies.rate, unreplied: s.replies.unreplied })}
                  {s.replies.medianHours !== null ? ` · ${t('reviewsUi.medianReply', { hours: Math.round(s.replies.medianHours) })}` : ''}
                </p>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('reviews.trend')}</CardTitle>
          </CardHeader>
          <CardContent>{s ? <RatingTrendChart trend={s.trend} locale={locale} /> : <Skeleton className="h-64 w-full" />}</CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('reviewsUi.filterRating')} className="w-40">
          <NativeSelect value={rating} onChange={(e) => setRating(e.target.value)}>
            <option value="all">{tc('all')}</option>
            {[5, 4, 3, 2, 1].map((r) => (
              <option key={r} value={String(r)}>
                {'★'.repeat(r)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={t('reviewsUi.filterReply')} className="w-48">
          <NativeSelect value={replied} onChange={(e) => setReplied(e.target.value as Replied)}>
            <option value="all">{tc('all')}</option>
            <option value="false">{t('reviews.unreplied')}</option>
            <option value="true">{t('reviews.replied')}</option>
          </NativeSelect>
        </FormField>
      </div>

      {reviews.isLoading ? <Skeleton className="h-64 w-full" /> : null}
      {reviews.isError ? (
        <ErrorState title={t('ui.loadError')} description={errorMessage(reviews.error)} action={<Button onClick={() => void reviews.refetch()}>{tc('retry')}</Button>} />
      ) : null}
      {reviews.data && items.length === 0 ? <EmptyState icon={<MessageSquare aria-hidden="true" />} title={rating === 'all' && replied === 'all' ? t('reviews.empty') : t('reviewsUi.noMatch')} /> : null}
      <ul className="space-y-3">
        {items.map((review) => (
          <ReviewCard key={review.id} venueId={venueId} review={review} locale={locale} canReport={canReport} />
        ))}
      </ul>
      {reviews.hasNextPage ? (
        <div className="flex justify-center">
          <Button variant="outline" loading={reviews.isFetchingNextPage} onClick={() => void reviews.fetchNextPage()}>
            {tc('loadMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ReviewCard({ venueId, review, locale, canReport }: { venueId: string; review: ReviewDto; locale: string; canReport: boolean }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(!review.reply);
  const [text, setText] = useState(review.reply?.text ?? '');
  const [reporting, setReporting] = useState(false);
  const invalidate = [['biz', venueId, 'reviews'], dashKeys.reviewSummary(venueId), dashKeys.overview(venueId)];
  const reply = useDashMutation({
    mutationFn: () => api.put<ReviewDto>(`/biz/reviews/${review.id}/reply`, { text: text.trim() }),
    success: t('reviewsUi.replyPublished'),
    onSuccess: () => setEditing(false),
    invalidate,
  });
  const removeReply = useDashMutation({
    mutationFn: () => api.delete(`/biz/reviews/${review.id}/reply`),
    onSuccess: () => {
      setText('');
      setEditing(true);
    },
    invalidate,
  });
  const templates = ['thanks', 'sorry', 'welcomeBack'] as const;
  const sub = (['food', 'service', 'ambiance', 'value'] as const).filter((k) => review[k] !== null);

  return (
    <li>
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-bold">
              {review.author.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element -- avatar URL
                <img src={review.author.avatar} alt="" className="size-full object-cover" />
              ) : (
                review.author.name.slice(0, 1).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{review.author.name}</p>
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <StarRating value={review.rating} label={t('reviewsUi.ratingLabel', { rating: String(review.rating) })} />
                <span>{formatDate(review.createdAt, locale)}</span>
                {review.visitDate ? <span>· {t('reviewsUi.visited', { date: formatDate(review.visitDate, locale) })}</span> : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {review.status !== 'visible' ? <Badge variant="warning">{t(`reviewsUi.status.${review.status}`)}</Badge> : null}
              {review.reply ? <Badge variant="success">{t('reviews.replied')}</Badge> : <Badge variant="neutral">{t('reviews.unreplied')}</Badge>}
            </div>
          </div>
          {sub.length > 0 ? (
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {sub.map((k) => (
                <span key={k}>
                  {t(`reviewsUi.sub.${k}`)} <span className="ltr-nums font-semibold">{review[k]}/5</span>
                </span>
              ))}
            </p>
          ) : null}
          {review.text ? <p className="whitespace-pre-line">{review.text}</p> : null}
          {review.photos.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {review.photos.map((photo) => (
                <a key={photo.full} href={photo.full} target="_blank" rel="noopener" className="block size-20 overflow-hidden rounded-lg">
                  {/* eslint-disable-next-line @next/next/no-img-element -- review photo thumbnail */}
                  <img src={photo.thumb} alt={t('reviewsUi.photo')} className="size-full object-cover" />
                </a>
              ))}
            </div>
          ) : null}

          {review.reply && !editing ? (
            <div className="space-y-2 rounded-xl border-s-4 border-primary bg-primary/5 p-3">
              <p className="text-xs font-semibold text-primary">{t('reviewsUi.yourReply')}</p>
              <p className="whitespace-pre-line text-sm">{review.reply.text}</p>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden="true" />
                  {t('reviews.editReply')}
                </Button>
                <Button size="sm" variant="ghost" loading={removeReply.isPending} onClick={() => removeReply.mutate(undefined)}>
                  <Trash2 aria-hidden="true" />
                  {tc('delete')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Textarea
                aria-label={t('reviews.replyPlaceholder')}
                placeholder={t('reviews.replyPlaceholder')}
                rows={3}
                maxLength={1000}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">{t('reviewsUi.templates')}</span>
                {templates.map((key) => (
                  <Button key={key} type="button" size="sm" variant="outline" onClick={() => setText(t(`reviewsUi.template.${key}`, { name: review.author.name }))}>
                    {t(`reviewsUi.templateLabel.${key}`)}
                  </Button>
                ))}
                <span className="flex-1" />
                {review.reply ? (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    {tc('cancel')}
                  </Button>
                ) : null}
                <Button size="sm" disabled={text.trim().length < 2} loading={reply.isPending} onClick={() => reply.mutate(undefined)}>
                  {t('reviews.reply')}
                </Button>
              </div>
            </div>
          )}

          {canReport ? (
            <div className="flex justify-end">
              <Button size="sm" variant="ghost" disabled={review.reportedByVenue} onClick={() => setReporting(true)}>
                <Flag aria-hidden="true" />
                {review.reportedByVenue ? t('reviewsUi.reported') : t('reviews.report')}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
      {reporting ? (
        <ReportDialog
          reviewId={review.id}
          onClose={() => setReporting(false)}
          onDone={() => {
            setReporting(false);
            toast.success(t('reviewsUi.reportSent'));
            void queryClient.invalidateQueries({ queryKey: ['biz', venueId, 'reviews'] });
          }}
        />
      ) : null}
    </li>
  );
}

function ReportDialog({ reviewId, onClose, onDone }: { reviewId: string; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const [reason, setReason] = useState('');
  const errorMessage = useErrorMessage();
  const [saving, setSaving] = useState(false);
  async function send() {
    setSaving(true);
    try {
      await api.post(`/biz/reviews/${reviewId}/report`, { reason: reason.trim() });
      onDone();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('reviews.report')}</DialogTitle>
          <DialogDescription>{t('reviewsUi.reportHint')}</DialogDescription>
        </DialogHeader>
        <FormField label={t('reviewsUi.reportReason')} required>
          <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button variant="destructive" disabled={reason.trim().length < 3} loading={saving} onClick={() => void send()}>
            {t('reviews.report')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
