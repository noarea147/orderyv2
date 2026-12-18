'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  buildRRule,
  formatTND,
  formatTimeHM,
  labelOf,
  parseRRule,
  toLocalDate,
  zonedTimeToUtc,
  type Locale,
} from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  FormError,
  FormField,
  Input,
  MoneyInput,
  NativeSelect,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from '@ordery/ui';
import { BellRing, CalendarDays, MoreHorizontal, PartyPopper, Pencil, Plus, Repeat, Trash2, XCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { useDashMutation, useErrorMessage } from '@/components/dashboard/hooks';
import { ImageUpload } from '@/components/dashboard/image-upload';
import { ToggleChips } from '@/components/dashboard/toggle-chips';
import type { EventDto, ImageVariants } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

type Scope = 'upcoming' | 'past';

function dateLabel(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Africa/Tunis',
  });
}

function localToUtc(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [h, min] = time.split(':').map(Number) as [number, number];
  return zonedTimeToUtc(y, m, d, h, min);
}

export function EventsScreen({ venueId, venuePublished }: { venueId: string; venuePublished: boolean }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const [scope, setScope] = useState<Scope>('upcoming');
  const [editing, setEditing] = useState<{ event: EventDto | null } | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={scope} onValueChange={(v) => setScope(v as Scope)}>
          <TabsList>
            <TabsTrigger value="upcoming">{t('events.upcoming')}</TabsTrigger>
            <TabsTrigger value="past">{t('events.past')}</TabsTrigger>
          </TabsList>
          <TabsContent value="upcoming" />
          <TabsContent value="past" />
        </Tabs>
        <Button onClick={() => setEditing({ event: null })}>
          <Plus aria-hidden="true" />
          {t('events.add')}
        </Button>
      </div>
      {!venuePublished ? <p className="rounded-xl border border-warning bg-warning/10 p-3 text-sm">{t('eventsUi.venueDraftNotice')}</p> : null}
      <EventList key={scope} venueId={venueId} scope={scope} onEdit={(event) => setEditing({ event })} errorMessage={errorMessage} retryLabel={tc('retry')} />
      {editing ? <EventDialog venueId={venueId} event={editing.event} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function EventList({
  venueId,
  scope,
  onEdit,
  errorMessage,
  retryLabel,
}: {
  venueId: string;
  scope: Scope;
  onEdit: (event: EventDto) => void;
  errorMessage: (e: unknown) => string;
  retryLabel: string;
}) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [toDelete, setToDelete] = useState<EventDto | null>(null);
  const key = ['biz', venueId, 'events', scope];
  const events = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) =>
      api.get<{ items: EventDto[]; nextCursor: string | null }>(`/biz/venues/${venueId}/events`, {
        query: { scope, limit: 20, cursor: pageParam ?? undefined },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const invalidate = [['biz', venueId, 'events'], ['biz', venueId, 'calendar'], ['biz', venueId, 'overview']];
  const setStatus = useDashMutation({
    mutationFn: ({ id, status }: { id: string; status: EventDto['status'] }) => api.patch<EventDto>(`/biz/events/${id}`, { status }),
    success: (e) => (e.status === 'published' ? t('eventsUi.publishedToast') : tc('saved')),
    invalidate,
  });
  const remove = useDashMutation({
    mutationFn: (id: string) => api.delete(`/biz/events/${id}`),
    onSuccess: () => setToDelete(null),
    invalidate,
  });

  if (events.isLoading) return <Skeleton className="h-64 w-full" />;
  if (events.isError) {
    return <ErrorState title={t('ui.loadError')} description={errorMessage(events.error)} action={<Button onClick={() => void events.refetch()}>{retryLabel}</Button>} />;
  }
  const items = events.data?.pages.flatMap((p) => p.items) ?? [];
  if (items.length === 0) {
    return <EmptyState icon={<PartyPopper aria-hidden="true" />} title={scope === 'upcoming' ? t('events.empty') : t('eventsUi.noPast')} />;
  }

  return (
    <div className="space-y-3">
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((event) => {
          const occurrence = event.nextOccurrence ?? { startsAt: event.startsAt, endsAt: event.endsAt };
          const rule = parseRRule(event.rrule);
          return (
            <li key={event.id}>
              <Card className="flex h-full overflow-hidden">
                <div className="w-28 shrink-0 bg-muted sm:w-36">
                  {event.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element -- resized WebP variant
                    <img src={event.coverImage.card} alt="" className="size-full object-cover" />
                  ) : (
                    <div className="flex size-full items-center justify-center text-muted-foreground">
                      <CalendarDays className="size-8" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <CardContent className="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
                  <div className="flex items-start gap-2">
                    <p className="flex-1 font-bold leading-tight">{event.title}</p>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={t('eventsUi.actions', { title: event.title })}>
                          <MoreHorizontal aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => onEdit(event)}>
                          <Pencil aria-hidden="true" />
                          {tc('edit')}
                        </DropdownMenuItem>
                        {event.status === 'published' ? (
                          <DropdownMenuItem onSelect={() => setStatus.mutate({ id: event.id, status: 'cancelled' })}>
                            <XCircle aria-hidden="true" />
                            {t('eventsUi.cancelEvent')}
                          </DropdownMenuItem>
                        ) : null}
                        {event.status === 'published' ? (
                          <DropdownMenuItem onSelect={() => setStatus.mutate({ id: event.id, status: 'draft' })}>
                            {tc('unpublish')}
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem className="text-destructive" onSelect={() => setToDelete(event)}>
                          <Trash2 aria-hidden="true" />
                          {tc('delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Badge variant={event.status === 'published' ? 'success' : event.status === 'cancelled' ? 'destructive' : 'neutral'}>
                      {t(`eventsUi.status.${event.status}`)}
                    </Badge>
                    <Badge variant="secondary">{labelOf(EVENT_CATEGORY_LABELS[event.category as keyof typeof EVENT_CATEGORY_LABELS], locale)}</Badge>
                  </div>
                  <p className="text-sm">
                    {dateLabel(occurrence.startsAt, locale)} ·{' '}
                    <span className="ltr-nums">
                      {formatTimeHM(new Date(occurrence.startsAt))}–{formatTimeHM(new Date(occurrence.endsAt))}
                    </span>
                  </p>
                  {rule ? (
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Repeat className="size-3" aria-hidden="true" />
                      {rule.freq === 'WEEKLY'
                        ? t('eventsUi.everyWeekOn', { days: rule.byDay.map((d) => t(`eventsUi.dayShort.${d}`)).join(', ') })
                        : rule.freq === 'DAILY'
                          ? t('events.repeatDaily')
                          : t('eventsUi.repeatMonthly')}
                      {rule.until ? ` · ${t('eventsUi.until', { date: dateLabel(rule.until.toISOString(), locale) })}` : ''}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {event.priceMillimes ? formatTND(event.priceMillimes, locale) : tc('free')}
                    {event.notifiedAt ? ` · ${t('eventsUi.followersNotified')}` : ''}
                  </p>
                  {event.status === 'draft' && scope === 'upcoming' && !event.isPast ? (
                    <Button
                      size="sm"
                      className="mt-auto self-start"
                      loading={setStatus.isPending && setStatus.variables?.id === event.id}
                      onClick={() => setStatus.mutate({ id: event.id, status: 'published' })}
                    >
                      <BellRing aria-hidden="true" />
                      {t('events.publishNotify')}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
      {events.hasNextPage ? (
        <div className="flex justify-center">
          <Button variant="outline" loading={events.isFetchingNextPage} onClick={() => void events.fetchNextPage()}>
            {tc('loadMore')}
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        open={Boolean(toDelete)}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('eventsUi.deleteTitle', { title: toDelete?.title ?? '' })}
        confirmLabel={tc('delete')}
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
      <span className="sr-only" aria-live="polite">
        {queryClient.isFetching({ queryKey: key }) ? tc('loading') : ''}
      </span>
    </div>
  );
}

// ── Create / edit dialog ─────────────────────────────────────────────────────

type Repeat = 'none' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

function EventDialog({ venueId, event, onClose }: { venueId: string; event: EventDto | null; onClose: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const rule = parseRRule(event?.rrule);
  const startDate = event ? toLocalDate(new Date(event.startsAt)) : '';
  const [title, setTitle] = useState(event?.title ?? '');
  const [category, setCategory] = useState(event?.category ?? 'live_music');
  const [description, setDescription] = useState(event?.description ?? '');
  const [cover, setCover] = useState<ImageVariants | null>(event?.coverImage ?? null);
  const [date, setDate] = useState(startDate);
  const [start, setStart] = useState(event ? formatTimeHM(new Date(event.startsAt)) : '20:00');
  const [end, setEnd] = useState(event ? formatTimeHM(new Date(event.endsAt)) : '23:00');
  const [repeat, setRepeat] = useState<Repeat>(rule?.freq ?? 'none');
  const [days, setDays] = useState<string[]>((rule?.byDay ?? []).map(String));
  const [until, setUntil] = useState(rule?.until ? toLocalDate(rule.until) : '');
  const [price, setPrice] = useState<number | null>(event?.priceMillimes ?? null);
  const [bookingUrl, setBookingUrl] = useState(event?.bookingUrl ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'draft' | 'published' | null>(null);

  async function save(status: 'draft' | 'published', e?: FormEvent) {
    e?.preventDefault();
    const found: Record<string, string> = {};
    if (title.trim().length < 2) found.title = te('required');
    if (!date) found.date = te('required');
    if (bookingUrl.trim() && !/^https?:\/\//i.test(bookingUrl.trim())) found.bookingUrl = te('validation');
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const startsAt = localToUtc(date, start);
    // An end time not after the start means the event ends after midnight.
    let endsAt = localToUtc(date, end);
    if (endsAt.getTime() <= startsAt.getTime()) endsAt = new Date(endsAt.getTime() + 24 * 3600 * 1000);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const rrule =
      repeat === 'none'
        ? null
        : buildRRule({
            freq: repeat,
            byDay: repeat === 'WEEKLY' ? (days.length > 0 ? days.map(Number) : [weekday]) : undefined,
            until: until || null,
          });
    const body = {
      title: title.trim(),
      description: description.trim() || null,
      coverImage: cover,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      rrule,
      category,
      priceMillimes: price && price > 0 ? price : null,
      bookingUrl: bookingUrl.trim() || null,
      status: event && event.status !== 'draft' && status === 'draft' ? event.status : status,
    };
    setSaving(status);
    setFormError(null);
    try {
      if (event) await api.patch(`/biz/events/${event.id}`, body);
      else await api.post(`/biz/venues/${venueId}/events`, body);
      toast.success(status === 'published' ? t('eventsUi.publishedToast') : tc('saved'));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['biz', venueId, 'events'] }),
        queryClient.invalidateQueries({ queryKey: ['biz', venueId, 'calendar'] }),
      ]);
      onClose();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  const dayOptions = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: t(`eventsUi.dayShort.${d}`) }));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <form onSubmit={(e) => void save(event?.status === 'published' ? 'published' : 'draft', e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{event ? tc('edit') : t('events.add')}</DialogTitle>
            <DialogDescription>{t('eventsUi.dialogHint')}</DialogDescription>
          </DialogHeader>
          <FormField label={t('events.eventTitle')} required error={errors.title} hint={t('eventsUi.titleExamples')}>
            <Input value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t('events.category')}>
              <NativeSelect value={category} onChange={(e) => setCategory(e.target.value)}>
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {labelOf(EVENT_CATEGORY_LABELS[c], locale)}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label={tc('date')} required error={errors.date}>
              <Input type="date" className="ltr-nums" value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <FormField label={t('events.starts')}>
              <Input type="time" className="ltr-nums" value={start} onChange={(e) => setStart(e.target.value)} />
            </FormField>
            <FormField label={t('events.ends')} hint={end <= start ? t('eventsUi.endsNextDay') : undefined}>
              <Input type="time" className="ltr-nums" value={end} onChange={(e) => setEnd(e.target.value)} />
            </FormField>
          </div>
          <div className="space-y-3 rounded-xl border p-3">
            <FormField label={t('events.repeat')}>
              <NativeSelect value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
                <option value="none">{t('events.repeatNone')}</option>
                <option value="WEEKLY">{t('events.repeatWeekly')}</option>
                <option value="DAILY">{t('events.repeatDaily')}</option>
                <option value="MONTHLY">{t('eventsUi.repeatMonthly')}</option>
              </NativeSelect>
            </FormField>
            {repeat === 'WEEKLY' ? (
              <div className="space-y-1">
                <p className="text-sm font-semibold">{t('eventsUi.onDays')}</p>
                <ToggleChips label={t('eventsUi.onDays')} options={dayOptions} value={days} onChange={setDays} />
                <p className="text-xs text-muted-foreground">{t('eventsUi.onDaysHint')}</p>
              </div>
            ) : null}
            {repeat !== 'none' ? (
              <FormField label={t('events.repeatUntil')} optionalLabel={tc('optional')}>
                <Input type="date" className="ltr-nums" min={date} value={until} onChange={(e) => setUntil(e.target.value)} />
              </FormField>
            ) : null}
          </div>
          <FormField label={tc('description')} optionalLabel={tc('optional')}>
            <Textarea rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <ImageUpload kind="event" label={t('eventsUi.cover')} aspect="aspect-[16/9]" value={cover} onChange={setCover} />
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t('events.priceOptional')} hint={t('eventsUi.priceHint')}>
              <MoneyInput value={price} onValueChange={setPrice} />
            </FormField>
            <FormField label={t('events.bookingUrl')} error={errors.bookingUrl}>
              <Input type="url" dir="ltr" placeholder="https://" value={bookingUrl} onChange={(e) => setBookingUrl(e.target.value)} />
            </FormField>
          </div>
          <FormError>{formError}</FormError>
          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {tc('cancel')}
            </Button>
            {!event || event.status === 'draft' ? (
              <Button type="button" variant="soft" loading={saving === 'draft'} onClick={() => void save('draft')}>
                {t('eventsUi.saveDraft')}
              </Button>
            ) : null}
            <Button type="button" loading={saving === 'published'} onClick={() => void save('published')}>
              <BellRing aria-hidden="true" />
              {event?.status === 'published' ? tc('save') : t('events.publishNotify')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
