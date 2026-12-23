'use client';
import { useMemo } from 'react';
import { AnalyticsChart } from './analytics-chart';
import { storeColor } from './chart-option';
export function SalesChart({
  daily,
  stores,
  dark,
  labels,
  description = 'Evolução das vendas por loja',
  parts,
}: {
  daily: { date: string; storeId: number; sales: string | null }[];
  stores: { id: number; name: string }[];
  dark: boolean;
  labels?: Record<number, string>;
  description?: string;
  parts?: 'categories' | 'series';
}) {
  const data = useMemo(() => {
    const dates = [...new Set(daily.map((r) => r.date))].sort();
    const values = new Map(daily.map((row) => [row.storeId + ':' + row.date, row.sales]));
    const includeYear = dates[0]?.slice(0, 4) !== dates.at(-1)?.slice(0, 4);
    return {
      categories: dates.map(
        (d) => d.slice(8, 10) + '/' + d.slice(5, 7) + (includeYear ? '/' + d.slice(0, 4) : ''),
      ),
      series: stores.map((s) => ({
        name: labels?.[s.id] ?? `Loja ${s.id}`,
        color: storeColor(s.id),
        // Id negativo identifica uma referência, como a meta, e não uma loja.
        muted: s.id < 0,
        values: dates.map((date) => values.get(s.id + ':' + date) ?? null),
      })),
    };
  }, [daily, stores, labels]);
  return (
    <AnalyticsChart
      {...data}
      parts={parts}
      unit="currency"
      dark={dark}
      description={description}
      className="sales-chart"
      // Séries com nome próprio precisam da legenda mesmo quando só uma está visível.
      innerLegend={stores.length > 1 || Boolean(labels)}
      table={false}
    />
  );
}
