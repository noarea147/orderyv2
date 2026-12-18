'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn,
} from '@ordery/ui';
import { LayoutDashboard, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { authClient } from '@/lib/auth-client';

export interface UserMenuUser {
  name: string;
  email: string;
  avatar: string | null;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase() || '?';
}

/** Avatar button with the account menu (dashboard / admin shortcuts, logout). */
export function UserMenu({
  user,
  showDashboard,
  showAdmin,
  tone = 'default',
}: {
  user: UserMenuUser;
  showDashboard: boolean;
  showAdmin: boolean;
  tone?: 'default' | 'inverse';
}) {
  const t = useTranslations('nav');
  const account = useTranslations('accountSettings');
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const logout = () => {
    startTransition(async () => {
      await authClient.signOut();
      router.replace('/');
      router.refresh();
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={user.name}
          className={cn('rounded-full', tone === 'inverse' && 'hover:bg-sidebar-accent')}
        >
          <span
            className="flex size-9 items-center justify-center overflow-hidden rounded-full bg-secondary text-xs font-bold text-secondary-foreground"
            aria-hidden="true"
          >
            {user.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element -- tiny avatar from any host
              <img src={user.avatar} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              initials(user.name)
            )}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-[14rem]">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <UserRound className="size-4" aria-hidden="true" />
            {user.name}
          </span>
          <span className="ltr-nums truncate text-start font-normal">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account"><UserRound aria-hidden="true" />{account("title")}</Link>
        </DropdownMenuItem>
        {showDashboard ? (
          <DropdownMenuItem asChild>
            <Link href="/dashboard">
              <LayoutDashboard aria-hidden="true" />
              {t('dashboard')}
            </Link>
          </DropdownMenuItem>
        ) : null}
        {showAdmin ? (
          <DropdownMenuItem asChild>
            <Link href="/admin">
              <ShieldCheck aria-hidden="true" />
              {t('admin')}
            </Link>
          </DropdownMenuItem>
        ) : null}
        {showDashboard || showAdmin ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem disabled={pending} onSelect={logout}>
          <LogOut className="rtl-flip" aria-hidden="true" />
          {t('logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
