'use client';

import { REVIEW_SORTS, type Locale, type ReviewDto, type ReviewSummary } from '@ordery/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  NativeSelect,
  StarRating,
  Switch,
  Label,
  Textarea,
  cn,
  toast,
} from '@ordery/ui';
import { Flag, MessageSquareQuote, PenLine, Store, ThumbsUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessageKey } from '@/lib/api-client';
import { formatDay, formatRating } from '../format';
import { ReviewForm } from './review-form';

type ReviewItem = ReviewDto & { markedHelpful?: boolean };

export interface ReviewsData {
  summary: ReviewSummary | null;
  myReview: ReviewDto | null;
  items: ReviewItem[];
  nextCursor: string | null;
}

export interface ReviewsPanelProps {
  venue: { id: string; slug: string; name: string };
  initial: ReviewsData;
  viewer: { signedIn: boolean; isStaff: boolean };
  today: string;
}

function Summary({
  summary,
  locale,
  activeRating,
  onRating,
}: {
  summary: ReviewSummary;
  locale: Locale;
  activeRating: number | null;
  onRating: (rating: number | null) => void;
}) {
  const t = useTranslations();
  const max = Math.max(1, ...summary.distribution);
  const subs = (['food', 'service', 'ambiance', 'value'] as const).filter((k) => summary.subRatings[k] !== null);
  return (
    <div className="grid gap-6 rounded-2xl border bg-card p-5 shadow-soft sm:grid-cols-[auto_1fr] sm:items-center">
      <div className="text-center sm:pe-6">
        <p className="ltr-nums font-display text-5xl font-extrabold">{formatRating(summary.avgRating, locale)}</p>
        <StarRating value={summary.avgRating} label={t('web.review.averageLabel', { rating: formatRating(summary.avgRating, locale) })} />
        <p className="mt-1 text-sm text-muted-foreground">{t('venue.reviewsCount', { count: summary.reviewCount })}</p>
      </div>
      <div className="space-y-4">
        <ul className="space-y-1.5" aria-label={t('web.review.distribution')}>
          {[5, 4, 3, 2, 1].map((stars) => {
            const count = summary.distribution[stars - 1] ?? 0;
            const active = activeRating === stars;
            return (
              <li key={stars}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onRating(active ? null : stars)}
                  className={cn(
                    'grid w-full grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 rounded-md px-1 py-0.5 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active && 'bg-accent font-semibold',
                  )}
                  aria-label={`${t('review.stars', { count: stars })}: ${count}`}
                >
                  <span className="ltr-nums text-start">{stars} ★</span>
                  <span className="h-2 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-star" style={{ width: `${(count / max) * 100}%` }} />
                  </span>
                  <span className="ltr-nums text-end text-muted-foreground">{count}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {subs.length > 0 ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            {subs.map((key) => (
              <div key={key}>
                <dt className="text-muted-foreground">{t(`review.${key}`)}</dt>
                <dd className="ltr-nums font-semibold">{formatRating(summary.subRatings[key] ?? 0, locale)} / 5</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
    </div>
  );
}

function ReviewCard({
  review,
  locale,
  canVote,
  onReport,
}: {
  review: ReviewItem;
  locale: Locale;
  canVote: boolean;
  onReport: (id: string) => void;
}) {
  const t = useTranslations();
  const [helpful, setHelpful] = useState(review.markedHelpful ?? false);
  const [count, setCount] = useState(review.helpfulCount);
  const [busy, setBusy] = useState(false);
  const vote = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ helpful: boolean; helpfulCount: number }>(`/reviews/${review.id}/helpful`, {
        helpful: !helpful,
      });
      setHelpful(res.helpful);
      setCount(res.helpfulCount);
    } catch (err) {
      toast.error(t(errorMessageKey(err)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span
          className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary/10 font-bold text-secondary"
          aria-hidden="true"
        >
          {review.author.avatar ? (
            <Image src={review.author.avatar} alt="" width={40} height={40} className="size-10 object-cover" />
          ) : (
            review.author.name.slice(0, 1).toUpperCase()
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {review.author.name}
            {review.mine ? <span className="ms-2 text-xs font-medium text-primary">{t('web.review.you')}</span> : null}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <StarRating value={review.rating} size="sm" label={t('review.stars', { count: review.rating })} />
            <time dateTime={review.createdAt}>{formatDay(review.createdAt, locale, true)}</time>
          </div>
        </div>
      </div>
      {review.text ? <p className="whitespace-pre-line leading-relaxed">{review.text}</p> : null}
      {review.photos.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {review.photos.map((photo) => (
            <li key={photo.thumb}>
              <a href={photo.full} target="_blank" rel="noopener noreferrer" className="block">
                <Image
                  src={photo.thumb}
                  alt={t('web.review.photoBy', { name: review.author.name })}
                  width={96}
                  height={96}
                  className="size-24 rounded-lg object-cover"
                  loading="lazy"
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {review.reply ? (
        <div className="rounded-xl border-s-4 border-secondary bg-secondary/5 p-3">
          <p className="mb-1 flex items-center gap-1.5 text-sm font-bold text-secondary">
            <Store className="size-4" aria-hidden="true" />
            {t('review.ownerReply')}
          </p>
          <p className="whitespace-pre-line text-sm leading-relaxed">{review.reply.text}</p>
        </div>
      ) : null}
      <div className="flex items-center gap-2 text-sm">
        {canVote && !review.mine ? (
          <>
            <Button variant={helpful ? 'soft' : 'ghost'} size="sm" onClick={vote} loading={busy} aria-pressed={helpful}>
              <ThumbsUp className="size-4" aria-hidden="true" />
              {t('web.review.helpful')}
              {count > 0 ? <span className="ltr-nums">({count})</span> : null}
            </Button>
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onReport(review.id)}>
              <Flag className="size-4" aria-hidden="true" />
              {t('review.report')}
            </Button>
          </>
        ) : count > 0 ? (
          <span className="ltr-nums text-xs text-muted-foreground">
            {t('web.review.helpfulCount', { count })}
          </span>
        ) : null}
      </div>
    </li>
  );
}

/** Reviews tab: summary + distribution (click to filter), sort, photos-only, list, my review form. */
export function ReviewsPanel({ venue, initial, viewer, today }: ReviewsPanelProps) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [sort, setSort] = useState<(typeof REVIEW_SORTS)[number]>('recent');
  const [withPhotos, setWithPhotos] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [data, setData] = useState<ReviewsData>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [writing, setWriting] = useState(false);
  const [reportId, setReportId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reporting, setReporting] = useState(false);
  const first = useRef(true);
  const summary = initial.summary;
  const mine = initial.myReview;

  // Server re-render (after writing a review) → fresh data.
  useEffect(() => {
    setData(initial);
  }, [initial]);

  const fetchPage = async (cursor: string | null) => {
    setLoading(true);
    setError(false);
    try {
      const page = await api.get<ReviewsData>(`/venues/${venue.slug}/reviews`, {
        query: { sort, withPhotos: withPhotos || undefined, rating: rating ?? undefined, cursor, limit: 10, locale },
      });
      setData((current) =>
        cursor ? { ...current, items: [...current.items, ...page.items], nextCursor: page.nextCursor } : { ...current, items: page.items, nextCursor: page.nextCursor },
      );
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void fetchPage(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch on control changes only
  }, [sort, withPhotos, rating]);

  const submitReport = async () => {
    if (!reportId || reason.trim().length < 3) return;
    setReporting(true);
    try {
      await api.post(`/reviews/${reportId}/report`, { reason: reason.trim() });
      toast.success(t('review.reported'));
      setReportId(null);
      setReason('');
    } catch (err) {
      toast.error(t(errorMessageKey(err)));
    } finally {
      setReporting(false);
    }
  };

  const loginHref = `/login?next=${encodeURIComponent(`/v/${venue.slug}?tab=reviews`)}`;

  return (
    <div className="space-y-6">
      {summary && summary.reviewCount > 0 ? (
        <Summary summary={summary} locale={locale} activeRating={rating} onRating={setRating} />
      ) : null}

      {/* My review / call to action */}
      {writing ? (
        <ReviewForm venueId={venue.id} existing={mine} today={today} onDone={() => setWriting(false)} />
      ) : viewer.isStaff ? null : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed bg-accent/30 p-4">
          <div className="space-y-0.5">
            {mine ? (
              <>
                <p className="font-semibold">{t('web.review.yourReview', { rating: mine.rating })}</p>
                {mine.status !== 'visible' ? (
                  <p className="text-sm text-muted-foreground">{t('review.underReview')}</p>
                ) : null}
              </>
            ) : (
              <p className="font-semibold">{t('web.review.cta', { name: venue.name })}</p>
            )}
          </div>
          {viewer.signedIn ? (
            <Button onClick={() => setWriting(true)}>
              <PenLine className="size-4" aria-hidden="true" />
              {t(mine ? 'review.editMine' : 'review.write')}
            </Button>
          ) : (
            <Button asChild>
              <Link href={loginHref}>
                <PenLine className="size-4" aria-hidden="true" />
                {t('web.review.loginToReview')}
              </Link>
            </Button>
          )}
        </div>
      )}

      {summary && summary.reviewCount > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <NativeSelect
            aria-label={t('common.sort')}
            value={sort}
            onChange={(e) => setSort(e.target.value as (typeof REVIEW_SORTS)[number])}
            className="w-auto"
          >
            {REVIEW_SORTS.map((s) => (
              <option key={s} value={s}>
                {t(`review.sort.${s}`)}
              </option>
            ))}
          </NativeSelect>
          <div className="flex items-center gap-2">
            <Switch id="reviews-with-photos" checked={withPhotos} onCheckedChange={setWithPhotos} />
            <Label htmlFor="reviews-with-photos">{t('review.withPhotos')}</Label>
          </div>
          {rating ? (
            <Button variant="link" size="sm" onClick={() => setRating(null)}>
              {t('web.review.clearRating', { count: rating })}
            </Button>
          ) : null}
        </div>
      ) : null}

      {data.items.length === 0 && !loading ? (
        <EmptyState
          icon={<MessageSquareQuote className="size-6" aria-hidden="true" />}
          title={summary && summary.reviewCount > 0 ? t('web.review.noMatch') : t('venue.noReviews')}
        />
      ) : (
        <ul className={cn('space-y-3 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
          {data.items.map((review) => (
            <ReviewCard
              key={review.id}
              review={review}
              locale={locale}
              canVote={viewer.signedIn}
              onReport={setReportId}
            />
          ))}
        </ul>
      )}
      {error ? (
        <ErrorState title={t('errors.generic')} action={<Button onClick={() => fetchPage(null)}>{t('common.retry')}</Button>} />
      ) : null}
      {data.nextCursor ? (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => fetchPage(data.nextCursor)} loading={loading}>
            {t('common.loadMore')}
          </Button>
        </div>
      ) : null}

      <Dialog open={reportId !== null} onOpenChange={(open) => !open && setReportId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('review.reportReason')}</DialogTitle>
          </DialogHeader>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            maxLength={500}
            aria-label={t('review.reportReason')}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setReportId(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submitReport} loading={reporting} disabled={reason.trim().length < 3}>
              {t('review.report')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
