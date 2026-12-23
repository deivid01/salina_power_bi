'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { localDay } from '@/domain/sync-jobs';
import type { turnoverReport } from '@/server/turnover';
import type { Me } from './types';
import { brl } from './api';
import { AnalyticsChart } from './analytics-chart';
import { PeriodCharts, comparisonRows, storeRows } from './period-comparison';
import { dayValue, monthLabel, quantityValue, ratioValue, type Unit } from './analytics-format';
import {
  DataStatus,
  MeasureTable,
  NegativeStockNotice,
  Metric,
  TargetTable,
  missingRanges,
  periodName,
  type Measure,
  type Serialized,
} from './analytics-ui';
import {
  ComparisonPanel,
  ReportToolbar,
  brazilianDay,
  dateRange,
  previousMonth,
  reportRange,
  writeReportFilters,
} from './report-filters';
import { storeIdsSafe } from './sales-view';
import { Button } from './ui/button';
import { ReportFallback, ReportFallbackInline } from './ui/feedback';
import { useReport } from './use-report';
import { Num, UnitMark } from './ui/table';
import { PanelTitle } from './ui/panel-title';

type Reading = Serialized<Awaited<ReturnType<typeof turnoverReport>>>;
type Values = Pick<
  NonNullable<Reading['network']>,
  'turnover' | 'stockDays' | 'stock' | 'closing' | 'cogs'
>;
const measures: Measure<Values>[] = [
  { name: 'Giro', unit: 'ratio', value: (row) => row.turnover },
  { name: 'Tempo médio', unit: 'days', value: (row) => row.stockDays },
  { name: 'Estoque médio', unit: 'currency', value: (row) => row.stock },
  { name: 'Estoque atual', unit: 'currency', value: (row) => row.closing },
  { name: 'CMV', unit: 'currency', value: (row) => row.cogs },
];
const compared = measures.filter((row) => row.name !== 'Estoque atual');
const scopeKeys = ['group', 'subgroup', 'q', 'situation', 'sort', 'direction', 'page'];
const evolutionMeasures: {
  key: keyof Values & ('turnover' | 'stockDays' | 'stock' | 'cogs');
  name: string;
  unit: Unit;
}[] = [
  { key: 'turnover', name: 'Giro', unit: 'ratio' },
  { key: 'stockDays', name: 'Tempo médio', unit: 'days' },
  { key: 'stock', name: 'Estoque médio', unit: 'currency' },
  { key: 'cogs', name: 'CMV', unit: 'currency' },
];
function url(params: Record<string, string>) {
  return '/api/turnover?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v));
}

