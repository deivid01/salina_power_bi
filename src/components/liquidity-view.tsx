'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Download, Filter, RotateCcw, X } from 'lucide-react';
import { minus } from '@/domain/finance';
import { ratio } from '@/domain/financial';
import { month as monthInput } from '@/domain/validation';
import { localDay } from '@/domain/sync-jobs';
import type { liquidityReport } from '@/server/liquidity';
import { brl, pct } from './api';
import { AnalyticsChart } from './analytics-chart';
import { PeriodCharts, comparisonRows } from './period-comparison';
import { monthLabel, ratioValue, signed } from './analytics-format';
import { DataStatus, Metric, missingRanges, type Measure, type Serialized } from './analytics-ui';
import { brazilianDay, writeReportFilters } from './report-filters';
import { Button } from './ui/button';
import { ReportFallback } from './ui/feedback';
import { useReport } from './use-report';
import { Col, Num } from './ui/table';
import { PanelTitle } from './ui/panel-title';

type Reading = Serialized<Awaited<ReturnType<typeof liquidityReport>>>;
type Position = NonNullable<Reading['current']>;
const statusNames = {
  closed: 'Exercício encerrado',
  provisional: 'Provisório',
  open: 'Mês aberto',
};
const monthTitle = (row: Position) => `${monthLabel(row.month)} · ${statusNames[row.status]}`;
const ratios = [
  ['current', 'Corrente', 'Ativo circulante ÷ passivo circulante.'],
  ['quick', 'Seca', '(Ativo circulante − estoques) ÷ passivo circulante.'],
  ['immediate', 'Imediata', 'Caixa e equivalentes ÷ passivo circulante.'],
  [
    'general',
    'Geral',
    '(Ativo circulante + realizável a longo prazo) ÷ (passivo circulante + passivo não circulante).',
  ],
] as const;
const measures: Measure<Position>[] = [
  ...ratios.map(([key, name]): Measure<Position> => ({
    name: `Liquidez ${name.toLowerCase()}`,
    unit: 'ratio',
    value: (row) => row[key],
  })),
  { name: 'Capital de giro líquido', unit: 'currency', value: (row) => row.workingCapital },
  { name: 'Ativo circulante', unit: 'currency', value: (row) => row.currentAssets },
  { name: 'Estoques', unit: 'currency', value: (row) => row.inventories },
  { name: 'Caixa e equivalentes', unit: 'currency', value: (row) => row.cash },
  { name: 'Realizável a longo prazo', unit: 'currency', value: (row) => row.longTermReceivables },
  { name: 'Passivo circulante', unit: 'currency', value: (row) => row.currentLiabilities },
  { name: 'Passivo não circulante', unit: 'currency', value: (row) => row.nonCurrentLiabilities },
];

