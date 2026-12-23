'use client';

import { Fragment, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { dayCount } from '@/domain/sales-targets';
import type { lossReport } from '@/server/losses';
import type { Me } from './types';
import { brl, pct } from './api';
import {
  ComparisonPanel,
  ReportToolbar,
  dateRange,
  reportRange,
  writeReportFilters,
} from './report-filters';
import { ChartMode, CoverageNote, storeIdsSafe } from './sales-view';
import { AnalyticsChart } from './analytics-chart';
import { SalesChart } from './chart';
import { storeColor } from './chart-option';
import { PeriodCharts, storeRows, type ComparisonRow } from './period-comparison';
import { ReportFallback, ReportFallbackInline } from './ui/feedback';
import { useReport, type DemandRange } from './use-report';
import { Button } from './ui/button';

type Reading = Omit<
  Awaited<ReturnType<typeof lossReport>>,
  'lastUpdate' | 'oldestUpdate' | 'lastCompleteExtraction'
> & { lastUpdate: string | null };
const scopeKeys = ['group', 'subgroup', 'product', 'q', 'type', 'code'];
const lossTypes = [
  { key: 'visible', id: 3, name: 'Quebra visível', label: 'Visível' },
  { key: 'invisible', id: 5, name: 'Quebra invisível', label: 'Invisível' },
] as const;
type LossType = (typeof lossTypes)[number];
const labels = Object.fromEntries(lossTypes.map(({ id, name }) => [id, name]));

const lossMissing = (data: Reading): DemandRange[] => {
  const range = { start: data.start, end: data.end, storeIds: data.storeIds };
  return [
    ...(data.missingCount ? [{ ...range, dataset: 'losses' as const }] : []),
    ...(data.salesMissing ? [{ ...range, dataset: 'sales' as const }] : []),
  ];
};

function lossParams(
  search: ReturnType<typeof useSearchParams>,
  start: string,
  end: string,
  store: string,
  section: string,
) {
  const params = new URLSearchParams({
    start,
    end,
    ...(store ? { store } : {}),
    ...(section ? { section } : {}),
  });
  for (const key of scopeKeys) {
    const value = search.get(key);
    if (value) params.set(key, value);
  }
  return params;
}

function withUrl(params: URLSearchParams, additional?: Record<string, string>) {
  return '/api/losses?' + new URLSearchParams({ ...Object.fromEntries(params), ...additional });
}

export function LossView({
  me,
  store,
  section,
  dark,
}: {
  me: Me;
  store: string;
  section: string;
  dark: boolean;
}) {
  const search = useSearchParams();
  const { start, end } = reportRange(search);
  const safeSection = me.sections.some((s) => String(s.id) === section) ? section : '';
  const params = lossParams(search, start, end, store, safeSection);
  const type = params.get('type');
  const types =
    type === 'visible' || type === 'invisible'
      ? lossTypes.filter((loss) => loss.key === type)
      : lossTypes;
  const page = Number(search.get('page') ?? 1);
  const sort = search.get('sort') ?? 'replacementCost';
  const scope = new URLSearchParams(params);
  // Buscar, ordenar ou paginar produtos não tira a pessoa do ponto em que está.
  for (const key of ['q', 'product']) scope.delete(key);
  const { data, error, refreshing } = useReport<Reading>(
    withUrl(params, { page: String(page), sort }),
    lossMissing,
    0,
    withUrl(scope),
  );
  const [accumulated, setAccumulated] = useState(false);
  const [showSections, setShowSections] = useState(false);
  const updateSearch = (key: string, value: string) => {
    const next = new URLSearchParams(search.toString());
    if (key !== 'page') next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    writeReportFilters(next);
  };
  return (
    <div className="reports" aria-busy={refreshing}>
      <ReportToolbar
        me={me}
        store={store}
        section={safeSection}
        loss
        dimensions={data?.dimensions}
      />
      {data ? (
        <>
          <section className="panel sales-primary">
            <div className="panel-heading">
              <h2>Quebras no período</h2>
              <CoverageNote missing={data.missingCount} update={data.lastUpdate} error={error} />
            </div>
            <dl
              className={`report-metrics loss-metrics${types.length === 1 ? ' loss-metrics-single' : ''}`}
            >
              {types.map(({ key, name }) => (
                <Fragment key={key}>
                  <div>
                    <dt>{name}</dt>
                    <dd>{brl(data[key].amount)}</dd>
                  </div>
                  <div>
                    <dt>{name} sobre vendas</dt>
                    <dd>{pct(data[key].rate)}</dd>
                  </div>
                </Fragment>
              ))}
            </dl>
            {data.salesMissing > 0 && (
              <p className="muted">
                Aguardando as vendas do mesmo recorte para calcular os percentuais.
              </p>
            )}
            {!data.denominatorAvailable && (
              <p className="muted">
                O percentual requer vendas no mesmo grupo, subgrupo ou produto.
              </p>
            )}
            <details>
              <summary>Como os valores são apurados</summary>
              <p>
                O valor considera o módulo da soma dos custos de reposição com sinal, após excluir
                ajustes cancelados. O percentual é calculado por quebra ÷ vendas × 100, para a mesma
                loja, seção e datas. O preço de venda é o vigente na leitura do ERP.
              </p>
            </details>
          </section>
          <section className="panel">
            <div className="panel-heading">
              <h2>{accumulated ? 'Quebras acumuladas' : 'Quebras diárias'}</h2>
              <ChartMode
                label="Quebras"
                accumulated={accumulated}
                setAccumulated={setAccumulated}
              />
            </div>
            <SalesChart
              dark={dark}
              stores={[...types]}
              labels={labels}
              parts={accumulated ? undefined : 'series'}
              description={
                accumulated
                  ? 'Custo de reposição acumulado das quebras'
                  : 'Custo de reposição diário das quebras'
              }
              daily={data.daily.flatMap((point) =>
                types.map(({ id, key }) => ({
                  date: point.date,
                  storeId: id,
                  sales: accumulated ? point[`${key}Accumulated`] : point[key].amount,
                })),
              )}
            />
          </section>
          <LossStoreComparison
            dark={dark}
            start={start}
            end={end}
            section={safeSection}
            types={types}
          />
          <LossPeriodComparison store={store} section={safeSection} types={types} dark={dark} />
          {data.targets.length > 0 && (
            <section className="panel">
              <h2>Quebras frente às metas da operação</h2>
              <div className="table-wrap">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Loja</th>
                      <th className="text-cell">Tipo</th>
                      <th>Realizado no período</th>
                      <th>Meta mensal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.targets.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">Loja {row.storeId}</th>
                        <td className="text-cell">
                          {row.type === 'visible' ? 'Visível' : 'Invisível'}
                        </td>
                        <td>{pct(row.actual)}</td>
                        <td>{pct(row.target)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <section className="panel">
            <div className="panel-heading">
              <h2>Quebras por seção</h2>
              <button
                className="button button-outline"
                type="button"
                aria-expanded={showSections}
                onClick={() => setShowSections(!showSections)}
              >
                {showSections ? 'Ocultar seções' : 'Exibir seções'}
              </button>
            </div>
            {showSections && (
              <LossTable
                types={types}
                data={data.sections.map((s) => ({
                  ...s,
                  name:
                    me.sections.find((r) => r.id === s.sectionId)?.name ?? 'Sem seção identificada',
                }))}
              />
            )}
          </section>
          <section className="panel">
            <div className="panel-heading">
              <h2>Produtos com ajuste</h2>
              <div className="report-actions">
                {data.complete && (
                  <>
                    <a
                      className="button button-outline"
                      href={withUrl(params, { format: 'csv', sort })}
                    >
                      CSV
                    </a>
                    <a
                      className="button button-outline"
                      href={withUrl(params, { format: 'xlsx', sort })}
                    >
                      Excel
                    </a>
                  </>
                )}
              </div>
            </div>
            <form
              className="report-actions"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                updateSearch('q', String(form.get('q') ?? '').trim());
              }}
            >
              <label>
                Buscar produto
                <input
                  key={search.get('q')}
                  type="search"
                  name="q"
                  maxLength={100}
                  defaultValue={search.get('q') ?? ''}
                  placeholder="Código ou descrição"
                />
              </label>
              <Button variant="outline" type="submit">
                Buscar
              </Button>
              <label>
                Ordenar por
                <select value={sort} onChange={(event) => updateSearch('sort', event.target.value)}>
                  <option value="replacementCost">Custo de reposição</option>
                  <option value="quantity">Quantidade</option>
                  <option value="retail">Preço de venda</option>
                </select>
              </label>
            </form>
            {!data.complete ? (
              <p className="muted">O detalhamento será exibido após a extração do recorte.</p>
            ) : data.products.length ? (
              <div className="table-wrap">
                <table className="report-table">
                  <thead>
                    <tr>
                      {[
                        'Código',
                        'Produto',
                        'Seção',
                        'Tipo e ajuste',
                        'Quantidade ajustada',
                        'Unidade',
                        'Valor sem imposto',
                        'Custo médio',
                        'Reposição',
                        'Preço de venda',
                      ].map((label) => (
                        <th
                          key={label}
                          scope="col"
                          className={
                            ['Produto', 'Seção', 'Tipo e ajuste', 'Unidade'].includes(label)
                              ? 'text-cell'
                              : undefined
                          }
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.products.map((row, i) => (
                      <tr key={[row.productId, row.sectionId, row.unit, row.code, i].join(':')}>
                        <td>
                          <button
                            className="text-button"
                            type="button"
                            onClick={() => {
                              const next = new URLSearchParams(search.toString());
                              next.delete('page');
                              next.delete('q');
                              next.set('product', row.productId);
                              writeReportFilters(next);
                            }}
                          >
                            {row.productId}
                          </button>
                        </td>
                        <th scope="row" className="product-cell">
                          {row.productName}
                        </th>
                        <td className="text-cell">
                          {me.sections.find((s) => s.id === row.sectionId)?.name ?? '—'}
                        </td>
                        <td className="text-cell">
                          {row.type === 'visible' ? 'Visível' : 'Invisível'} ({row.code})
                        </td>
                        <td>
                          {row.quantity === null
                            ? 'Indisponível'
                            : Number(row.quantity).toLocaleString('pt-BR', {
                                maximumFractionDigits: 6,
                              })}
                        </td>
                        <td className="text-cell">{row.unit ?? '—'}</td>
                        <td>{brl(row.withoutTax)}</td>
                        <td>{brl(row.averageCost)}</td>
                        <td>{brl(row.replacementCost)}</td>
                        <td>{brl(row.retail)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">Nenhum ajuste neste recorte.</p>
            )}
            {search.has('product') && (
              <button
                className="text-button"
                type="button"
                onClick={() => updateSearch('product', '')}
              >
                Limpar produto {search.get('product')}
              </button>
            )}
            {(page > 1 || data.hasNext) && (
              <div className="report-actions pagination">
                <Button
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => updateSearch('page', String(page - 1))}
                >
                  Anterior
                </Button>
                <span>Página {page}</span>
                <Button
                  variant="outline"
                  disabled={!data.hasNext}
                  onClick={() => updateSearch('page', String(page + 1))}
                >
                  Próxima
                </Button>
              </div>
            )}
          </section>
        </>
      ) : (
        <ReportFallback error={error}>Consultando quebras…</ReportFallback>
      )}
    </div>
  );
}
type LossValues = Omit<LossMeasure, 'name'>;
type LossMeasure = {
  name: string;
  sales: string | null;
  visible: Reading['visible'];
  invisible: Reading['invisible'];
};
function LossTable({ data, types }: { data: LossMeasure[]; types: readonly LossType[] }) {
  if (!data.length) return <p className="muted">Sem resultados para o recorte.</p>;
  return (
    <div className="table-wrap">
      <table className="report-table">
        <thead>
          <tr>
            <th scope="col">Recorte</th>
            <th scope="col">Vendas</th>
            {types.map(({ key, label }) => (
              <Fragment key={key}>
                <th scope="col">{label} (R$)</th>
                <th scope="col">{label} (%)</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              <td>{brl(row.sales)}</td>
              {types.map(({ key }) => (
                <Fragment key={key}>
                  <td>{brl(row[key].amount)}</td>
                  <td>{pct(row[key].rate)}</td>
                </Fragment>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LossStoreComparison({
  start,
  end,
  section,
  dark,
  types,
}: {
  start: string;
  end: string;
  section: string;
  dark: boolean;
  types: readonly LossType[];
}) {
  const params = useSearchParams();
  const store = storeIdsSafe(params.get('compare'));
  const from = params.get('compareStart') ?? start,
    to = params.get('compareEnd') ?? end;
  const comparison = useReport<Reading>(
    store
      ? withUrl(lossParams(params, from, to, store, params.get('compareSection') ?? section), {
          summary: 'yes',
        })
      : '',
    lossMissing,
  );
  if (!store) return null;
  const { data, error } = comparison;
  const chartType = types[0] ?? lossTypes[0];
  return (
    <ComparisonPanel>
      <p className="muted">{dateRange(from, to)}</p>
      {data ? (
        <>
          <CoverageNote missing={data.missingCount} error={error} />
          <AnalyticsChart
            axis="nominal"
            kind="column"
            categories={data.stores.map((row) => `Loja ${row.storeId}`)}
            series={[
              {
                name: chartType.name,
                values: data.stores.map((row) => row[chartType.key].amount),
              },
            ]}
            colors={data.stores.map((row) => storeColor(row.storeId))}
            parts="categories"
            unit="currency"
            dark={dark}
            description={`${chartType.name} por loja no período`}
            table={false}
          />
          <LossTable
            types={types}
            data={data.stores.map((row) => ({ ...row, name: 'Loja ' + row.storeId }))}
          />
        </>
      ) : (
        <ReportFallbackInline error={error}>Consultando lojas…</ReportFallbackInline>
      )}
    </ComparisonPanel>
  );
}

function LossPeriodComparison({
  store,
  section,
  types,
  dark,
}: {
  store: string;
  section: string;
  types: readonly LossType[];
  dark: boolean;
}) {
  const params = useSearchParams();
  const aStart = params.get('periodStart'),
    aEnd = params.get('periodEnd'),
    bStart = params.get('secondStart'),
    bEnd = params.get('secondEnd');
  const enabled = aStart && aEnd && bStart && bEnd;
  const compareStore = params.get('periodStores') ?? store,
    compareSection = params.get('periodSection') ?? section;
  const first = useReport<Reading>(
    enabled
      ? withUrl(lossParams(params, aStart, aEnd, compareStore, compareSection), { summary: 'yes' })
      : '',
    lossMissing,
  );
  const second = useReport<Reading>(
    enabled
      ? withUrl(lossParams(params, bStart, bEnd, compareStore, compareSection), { summary: 'yes' })
      : '',
    lossMissing,
  );
  if (!enabled) return null;
  const ofStore = (report: Reading, id: number) => report.stores.find((row) => row.storeId === id);
  const rows = (one?: LossValues, other?: LossValues): ComparisonRow[] => [
    ...types.flatMap(({ key, name }) => [
      {
        name,
        unit: 'currency' as const,
        first: one?.[key].amount ?? null,
        second: other?.[key].amount ?? null,
      },
      {
        name: `${name} sobre vendas`,
        unit: 'percentage' as const,
        first: one?.[key].rate ?? null,
        second: other?.[key].rate ?? null,
      },
    ]),
    {
      name: 'Vendas',
      unit: 'currency',
      first: one?.sales ?? null,
      second: other?.sales ?? null,
      tableOnly: true,
    },
  ];
  return (
    <ComparisonPanel period>
      {dayCount(aStart, aEnd) !== dayCount(bStart, bEnd) && (
        <p className="muted">Durações diferentes</p>
      )}
      {first.data && second.data ? (
        <>
          <CoverageNote
            missing={first.data.missingCount + second.data.missingCount}
            error={first.error || second.error}
          />
          <PeriodCharts
            key={compareStore}
            names={[dateRange(aStart, aEnd), dateRange(bStart, bEnd)]}
            rows={rows(first.data, second.data)}
            stores={storeRows(first.data.storeIds, (id) =>
              rows(ofStore(first.data!, id), ofStore(second.data!, id)),
            )}
            separate={compareStore.includes(',')}
            dark={dark}
          />
        </>
      ) : (
        <ReportFallbackInline error={first.error || second.error}>
          Consultando períodos…
        </ReportFallbackInline>
      )}
    </ComparisonPanel>
  );
}
