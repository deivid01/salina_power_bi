'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { localDay } from '@/domain/sync-jobs';
import { dayCount } from '@/domain/sales-targets';
import { salesGiveawaySection } from '@/domain/financial';
import { storeIds } from '@/domain/filters';
import type { salesReport } from '@/server/sales';
import type { Me } from './types';
import { brl, pct } from './api';
import { CoverageNote } from './coverage-note';
import { SalesRefresh } from './sales-refresh';
import {
  ComparisonPanel,
  ReportToolbar,
  dateRange,
  reportRange,
  writeReportFilters,
} from './report-filters';
import { SalesChart } from './chart';
import { Metric } from './analytics-ui';
import { PeriodCharts, storeRows, type ComparisonRow } from './period-comparison';
import { SectionPerformance, type SectionMeasure } from './section-performance';
import { ReportFallback, ReportFallbackInline } from './ui/feedback';
import { useReport } from './use-report';
import { TargetProgressPanel } from './sales-target-panel';
import { Col, Num } from './ui/table';
import { PanelTitle } from './ui/panel-title';

export type SalesReport = Awaited<ReturnType<typeof salesReport>>;
type Reading = Omit<SalesReport, 'lastUpdate' | 'oldestUpdate' | 'lastCompleteExtraction'> & {
  lastUpdate: string | null;
};
export const salesMissing = (data: Reading) =>
  data.missingCount
    ? [{ start: data.start, end: data.end, storeIds: data.storeIds, commercial: true }]
    : [];
const kpis = [
  [
    'sales',
    'Vendas',
    'Soma do valor de cada item arredondado a centavos (VAL_TOTAL_PRODUTO) nas vendas de PDV, balcão e N.F. de cliente, sem cupons cancelados. A seção Brindes p/ Sorteio fica fora da apuração.',
  ],
  [
    'replacementCost',
    'Custo de reposição',
    'Soma da quantidade vendida × custo unitário de reposição gravado no item (VAL_CUSTO_REP). Ex.: 10 itens a R$ 6,00 resultam em R$ 60,00. Custo ausente impede publicar o total.',
  ],
  [
    'profit',
    'Lucro bruto',
    'Vendas − custo de reposição. Ex.: R$ 100,00 − R$ 60,00 = R$ 40,00 de lucro bruto comercial.',
  ],
  [
    'margin',
    'Margem bruta',
    'Lucro bruto ÷ vendas × 100. Ex.: R$ 40,00 ÷ R$ 100,00 = 40%. Corresponde ao Mark-Down do relatório ABC.',
  ],
  [
    'markup',
    'Markup',
    'É um indicador de rentabilidade comercial sobre o custo. Mostra quanto a venda gera de lucro bruto para cada R$ 100 de custo de reposição. O cálculo é lucro bruto ÷ custo de reposição × 100. Com R$ 40 de lucro bruto e R$ 60 de custo, o markup é de 66,67%.',
  ],
  [
    'markdown',
    'Markdown',
    'No Solidus, é a margem bruta sobre as vendas. Mostra quanto de cada R$ 100 vendidos fica como lucro bruto após o custo de reposição. O cálculo é lucro bruto ÷ vendas × 100. Com R$ 40 de lucro bruto e R$ 100 vendidos, o markdown é de 40%. O resultado líquido depende também de despesas e tributos.',
  ],
] as const;

const commercialUnit = (key: (typeof kpis)[number][0]) =>
  ['margin', 'markup', 'markdown'].includes(key) ? 'percentage' : 'currency';
export const commercialValue = (key: (typeof kpis)[number][0], value: string | null) =>
  commercialUnit(key) === 'percentage' ? pct(value) : brl(value);

type Commercial = Pick<Reading, (typeof kpis)[number][0]>;

function scopeUrl(start: string, end: string, store: string, section: string) {
  const params = new URLSearchParams({
    start,
    end,
    ...(store ? { store } : {}),
    ...(section ? { section } : {}),
  });
  return '/api/sales?' + params;
}

