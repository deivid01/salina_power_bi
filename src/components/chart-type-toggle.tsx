'use client';

import { useState } from 'react';
import { ChartBar, ChartColumn, ChartLine, ChartPie } from 'lucide-react';
import { chartKinds, chartNames, type ChartKind } from '@/domain/charts';

const icons = { line: ChartLine, column: ChartColumn, bar: ChartBar, pie: ChartPie };

export function ChartTypeToggle({
  label,
  value,
  reasons,
  onChange,
}: {
  label: string;
  value: ChartKind;
  reasons: Record<ChartKind, string | null>;
  onChange: (kind: ChartKind) => void;
}) {
  const [refused, setRefused] = useState<ChartKind | null>(null);
  const reason = refused && reasons[refused];
  return (
    <div className="chart-types">
      <div className="report-toggle" role="group" aria-label={`Tipo de gráfico: ${label}`}>
        {chartKinds.map((kind) => {
          const Icon = icons[kind];
          const name = chartNames[kind];
          return (
            <button
              key={kind}
              type="button"
              aria-label={name}
              aria-pressed={value === kind}
              aria-disabled={Boolean(reasons[kind])}
              title={reasons[kind] ?? name}
              onClick={() => {
                // Sem ponteiro não há dica: o motivo também aparece ao tocar na opção.
                setRefused(reasons[kind] ? kind : null);
                if (!reasons[kind]) onChange(kind);
              }}
            >
              <Icon size={17} aria-hidden />
              {value === kind && <span>{name}</span>}
            </button>
          );
        })}
      </div>
      <p role="status">{reason && `${chartNames[refused]} indisponível. ${reason}`}</p>
    </div>
  );
}
