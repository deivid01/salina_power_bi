'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { minus } from '@/domain/finance';
import type { verticalReport } from '@/server/vertical';
import type { Me } from './types';
import { api, brl, pct } from './api';
import { AnalyticsChart } from './analytics-chart';
import { PeriodCharts, storeRows, type ComparisonRow } from './period-comparison';
import { monthLabel, quantityValue } from './analytics-format';
import { DataStatus, Metric, missingRanges, periodName, type Serialized } from './analytics-ui';
import {
  ComparisonPanel,
  ReportToolbar,
  dateRange,
  previousMonth,
  reportRange,
  writeReportFilters,
} from './report-filters';
import { storeIdsSafe } from './sales-view';
import { Button } from './ui/button';
import { ReportFallback, ReportFallbackInline } from './ui/feedback';
import { useReport } from './use-report';

type Reading = Serialized<Awaited<ReturnType<typeof verticalReport>>>;
// O gráfico mostra parte dos itens: o restante completa os 100%.
const wholeShare = ['100'];
const scopeKeys = ['group', 'subgroup', 'q', 'abc', 'view', 'page'];
const levelNames = {
  section: ['Seção', 'seções'],
  group: ['Grupo', 'grupos'],
  subgroup: ['Subgrupo', 'subgrupos'],
  product: ['Produto', 'produtos'],
} as const;
const url = (params: Record<string, string>) =>
  '/api/vertical?' + new URLSearchParams(Object.entries(params).filter(([, value]) => value));

