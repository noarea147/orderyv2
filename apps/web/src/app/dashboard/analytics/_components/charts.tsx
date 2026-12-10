'use client';

import { useTranslations } from 'next-intl';
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useGrowthFormat } from '@/components/growth/format';
import type { AnalyticsReport } from '@/server/analytics/report';

const AXIS = { fontSize: 12, fill: 'hsl(var(--muted-foreground))' };
const TOOLTIP = { borderRadius: 12, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))' };

/** Venue views, menu views and QR scans per local day. */
export function TrafficChart({ series }: { series: AnalyticsReport['series'] }) {
  const ta = useTranslations('dashboard.analytics');
  const fmt = useGrowthFormat();
  const names: Record<string, string> = { venueViews: ta('venueViews'), menuViews: ta('menuViews'), qrScans: ta('qrScans') };
  const rows = series.map((p) => ({ ...p, label: fmt.day(p.date) }));
  return (
    <div dir="ltr" className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={TOOLTIP} formatter={(value, name) => [fmt.number(Number(value)), names[String(name)] ?? String(name)]} />
          <Legend formatter={(value) => names[String(value)] ?? String(value)} />
          <Line dataKey="venueViews" type="monotone" stroke="hsl(var(--primary))" strokeWidth={2.5} dot={false} />
          <Line dataKey="menuViews" type="monotone" stroke="hsl(var(--secondary))" strokeWidth={2.5} dot={false} />
          <Line dataKey="qrScans" type="monotone" stroke="hsl(var(--success))" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Orders (bars) and order revenue in DT (line) per local day. */
export function OrdersChart({ series }: { series: AnalyticsReport['series'] }) {
  const ta = useTranslations('dashboard.analytics');
  const fmt = useGrowthFormat();
  // Revenue is plotted in whole dinars (display only; the data stays in millimes).
  const rows = series.map((p) => ({ label: fmt.day(p.date), orders: p.orders, revenue: Math.round(p.revenueMillimes / 1000), revenueMillimes: p.revenueMillimes }));
  return (
    <div dir="ltr" className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
          <YAxis yAxisId="orders" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
          <YAxis yAxisId="revenue" orientation="right" tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={TOOLTIP}
            formatter={(value, name, item) =>
              name === 'revenue'
                ? [fmt.money((item.payload as { revenueMillimes: number }).revenueMillimes), ta('revenue')]
                : [fmt.number(Number(value)), ta('orders')]
            }
          />
          <Bar yAxisId="orders" dataKey="orders" fill="hsl(var(--secondary))" radius={[4, 4, 0, 0]} maxBarSize={24} />
          <Line yAxisId="revenue" dataKey="revenue" type="monotone" stroke="hsl(var(--primary))" strokeWidth={2.5} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Busiest local hours: views and orders per hour of the day. */
export function HoursChart({ byHour }: { byHour: AnalyticsReport['byHour'] }) {
  const t = useTranslations('growth.analytics');
  const ta = useTranslations('dashboard.analytics');
  const fmt = useGrowthFormat();
  const rows = byHour.map((h) => ({ ...h, label: `${String(h.hour).padStart(2, '0')}h` }));
  const names: Record<string, string> = { views: t('viewsLabel'), orders: ta('orders') };
  return (
    <div dir="ltr" className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={2} />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={TOOLTIP} formatter={(value, name) => [fmt.number(Number(value)), names[String(name)] ?? String(name)]} />
          <Bar dataKey="views" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
          <Bar dataKey="orders" fill="hsl(var(--secondary))" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
