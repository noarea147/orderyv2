'use client';

import { useTranslations } from 'next-intl';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useGrowthFormat } from '@/components/growth/format';

const AXIS = { fontSize: 12, fill: 'hsl(var(--muted-foreground))' };

/** Impressions, clicks and venue page views per day of the boost window. */
export default function ResultsChart({ data }: { data: { date: string; impressions: number; clicks: number; venueViews: number }[] }) {
  const td = useTranslations('dashboard.boosts');
  const fmt = useGrowthFormat();
  const rows = data.map((d) => ({ ...d, label: fmt.day(d.date) }));
  const names: Record<string, string> = { impressions: td('impressions'), clicks: td('clicks'), venueViews: td('resultingViews') };
  return (
    <div dir="ltr" className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={12} />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={{ borderRadius: 12, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))' }}
            formatter={(value, name) => [fmt.number(Number(value)), names[String(name)] ?? String(name)]}
          />
          <Legend formatter={(value) => names[String(value)] ?? String(value)} />
          <Line dataKey="impressions" type="monotone" stroke="hsl(var(--primary))" strokeWidth={2.5} dot={false} />
          <Line dataKey="clicks" type="monotone" stroke="hsl(var(--secondary))" strokeWidth={2.5} dot={false} />
          <Line dataKey="venueViews" type="monotone" stroke="hsl(var(--success))" strokeWidth={2} strokeDasharray="5 4" dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