export function TurnoverView({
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
  const range = previousMonth();
  const { start, end } = reportRange(search, range);
  const scope = { start, end, store, section };
  const details = Object.fromEntries(scopeKeys.map((key) => [key, search.get(key) ?? '']));
  const { data, error, refreshing } = useReport<Reading>(
    url({ ...scope, ...details }),
    missingRanges,
    0,
    url(scope),
  );
  const [measure, setMeasure] = useState(evolutionMeasures[0]);
  const update = (values: Record<string, string>) => {
    const next = new URLSearchParams(search.toString());
    if (!('page' in values)) next.delete('page');
    for (const [key, value] of Object.entries(values))
      if (value) next.set(key, value);
      else next.delete(key);
    writeReportFilters(next);
  };
  const sectionName = (id: number) =>
    id === 0 ? 'Toda a loja' : (me.sections.find((row) => row.id === id)?.name ?? `Seção ${id}`);
  const evolution = useMemo(
    () => ({
      categories: data?.months.map((month) => monthLabel(month.start)) ?? [],
      series: [
        {
          name: measure.name,
          values: data?.months.map((month) => month.measures?.[measure.key] ?? null) ?? [],
        },
      ],
    }),
    [data, measure],
  );
  const network = data?.network;
  return (
    <div className="reports" aria-busy={refreshing}>
      <ReportToolbar me={me} store={store} section={section} range={range} resetKeys={scopeKeys} />
      {!data ? (
        <ReportFallback error={error}>Consultando o giro…</ReportFallback>
      ) : (
        <>
          <section className="panel sales-primary">
            <div className="panel-heading">
              <h2>{section ? sectionName(Number(section)) : 'Giro no período'}</h2>
              <DataStatus {...data} update={data.lastUpdate} error={error} />
            </div>
            {network && data.period ? (
              <>
                <dl className="report-metrics">
                  <Metric
                    lead
                    label="Giro"
                    value={ratioValue(network.turnover)}
                    help="CMV ÷ estoque médio. Indica quantas vezes o estoque médio foi vendido no período."
                  />
                  <Metric
                    label="Tempo médio"
                    value={dayValue(network.stockDays)}
                    help={`${data.period.days} dias do período ÷ giro.`}
                  />
                  <Metric
                    label="Estoque médio"
                    value={brl(network.stock)}
                    help="Média dos saldos de fechamento de cada dia, a custo médio."
                  />
                  <Metric
                    label="Estoque atual"
                    value={brl(data.closing)}
                    help="Saldo do último dia fechado no ERP, a custo médio, independente do período filtrado."
                    detail={data.closingDay && brazilianDay(data.closingDay)}
                  />
                  <Metric
                    label="CMV"
                    value={brl(network.cogs)}
                    help="Quantidade vendida × custo médio, no PDV, no balcão e nas notas fiscais de cliente. Transferências entre lojas não são vendas."
                  />
                </dl>
                <NegativeStockNotice data={network} days={data.period.days} />
              </>
            ) : (
              <p className="muted">O giro exige o saldo diário completo das lojas do recorte.</p>
            )}
          </section>
          <TurnoverStoreComparison scope={scope} />
          <TurnoverPeriodComparison store={store} section={section} dark={dark} />
          {network && (
            <>
              <section className="panel">
                <div className="panel-heading">
                  <PanelTitle title="Evolução mensal">
                    Mostra a medida escolhida mês a mês, nos últimos 12 meses. Giro maior ou tempo
                    médio menor indica que a mercadoria fica menos tempo parada.
                  </PanelTitle>
                  <div className="report-toggle" role="group" aria-label="Medida da evolução">
                    {evolutionMeasures.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={measure.key === item.key}
                        onClick={() => setMeasure(item)}
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                </div>
                <AnalyticsChart
                  {...evolution}
                  unit={measure.unit}
                  dark={dark}
                  description={`${measure.name} em 12 meses`}
                />
              </section>
              {data.stores.length > 1 && (
                <section className="panel">
                  <PanelTitle title="Giro por loja">
                    Giro = CMV ÷ estoque médio de cada loja. Exemplo: CMV de R$ 200.000,00 e estoque
                    médio de R$ 100.000,00 dão giro 2, ou seja, o estoque foi vendido duas vezes no
                    período.
                  </PanelTitle>
                  <MeasureTable
                    measures={measures}
                    columns={[
                      { name: 'Consolidado', data: network },
                      ...data.stores.map((row) => ({ name: `Loja ${row.storeId}`, data: row })),
                    ]}
                  />
                </section>
              )}
              {section ? (
                <RotationTable
                  title={search.has('group') ? 'Giro por subgrupo' : 'Giro por grupo'}
                  rows={data.groups.map((row) => ({
                    ...row,
                    selected: String(row.id) === search.get('subgroup'),
                  }))}
                  onSelect={(id) =>
                    update(
                      search.has('group')
                        ? { subgroup: search.get('subgroup') === String(id) ? '' : String(id) }
                        : { group: String(id) },
                    )
                  }
                  back={
                    search.has('group')
                      ? {
                          label: 'Voltar aos grupos',
                          run: () => update({ group: '', subgroup: '' }),
                        }
                      : { label: 'Voltar às seções', run: () => update({ section: '' }) }
                  }
                  note={data.detail?.exact === false ? data.detail : undefined}
                />
              ) : (
                <RotationTable
                  title="Giro por seção"
                  rows={data.sections.map((row) => ({
                    ...row,
                    id: row.sectionId,
                    name: sectionName(row.sectionId),
                  }))}
                  onSelect={(id) => update({ section: String(id) })}
                />
              )}
              <TargetTable
                rows={data.targets}
                unit={(row) =>
                  data.targets.find((item) => item.id === row.id)?.kind === 'stock_turnover'
                    ? 'ratio'
                    : 'days'
                }
                scope={(row) =>
                  sectionName(data.targets.find((item) => item.id === row.id)?.sectionId ?? 0)
                }
              />
              <ProductTable
                data={data}
                details={details}
                exportUrl={url({ ...scope, ...details, page: '', format: 'xlsx' })}
                update={update}
                sectionName={sectionName}
              />
              <details className="panel">
                <summary>Como os valores são apurados</summary>
                <ul className="criteria">
                  <li>
                    Entram as seções de mercadorias e matéria-prima. Imobilizado, material de
                    consumo e comodato ficam fora.
                  </li>
                  <li>
                    O estoque médio inclui saldos negativos registrados no ERP, com média de{' '}
                    {brl(network.negativeStock)}. Itens com estoque médio zero ou negativo ficam com
                    giro indefinido.
                  </li>
                  <li>
                    Vendas de {brl(network.salesWithoutCost)} estavam sem custo médio no ERP e
                    entram no CMV com custo zero.
                  </li>
                  <li>
                    Matéria-prima e carcaças são consumidas na produção, e não vendidas diretamente.
                    O giro delas aparece próximo de zero e não indica mercadoria parada.
                  </li>
                  <li>
                    A última venda é a data da venda mais recente do item. Ela não informa há quanto
                    tempo a mercadoria está no estoque.
                  </li>
                  <li>
                    A meta de giro é mensal. O giro do período é proporcional aos dias do mês antes
                    da comparação.{' '}
                    <Link className="text-button" href="/metas?cadastro=operacionais">
                      Editar metas de giro
                    </Link>
                  </li>
                </ul>
              </details>
            </>
          )}
        </>
      )}
    </div>
  );
}

type RotationRow = Values & { id: number; name: string; share?: string | null; selected?: boolean };
const rotationColumns = [
  ['Giro', 'turnover', 'ratio'],
  ['Tempo médio', 'stockDays', 'days'],
  ['Estoque médio', 'stock', 'currency'],
  ['Estoque atual', 'closing', 'currency'],
  ['CMV', 'cogs', 'currency'],
] as const;
function RotationTable({
  title,
  rows,
  onSelect,
  back,
  note,
}: {
  title: string;
  rows: RotationRow[];
  onSelect: (id: number) => void;
  back?: { label: string; run: () => void };
  note?: { start: string; end: string };
}) {
  const [sort, setSort] = useState<{ key: (typeof rotationColumns)[number][1]; down: boolean }>({
    key: 'stock',
    down: true,
  });
  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [a[sort.key], b[sort.key]];
    if (x === null || y === null) return x === y ? a.id - b.id : x === null ? 1 : -1;
    return (sort.down ? Number(y) - Number(x) : Number(x) - Number(y)) || a.id - b.id;
  });
  return (
    <section className="panel">
      <div className="panel-heading">
        <PanelTitle title={title}>
          Giro = CMV ÷ estoque médio. Tempo médio = dias do período ÷ giro. Estoque atual é o saldo
          do último dia fechado. Clique no nome para ver o nível abaixo e no título da coluna para
          ordenar.
        </PanelTitle>
        {back && (
          <button type="button" className="text-button" onClick={back.run}>
            {back.label}
          </button>
        )}
      </div>
      {note && <p className="muted">Meses inteiros de {dateRange(note.start, note.end)}.</p>}
      <div className="table-wrap">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">Nome</th>
              {rotationColumns.map(([label, key, unit]) => (
                <th
                  key={key}
                  scope="col"
                  aria-sort={sort.key !== key ? 'none' : sort.down ? 'descending' : 'ascending'}
                >
                  <button
                    type="button"
                    className="sort-button"
                    onClick={() => setSort({ key, down: sort.key === key ? !sort.down : true })}
                  >
                    {label}
                    <UnitMark unit={unit} />
                    {sort.key === key ? (sort.down ? ' ↓' : ' ↑') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={row.id} aria-selected={row.selected}>
                <th scope="row">
                  <button type="button" className="text-button" onClick={() => onSelect(row.id)}>
                    {row.name}
                  </button>
                </th>
                <Num>{ratioValue(row.turnover)}</Num>
                <Num>{dayValue(row.stockDays)}</Num>
                <Num>{brl(row.stock)}</Num>
                <Num>{brl(row.closing)}</Num>
                <Num>{brl(row.cogs)}</Num>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const productColumns = [
  ['Estoque atual', 'stock', undefined],
  ['Estoque médio', 'average', undefined],
  ['Vendido', 'sold', undefined],
  ['CMV', 'cogs', 'currency'],
  ['Giro', 'turnover', undefined],
  ['Tempo médio', 'days', 'days'],
  ['Cobertura', 'coverage', 'days'],
  ['Última venda', 'lastSale', undefined],
] as const;
function ProductTable({
  data,
  details,
  exportUrl,
  update,
  sectionName,
}: {
  data: Reading;
  details: Record<string, string>;
  exportUrl: string;
  update: (values: Record<string, string>) => void;
  sectionName: (id: number) => string;
}) {
  if (!data.detail) return null;
  const page = Number(details.page || 1);
  const pages = Math.max(1, Math.ceil(data.total / 25));
  const sort = details.sort || 'stock';
  const down = details.direction !== 'asc';
  const header = (label: string, key: string, unit?: Unit) => (
    <button
      type="button"
      className="sort-button"
      onClick={() => update({ sort: key, direction: sort === key && down ? 'asc' : 'desc' })}
    >
      {label}
      <UnitMark unit={unit} />
      {sort === key ? (down ? ' ↓' : ' ↑') : ''}
    </button>
  );
  const since = (day: string) => {
    const days = Math.round((Date.parse(localDay()) - Date.parse(day)) / 86400000);
    return days <= 0 ? 'hoje' : days === 1 ? 'ontem' : `há ${days.toLocaleString('pt-BR')} dias`;
  };
  return (
    <section className="panel">
      <div className="panel-heading">
        <PanelTitle title="Produtos">
          Estoque atual é o saldo do último dia fechado e estoque médio, a média dos saldos diários,
          os dois a custo médio. Tempo médio indica quantos dias o estoque leva para ser vendido.
          Cobertura = estoque atual ÷ venda média por dia: mostra por quantos dias ele dura no ritmo
          do período.
        </PanelTitle>
        <a className="button button-outline" href={exportUrl}>
          Exportar Excel
        </a>
      </div>
      <form
        className="report-actions"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          update({
            q: String(form.get('q') ?? '').trim(),
            situation: String(form.get('situation')),
          });
        }}
      >
        <label>
          Buscar produto
          <input
            key={details.q}
            type="search"
            name="q"
            maxLength={100}
            defaultValue={details.q}
            placeholder="Código ou descrição"
          />
        </label>
        <label>
          Situação
          <select key={details.situation} name="situation" defaultValue={details.situation}>
            <option value="">Todos os produtos</option>
            <option value="sold">Com venda no período</option>
            <option value="idle">Com estoque e sem venda</option>
            <option value="negative">Com estoque negativo</option>
          </select>
        </label>
        <Button variant="outline" type="submit">
          Aplicar
        </Button>
      </form>
      <p className="muted">
        {data.total.toLocaleString('pt-BR')} produtos · meses inteiros de{' '}
        {dateRange(data.detail.start, data.detail.end)} · estoque atual em{' '}
        {data.closingDay && brazilianDay(data.closingDay)}
      </p>
      {data.products.length ? (
        <div className="table-wrap">
          <table className="report-table product-table">
            <thead>
              <tr>
                <th
                  scope="col"
                  aria-sort={sort !== 'name' ? 'none' : down ? 'descending' : 'ascending'}
                >
                  {header('Produto', 'name')}
                </th>
                {productColumns.map(([label, key, unit]) => (
                  <th
                    key={label}
                    scope="col"
                    aria-sort={sort !== key ? 'none' : down ? 'descending' : 'ascending'}
                  >
                    {header(label, key, unit)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.products.map((row) => (
                <tr key={row.productId}>
                  <th scope="row">
                    {row.productName}
                    <small>
                      {row.productId} · {sectionName(row.sectionId)}
                    </small>
                  </th>
                  <td>
                    {quantityValue(row.closingQuantity)}{' '}
                    <span className="unit-mark">{row.unit}</span>
                    <small>{brl(row.closingValue)}</small>
                  </td>
                  <td>
                    {quantityValue(row.averageQuantity)}{' '}
                    <span className="unit-mark">{row.unit}</span>
                    <small>{brl(row.averageValue)}</small>
                  </td>
                  <td>
                    {quantityValue(row.soldQuantity)} <span className="unit-mark">{row.unit}</span>
                  </td>
                  <Num>{brl(row.cogs)}</Num>
                  <Num>{ratioValue(row.turnover)}</Num>
                  <Num>{dayValue(row.stockDays)}</Num>
                  <Num>{dayValue(row.coverageDays)}</Num>
                  <td>
                    {row.lastSale ? (
                      <>
                        {brazilianDay(row.lastSale)}
                        <small>{since(row.lastSale)}</small>
                      </>
                    ) : (
                      'Sem registro'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">Nenhum produto para os filtros selecionados.</p>
      )}
      {pages > 1 && (
        <div className="report-actions pagination">
          <Button
            variant="outline"
            disabled={page <= 1}
            onClick={() => update({ page: String(page - 1) })}
          >
            Anterior
          </Button>
          <span>
            Página {page} de {pages.toLocaleString('pt-BR')}
          </span>
          <Button
            variant="outline"
            disabled={page >= pages}
            onClick={() => update({ page: String(page + 1) })}
          >
            Próxima
          </Button>
        </div>
      )}
    </section>
  );
}

function TurnoverStoreComparison({
  scope,
}: {
  scope: { start: string; end: string; section: string };
}) {
  const params = useSearchParams();
  const store = storeIdsSafe(params.get('compare'));
  const start = params.get('compareStart') ?? scope.start;
  const end = params.get('compareEnd') ?? scope.end;
  const section = params.get('compareSection') ?? scope.section;
  const { data, error } = useReport<Reading>(
    store ? url({ start, end, store, section }) : '',
    missingRanges,
  );
  if (!store) return null;
  return (
    <ComparisonPanel>
      <p className="muted">{dateRange(start, end)}</p>
      {data ? (
        <>
          <DataStatus {...data} error={error} />
          <MeasureTable
            measures={measures}
            columns={
              data.stores.length
                ? data.stores.map((row) => ({ name: `Loja ${row.storeId}`, data: row }))
                : data.storeIds.map((id) => ({ name: `Loja ${id}`, data: null }))
            }
          />
        </>
      ) : (
        <ReportFallbackInline error={error}>Consultando lojas…</ReportFallbackInline>
      )}
    </ComparisonPanel>
  );
}

function TurnoverPeriodComparison({
  store,
  section,
  dark,
}: {
  store: string;
  section: string;
  dark: boolean;
}) {
  const params = useSearchParams();
  const [aStart, aEnd, bStart, bEnd] = ['periodStart', 'periodEnd', 'secondStart', 'secondEnd'].map(
    (key) => params.get(key),
  );
  const enabled = aStart && aEnd && bStart && bEnd;
  const scope = {
    store: params.get('periodStores') ?? store,
    section: params.get('periodSection') ?? section,
  };
  const first = useReport<Reading>(
    enabled ? url({ start: aStart, end: aEnd, ...scope }) : '',
    missingRanges,
  );
  const second = useReport<Reading>(
    enabled ? url({ start: bStart, end: bEnd, ...scope }) : '',
    missingRanges,
  );
  if (!enabled) return null;
  const [a, b] = [first.data, second.data];
  return (
    <ComparisonPanel period>
      {a && b ? (
        <>
          <DataStatus missing={[...a.missing, ...b.missing]} error={first.error || second.error} />
          {a.period && b.period && a.period.days !== b.period.days && (
            <p className="muted">
              Os períodos têm {a.period.days} e {b.period.days} dias. Compare o tempo médio; o giro
              e o CMV acumulam durações diferentes.
            </p>
          )}
          <PeriodCharts
            key={scope.store}
            names={[periodName(a.period ?? a.requested), periodName(b.period ?? b.requested)]}
            rows={comparisonRows(compared, a.network, b.network)}
            stores={storeRows(a.storeIds, (id) =>
              comparisonRows(
                compared,
                a.stores.find((row) => row.storeId === id) ?? null,
                b.stores.find((row) => row.storeId === id) ?? null,
              ),
            )}
            separate={scope.store.includes(',')}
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
