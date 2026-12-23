'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowUp, Download, Filter, Minus, RotateCcw, X } from 'lucide-react';
import { salesGiveawaySection, sumComplete } from '@/domain/financial';
import { localDay } from '@/domain/sync-jobs';
import { monthWindow } from '@/domain/sales-targets';
import { shiftMonth } from '@/domain/finance';
import { reportPeriodInput } from '@/domain/validation';
import type { HorizontalKey, horizontalReport } from '@/server/horizontal';
import type { Me } from './types';
import { pct } from './api';
import { AnalyticsChart } from './analytics-chart';
import { formatUnit, monthLabel, pointValue, ratioValue, signed } from './analytics-format';
import { DataStatus, missingRanges, periodName, type Serialized } from './analytics-ui';
import {
  PeriodPresets,
  SearchSelect,
  dateRange,
  previousMonth,
  reportRange,
  writeReportFilters,
} from './report-filters';
import { Button } from './ui/button';
import { ReportFallback } from './ui/feedback';
import { useReport } from './use-report';
import { Col, Num, UnitMark } from './ui/table';
import { PanelTitle } from './ui/panel-title';

type Reading = Serialized<Awaited<ReturnType<typeof horizontalReport>>>;
type Row = Reading['indicators'][number];
const definitions: Record<HorizontalKey, string> = {
  sales: 'Vendas do PDV, do balcão e das notas fiscais de cliente, sem a seção de brindes.',
  purchases: 'Títulos de mercadorias pela entrada da nota, menos devoluções a fornecedores.',
  cogs: 'Quantidade vendida × custo médio, nas seções de mercadorias e matéria-prima.',
  profit: 'Vendas − custo de reposição, o mesmo critério do painel de vendas.',
  margin: 'Lucro bruto comercial ÷ vendas. A variação é medida em pontos percentuais.',
  netIncome: 'Resultado contábil do ERP em meses inteiros. Valor provisório, somente para a rede.',
  expenses:
    'Despesas operacionais contábeis, sem despesas financeiras, em meses inteiros e somente para a rede.',
  visibleLoss: 'Ajustes de quebra visível a custo de reposição.',
  invisibleLoss: 'Ajustes de inventário a custo de reposição.',
  stock: 'Média dos saldos diários a custo médio.',
  turnover: 'CMV ÷ estoque médio.',
  financial: 'Estocagem + recebimento − pagamento.',
};
const byDimension: HorizontalKey[] = [
  'sales',
  'cogs',
  'profit',
  'margin',
  'visibleLoss',
  'invisibleLoss',
  'stock',
  'turnover',
];
// Margem e giro não se somam entre lojas ou seções.
const additive: HorizontalKey[] = byDimension.filter(
  (key) => key !== 'margin' && key !== 'turnover',
);

