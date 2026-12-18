'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Smartphone, Monitor, Coffee, Maximize, Minimize } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { OrderBoard } from './order-board';
import { OrderHistory } from './order-history';

export interface OrdersScreenProps {
  station: 'waiter' | 'pos' | 'prep' | null;
  venueSlug: string;
  venueId: string;
  venueName: string;
  permissions: { settings: boolean; history: boolean; export: boolean };
  features: { ordering: boolean; csvExport: boolean };
}

function FullScreenButton() {
  const t = useTranslations();
  const [supported, setSupported] = useState(false);
  const [full, setFull] = useState(false);
  const owned = useRef(false);
  useEffect(() => {
    setSupported(document.fullscreenEnabled);
    const sync = () => {
      setFull(!!document.fullscreenElement);
      if (!document.fullscreenElement) owned.current = false;
    };
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      if (owned.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);
  if (!supported) return null;
  return (
    <button
      className="rounded-xl border bg-card p-3"
      aria-label={t('stations.fullscreen')}
      aria-pressed={full}
      onClick={async () => {
        try {
          // Include dialogs and item sheets rendered through portals on document.body.
          if (document.fullscreenElement) await document.exitFullscreen();
          else {
            await document.documentElement.requestFullscreen();
            owned.current = true;
          }
        } catch {
          toast.error(t('errors.generic'));
        }
      }}
    >
      {full ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
    </button>
  );
}

export function OrdersScreen(props: OrdersScreenProps) {
  const t = useTranslations('dashboard.orders');
  const ts = useTranslations('stations');
  if (props.station && props.features.ordering)
    return (
      <div
        className="fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-background px-3 pb-12 sm:px-6"
        key={props.station}
      >
        <header className="flex flex-wrap items-center gap-3 py-4">
          <Link
            className="rounded-xl border bg-card px-4 py-3 font-semibold"
            href="/dashboard/orders"
          >
            {t('board')}
          </Link>
          <h1 className="text-xl font-bold">{ts(props.station)}</h1>
          <span className="ms-auto max-w-[30%] truncate font-medium" title={props.venueName}>{props.venueName}</span>
          <FullScreenButton />
        </header>
        <OrderBoard {...props} />
      </div>
    );
  return (
    <>
      {props.features.ordering && (
        <nav className="flex flex-wrap gap-2">
          {(
            [
              ['waiter', Smartphone],
              ['pos', Monitor],
              ['prep', Coffee],
            ] as const
          ).map(([mode, Icon]) => (
            <Link
              key={mode}
              href={`/dashboard/orders?station=${mode}`}
              className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 font-semibold hover:bg-muted"
            >
              <Icon className="size-5 text-primary" aria-hidden />
              {ts(mode)}
            </Link>
          ))}
        </nav>
      )}
      {!props.permissions.history ? (
        <OrderBoard {...props} />
      ) : (
        <Tabs defaultValue="board" className="space-y-4">
          <TabsList>
            <TabsTrigger value="board">{t('board')}</TabsTrigger>
            <TabsTrigger value="history">{t('history')}</TabsTrigger>
          </TabsList>
          {/* Kept mounted so the live stream and the new-order alerts keep running on the History tab. */}
          <TabsContent value="board" forceMount className="data-[state=inactive]:hidden">
            <OrderBoard {...props} />
          </TabsContent>
          <TabsContent value="history">
            <OrderHistory {...props} />
          </TabsContent>
        </Tabs>
      )}
    </>
  );
}
