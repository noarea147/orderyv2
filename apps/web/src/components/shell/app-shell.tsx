'use client';

import { Button, Sheet, SheetContent, SheetTitle, SheetTrigger, cn } from '@ordery/ui';
import {
  BarChart3,
  CalendarClock,
  ClipboardList,
  CreditCard,
  FileText,
  Flag,
  Globe2,
  LayoutDashboard,
  LayoutTemplate,
  Megaphone,
  Menu as MenuIcon,
  PartyPopper,
  QrCode,
  ScrollText,
  Settings,
  ShieldCheck,
  Star,
  Store,
  Tags,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Logo } from '@/components/logo';

/** Icons are referenced by name so server layouts can describe the navigation as plain data. */
const ICONS = {
  overview: LayoutDashboard,
  menu: UtensilsCrossed,
  hours: CalendarClock,
  events: PartyPopper,
  tables: QrCode,
  orders: ClipboardList,
  reviews: Star,
  analytics: BarChart3,
  boosts: Megaphone,
  physicalMenu: LayoutTemplate,
  billing: CreditCard,
  staff: Users,
  settings: Settings,
  venues: Store,
  moderation: Flag,
  templates: FileText,
  plans: Tags,
  content: Globe2,
  users: Users,
  audit: ScrollText,
  admin: ShieldCheck,
} satisfies Record<string, LucideIcon>;

export type ShellIcon = keyof typeof ICONS;

export interface ShellNavItem {
  href: string;
  label: string;
  icon: ShellIcon;
  /** Small counter / status next to the label (e.g. pending orders). */
  badge?: string | number | null;
}

export interface ShellNavGroup {
  /** Optional heading of the group. */
  title?: string;
  items: ShellNavItem[];
}

function isActive(pathname: string, href: string, root: string): boolean {
  if (href === root) return pathname === root;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavList({
  groups,
  root,
  onNavigate,
}: {
  groups: ShellNavGroup[];
  root: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group, index) => (
        <div key={group.title ?? index} className="flex flex-col gap-1">
          {group.title ? (
            <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-sidebar-muted">{group.title}</p>
          ) : null}
          {group.items.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(pathname, item.href, root);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70',
                  active
                    ? 'bg-sidebar-accent text-sidebar-foreground shadow-soft'
                    : 'text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                )}
              >
                <Icon className={cn('size-5 shrink-0', active ? 'text-warning' : null)} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge !== undefined && item.badge !== null && item.badge !== '' ? (
                  <span className="ltr-nums rounded-full bg-warning px-2 py-0.5 text-[11px] font-bold text-warning-foreground">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export interface AppShellProps {
  /** Root path of the area (`/dashboard` or `/admin`): the item with this href is "exact match". */
  root: string;
  /** Accessible name of the navigation landmark. */
  navLabel: string;
  groups: ShellNavGroup[];
  /** Under the logo in the sidebar (venue switcher, "Admin" tag…). */
  sidebarTop?: ReactNode;
  /** Bottom of the sidebar (public page link…). */
  sidebarBottom?: ReactNode;
  /** Start of the top bar on small screens, after the menu button (e.g. current venue name). */
  topbarStart?: ReactNode;
  /** End of the top bar (language switcher, user menu). */
  topbarEnd?: ReactNode;
  children: ReactNode;
}

/**
 * Responsive application frame used by the business dashboard and the admin back-office:
 * a fixed dark sidebar from the `lg` breakpoint (landscape tablets, laptops) and a slide-in drawer
 * below it (phones, portrait tablets). The main column scrolls on its own; content is capped at
 * 1200 px for readability.
 */
export function AppShell({
  root,
  navLabel,
  groups,
  sidebarTop,
  sidebarBottom,
  topbarStart,
  topbarEnd,
  children,
}: AppShellProps) {
  const [open, setOpen] = useState(false);
  const t = useTranslations('common');

  const sidebar = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col gap-5 bg-sidebar p-4 text-sidebar-foreground">
      <div className="flex items-center justify-between px-1 pt-1">
        <Logo href={root} tone="inverse" />
      </div>
      {sidebarTop}
      <nav aria-label={navLabel} className="-mx-1 flex-1 overflow-y-auto px-1">
        <NavList groups={groups} root={root} onNavigate={onNavigate} />
      </nav>
      {sidebarBottom}
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh lg:block">{sidebar()}</aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/75 sm:px-6">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label={navLabel}>
                <MenuIcon aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="start"
              closeLabel={t('close')}
              className="w-[19rem] max-w-[88vw] border-0 bg-sidebar p-0 [&>button]:text-sidebar-foreground"
            >
              <SheetTitle className="sr-only">{navLabel}</SheetTitle>
              {sidebar(() => setOpen(false))}
            </SheetContent>
          </Sheet>
          <div className="min-w-0 flex-1 lg:hidden">{topbarStart}</div>
          <div className="ms-auto flex items-center gap-1.5">{topbarEnd}</div>
        </header>

        <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto w-full max-w-[1200px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
