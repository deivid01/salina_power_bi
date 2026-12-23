'use client';

import { useState } from 'react';
import { minus } from '@/domain/finance';
import { variation } from '@/domain/financial';
import { AnalyticsChart } from './analytics-chart';
import { formatUnit, signed, type Unit } from './analytics-format';
import type { Measure } from './analytics-ui';
import { Col, Num, UnitMark } from './ui/table';

export type ComparisonRow = {
  name: string;
  unit: Unit;
  first: string | null;
  second: string | null;
  // Valores de outra ordem de grandeza achatariam as barras das demais medidas.
  tableOnly?: boolean;
};
export const comparisonRows = <T,>(
  measures: Measure<T>[],
  first: T | null,
  second: T | null,
): ComparisonRow[] =>
  measures.map(({ name, unit, value }) => ({
    name,
    unit,
    first: first && value(first),
    second: second && value(second),
  }));
export type StoreRows = { name: string; rows: ComparisonRow[] };
// As linhas de cada loja seguem a mesma ordem das linhas do total.
export const storeRows = (ids: number[], rows: (storeId: number) => ComparisonRow[]) =>
  ids.map((id): StoreRows => ({ name: `Loja ${id}`, rows: rows(id) }));
const titles: Record<Unit, string> = {
  currency: 'Valores em reais',
  percentage: 'Percentuais',
  days: 'Prazos em dias',
  ratio: 'Índices',
  quantity: 'Quantidades',
  points: 'Pontos percentuais',
};
const chartLimit = 12;

function change({ unit, first, second }: ComparisonRow) {
  return signed(unit === 'percentage' ? 'points' : unit, minus(second, first));
}
const relative = ({ first, second }: ComparisonRow) =>
  signed('percentage', variation(second, first));

type Names = readonly [string, string];

function UnitChart({
  unit,
  items: all,
  names: [first, second],
  description,
  parts,
  whole,
  dark,
}: {
  unit: Unit;
  items: ComparisonRow[];
  names: Names;
  description: string;
  parts?: boolean;
  whole?: (string | null)[];
  dark: boolean;
}) {
  const items = all.slice(0, chartLimit);
  return (
    <>
      <AnalyticsChart
        categories={items.map((row) => row.name)}
        series={[
          { name: first, values: items.map((row) => row.first), muted: true },
          { name: second, values: items.map((row) => row.second), color: 0 },
        ]}
        whole={whole}
        axis="nominal"
        kind="bar"
        parts={parts ? 'categories' : undefined}
        unit={unit}
        dark={dark}
        description={description}
        table={false}
      />
      {all.length > items.length && (
        <p className="muted">
          O gráfico mostra {items.length} de {all.length} itens. Os demais estão na tabela.
        </p>
      )}
      <dl className="report-facts comparison-changes" aria-label="Diferenças">
        {items.map((row, i) => (
          <div key={row.name + i}>
            <dt>{row.name}</dt>
            <dd>
              {change(row)}
              {unit !== 'percentage' && variation(row.second, row.first) !== null && (
                <small>{relative(row)}</small>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function StoreChart({
  unit,
  rows,
  stores,
  names,
  itemLabel,
  dark,
}: {
  unit: Unit;
  rows: ComparisonRow[];
  stores: StoreRows[];
  names: Names;
  itemLabel: string;
  dark: boolean;
}) {
  const [selected, setSelected] = useState(0);
  const options = rows.map((row, index) => ({ ...row, index })).filter((row) => row.unit === unit);
  const measure = options.find((row) => row.index === selected) ?? options[0];
  return (
    <div>
      <h3>{options.length > 1 ? titles[unit] : measure.name}</h3>
      {options.length > 1 && (
        <div className="section-controls">
          <label>
            {itemLabel}
            <select
              value={measure.index}
              onChange={(event) => setSelected(Number(event.target.value))}
            >
              {options.map((row) => (
                <option key={row.index} value={row.index}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <UnitChart
        unit={unit}
        items={stores.map((store) => ({ ...store.rows[measure.index], name: store.name }))}
        names={names}
        description={`Comparação por período e loja: ${measure.name}`}
        // Só valores em reais se somam entre lojas; prazos, índices e percentuais, não.
        parts={unit === 'currency'}
        whole={unit === 'currency' ? [measure.first, measure.second] : undefined}
        dark={dark}
      />
    </div>
  );
}

// Cada unidade tem o próprio gráfico: reais, dias e percentuais não dividem o mesmo eixo.
export function PeriodCharts({
  names,
  rows,
  stores = [],
  separate = false,
  itemLabel = 'Medida',
  parts = false,
  dark,
}: {
  names: [string, string];
  rows: ComparisonRow[];
  stores?: StoreRows[];
  // Começa separado por loja quando a pessoa marcou as lojas que quer comparar.
  separate?: boolean;
  itemLabel?: string;
  // As linhas são participações que somam 100% em cada período.
  parts?: boolean;
  dark: boolean;
}) {
  const [byStore, setByStore] = useState(separate);
  const labels: Names = names[0] === names[1] ? [`${names[0]} (1º)`, `${names[1]} (2º)`] : names;
  if (!rows.length) return <p className="muted">Sem resultados para o recorte.</p>;
  const splittable = stores.length > 1;
  const split = splittable && byStore;
  const shown = split ? rows : rows.filter((row) => !row.tableOnly);
  const units = [...new Set(shown.map((row) => row.unit))];
  const lines = rows.flatMap((row, i) => [
    ...(split
      ? stores.map((store) => ({ ...store.rows[i], name: row.name, store: store.name }))
      : []),
    { ...row, store: 'Total' },
  ]);
  return (
    <>
      {splittable && (
        <div className="section-controls">
          <div className="report-toggle" role="group" aria-label="Exibição da comparação">
            <button type="button" aria-pressed={byStore} onClick={() => setByStore(true)}>
              Por loja
            </button>
            <button type="button" aria-pressed={!byStore} onClick={() => setByStore(false)}>
              Total
            </button>
          </div>
        </div>
      )}
      <div className="comparison-charts" data-single={units.length === 1 || undefined}>
        {units.map((unit) =>
          split ? (
            <StoreChart
              key={unit}
              unit={unit}
              rows={rows}
              stores={stores}
              names={labels}
              itemLabel={itemLabel}
              dark={dark}
            />
          ) : (
            <div key={unit}>
              <h3>{titles[unit]}</h3>
              <UnitChart
                unit={unit}
                items={shown.filter((row) => row.unit === unit)}
                names={labels}
                description={`Comparação por período: ${titles[unit].toLowerCase()}`}
                parts={parts}
                whole={parts ? ['100', '100'] : undefined}
                dark={dark}
              />
            </div>
          ),
        )}
      </div>
      <details className="chart-data">
        <summary>Ver dados em tabela</summary>
        <div className="table-wrap">
          <table className="report-table">
            <thead>
              <tr>
                {['Indicador', ...(split ? ['Loja'] : []), ...labels, 'Diferença', 'Variação'].map(
                  (label) => (
                    <Col key={label} text={label === 'Indicador' || label === 'Loja'}>
                      {label}
                    </Col>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {lines.map((row, i) => (
                <tr key={i}>
                  <th scope="row">
                    {row.name}
                    <UnitMark unit={row.unit} />
                  </th>
                  {split && <td className="text-cell">{row.store}</td>}
                  <Num>{formatUnit(row.unit, row.first)}</Num>
                  <Num>{formatUnit(row.unit, row.second)}</Num>
                  <Num>{change(row)}</Num>
                  <Num>{relative(row)}</Num>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
