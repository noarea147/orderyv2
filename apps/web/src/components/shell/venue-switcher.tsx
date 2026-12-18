'use client';

import {
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@ordery/ui';
import { ChevronsUpDown, Plus, Store } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { switchVenueAction } from '@/app/dashboard/actions';

export interface SwitcherVenue {
  id: string;
  name: string;
  status: 'draft' | 'published' | 'suspended';
  role: 'owner' | 'manager' | 'waiter' | 'editor';
}

/**
 * Sidebar control showing the venue the dashboard is working on, with a menu to switch to another
 * one (owners of several venues, staff working at several places) or to add a venue.
 */
export function VenueSwitcher({
  venues,
  currentId,
  canAddVenue,
}: {
  venues: SwitcherVenue[];
  currentId: string | null;
  canAddVenue: boolean;
}) {
  const t = useTranslations('dashboard');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const current = venues.find((v) => v.id === currentId) ?? null;

  const select = (venueId: string) => {
    if (venueId === currentId) return;
    startTransition(async () => {
      await switchVenueAction(venueId);
      router.refresh();
    });
  };

  const roleLabel = (role: SwitcherVenue['role']) => (role === 'owner' ? null : t(`staff.roles.${role}`));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        aria-label={t('nav.switchVenue')}
        className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-sidebar-accent/70 px-3 py-2 text-start transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70 disabled:opacity-60"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Store className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-sidebar-foreground">
            {current?.name ?? t('nav.addVenue')}
          </span>
          {current ? (
            <span className="block truncate text-xs text-sidebar-muted">
              {roleLabel(current.role) ?? t('nav.switchVenue')}
            </span>
          ) : null}
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-sidebar-muted" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[15rem]">
        <DropdownMenuLabel>{t('nav.switchVenue')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={currentId ?? ''} onValueChange={select}>
          {venues.map((venue) => (
            <DropdownMenuRadioItem key={venue.id} value={venue.id}>
              <span className="min-w-0 flex-1 truncate">{venue.name}</span>
              {venue.status !== 'published' ? (
                <Badge variant={venue.status === 'suspended' ? 'destructive' : 'neutral'}>
                  {venue.status === 'draft' ? '•' : '!'}
                </Badge>
              ) : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {canAddVenue ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/dashboard/onboarding?new=venue">
                <Plus aria-hidden="true" />
                {t('nav.addVenue')}
              </Link>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