export function LiquidityView({ dark }: { dark: boolean }) {
  const search = useSearchParams();
  const pick = (key: string) => {
    const value = monthInput.safeParse(search.get(key));
    return value.success ? value.data : '';
  };
  const selection = { month: pick('month'), compareMonth: pick('compareMonth') };
  const query = new URLSearchParams(Object.entries(selection).filter(([, value]) => value));
  const { data, error } = useReport<Reading>('/api/liquidity?' + query, missingRanges);
  const ratioChart = useMemo(
    () => ({
      categories: data?.months.map((row) => monthLabel(row.month)) ?? [],
      series: ratios.map(([key, name]) => ({
        name,
        values: data?.months.map((row) => (row.status === 'open' ? null : row[key])) ?? [],
      })),
    }),
    [data],
  );
  const balanceChart = useMemo(
    () => ({
      categories: data?.months.map((row) => monthLabel(row.month)) ?? [],
      series: (
        [
          ['Ativo circulante', 'currentAssets'],
          ['Passivo circulante', 'currentLiabilities'],
        ] as const
      ).map(([name, key]) => ({
        name,
        values: data?.months.map((row) => (row.status === 'open' ? null : row[key])) ?? [],
      })),
    }),
    [data],
  );
  const agingChart = useMemo(() => {
    const titles = data?.current?.titles;
    return {
      categories: titles?.payable.buckets.map((row) => row.name) ?? [],
      series: [
        { name: 'A pagar', values: titles?.payable.buckets.map((row) => row.amount) ?? [] },
        { name: 'A receber', values: titles?.receivable.buckets.map((row) => row.amount) ?? [] },
      ],
    };
  }, [data]);
  const current = data?.current;
  const comparison = data?.comparison;
  return (
    <div className="reports">
      <LiquidityFilters key={query.toString()} data={data} selection={selection} />
      {!data ? (
        <ReportFallback error={error}>Consultando os saldos contábeis…</ReportFallback>
      ) : !current ? (
        <section className="panel">
          <DataStatus missing={data.missing} error={error} />
          {!data.missing.length && (
            <p className="muted">O ERP não possui saldos contábeis para o mês selecionado.</p>
          )}
        </section>
      ) : (
        <>
          <section className="panel sales-primary">
            <div className="panel-heading">
              <h2>
                Posição em {monthLabel(current.month)} · {statusNames[current.status]}
              </h2>
              <DataStatus missing={data.missing} update={data.lastUpdate} error={error} />
            </div>
            {current.status === 'open' && (
              <p className="muted">
                A contabilidade deste mês ainda não tem todos os lançamentos. Os índices podem mudar
                de forma relevante.
              </p>
            )}
            <dl className="report-metrics">
              {ratios.map(([key, name, help], index) => (
                <Metric
                  key={key}
                  lead={!index}
                  label={`Liquidez ${name.toLowerCase()}`}
                  value={ratioValue(current[key])}
                  help={help}
                  detail={
                    comparison &&
                    `${signed('ratio', minus(current[key], comparison[key]))} sobre ${monthLabel(comparison.month)}`
                  }
                />
              ))}
              <Metric
                label="Capital de giro líquido"
                value={brl(current.workingCapital)}
                help="Ativo circulante − passivo circulante."
                detail={
                  comparison &&
                  `${signed('currency', minus(current.workingCapital, comparison.workingCapital))} sobre ${monthLabel(comparison.month)}`
                }
              />
            </dl>
          </section>
          <div className="analytics-pair">
            <section className="panel">
              <PanelTitle title="Evolução dos índices">
                Mostra os índices de liquidez no fim de cada mês contábil. Índice 1 significa que há
                R$ 1,00 de recursos para cada R$ 1,00 de dívida do mesmo prazo. Abaixo de 1, os
                recursos não cobrem a dívida.
              </PanelTitle>
              <AnalyticsChart
                {...ratioChart}
                unit="ratio"
                dark={dark}
                description="Índices de liquidez por mês contábil"
              />
            </section>
            <section className="panel">
              <PanelTitle title="Ativo e passivo circulante">
                Ativo circulante é o que a empresa tem ou recebe em até 12 meses. Passivo circulante
                é o que paga no mesmo prazo. A diferença entre os dois é o capital de giro líquido.
              </PanelTitle>
              <AnalyticsChart
                {...balanceChart}
                kind="column"
                unit="currency"
                dark={dark}
                description="Ativo e passivo circulante por mês contábil"
              />
            </section>
          </div>
          <div className="analytics-pair">
            <Composition
              title="Composição do ativo circulante"
              rows={current.assets}
              total={current.currentAssets}
            />
            <Composition
              title="Composição do passivo circulante"
              rows={current.liabilities}
              total={current.currentLiabilities}
            />
          </div>
          <div className="analytics-pair">
            <Composition title="Caixa e bancos" rows={current.cashAccounts} total={current.cash} />
            <Composition
              title="Passivo não circulante"
              rows={current.longTermLiabilities}
              total={current.nonCurrentLiabilities}
            />
          </div>
          <section className="panel">
            <div className="panel-heading">
              <PanelTitle title={`Títulos por vencimento em ${brazilianDay(current.titlesDay)}`}>
                Distribui os títulos em aberto nessa data pela faixa de vencimento. Vencido é o que
                passou da data e ainda não teve baixa no ERP.
              </PanelTitle>
            </div>
            {current.titles ? (
              <>
                <dl className="report-facts">
                  {(
                    [
                      ['A pagar', current.titles.payable.total],
                      ['A pagar vencido', current.titles.payable.overdue],
                      ['A receber', current.titles.receivable.total],
                      ['A receber vencido', current.titles.receivable.overdue],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{brl(value)}</dd>
                    </div>
                  ))}
                </dl>
                <AnalyticsChart
                  {...agingChart}
                  axis="ordered"
                  kind="bar"
                  parts="categories"
                  unit="currency"
                  dark={dark}
                  description="Títulos a pagar e a receber por faixa de vencimento"
                />
                <p className="muted">
                  Títulos das lojas 1, 3, 4 e 5 com fornecedores, transportadoras, administradoras e
                  clientes. Os saldos contábeis de fornecedores ({brl(current.suppliers)}) e de
                  clientes ({brl(current.customers)}) abrangem todas as empresas.
                </p>
              </>
            ) : (
              <p className="muted">Os títulos desta data ainda não foram extraídos.</p>
            )}
          </section>
          {comparison && (
            <section className="panel">
              <PanelTitle title="Comparação entre datas contábeis">
                Coloca lado a lado os saldos e índices dos dois meses escolhidos no filtro.
                Diferença = mês atual − mês comparado.
              </PanelTitle>
              <PeriodCharts
                names={[monthTitle(comparison), monthTitle(current)]}
                rows={comparisonRows(measures, comparison, current)}
                dark={dark}
              />
            </section>
          )}
          <details className="panel">
            <summary>Como os valores são apurados</summary>
            <ul className="criteria">
              <li>
                Os saldos vêm do balancete do ERP no fim de cada mês, somando todas as empresas. O
                ERP não registra a conferência do fechamento mensal; por isso, os meses completos
                aparecem como provisórios até o encerramento do exercício.
              </li>
              <li>
                O balancete por loja mistura contas entre empresas e não sustenta índices por loja.
                Por isso, a liquidez é apresentada somente no consolidado.
              </li>
              <li>
                Caixa e equivalentes reúne caixa, bancos e aplicações de liquidez imediata. Outras
                aplicações, de {brl(current.investments)}, ficam fora da liquidez imediata. O plano
                de contas não identifica caixa restrito.
              </li>
              <li>
                Cada índice usa a conta que já totaliza as inferiores. Nenhum saldo é somado duas
                vezes.
              </li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
function Composition({
  title,
  rows,
  total,
}: {
  title: string;
  rows: { code: string; name: string; value: string }[];
  total: string | null;
}) {
  return (
    <section className="panel">
      <PanelTitle title={title}>
        Saldo de cada conta no balancete do ERP no fim do mês. Participação = saldo da conta ÷ total
        do grupo.
      </PanelTitle>
      <div className="table-wrap">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">Conta</th>
              <Col unit="currency">Saldo</Col>
              <th scope="col">Participação</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.code}>
                <th scope="row" className="account-name">
                  {row.name.toLocaleLowerCase('pt-BR')}
                </th>
                <Num>{brl(row.value)}</Num>
                <Num>{pct(ratio(row.value, total))}</Num>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <Num>{brl(total)}</Num>
              <Num>{pct(ratio(total, total))}</Num>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function LiquidityFilters({
  data,
  selection,
}: {
  data: Reading | null;
  selection: { month: string; compareMonth: string };
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const current = localDay().slice(0, 7);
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
          disabled={!selection.month && !selection.compareMonth}
          onClick={() => writeReportFilters(new URLSearchParams())}
        >
          <RotateCcw size={17} />
          Limpar filtros
        </Button>
        {data?.current && (
          <a
            className="button button-outline"
            href={
              '/api/liquidity?' +
              new URLSearchParams({
                month: data.selected ?? '',
                compareMonth: data.compared ?? '',
                format: 'xlsx',
              })
            }
          >
            <Download size={17} />
            Exportar Excel
          </a>
        )}
      </div>
      <div className="active-filters">
        {data?.selected && <span>{monthLabel(data.selected)}</span>}
        {data?.compared && <span>Comparado a {monthLabel(data.compared)}</span>}
        <span>Todas as empresas</span>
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
            const month = String(form.get('month'));
            const compareMonth = String(form.get('compareMonth'));
            if (
              ![month, compareMonth].every(
                (value) => monthInput.safeParse(value).success && value <= current,
              )
            )
              return setError('Informe dois meses até o mês atual.');
            if (month === compareMonth) return setError('Escolha meses diferentes para comparar.');
            writeReportFilters(new URLSearchParams({ month, compareMonth }));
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
          <div className="report-fields">
            <label>
              Mês contábil
              <input
                type="month"
                name="month"
                required
                max={current}
                defaultValue={data?.selected ?? ''}
              />
            </label>
            <label>
              Comparar com
              <input
                type="month"
                name="compareMonth"
                required
                max={current}
                defaultValue={data?.compared ?? ''}
              />
            </label>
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
