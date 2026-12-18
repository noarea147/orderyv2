'use client';

import { useQuery } from '@tanstack/react-query';
import { STAFF_ROLES, isTunisianPhone, normalizeTunisianPhone, type StaffRole } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  FormError,
  FormField,
  Input,
  NativeSelect,
  Skeleton,
  toast,
} from '@ordery/ui';
import { Copy, MessageCircle, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { dashKeys, useDashMutation, useErrorMessage } from '@/components/dashboard/hooks';
import type { InviteDto, StaffDto, StaffMemberDto } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

function formatDate(iso: string, locale: string) {
  return new Date(iso).toLocaleDateString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, { dateStyle: 'medium', timeZone: 'Africa/Tunis' });
}

export function StaffScreen({ venueId, venueName, canManage }: { venueId: string; venueName: string; canManage: boolean }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const tg = useTranslations();
  const te = useTranslations('errors');
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const key = dashKeys.staff(venueId);
  const staff = useQuery({ queryKey: key, queryFn: () => api.get<StaffDto>(`/biz/venues/${venueId}/staff`) });
  const [contact, setContact] = useState('');
  const [role, setRole] = useState<StaffRole>('waiter');
  const [error, setError] = useState<string | null>(null);
  const [shareLink, setShareLink] = useState<{ url: string; phone: string | null } | null>(null);
  const [toRemove, setToRemove] = useState<StaffMemberDto | null>(null);

  const invite = useDashMutation({
    mutationFn: (body: { email?: string; phone?: string; role: StaffRole }) =>
      api.post<InviteDto & { emailed: boolean }>(`/biz/venues/${venueId}/staff`, body),
    onSuccess: (result) => {
      setContact('');
      if (result.emailed) toast.success(t('staffUi.invitedEmail', { email: result.email ?? '' }));
      else setShareLink({ url: result.url, phone: result.phone });
    },
    invalidate: [key],
  });
  const changeRole = useDashMutation({
    mutationFn: ({ id, role: next }: { id: string; role: StaffRole }) => api.patch(`/biz/staff/${id}`, { role: next }),
    success: tc('saved'),
    invalidate: [key],
  });
  const remove = useDashMutation({
    mutationFn: (id: string) => api.delete(`/biz/staff/${id}`),
    onSuccess: () => setToRemove(null),
    invalidate: [key],
  });
  const revoke = useDashMutation({
    mutationFn: (id: string) => api.delete(`/biz/staff-invites/${id}`),
    invalidate: [key],
  });
  const resend = useDashMutation({
    mutationFn: (id: string) => api.post<InviteDto & { emailed: boolean }>(`/biz/staff-invites/${id}/resend`),
    success: (r) => (r.emailed ? t('staffUi.resent') : null),
    onSuccess: (r) => {
      if (!r.emailed) setShareLink({ url: r.url, phone: r.phone });
    },
    invalidate: [key],
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const value = contact.trim();
    if (value.includes('@')) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setError(te('invalidEmail'));
      invite.mutate({ email: value.toLowerCase(), role });
    } else {
      if (!isTunisianPhone(value)) return setError(te('invalidPhone'));
      invite.mutate({ phone: normalizeTunisianPhone(value) ?? value, role });
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('ui.linkCopied'));
    } catch {
      /* the link stays visible for manual copy */
    }
  }

  if (staff.isLoading) return <Skeleton className="h-96 w-full" />;
  if (staff.isError || !staff.data) {
    return <ErrorState title={t('ui.loadError')} description={errorMessage(staff.error)} action={<Button onClick={() => void staff.refetch()}>{tc('retry')}</Button>} />;
  }
  const { owner, members, invites, seats } = staff.data;
  const pending = invites.filter((i) => i.state === 'pending' || i.state === 'expired');
  const full = seats.limit !== null && seats.used >= seats.limit;

  return (
    <div className="space-y-6">
      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('staff.invite')}</CardTitle>
            <CardDescription>
              {t('staffUi.seats', { used: seats.used, limit: seats.limit === null ? t('ui.unlimited') : String(seats.limit) })}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={submit} className="grid gap-3 md:grid-cols-[1.4fr_1fr_auto] md:items-end" noValidate>
              <FormField label={t('staff.emailOrPhone')} required hint={t('staffUi.contactHint')}>
                <Input dir="ltr" value={contact} onChange={(e) => setContact(e.target.value)} disabled={full} />
              </FormField>
              <FormField label={t('staff.role')}>
                <NativeSelect value={role} onChange={(e) => setRole(e.target.value as StaffRole)} disabled={full}>
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {t(`staff.roles.${r}`)}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <Button type="submit" loading={invite.isPending} disabled={full || !contact.trim()}>
                <UserPlus aria-hidden="true" />
                {t('staffUi.send')}
              </Button>
            </form>
            <p className="text-sm text-muted-foreground">{t(`staff.roleHints.${role}`)}</p>
            {full ? <p className="text-sm font-semibold text-warning-foreground">{t('staffUi.seatsFull')}</p> : null}
            <FormError>{error}</FormError>
            {shareLink ? (
              <div className="space-y-2 rounded-xl border border-secondary bg-secondary/5 p-3" role="status">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold">{t('staffUi.shareLink')}</p>
                  <Button size="icon-sm" variant="ghost" aria-label={tc('close')} onClick={() => setShareLink(null)}>
                    <X aria-hidden="true" />
                  </Button>
                </div>
                <p className="break-all text-xs" dir="ltr">
                  {shareLink.url}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => void copy(shareLink.url)}>
                    <Copy aria-hidden="true" />
                    {t('ui.copyLink')}
                  </Button>
                  {shareLink.phone ? (
                    <Button asChild size="sm">
                      <a
                        href={`https://wa.me/${shareLink.phone.replace(/\D/g, '')}?text=${encodeURIComponent(t('staffUi.whatsappMessage', { venue: venueName, url: shareLink.url }))}`}
                        target="_blank"
                        rel="noopener"
                      >
                        <MessageCircle aria-hidden="true" />
                        {t('staffUi.sendWhatsapp')}
                      </a>
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('staffUi.team')}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {owner ? (
              <li className="flex flex-wrap items-center gap-3 py-3">
                <Avatar name={owner.name} src={owner.avatar} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{owner.name}</p>
                  <p className="text-sm text-muted-foreground" dir="ltr">
                    {owner.email ?? owner.phone}
                  </p>
                </div>
                <Badge>{tg('bizApi.roles.owner')}</Badge>
              </li>
            ) : null}
            {members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar name={m.name} src={m.avatar} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{m.name}</p>
                  <p className="text-sm text-muted-foreground" dir="ltr">
                    {m.email ?? m.phone}
                  </p>
                </div>
                {canManage ? (
                  <>
                    <NativeSelect
                      aria-label={t('staffUi.roleOf', { name: m.name })}
                      className="w-36"
                      value={m.role}
                      onChange={(e) => changeRole.mutate({ id: m.id, role: e.target.value as StaffRole })}
                    >
                      {STAFF_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {t(`staff.roles.${r}`)}
                        </option>
                      ))}
                    </NativeSelect>
                    <Button size="icon-sm" variant="ghost" aria-label={`${t('staff.remove')} ${m.name}`} onClick={() => setToRemove(m)}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </>
                ) : (
                  <Badge variant="secondary">{t(`staff.roles.${m.role}`)}</Badge>
                )}
              </li>
            ))}
          </ul>
          {members.length === 0 ? <p className="pt-2 text-sm text-muted-foreground">{t('staff.empty')}</p> : null}
        </CardContent>
      </Card>

      {pending.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('staffUi.pendingInvites')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {pending.map((invite) => (
                <li key={invite.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold" dir="ltr">
                      {invite.email ?? invite.phone}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t(`staff.roles.${invite.role}`)} ·{' '}
                      {invite.state === 'expired'
                        ? t('staffUi.expired')
                        : t('staffUi.expires', { date: formatDate(invite.expiresAt, locale) })}
                    </p>
                  </div>
                  <Badge variant={invite.state === 'expired' ? 'destructive' : 'warning'}>
                    {invite.state === 'expired' ? t('staffUi.expired') : t('staff.pending')}
                  </Badge>
                  {canManage ? (
                    <div className="flex gap-1">
                      <Button size="icon-sm" variant="ghost" aria-label={t('ui.copyLink')} onClick={() => void copy(invite.url)}>
                        <Copy aria-hidden="true" />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={t('staffUi.resend')} loading={resend.isPending && resend.variables === invite.id} onClick={() => resend.mutate(invite.id)}>
                        <RefreshCw aria-hidden="true" />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={t('staffUi.revoke')} loading={revoke.isPending && revoke.variables === invite.id} onClick={() => revoke.mutate(invite.id)}>
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(toRemove)}
        onOpenChange={(open) => !open && setToRemove(null)}
        title={t('staffUi.removeTitle', { name: toRemove?.name ?? '' })}
        description={t('staffUi.removeBody')}
        confirmLabel={t('staff.remove')}
        loading={remove.isPending}
        onConfirm={() => toRemove && remove.mutate(toRemove.id)}
      />
    </div>
  );
}

function Avatar({ name, src }: { name: string; src: string | null }) {
  return (
    <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-bold">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- avatar URL
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </div>
  );
}