export function HorizontalView({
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
  const { start, end } = reportRange(search, previousMonth());
  const fallback = monthWindow(shiftMonth(start.slice(0, 7), -1));
  const requested = {
    start: search.get('baseStart') ?? fallback.start,
    end: search.get('baseEnd') ?? fallback.end,
  };
  const base =
    reportPeriodInput.safeParse(requested).success && requested.end <= localDay()
      ? requested
      : fallback;
  const params = new URLSearchParams({
    start,
    end,
    baseStart: base.start,
    baseEnd: base.end,
    ...(store ? { store } : {}),
    ...(section ? { section } : {}),
  });
  const { data, error } = useReport<Reading>('/api/horizontal?' + params, missingRanges);
  const [selected, setSelected] = useState<HorizontalKey>('sales');
  const indicator = data?.indicators.find((row) => row.key === selected);
  const names = data
    ? [periodName(data.base), periodName(data.comparison)]
    : ['Base', 'Comparação'];
  const [baseName, comparisonName] = names;
  const money = useMemo(
    () =>
      data?.indicators.filter(
        (row) => row.unit === 'currency' && row.base !== null && row.comparison !== null,
      ) ?? [],
    [data],
  );
  const sideBySide = useMemo(
    () => ({
      categories: money.map((row) => row.name),
      series: [
        { name: baseName, values: money.map((row) => row.base), muted: true },
        { name: comparisonName, values: money.map((row) => row.comparison), color: 0 },
      ],
    }),
    [money, baseName, comparisonName],
  );
  const history = useMemo(
    () => ({
      categories: data?.history.map((row) => monthLabel(row.start)) ?? [],
      series: [
        {
          name: indicator?.name ?? '',
          values: data?.history.map((row) => row.values[selected]) ?? [],
        },
      ],
    }),
    [data, selected, indicator],
  );
  return (
    <div className="reports">
      <HorizontalFilters
        key={params.toString()}
        me={me}
        store={store}
        section={section}
        base={base}
        comparison={{ start, end }}
        exportUrl={data ? `/api/horizontal?${params}&format=xlsx` : ''}
      />
      {!data ? (
        <ReportFallback error={error}>Consultando os períodos…</ReportFallback>
      ) : (
        <>
          <section className="panel sales-primary">
            <div className="panel-heading">
              <PanelTitle title={`${comparisonName} sobre ${baseName}`}>
                Variação = (comparação − base) ÷ base. Percentuais, como a margem, variam em pontos
                percentuais. Base 100 trata o período base como 100: 108 significa aumento de 8%.
                Com base zero ou negativa, a variação em percentual não é calculada.
              </PanelTitle>
              <DataStatus missing={data.missing} update={data.lastUpdate} error={error} />
            </div>
            <PeriodWarnings data={data} />
            <div className="table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th scope="col">Indicador</th>
                    <th scope="col">Base</th>
                    <th scope="col">Comparação</th>
                    <th scope="col">Variação absoluta</th>
                    <th scope="col">Variação</th>
                    <th scope="col">Base 100</th>
                    <th scope="col">Tendência</th>
                  </tr>
                </thead>
                <tbody>
                  {data.indicators.map((row) => (
                    <tr key={row.key}>
                      <th scope="row" title={definitions[row.key]}>
                        {row.name}
                        <UnitMark unit={row.unit} />
                      </th>
                      <Num>{row.base === null ? '—' : formatUnit(row.unit, row.base)}</Num>
                      <Num>
                        {row.comparison === null ? '—' : formatUnit(row.unit, row.comparison)}
                      </Num>
                      <Num>
                        {row.points !== null
                          ? signed('points', row.points)
                          : row.absolute === null
                            ? '—'
                            : signed(row.unit, row.absolute)}
                      </Num>
                      <td>
                        {row.percentage !== null ? (
                          signed('percentage', row.percentage)
                        ) : (
                          <span className="muted">{row.points !== null ? '—' : row.reason}</span>
                        )}
                      </td>
                      <td>{row.index === null ? '—' : ratioValue(row.index)}</td>
                      <td>
                        <Trend row={row} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {money.length > 0 && (
            <section className="panel">
              <PanelTitle title="Valores lado a lado">
                Compara, em reais, os indicadores dos dois períodos. A barra cinza é o período base
                e a azul, o período de comparação.
              </PanelTitle>
              <AnalyticsChart
                {...sideBySide}
                axis="nominal"
                kind="bar"
                unit="currency"
                dark={dark}
                description="Indicadores em reais nos dois períodos"
              />
            </section>
          )}
          <section className="panel">
            <div className="panel-heading">
              <PanelTitle title="Histórico, seções e lojas">
                Detalha o indicador escolhido ao lado: a evolução em 12 meses, a comparação por loja
                e, para parte dos indicadores, por seção.
              </PanelTitle>
              <label className="table-search">
                Indicador
                <select
                  value={selected}
                  onChange={(event) => setSelected(event.target.value as HorizontalKey)}
                >
                  {data.indicators.map((row) => (
                    <option key={row.key} value={row.key}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="muted">{definitions[selected]}</p>
            <h3>Evolução mensal</h3>
            <AnalyticsChart
              {...history}
              unit={indicator?.unit ?? 'currency'}
              dark={dark}
              description={`${indicator?.name} em 12 meses`}
            />
            {data.stores.length > 1 && (
              <Breakdown
                title="Por loja"
                rows={data.stores.map((row) => ({ ...row, name: `Loja ${row.id}` }))}
                selected={selected}
                names={names}
                dark={dark}
              />
            )}
            {!section && byDimension.includes(selected) && (
              <Breakdown
                title="Por seção"
                rows={data.sections.map((row) => ({
                  ...row,
                  name:
                    me.sections.find((item) => item.id === row.id)?.name ??
                    'Sem seção identificada',
                }))}
                selected={selected}
                names={names}
                dark={dark}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Trend({ row }: { row: Pick<Row, 'absolute' | 'points'> }) {
  const change = row.points ?? row.absolute;
  if (change === null) return <span className="muted">Sem base</span>;
  const value = Number(change);
  const Icon = value > 0 ? ArrowUp : value < 0 ? ArrowDown : Minus;
  return (
    <span className="trend">
      <Icon size={14} aria-hidden />
      {value > 0 ? 'Aumentou' : value < 0 ? 'Diminuiu' : 'Estável'}
    </span>
  );
}

function PeriodWarnings({ data }: { data: Reading }) {
  const { base, comparison, requested, complete } = data;
  const partial = (['base', 'comparison'] as const).filter((key) =>
    Object.values(complete[key]).some((value) => !value),
  );
  return (
    <>
      {base.days !== comparison.days && (
        <p className="period-warning">
          Os períodos têm {base.days} e {comparison.days} dias. Valores acumulados, como vendas e
          compras, refletem também essa diferença.
        </p>
      )}
      {(base.end !== requested.base.end || comparison.end !== requested.comparison.end) && (
        <p className="period-warning">
          Períodos apurados até o último dia fechado: {dateRange(base.start, base.end)} e{' '}
          {dateRange(comparison.start, comparison.end)}.
        </p>
      )}
      {partial.length > 0 && (
        <p className="period-warning">
          {partial.length === 2
            ? 'Os dois períodos têm dados'
            : `O período ${partial[0] === 'base' ? 'base' : 'de comparação'} tem dados`}{' '}
          incompletos. Os indicadores afetados ficam sem valor até a extração terminar.
        </p>
      )}
    </>
  );
}

function Breakdown({
  title,
  rows,
  selected,
  names,
  dark,
}: {
  title: string;
  rows: { id: number; name: string; indicators: Row[] }[];
  selected: HorizontalKey;
  names: string[];
  dark: boolean;
}) {
  const [baseName, comparisonName] = names;
  const items = useMemo(
    () =>
      rows
        .map((row) => ({
          id: row.id,
          name: row.name,
          value: row.indicators.find((item) => item.key === selected)!,
        }))
        .filter(({ value }) => Number(value.base ?? 0) !== 0 || Number(value.comparison ?? 0) !== 0)
        .sort((a, b) =>
          title === 'Por loja'
            ? a.id - b.id
            : Number(b.value.comparison ?? 0) - Number(a.value.comparison ?? 0),
        ),
    [rows, selected, title],
  );
  const chart = useMemo(
    () => ({
      categories: items.slice(0, 12).map((row) => row.name),
      series: [
        { name: baseName, values: items.slice(0, 12).map((row) => row.value.base), muted: true },
        {
          name: comparisonName,
          values: items.slice(0, 12).map((row) => row.value.comparison),
          color: 0,
        },
      ],
      whole: [
        sumComplete(items.map((row) => row.value.base)),
        sumComplete(items.map((row) => row.value.comparison)),
      ],
    }),
    [items, baseName, comparisonName],
  );
  if (!items.length) return null;
  const { unit } = items[0].value;
  return (
    <div className="analytics-breakdown">
      <h3>{title}</h3>
      <AnalyticsChart
        {...chart}
        axis="nominal"
        kind="bar"
        parts={additive.includes(selected) ? 'categories' : undefined}
        unit={unit}
        dark={dark}
        description={`${items[0].value.name} ${title.toLowerCase()} nos dois períodos`}
      />
      <div className="table-wrap">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">{title === 'Por loja' ? 'Loja' : 'Seção'}</th>
              <Col unit={unit}>Base</Col>
              <Col unit={unit}>Comparação</Col>
              <Col unit={unit}>Diferença</Col>
              <th scope="col">Variação</th>
            </tr>
          </thead>
          <tbody>
            {items.map(({ id, name, value }) => (
              <tr key={id}>
                <th scope="row">{name}</th>
                <Num>{formatUnit(unit, value.base)}</Num>
                <Num>{formatUnit(unit, value.comparison)}</Num>
                <Num>
                  {value.points !== null
                    ? signed('points', value.points)
                    : signed(unit, value.absolute)}
                </Num>
                <td>
                  {value.points !== null
                    ? pointValue(value.points)
                    : value.percentage === null
                      ? (value.reason ?? '—')
                      : pct(value.percentage)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type Period = { start: string; end: string };
function HorizontalFilters({
  me,
  store,
  section,
  base,
  comparison,
  exportUrl,
}: {
  me: Me;
  store: string;
  section: string;
  base: Period;
  comparison: Period;
  exportUrl: string;
}) {
  const search = useSearchParams();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const today = localDay();
  const chosen = store ? store.split(',') : me.stores.map((row) => String(row.id));
  const sections = [
    { value: '', label: 'Todas as seções' },
    ...me.sections
      .filter((row) => row.id > 0 && row.id !== salesGiveawaySection)
      .map((row) => ({ value: String(row.id), label: row.name })),
  ];
  return (
    <section className="report-toolbar" aria-label="Filtros e comparações">
      <div className="report-actions toolbar-actions">
        <Button
          variant={open ? 'default' : 'outline'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Filter size={17} />
          Filtrar resultados
        </Button>
        <Button
          variant="outline"
          disabled={!search.size}
          onClick={() => writeReportFilters(new URLSearchParams())}
        >
          <RotateCcw size={17} />
          Limpar filtros
        </Button>
        {exportUrl && (
          <a className="button button-outline" href={exportUrl}>
            <Download size={17} />
            Exportar Excel
          </a>
        )}
      </div>
      <div className="active-filters">
        <span>Base: {dateRange(base.start, base.end)}</span>
        <span>Comparação: {dateRange(comparison.start, comparison.end)}</span>
        <span>{store ? `Lojas ${store.replaceAll(',', ', ')}` : 'Todas as lojas'}</span>
        {section && <span>{sections.find((row) => row.value === section)?.label}</span>}
      </div>
      {open && (
        <form
          className="panel report-filter-form"
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const next = new URLSearchParams();
            for (const [from, to] of [
              ['baseStart', 'baseEnd'],
              ['start', 'end'],
            ]) {
              const range = { start: String(form.get(from)), end: String(form.get(to)) };
              if (!reportPeriodInput.safeParse(range).success || range.end > today)
                return setError('Informe datas válidas até hoje, com intervalo de até 397 dias.');
              next.set(from, range.start);
              next.set(to, range.end);
            }
            const stores = form.getAll('store');
            if (!stores.length) return setError('Selecione pelo menos uma loja.');
            if (stores.length < me.stores.length) next.set('store', stores.join(','));
            const value = String(form.get('section') ?? '');
            if (value) next.set('section', value);
            writeReportFilters(next);
          }}
        >
          <div className="panel-heading">
            <h2>Filtros</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Fechar painel"
              onClick={() => setOpen(false)}
            >
              <X size={16} />
            </button>
          </div>
          <fieldset className="report-store-checks">
            <legend>Lojas</legend>
            {me.stores.map((row) => (
              <label key={row.id}>
                <input
                  type="checkbox"
                  name="store"
                  value={row.id}
                  defaultChecked={chosen.includes(String(row.id))}
                />
                Loja {row.id}
              </label>
            ))}
          </fieldset>
          <div className="report-fields">
            {(
              [
                ['Período base', 'baseStart', 'baseEnd', base],
                ['Período de comparação', 'start', 'end', comparison],
              ] as const
            ).map(([legend, from, to, range]) => (
              <fieldset key={from} className="report-dates report-dates-preset">
                <legend>{legend}</legend>
                <label>
                  De
                  <input required type="date" name={from} max={today} defaultValue={range.start} />
                </label>
                <label>
                  Até
                  <input required type="date" name={to} max={today} defaultValue={range.end} />
                </label>
                <PeriodPresets from={from} to={to} />
              </fieldset>
            ))}
            <SearchSelect name="section" label="Seção" value={section} options={sections} />
          </div>
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <Button type="submit">Realizar filtragem</Button>
        </form>
      )}
    </section>
  );
}
