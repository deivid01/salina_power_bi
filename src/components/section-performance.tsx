'use client';

import { useMemo, useState } from 'react';
import { AnalyticsChart } from './analytics-chart';
import type { Unit } from './analytics-format';

type Row = { name: string };
export type SectionMeasure<T> = {
  key: string;
  name: string;
  unit: Unit;
  value: (row: T) => string | null;
  // A soma das seções forma o total da loja.
  additive: boolean;
};

export function SectionPerformance<T extends Row>({
  rows,
  measures,
  dark,
  table,
}: {
  rows: T[];
  measures: SectionMeasure<T>[];
  dark: boolean;
  table: React.ReactNode;
}) {
  const [view, setView] = useState<'table' | 'chart'>('table');
  const [selected, setSelected] = useState(measures[0].key);
  const measure = measures.find((item) => item.key === selected)!;
  const chart = useMemo(() => {
    const items = rows
      .map((row) => ({ name: row.name, value: measure.value(row) }))
      .sort((a, b) =>
        a.value === null || b.value === null
          ? Number(a.value === null) - Number(b.value === null)
          : Number(b.value) - Number(a.value),
      );
    return {
      categories: items.map((item) => item.name),
      series: [{ name: measure.name, values: items.map((item) => item.value), color: 0 }],
    };
  }, [rows, measure]);
  if (!rows.length) return table;
  return (
    <>
      <div className="section-controls">
        <div className="report-toggle" role="group" aria-label="Exibição das seções">
          {(
            [
              ['table', 'Tabela'],
              ['chart', 'Gráfico'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {view === 'chart' && (
          <label>
            Medida
            <select value={selected} onChange={(event) => setSelected(event.target.value)}>
              {measures.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {view === 'table' ? (
        table
      ) : (
        <AnalyticsChart
          {...chart}
          axis="nominal"
          kind="bar"
          parts={measure.additive ? 'categories' : undefined}
          unit={measure.unit}
          dark={dark}
          description={`${measure.name} por seção`}
          table={false}
        />
      )}
    </>
  );
}
