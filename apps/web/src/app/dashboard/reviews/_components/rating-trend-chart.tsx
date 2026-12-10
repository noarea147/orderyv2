'use client';

import { useTranslations } from 'next-intl';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ReviewSummaryDto } from '@/components/dashboard/types';

/** Reviews per month (bars) and the month's average rating (line), last 12 months. */
export default function RatingTrendChart({ trend, locale }: { trend: ReviewSummaryDto['trend']; locale: string }) {
  const t = useTranslations('dashboard');
  const data = trend.map((m) => ({
    month: new Date(`${m.month}-15T12:00:00Z`).toLocaleDateString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, {
      month: 'short',
      timeZone: 'UTC',
    }),
    count: m.count,
    rating: m.avgRating === null ? null : Math.round(m.avgRating * 10) / 10,
  }));
  return (
    <div dir="ltr" className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
          <YAxis yAxisId="count" allowDecimals={false} tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
          <YAxis yAxisId="rating" orientation="right" domain={[0, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={{ borderRadius: 12, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))' }}
            formatter={(value, name) => [value as number, name === 'count' ? t('reviewsUi.chartCount') : t('reviewsUi.chartRating')]}
          />
          <Bar yAxisId="count" dataKey="count" name="count" fill="hsl(var(--secondary))" radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Line yAxisId="rating" dataKey="rating" name="rating" type="monotone" stroke="hsl(var(--primary))" strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