export function VerticalView({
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
  const [revision, setRevision] = useState(0);
  const { data, error, refreshing } = useReport<Reading>(
    url({ ...scope, ...details }),
    missingRanges,
    revision,
    url(scope),
  );
  const update = (values: Record<string, string>) => {
    const next = new URLSearchParams(search.toString());
    if (!('page' in values)) next.delete('page');
    for (const [key, value] of Object.entries(values))
      if (value) next.set(key, value);
      else next.delete(key);
    writeReportFilters(next);
  };
  const pareto = useMemo(
    () => ({
      categories: data?.pareto.map((row) => row.name ?? row.id) ?? [],
      series: [
        {
          name: 'Participação',
          values:
            data?.pareto.map((row, i) =>
              i ? minus(row.cumulative, data.pareto[i - 1].cumulative) : row.cumulative,
            ) ?? [],
        },
        {
          name: 'Acumulado',
          type: 'line' as const,
          color: 2,
          values: data?.pareto.map((row) => row.cumulative) ?? [],
        },
      ],
    }),
    [data],
  );
  const distribution = useMemo(
    () => ({
      categories: data?.distribution.map((row) => `Classe ${row.abc}`) ?? [],
      series: [
        {
          name: 'Participação nos itens',
          muted: true,
          values:
            data?.distribution.map((row) =>
              data.itemCount ? String((row.count / data.itemCount) * 100) : null,
            ) ?? [],
        },
        {
          name: 'Participação nas vendas',
          color: 0,
          values: data?.distribution.map((row) => row.share) ?? [],
        },
      ],
    }),
    [data],
  );
  const history = useMemo(() => {
    const shares = data?.history.findLast((row) => row.shares)?.shares ?? [];
    const leaders = [...shares]
      .sort((a, b) => Number(b.share) - Number(a.share) || a.id - b.id)
      .slice(0, 4);
    return {
      categories: data?.history.map((row) => monthLabel(row.start)) ?? [],
      series: leaders.map((leader) => ({
        name: leader.name,
        values:
          data?.history.map(
            (row) => row.shares?.find((item) => item.id === leader.id)?.share ?? null,
          ) ?? [],
      })),
    };
  }, [data]);
  const page = Number(details.page || 1);
  const pages = data ? Math.max(1, Math.ceil(data.count / 25)) : 1;
  const [singular, plural] = data ? levelNames[data.level] : ['', ''];
  const classA = data?.distribution[0];
  const denominator = !data
    ? ''
    : data.path.length
      ? `vendas de ${data.path.at(-1)!.name}`
      : 'vendas totais do recorte';
  return (
    <div className="reports" aria-busy={refreshing}>
      <ReportToolbar me={me} store={store} section={section} range={range} resetKeys={scopeKeys} />
      {!data ? (
        <ReportFallback error={error}>Consultando participações…</ReportFallback>
      ) : (
        <>
          <section className="panel sales-primary">
            <div className="panel-heading">
              <h2>Composição das vendas</h2>
              <DataStatus missing={data.missing} update={data.lastUpdate} error={error} />
            </div>
            <nav className="report-path" aria-label="Nível da análise">
              <button
                type="button"
                aria-current={!data.path.length && data.level === 'section' ? 'page' : undefined}
                onClick={() =>
                  update({ section: '', group: '', subgroup: '', view: '', q: '', abc: '' })
                }
              >
                Todas as seções
              </button>
              {data.path.map((row, i) => (
                <button
                  key={row.level}
                  type="button"
                  aria-current={i === data.path.length - 1 ? 'page' : undefined}
                  onClick={() =>
                    update({
                      view: '',
                      q: '',
                      abc: '',
                      ...(row.level === 'section' ? { group: '', subgroup: '' } : {}),
                      ...(row.level === 'group' ? { subgroup: '' } : {}),
                    })
                  }
                >
                  {row.name}
                </button>
              ))}
            </nav>
            {data.complete ? (
              <dl className="report-metrics vertical-metrics">
                <Metric
                  lead
                  label="Vendas"
                  value={brl(data.total)}
                  help="Vendas do PDV e do balcão, já sem cupons cancelados e sem a seção de brindes. É o total usado como 100%."
                />
                <Metric
                  label="Lucro bruto comercial"
                  value={brl(data.profit)}
                  help="Vendas − custo de reposição, o mesmo critério do painel de vendas."
                />
                <Metric
                  label={`${singular}s com venda`.replace('Seçãos', 'Seções')}
                  value={data.itemCount.toLocaleString('pt-BR')}
                  help="Quantidade de itens com movimento de venda no recorte."
                />
                <Metric
                  label="Classe A"
                  value={classA ? `${classA.count.toLocaleString('pt-BR')} ${plural}` : '—'}
                  help={`Itens que, em ordem de venda, formam os primeiros ${data.thresholds.a}% do total.`}
                  detail={classA && `${pct(classA.share)} das vendas`}
                />
              </dl>
            ) : (
              <p className="muted">A participação exige as vendas completas do recorte.</p>
            )}
            {!data.exact && (
              <p className="period-warning">
                O detalhe por grupo e produto usa meses inteiros:{' '}
                {dateRange(data.period.start, data.period.end)}.
              </p>
            )}
          </section>
          <VerticalStoreComparison scope={scope} />
          <VerticalPeriodComparison store={store} section={section} dark={dark} />
          {data.complete && (
            <>
              <section className="panel">
                <div className="panel-heading">
                  <h2>Curva ABC por {singular.toLowerCase()}</h2>
                  <div className="report-actions">
                    {data.level !== 'product' && (
                      <Button variant="outline" onClick={() => update({ view: 'products' })}>
                        Ver produtos
                      </Button>
                    )}
                    <a
                      className="button button-outline"
                      href={url({ ...scope, ...details, page: '', format: 'xlsx' })}
                    >
                      Exportar Excel
                    </a>
                  </div>
                </div>
                <form
                  className="report-actions"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    update({
                      q: String(form.get('q') ?? '').trim(),
                      abc: String(form.get('abc')),
                    });
                  }}
                >
                  <label>
                    Buscar {singular.toLowerCase()}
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
                    Classe
                    <select key={details.abc} name="abc" defaultValue={details.abc}>
                      <option value="">Todas</option>
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="C">C</option>
                    </select>
                  </label>
                  <Button variant="outline" type="submit">
                    Aplicar
                  </Button>
                </form>
                <p className="muted">
                  Participações sobre as {denominator}. {data.count.toLocaleString('pt-BR')}{' '}
                  {plural}.
                </p>
                <div className="table-wrap">
                  <table className="report-table">
                    <thead>
                      <tr>
                        {[
                          singular,
                          'Classe',
                          'Vendas',
                          'Participação',
                          'Acumulado',
                          ...(data.level === 'product' ? ['Quantidade'] : []),
                          'Lucro bruto',
                          'Participação no lucro',
                          'Margem',
                        ].map((label) => (
                          <th key={label} scope="col">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((row) => (
                        <tr key={row.id}>
                          <th scope="row">
                            {data.level === 'product' || Number(row.id) < 0 ? (
                              <>
                                {row.name}
                                {data.level === 'product' && <small>{row.id}</small>}
                              </>
                            ) : (
                              <button
                                type="button"
                                className="text-button"
                                onClick={() =>
                                  update({
                                    q: '',
                                    abc: '',
                                    [data.level]: row.id,
                                  })
                                }
                              >
                                {row.name}
                              </button>
                            )}
                          </th>
                          <td>{row.abc}</td>
                          <td>{brl(row.sales)}</td>
                          <td>
                            <span className="share-cell">
                              <span
                                className="share-bar"
                                style={{
                                  width: `${Math.max(0, Math.min(100, Number(row.share)))}%`,
                                }}
                              />
                              {pct(row.share)}
                            </span>
                          </td>
                          <td>{pct(row.cumulative)}</td>
                          {data.level === 'product' && (
                            <td>
                              {quantityValue(row.quantity)} {row.unit}
                            </td>
                          )}
                          <td>{brl(row.profit)}</td>
                          <td>{pct(row.profitShare)}</td>
                          <td>{pct(row.margin)}</td>
                        </tr>
                      ))}
                    </tbody>
                    {pages === 1 && data.count === data.itemCount && (
                      <tfoot>
                        <tr>
                          <th scope="row">Total</th>
                          <td />
                          <td>{brl(data.total)}</td>
                          <td>{pct('100')}</td>
                          <td />
                          {data.level === 'product' && <td />}
                          <td>{brl(data.profit)}</td>
                          <td>{data.profit === null ? 'Indisponível' : pct('100')}</td>
                          <td />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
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
              <div className="analytics-pair">
                <section className="panel">
                  <h2>Pareto {data.itemCount > 20 && 'dos 20 maiores'}</h2>
                  <AnalyticsChart
                    {...pareto}
                    axis="ordered"
                    kind="column"
                    parts="categories"
                    whole={wholeShare}
                    unit="percentage"
                    max={100}
                    dark={dark}
                    description="Participação individual e acumulada em ordem de venda"
                  />
                </section>
                <section className="panel">
                  <h2>Distribuição das classes</h2>
                  <AnalyticsChart
                    {...distribution}
                    axis="ordered"
                    kind="column"
                    parts="categories"
                    unit="percentage"
                    max={100}
                    dark={dark}
                    description="Participação de cada classe nos itens e nas vendas"
                  />
                  <AbcSettings
                    key={`${data.thresholds.a}:${data.thresholds.b}`}
                    me={me}
                    thresholds={data.thresholds}
                    onSaved={() => setRevision((value) => value + 1)}
                  />
                </section>
              </div>
            </>
          )}
          {history.series.length > 0 && (
            <section className="panel">
              <h2>Participação histórica das maiores seções</h2>
              <AnalyticsChart
                {...history}
                unit="percentage"
                dark={dark}
                description="Participação mensal das quatro maiores seções nas vendas"
              />
            </section>
          )}
          {data.stores.length > 0 && data.storeIds.length > 1 && (
            <section className="panel">
              <h2>Participação das seções em cada loja</h2>
              <ShareTable
                columns={data.storeIds.map((id) => `Loja ${id}`)}
                rows={data.stores.map((row) => ({
                  id: row.id,
                  name: row.name ?? row.id,
                  shares: row.shares.map((item) => item.share),
                }))}
              />
            </section>
          )}
          {data.statement && <StatementTable data={data.statement} />}
        </>
      )}
    </div>
  );
}

function ShareTable({
  columns,
  rows,
}: {
  columns: string[];
  rows: { id: string; name: string; shares: (string | null)[] }[];
}) {
  return (
    <div className="table-wrap">
      <table className="report-table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.name}</th>
              {row.shares.map((share, i) => (
                <td key={columns[i]}>{pct(share)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatementTable({ data }: { data: NonNullable<Reading['statement']> }) {
  const reasons = { open: 'mês aberto', closed: 'com lançamentos de encerramento' } as const;
  return (
    <section className="panel">
      <h2>Resultado sobre a receita líquida</h2>
      {data.lines ? (
        <>
          <p className="muted">
            Contabilidade consolidada de {data.months.map(monthLabel).join(', ')}, provisória.
            {data.excluded.length > 0 &&
              ` Fora da apuração: ${data.excluded
                .map(
                  (row) =>
                    `${monthLabel(row.month)} (${
                      row.status === 'open' || row.status === 'closed'
                        ? reasons[row.status]
                        : 'sem extração'
                    })`,
                )
                .join(', ')}.`}
          </p>
          <div className="table-wrap">
            <table className="report-table statement-table">
              <thead>
                <tr>
                  <th scope="col">Linha</th>
                  <th scope="col">Valor</th>
                  <th scope="col">Sobre a receita líquida</th>
                </tr>
              </thead>
              <tbody>
                {data.lines.map((row) => (
                  <tr key={row.key} className={row.total ? 'statement-total' : undefined}>
                    <th scope="row">{row.name}</th>
                    <td>{brl(row.value)}</td>
                    <td>{pct(row.share)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="muted">
          {data.reason === 'stores'
            ? 'O resultado contábil é confiável somente para a rede. Remova o filtro de lojas para consultá-lo.'
            : 'O período não tem um mês contábil com resultado apurável.'}
        </p>
      )}
    </section>
  );
}

function AbcSettings({
  me,
  thresholds,
  onSaved,
}: {
  me: Me;
  thresholds: { a: number; b: number };
  onSaved: () => void;
}) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <details>
      <summary>
        Classes: A até {thresholds.a}%, B até {thresholds.b}%, C até 100%
      </summary>
      <p className="muted">
        Convenção interna. O item que cruza um limite fica na classe superior; empates seguem o
        código.
      </p>
      {me.permissions.includes('settings:write') && (
        <form
          className="report-fields"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const [a, b] = ['a', 'b'].map((key) => Number(form.get(key)));
            if (!(b > a)) return setError('O limite da classe B deve ser maior que o da classe A.');
            setSaving(true);
            setError('');
            try {
              await api('/api/settings/abc', { method: 'POST', body: JSON.stringify({ a, b }) });
              onSaved();
            } catch (failure) {
              setError((failure as Error).message);
            } finally {
              setSaving(false);
            }
          }}
        >
          <label>
            Limite da classe A (%)
            <input
              type="number"
              name="a"
              min="1"
              max="98"
              step="0.1"
              required
              defaultValue={thresholds.a}
            />
          </label>
          <label>
            Limite da classe B (%)
            <input
              type="number"
              name="b"
              min="2"
              max="99.9"
              step="0.1"
              required
              defaultValue={thresholds.b}
            />
          </label>
          <Button variant="outline" disabled={saving}>
            Salvar limites
          </Button>
        </form>
      )}
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}

function VerticalStoreComparison({
  scope,
}: {
  scope: { start: string; end: string; section: string };
}) {
  const params = useSearchParams();
  const stores = storeIdsSafe(params.get('compare'));
  const start = params.get('compareStart') ?? scope.start;
  const end = params.get('compareEnd') ?? scope.end;
  const section = params.get('compareSection') ?? scope.section;
  const { data, error } = useReport<Reading>(
    stores ? url({ start, end, store: stores }) : '',
    missingRanges,
  );
  if (!stores) return null;
  return (
    <ComparisonPanel>
      <p className="muted">{dateRange(start, end)} · participação de cada seção na própria loja</p>
      {data ? (
        <>
          <DataStatus missing={data.missing} error={error} />
          {data.stores.length > 0 && (
            <ShareTable
              columns={data.storeIds.map((id) => `Loja ${id}`)}
              rows={data.stores
                .filter((row) => !section || row.id === section)
                .map((row) => ({
                  id: row.id,
                  name: row.name ?? row.id,
                  shares: row.shares.map((item) => item.share),
                }))}
            />
          )}
        </>
      ) : (
        <ReportFallbackInline error={error}>Consultando lojas…</ReportFallbackInline>
      )}
    </ComparisonPanel>
  );
}

function VerticalPeriodComparison({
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
    summary: 'yes',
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
  const share = (report: Reading, id: string) =>
    !report.complete ? null : (report.rows.find((row) => row.id === id)?.share ?? '0');
  const storeShare = (report: Reading, id: string, storeId: number) => {
    if (!report.complete) return null;
    const row = report.stores.find((item) => item.id === id);
    return row ? (row.shares.find((item) => item.storeId === storeId)?.share ?? null) : '0';
  };
  const items = a && b ? new Map([...b.rows, ...a.rows].map((row) => [row.id, row.name])) : null;
  const rows = (read: (report: Reading, id: string) => string | null): ComparisonRow[] =>
    a && b && items
      ? [...items].map(([id, name]) => ({
          name: name ?? id,
          unit: 'percentage',
          first: read(a, id),
          second: read(b, id),
        }))
      : [];
  // Dentro de uma seção, a consulta traz só a participação das lojas somadas.
  const byStore = !scope.section && a ? a.storeIds : [];
  return (
    <ComparisonPanel period>
      {a && b && items ? (
        <>
          <DataStatus missing={[...a.missing, ...b.missing]} error={first.error || second.error} />
          <PeriodCharts
            parts
            key={scope.store}
            names={[periodName(a.period), periodName(b.period)]}
            rows={rows(share)}
            stores={storeRows(byStore, (storeId) =>
              rows((report, id) => storeShare(report, id, storeId)),
            )}
            separate={scope.store.includes(',')}
            itemLabel="Seção"
            dark={dark}
          />
          {scope.section && scope.store.includes(',') && (
            <p className="muted">
              Dentro de uma seção, o resultado soma as lojas marcadas. Escolha todas as seções para
              ver cada loja.
            </p>
          )}
        </>
      ) : (
        <ReportFallbackInline error={first.error || second.error}>
          Consultando períodos…
        </ReportFallbackInline>
      )}
    </ComparisonPanel>
  );
}
