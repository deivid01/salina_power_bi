'use client';

import { minus, negativeStockEffect } from '@/domain/finance';
import { monthWindow } from '@/domain/sales-targets';
import { brl, pct, timestamp, unavailable as noValue } from './api';
import { dayValue, formatUnit, monthLabel, signed, type Unit } from './analytics-format';
import { brazilianDay, dateRange } from './report-filters';
import type { DemandRange } from './use-report';
import { Col, Num, UnitMark } from './ui/table';
import { Help, PanelTitle } from './ui/panel-title';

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
        <Help label={'Como é calculado: ' + label}>{help}</Help>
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
                <th scope="row">
                  {measure.name}
                  <UnitMark unit={measure.unit} />
                </th>
                {values.map((value, i) => (
                  <Num key={columns[i].name}>
                    {columns[i].data ? formatUnit(measure.unit, value) : 'Indisponível'}
                  </Num>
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
      <PanelTitle title="Realizado e metas">
        Compara o valor do período com a meta cadastrada em Metas da operação. Diferença = realizado
        − meta.
      </PanelTitle>
      <div className="table-wrap">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">Indicador</th>
              <Col text>Loja</Col>
              {scope && <Col text>Seção</Col>}
              <th scope="col">Realizado</th>
              <th scope="col">Meta</th>
              <th scope="col">Diferença</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  {row.name}
                  <UnitMark unit={unit(row)} />
                </th>
                <td className="text-cell">Loja {row.storeId}</td>
                {scope && <td className="text-cell">{scope(row)}</td>}
                <Num>{formatUnit(unit(row), row.actual)}</Num>
                <Num>{formatUnit(unit(row), row.target)}</Num>
                <Num>{signed(unit(row), minus(row.actual, row.target))}</Num>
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
