'use client';

import { PAYMENT_PURPOSES, type PaymentPurpose } from '@ordery/shared';
import { useTranslations } from 'next-intl';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { intlLocale, useGrowthFormat } from '@/components/growth/format';

const AXIS = { fontSize: 12, fill: 'hsl(var(--muted-foreground))' };
const TOOLTIP = { borderRadius: 12, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))' };
const COLORS: Record<PaymentPurpose, string> = {
  order: 'hsl(var(--secondary))',
  boost: 'hsl(var(--primary))',
  subscription: 'hsl(var(--success))',
  physical_menu: 'hsl(var(--warning))',
  banner: 'hsl(var(--muted-foreground))',
};

/** Paid amounts per month, stacked by purpose (bars in whole dinars; tooltip in exact TND). */
export function RevenueChart({ monthly }: { monthly: ({ month: string } & Record<PaymentPurpose, number>)[] }) {
  const t = useTranslations('admin');
  const fmt = useGrowthFormat();
  const monthLabel = (key: string) =>
    new Date(`${key}-15T12:00:00Z`).toLocaleDateString(intlLocale(fmt.locale), { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const rows = monthly.map((m) => {
    const row: Record<string, number | string> = { label: monthLabel(m.month) };
    for (const p of PAYMENT_PURPOSES) {
      row[p] = Math.round(m[p] / 1000);
      row[`${p}Millimes`] = m[p];
    }
    return row;
  });
  const total = monthly.reduce((s, m) => s + PAYMENT_PURPOSES.reduce((a, p) => a + m[p], 0), 0);
  if (total === 0) {
    return <p className="py-12 text-center text-sm text-muted-foreground">{t('dashboard.noRevenue')}</p>;
  }
  return (
    <div dir="ltr" className="h-72 w-full" role="img" aria-label={t('stats.revenueByPurpose')}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={TOOLTIP}
            formatter={(_value, name, item) => [
              fmt.money(Number((item.payload as Record<string, number>)[`${String(name)}Millimes`] ?? 0)),
              t(`purposes.${String(name) as PaymentPurpose}`),
            ]}
          />
          <Legend formatter={(value) => t(`purposes.${String(value) as PaymentPurpose}`)} />
          {PAYMENT_PURPOSES.map((p, i) => (
            <Bar
              key={p}
              dataKey={p}
              stackId="revenue"
              fill={COLORS[p]}
              maxBarSize={48}
              radius={i === PAYMENT_PURPOSES.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
