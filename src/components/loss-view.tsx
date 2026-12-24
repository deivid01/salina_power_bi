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
import { CoverageNote } from './coverage-note';
import { ChartMode, storeIdsSafe } from './sales-view';
import { AnalyticsChart } from './analytics-chart';
import { SalesChart } from './chart';
import { storeColor } from './chart-option';
import { PeriodCharts, storeRows, type ComparisonRow } from './period-comparison';
import { ReportFallback, ReportFallbackInline } from './ui/feedback';
import { useReport, type DemandRange } from './use-report';
import { Button } from './ui/button';
import { Col, Num } from './ui/table';
import { PanelTitle } from './ui/panel-title';
import { quantityValue } from './analytics-format';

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
              <PanelTitle title="Quebras no período">
                Quebra visível é a perda que a loja identificou e lançou com código de quebra.
                Quebra invisível é a diferença encontrada no inventário. As duas são valorizadas a
                custo de reposição. Percentual = quebra ÷ vendas do mesmo recorte.
              </PanelTitle>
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
              <PanelTitle title={accumulated ? 'Quebras acumuladas' : 'Quebras diárias'}>
                Custo de reposição dos ajustes de estoque lançados em cada dia, separado entre
                quebra visível e invisível. Um pico isolado de quebra invisível costuma ser o dia do
                inventário.
              </PanelTitle>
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
              <PanelTitle title="Quebras frente às metas da operação">
                Realizado = quebra ÷ vendas do período. A meta é o percentual máximo cadastrado para
                o mês. Realizado acima da meta indica quebra maior que a aceita.
              </PanelTitle>
              <div className="table-wrap">
                <table className="report-table">
                  <thead>
                    <tr>
                      <Col text>Loja</Col>
                      <Col text>Tipo</Col>
                      <Col>Realizado no período</Col>
                      <Col>Meta mensal</Col>
                    </tr>
                  </thead>
                  <tbody>
                    {data.targets.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">Loja {row.storeId}</th>
                        <td className="text-cell">
                          {row.type === 'visible' ? 'Visível' : 'Invisível'}
                        </td>
                        <Num>{pct(row.actual)}</Num>
                        <Num>{pct(row.target)}</Num>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <section className="panel">
            <div className="panel-heading">
              <PanelTitle title="Quebras por seção">
                Quebra de cada seção a custo de reposição e o percentual sobre as vendas da própria
                seção. Exemplo: R$ 300,00 de quebra em R$ 10.000,00 de vendas são 3,00%.
              </PanelTitle>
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
                data={data.sections
                  .map((s) => ({
                    ...s,
                    name:
                      me.sections.find((r) => r.id === s.sectionId)?.name ??
                      'Sem seção identificada',
                  }))
                  .sort((a, b) => total(b) - total(a))}
              />
            )}
          </section>
          <section className="panel">
            <div className="panel-heading">
              <PanelTitle title="Produtos com ajuste">
                Lista os ajustes de estoque por produto e código de ajuste. O sinal negativo indica
                saída. Valor sem imposto, custo médio e reposição multiplicam a quantidade pelo
                custo correspondente. O preço de venda usa o preço vigente na loja.
              </PanelTitle>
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
                      <Col text>Código</Col>
                      <Col text>Produto</Col>
                      <Col text>Tipo e ajuste</Col>
                      <Col>Quantidade ajustada</Col>
                      <Col unit="currency">Valor sem imposto</Col>
                      <Col unit="currency">Custo médio</Col>
                      <Col unit="currency">Reposição</Col>
                      <Col unit="currency">Preço de venda</Col>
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
                          <small>
                            {me.sections.find((s) => s.id === row.sectionId)?.name ??
                              'Sem seção identificada'}
                          </small>
                        </th>
                        <td className="text-cell">
                          {row.type === 'visible' ? 'Visível' : 'Invisível'} ({row.code})
                        </td>
                        <td>
                          {quantityValue(row.quantity)}{' '}
                          <span className="unit-mark">{row.unit}</span>
                        </td>
                        <Num>{brl(row.withoutTax)}</Num>
                        <Num>{brl(row.averageCost)}</Num>
                        <Num>{brl(row.replacementCost)}</Num>
                        <Num>{brl(row.retail)}</Num>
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
const total = (row: Pick<LossMeasure, 'visible' | 'invisible'>) =>
  Number(row.visible.amount ?? 0) + Number(row.invisible.amount ?? 0);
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
            <Col unit="currency">Vendas</Col>
            {types.map(({ key, label }) => (
              <Fragment key={key}>
                <Col unit="currency">{label}</Col>
                <Col>{label} sobre vendas</Col>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              <Num>{brl(row.sales)}</Num>
              {types.map(({ key }) => (
                <Fragment key={key}>
                  <Num>{brl(row[key].amount)}</Num>
                  <Num>{pct(row[key].rate)}</Num>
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