const showAccumulatedCharts = false;

export function ChartMode({
  accumulated,
  setAccumulated,
  label = 'Vendas',
}: {
  accumulated: boolean;
  setAccumulated: (value: boolean) => void;
  label?: string;
}) {
  if (!showAccumulatedCharts) return null;
  return (
    <div className="report-toggle">
      <button type="button" aria-pressed={!accumulated} onClick={() => setAccumulated(false)}>
        {label} diárias
      </button>
      <button type="button" aria-pressed={accumulated} onClick={() => setAccumulated(true)}>
        {label} acumuladas
      </button>
    </div>
  );
}

export function SalesView({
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
  const params = useSearchParams();
  const { start, end } = reportRange(params);
  const safeSection = me.sections.some(
    (s) => String(s.id) === section && s.id !== salesGiveawaySection,
  )
    ? section
    : '';
  const inspectSections = params.get('sections') === 'show';
  const [accumulated, setAccumulated] = useState(false);
  const scope = scopeUrl(start, end, store, safeSection);
  // Exibir ou ocultar seções muda a consulta, mas não o recorte: o resto da página permanece.
  const [revision, setRevision] = useState(0);
  const { data, error, refreshing, loaded } = useReport<Reading>(
    inspectSections ? scope + '&sections=show' : scope,
    salesMissing,
    revision,
    scope,
  );
  const sectionRows = useMemo(
    () =>
      data?.sections
        .map((row) => ({
          name: me.sections.find((s) => s.id === row.sectionId)?.name ?? 'Sem seção identificada',
          ...row,
        }))
        .sort((a, b) => Number(b.sales ?? 0) - Number(a.sales ?? 0)) ?? [],
    [data, me.sections],
  );
  const today = localDay();
  const title = start === today && end === today ? 'Vendas de hoje' : 'Vendas no período';
  const seriesId = store && !store.includes(',') ? Number(store) : 0;
  const seriesName = seriesId ? 'Loja ' + seriesId : store ? 'Lojas selecionadas' : 'Rede';
  return (
    <div className="reports">
      <ReportToolbar me={me} store={store} section={safeSection} />
      {data ? (
        <>
          <section className="panel sales-primary">
            <div className="panel-heading">
              <h2>{title}</h2>
              <SalesRefresh
                key={[data.start, data.end, data.storeIds].join()}
                start={data.start}
                end={data.end}
                storeIds={data.storeIds}
                missing={data.missingCount}
                update={data.lastUpdate}
                error={error}
                stale={loaded !== revision}
                onRead={() => setRevision((value) => value + 1)}
              />
            </div>
            <dl className="report-metrics">
              {kpis.map(([key, label, help]) => (
                <Metric
                  key={key}
                  lead={key === 'sales'}
                  label={label}
                  value={commercialValue(key, data[key])}
                  help={help}
                />
              ))}
            </dl>
          </section>
          <section className="panel report-trend">
            <div className="panel-heading">
              <PanelTitle title={accumulated ? 'Vendas acumuladas' : 'Vendas diárias'}>
                Vendas do PDV, do balcão e das notas fiscais de cliente em cada dia do período, sem
                cupons cancelados e sem a seção de brindes. O último dia pode estar em andamento.
              </PanelTitle>
              <ChartMode accumulated={accumulated} setAccumulated={setAccumulated} />
            </div>
            <SalesChart
              daily={data.daily.map((row) => ({
                date: row.date,
                storeId: seriesId,
                sales: accumulated ? row.accumulated : row.sales,
              }))}
              stores={[{ id: seriesId, name: seriesName }]}
              dark={dark}
              labels={{ [seriesId]: seriesName }}
              parts={accumulated ? undefined : 'categories'}
              description={
                accumulated
                  ? 'Vendas acumuladas desde o início do período'
                  : 'Valor das vendas em cada dia'
              }
            />
            <details>
              <summary>Valores por dia</summary>
              <div className="table-wrap">
                <table className="report-table">
                  <thead>
                    <tr>
                      <Col text>Data</Col>
                      <Col unit="currency">
                        {accumulated ? 'Vendas acumuladas' : 'Vendas diárias'}
                      </Col>
                    </tr>
                  </thead>
                  <tbody>
                    {data.daily.map((row) => (
                      <tr key={row.date}>
                        <th scope="row">{dateRange(row.date, row.date)}</th>
                        <Num>{brl(accumulated ? row.accumulated : row.sales)}</Num>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
          <SalesStoreComparison
            dark={dark}
            section={safeSection}
            start={start}
            end={end}
            revision={revision}
          />
          <SalesPeriodComparison
            store={store}
            section={safeSection}
            dark={dark}
            revision={revision}
          />
          <TargetProgressPanel
            month={end.slice(0, 7)}
            store={store}
            section={safeSection}
            dark={dark}
            compact
            revision={revision}
          />
          <section className="panel">
            <div className="panel-heading">
              <PanelTitle title="Desempenho por seção">
                Compara as seções pela medida escolhida. Lucro bruto = vendas − custo de reposição.
                Margem e markdown = lucro bruto ÷ vendas. Markup = lucro bruto ÷ custo de reposição.
              </PanelTitle>
              <button
                className="button button-outline"
                type="button"
                aria-expanded={inspectSections}
                onClick={() => {
                  const next = new URLSearchParams(params.toString());
                  if (inspectSections) next.delete('sections');
                  else next.set('sections', 'show');
                  writeReportFilters(next);
                }}
              >
                {inspectSections ? 'Ocultar seções' : 'Exibir seções'}
              </button>
            </div>
            {inspectSections &&
              (refreshing ? (
                <ReportFallbackInline error="">Consultando seções…</ReportFallbackInline>
              ) : (
                <SectionPerformance
                  rows={sectionRows}
                  measures={sectionMeasures}
                  dark={dark}
                  table={<CommercialTable rows={sectionRows} />}
                />
              ))}
          </section>
          <details className="panel">
            <summary>Exportar vendas</summary>
            <div className="report-actions">
              {['csv', 'xlsx'].map((format) => (
                <Link
                  key={format}
                  className="button button-outline"
                  href={
                    '/api/export?' +
                    new URLSearchParams({
                      start,
                      end,
                      store,
                      section: safeSection,
                      format,
                      basis: 'solidus',
                    })
                  }
                >
                  {format === 'csv' ? 'CSV' : 'Excel'}
                </Link>
              ))}
            </div>
          </details>
        </>
      ) : (
        <ReportFallback error={error}>Consultando vendas…</ReportFallback>
      )}
    </div>
  );
}

type CommercialRow = { name: string } & Pick<
  Reading,
  'sales' | 'replacementCost' | 'profit' | 'margin' | 'markup' | 'markdown'
>;
const sectionMeasures: SectionMeasure<CommercialRow>[] = kpis.map(([key, name]) => ({
  key,
  name,
  unit: commercialUnit(key),
  value: (row) => row[key],
  additive: commercialUnit(key) === 'currency',
}));
function CommercialTable({ rows }: { rows: CommercialRow[] }) {
  if (!rows.length) return <p className="muted">Sem resultados para o recorte.</p>;
  return (
    <div className="table-wrap">
      <table className="report-table">
        <thead>
          <tr>
            <th scope="col">Recorte</th>
            {kpis.map(([key, label]) => (
              <Col key={key} unit={commercialUnit(key)}>
                {label}
              </Col>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              {kpis.map(([key]) => (
                <Num key={key}>{commercialValue(key, row[key])}</Num>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SalesStoreComparison({
  dark,
  section,
  start,
  end,
  revision,
}: {
  dark: boolean;
  section: string;
  start: string;
  end: string;
  revision: number;
}) {
  const params = useSearchParams();
  const raw = params.get('compare');
  const comparison = storeIdsSafe(raw);
  const from = params.get('compareStart') ?? start,
    to = params.get('compareEnd') ?? end;
  const { data, error } = useReport<Reading>(
    comparison ? scopeUrl(from, to, comparison, params.get('compareSection') ?? section) : '',
    salesMissing,
    revision,
  );
  const [accumulated, setAccumulated] = useState(false);
  if (!comparison) return null;
  return (
    <ComparisonPanel>
      <p className="muted">{dateRange(from, to)}</p>
      {data ? (
        <>
          <CoverageNote missing={data.missingCount} error={error} />
          <ChartMode accumulated={accumulated} setAccumulated={setAccumulated} />
          <SalesChart
            dark={dark}
            stores={data.stores.map((s) => ({ id: s.storeId, name: 'Loja ' + s.storeId }))}
            daily={data.stores.flatMap((row) =>
              row.daily.map((point) => ({
                date: point.date,
                storeId: row.storeId,
                sales: accumulated ? point.accumulated : point.sales,
              })),
            )}
            description={accumulated ? 'Vendas acumuladas por loja' : 'Vendas diárias por loja'}
            parts={accumulated ? undefined : 'series'}
          />
          <CommercialTable
            rows={data.stores.map((row) => ({ ...row, name: 'Loja ' + row.storeId }))}
          />
        </>
      ) : (
        <ReportFallbackInline error={error}>Consultando lojas…</ReportFallbackInline>
      )}
    </ComparisonPanel>
  );
}

export function storeIdsSafe(raw: string | null) {
  if (raw === 'all') return '1,3,4,5';
  try {
    const ids = storeIds(raw);
    return ids && ids.length >= 2 ? ids.join(',') : '';
  } catch {
    return '';
  }
}

function SalesPeriodComparison({
  store,
  section,
  dark,
  revision,
}: {
  store: string;
  section: string;
  dark: boolean;
  revision: number;
}) {
  const params = useSearchParams();
  const aStart = params.get('periodStart'),
    aEnd = params.get('periodEnd');
  const bStart = params.get('secondStart'),
    bEnd = params.get('secondEnd');
  const active = aStart && aEnd && bStart && bEnd;
  const compareStore = params.get('periodStores') ?? store,
    compareSection = params.get('periodSection') ?? section;
  const first = useReport<Reading>(
    active ? scopeUrl(aStart, aEnd, compareStore, compareSection) : '',
    salesMissing,
    revision,
  );
  const second = useReport<Reading>(
    active ? scopeUrl(bStart, bEnd, compareStore, compareSection) : '',
    salesMissing,
    revision,
  );
  if (!active) return null;
  const a = first.data,
    b = second.data;
  const ofStore = (report: Reading, id: number) => report.stores.find((row) => row.storeId === id);
  const rows = (one?: Commercial, other?: Commercial) =>
    kpis.map(([key, name]) => ({
      name,
      unit: commercialUnit(key),
      first: one?.[key] ?? null,
      second: other?.[key] ?? null,
    })) satisfies ComparisonRow[];
  return (
    <ComparisonPanel period>
      <p className="muted">
        {dateRange(aStart, aEnd)} · {dateRange(bStart, bEnd)}
        {dayCount(aStart, aEnd) !== dayCount(bStart, bEnd) && ' · Durações diferentes'}
      </p>
      {a && b ? (
        <>
          <CoverageNote
            missing={a.missingCount + b.missingCount}
            error={first.error || second.error}
          />
          <PeriodCharts
            key={compareStore}
            names={[dateRange(aStart, aEnd), dateRange(bStart, bEnd)]}
            rows={rows(a, b)}
            stores={storeRows(a.storeIds, (id) => rows(ofStore(a, id), ofStore(b, id)))}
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
