'use client';

import { Info } from 'lucide-react';
import { minus, negativeStockEffect } from '@/domain/finance';
import { monthWindow } from '@/domain/sales-targets';
import { brl, pct, timestamp, unavailable as noValue } from './api';
import { dayValue, formatUnit, monthLabel, signed, type Unit } from './analytics-format';
import { brazilianDay, dateRange } from './report-filters';
import type { DemandRange } from './use-report';

type Period = { start: string; end: string };
export type Serialized<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Serialized<U>[]
    : T extends object
      ? { [K in keyof T]: Serialized<T[K]> }
      : T;

export const missingRanges = (report: { missing: DemandRange[] }) => report.missing;

export function Metric({
  label,
  value,
  help,
  detail,
  lead = false,
}: {
  label: string;
  value: string;
  help: React.ReactNode;
  detail?: React.ReactNode;
  lead?: boolean;
}) {
  return (
    <div className={lead ? 'sales-lead' : undefined}>
      <dt>
        {label}
        <details className="metric-help" name="explicacao">
          <summary aria-label={'Como é calculado: ' + label}>
            <Info size={15} />
          </summary>
          <p>{help}</p>
        </details>
      </dt>
      <dd className={value === noValue || value === 'Indefinido' ? 'is-empty' : undefined}>
        {value}
        {detail && <small>{detail}</small>}
      </dd>
    </div>
  );
}

const datasetNames = {
  inventory: 'estoque',
  finance: 'títulos',
  accounting: 'contabilidade',
  sales: 'vendas',
  losses: 'quebras',
};
export function DataStatus({
  requested,
  period,
  missing,
  unavailable,
  update,
  error,
}: {
  requested?: Period;
  period?: Period | null;
  missing: DemandRange[];
  unavailable?: boolean;
  update?: string | null;
  error?: string;
}) {
  const names = [...new Set(missing.map((row) => datasetNames[row.dataset ?? 'sales']))];
  return (
    <div className="report-status" role="status">
      {error && <span className="report-error">{error}</span>}
      {!error && names.length > 0 && (
        <span>Atualizando {names.join(' e ')} do ERP. Os valores aparecem ao concluir.</span>
      )}
      {unavailable && (
        <span>O ERP não guarda saldo diário de estoque para parte deste período.</span>
      )}
      {requested && period && period.end < requested.end && (
        <span>Apurado até {brazilianDay(period.end)}, último dia fechado.</span>
      )}
      {requested && period === null && !names.length && (
        <span>O período ainda não tem um dia fechado. Selecione uma data anterior a hoje.</span>
      )}
      {update && <small>Atualizado em {timestamp(update)}</small>}
    </div>
  );
}

export type Measure<T> = { name: string; unit: Unit; value: (row: T) => string | null };
export function MeasureTable<T>({
  measures,
  columns,
}: {
  measures: Measure<T>[];
  columns: { name: string; data: T | null }[];
}) {
  return (
    <div className="table-wrap">
      <table className="report-table">
        <thead>
          <tr>
            <th scope="col">Medida</th>
            {columns.map((column) => (
              <th key={column.name} scope="col">
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {measures.map((measure) => {
            const values = columns.map((column) =>
              column.data ? measure.value(column.data) : null,
            );
            return (
              <tr key={measure.name}>
                <th scope="row">{measure.name}</th>
                {values.map((value, i) => (
                  <td key={columns[i].name}>
                    {columns[i].data ? formatUnit(measure.unit, value) : 'Indisponível'}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export const periodName = (period: Period) =>
  period.start.endsWith('-01') &&
  period.end === monthWindow(period.end.slice(0, 7)).end &&
  period.start.slice(0, 7) === period.end.slice(0, 7)
    ? monthLabel(period.start)
    : dateRange(period.start, period.end);

export type TargetRow = {
  id: string;
  name: string;
  storeId: number;
  target: string;
  actual: string | null;
};
export function TargetTable({
  rows,
  unit,
  scope,
}: {
  rows: TargetRow[];
  unit: (row: TargetRow) => Unit;
  scope?: (row: TargetRow) => string;
}) {
  if (!rows.length) return null;
  return (
    <section className="panel">
      <h2>Realizado e metas</h2>
      <div className="table-wrap">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">Indicador</th>
              <th scope="col">Loja</th>
              {scope && <th scope="col">Seção</th>}
              <th scope="col">Realizado</th>
              <th scope="col">Meta</th>
              <th scope="col">Diferença</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <td>Loja {row.storeId}</td>
                {scope && <td>{scope(row)}</td>}
                <td>{formatUnit(unit(row), row.actual)}</td>
                <td>{formatUnit(unit(row), row.target)}</td>
                <td>{signed(unit(row), minus(row.actual, row.target))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function NegativeStockNotice({
  data,
  days,
}: {
  data: { stock: string; negativeStock: string; cogs: string };
  days: number;
}) {
  const effect = negativeStockEffect(data.stock, data.negativeStock, data.cogs, days);
  if (!effect) return null;
  return (
    <p className="period-warning stock-warning">
      Saldos negativos no ERP reduzem o estoque médio em {brl(effect.amount)} ({pct(effect.share)}).
      Sem eles, o prazo de estocagem seria de {dayValue(effect.stockDays)}.
    </p>
  );
}
