'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { normalizeName } from '@/domain/indicators';
import type { cycleReport } from '@/server/cycle';
import type { Me } from './types';
import { brl, pct } from './api';
import { AnalyticsChart } from './analytics-chart';
import { PeriodCharts, comparisonRows, storeRows } from './period-comparison';
import { dayValue, monthLabel, ratioValue } from './analytics-format';
import {
  DataStatus,
  NegativeStockNotice,
  MeasureTable,
  Metric,
  TargetTable,
  missingRanges,
  periodName,
  type Measure,
  type Serialized,
} from './analytics-ui';
import { DataTable } from './data-table';
import {
  ComparisonPanel,
  ReportToolbar,
  dateRange,
  previousMonth,
  reportRange,
} from './report-filters';
import { storeIdsSafe } from './sales-view';
import { ReportFallback, ReportFallbackInline } from './ui/feedback';
import { useReport } from './use-report';

type Reading = Serialized<Awaited<ReturnType<typeof cycleReport>>>;
type Values = NonNullable<Reading['network']>;
const measures: Measure<Values>[] = [
  { name: 'Prazo médio de estocagem', unit: 'days', value: (row) => row.stockDays },
  { name: 'Prazo médio de recebimento', unit: 'days', value: (row) => row.receiptDays },
  { name: 'Prazo médio de pagamento', unit: 'days', value: (row) => row.paymentDays },
  { name: 'Ciclo operacional', unit: 'days', value: (row) => row.operating },
  { name: 'Ciclo financeiro', unit: 'days', value: (row) => row.financial },
  { name: 'Estoque médio', unit: 'currency', value: (row) => row.stock },
  { name: 'CMV', unit: 'currency', value: (row) => row.cogs },
  { name: 'Recebíveis médio', unit: 'currency', value: (row) => row.receivables },
  { name: 'Vendas a prazo', unit: 'currency', value: (row) => row.creditSales },
  { name: 'Fornecedores médio', unit: 'currency', value: (row) => row.payables },
  { name: 'Compras líquidas', unit: 'currency', value: (row) => row.netPurchases },
];
const url = (start: string, end: string, store: string, summary = false) =>
  '/api/cycle?' +
  new URLSearchParams({
    start,
    end,
    ...(store ? { store } : {}),
    ...(summary ? { summary: 'yes' } : {}),
  });

export function CycleView({ me, store, dark }: { me: Me; store: string; dark: boolean }) {
  const search = useSearchParams();
  const range = previousMonth();
  const { start, end } = reportRange(search, range);
  const { data, error } = useReport<Reading>(url(start, end, store), missingRanges);
  const evolution = useMemo(
    () => ({
      categories: data?.months.map((month) => monthLabel(month.start)) ?? [],
      series: (
        [
          ['Estocagem', 'stockDays'],
          ['Recebimento', 'receiptDays'],
          ['Pagamento', 'paymentDays'],
          ['Ciclo financeiro', 'financial'],
        ] as const
      ).map(([name, key]) => ({
        name,
        values: data?.months.map((month) => month.measures?.[key] ?? null) ?? [],
      })),
    }),
    [data],
  );
  const byStore = useMemo(
    () => ({
      categories: data?.stores.map((row) => `Loja ${row.storeId}`) ?? [],
      series: (
        [
          ['Estocagem', 'stockDays'],
          ['Recebimento', 'receiptDays'],
          ['Pagamento', 'paymentDays'],
          ['Ciclo financeiro', 'financial'],
        ] as const
      ).map(([name, key]) => ({ name, values: data?.stores.map((row) => row[key]) ?? [] })),
    }),
    [data],
  );
  const network = data?.network;
  return (
    <div className="reports">
      <ReportToolbar me={me} store={store} section="" range={range} withSection={false} />
      {!data ? (
        <ReportFallback error={error}>Consultando o ciclo…</ReportFallback>
      ) : (
        <>
          <section className="panel sales-primary">
            <div className="panel-heading">
              <h2>Prazos médios no período</h2>
              <DataStatus {...data} update={data.lastUpdate} error={error} />
            </div>
            {network && data.period ? (
              <>
                <dl className="report-metrics">
                  <Metric
                    lead
                    label="Ciclo financeiro"
                    value={dayValue(network.financial)}
                    help="Estocagem + recebimento − pagamento. É o tempo, em dias, entre pagar o fornecedor e receber do cliente."
                  />
                  <Metric
                    label="Ciclo operacional"
                    value={dayValue(network.operating)}
                    help="Estocagem + recebimento. É o tempo entre a compra da mercadoria e o recebimento da venda."
                  />
                  <Metric
                    label="Estocagem"
                    value={dayValue(network.stockDays)}
                    help={`Estoque médio diário a custo médio ÷ CMV × ${data.period.days} dias.`}
                    detail={`Giro ${ratioValue(network.turnover)}`}
                  />
                  <Metric
                    label="Recebimento"
                    value={dayValue(network.receiptDays)}
                    help={`Saldo médio de recebíveis ÷ vendas a prazo × ${data.period.days} dias. Inclui cartões, PIX pela administradora, vales, convênios e cheques.`}
                    detail={`Efetivo ${dayValue(network.receiptActual)}`}
                  />
                  <Metric
                    label="Pagamento"
                    value={dayValue(network.paymentDays)}
                    help={`Saldo médio de fornecedores de mercadorias ÷ compras líquidas de devoluções × ${data.period.days} dias.`}
                    detail={`Efetivo ${dayValue(network.paymentActual)}`}
                  />
                </dl>
                <NegativeStockNotice data={network} days={data.period.days} />
              </>
            ) : (
              <p className="muted">
                O ciclo exige estoque e títulos completos em todas as lojas do recorte.
              </p>
            )}
          </section>
          {network && data.period && <CycleTimeline values={network} />}
          {network && (
            <>
              <section className="panel">
                <h2>Evolução mensal dos prazos</h2>
                <AnalyticsChart
                  {...evolution}
                  unit="days"
                  dark={dark}
                  description="Prazos médios e ciclo financeiro em 12 meses"
                />
              </section>
              {data.stores.length > 1 && (
                <section className="panel">
                  <h2>Prazos por loja</h2>
                  <AnalyticsChart
                    {...byStore}
                    axis="nominal"
                    kind="column"
                    unit="days"
                    dark={dark}
                    description="Prazos médios de cada loja no período"
                  />
                  <MeasureTable
                    measures={measures}
                    columns={[
                      { name: 'Consolidado', data: network },
                      ...data.stores.map((row) => ({ name: `Loja ${row.storeId}`, data: row })),
                    ]}
                  />
                </section>
              )}
            </>
          )}
          <CycleStoreComparison start={start} end={end} />
          <CyclePeriodComparison store={store} dark={dark} />
          {network && data.period && (
            <>
              <section className="panel">
                <h2>Prazo contratado e prazo efetivo</h2>
                <p className="muted">
                  O contratado vem dos vencimentos dos títulos lançados no período. O efetivo, dos
                  títulos baixados no período. Os dois são ponderados pelo valor.
                </p>
                <MeasureTable
                  measures={[
                    { name: 'Contratado', unit: 'days', value: (row: string[]) => row[0] },
                    { name: 'Efetivo', unit: 'days', value: (row: string[]) => row[1] },
                    {
                      name: 'Baixa em relação ao vencimento',
                      unit: 'days',
                      value: (row: string[]) => row[2],
                    },
                  ]}
                  columns={[
                    {
                      name: 'Pagamento a fornecedores',
                      data: [
                        network.paymentContract,
                        network.paymentActual,
                        network.paymentDelay,
                      ] as string[],
                    },
                    {
                      name: 'Recebimento de vendas a prazo',
                      data: [
                        network.receiptContract,
                        network.receiptActual,
                        network.receiptDelay,
                      ] as string[],
                    },
                  ]}
                />
              </section>
              <TargetTable rows={data.targets} unit={() => 'days'} />
              <MethodTable rows={data.methods} />
              <SupplierTable rows={data.suppliers} />
              <CycleCriteria data={data} network={network} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function CycleTimeline({ values }: { values: Values }) {
  const { stockDays, operating, paymentDays, financial } = values;
  if (stockDays === null || operating === null || paymentDays === null || financial === null)
    return null;
  const [sale, receipt, payment] = [stockDays, operating, paymentDays].map(Number);
  const end = Math.max(receipt, payment, 1);
  const bar = (from: number, to: number) => ({
    marginInlineStart: `${(from / end) * 100}%`,
    width: `${((to - from) / end) * 100}%`,
  });
  const gap = Number(financial);
  const rows = [
    { name: 'Mercadoria em estoque', from: 0, to: sale, tone: 'stock', note: 'da compra à venda' },
    {
      name: 'Venda a receber',
      from: sale,
      to: receipt,
      tone: 'receipt',
      note: 'da venda ao recebimento',
    },
    {
      name: 'Prazo do fornecedor',
      from: 0,
      to: payment,
      tone: 'payment',
      note: 'da compra ao pagamento',
    },
    {
      name: gap < 0 ? 'Folga de caixa' : 'Caixa da empresa',
      from: Math.min(payment, receipt),
      to: Math.max(payment, receipt),
      tone: 'cash',
      note: gap < 0 ? 'do recebimento ao pagamento' : 'do pagamento ao recebimento',
    },
  ];
  return (
    <section className="panel cycle-timeline">
      <h2>Linha do tempo média de uma compra</h2>
      <ol>
        {rows.map((row) => (
          <li key={row.name}>
            <span className="cycle-name">
              {row.name}
              <small>{row.note}</small>
            </span>
            <span className="cycle-track">
              <span className={`cycle-bar cycle-${row.tone}`} style={bar(row.from, row.to)} />
            </span>
            <span className="cycle-days">
              {dayValue(String(row.to - row.from))}
              <small>
                dia {Math.round(row.from)} ao dia {Math.round(row.to)}
              </small>
            </span>
          </li>
        ))}
      </ol>
      <p>
        {gap > 0
          ? `Em média, a empresa paga o fornecedor ${dayValue(financial)} antes de receber do cliente e financia esse intervalo com recursos próprios ou de terceiros.`
          : gap < 0
            ? `Em média, a empresa recebe do cliente ${dayValue(String(-gap))} antes de pagar o fornecedor. O ciclo negativo indica que o prazo do fornecedor cobre todo o ciclo operacional.`
            : 'Em média, o pagamento ao fornecedor e o recebimento do cliente acontecem no mesmo dia.'}
      </p>
    </section>
  );
}

function CycleStoreComparison({ start, end }: { start: string; end: string }) {
  const params = useSearchParams();
  const store = storeIdsSafe(params.get('compare'));
  const from = params.get('compareStart') ?? start;
  const to = params.get('compareEnd') ?? end;
  const { data, error } = useReport<Reading>(
    store ? url(from, to, store, true) : '',
    missingRanges,
  );
  if (!store) return null;
  return (
    <ComparisonPanel>
      <p className="muted">{dateRange(from, to)}</p>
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

function CyclePeriodComparison({ store, dark }: { store: string; dark: boolean }) {
  const params = useSearchParams();
  const [aStart, aEnd, bStart, bEnd] = ['periodStart', 'periodEnd', 'secondStart', 'secondEnd'].map(
    (key) => params.get(key),
  );
  const enabled = aStart && aEnd && bStart && bEnd;
  const stores = params.get('periodStores') ?? store;
  const first = useReport<Reading>(enabled ? url(aStart, aEnd, stores, true) : '', missingRanges);
  const second = useReport<Reading>(enabled ? url(bStart, bEnd, stores, true) : '', missingRanges);
  if (!enabled) return null;
  const [a, b] = [first.data, second.data];
  return (
    <ComparisonPanel period>
      {a && b ? (
        <>
          <DataStatus missing={[...a.missing, ...b.missing]} error={first.error || second.error} />
          {a.period && b.period && a.period.days !== b.period.days && (
            <p className="muted">
              Os períodos têm {a.period.days} e {b.period.days} dias. Os prazos são comparáveis; os
              valores em reais acumulam durações diferentes.
            </p>
          )}
          <PeriodCharts
            key={stores}
            names={[periodName(a.period ?? a.requested), periodName(b.period ?? b.requested)]}
            rows={comparisonRows(measures, a.network, b.network)}
            stores={storeRows(a.storeIds, (id) =>
              comparisonRows(
                measures,
                a.stores.find((row) => row.storeId === id) ?? null,
                b.stores.find((row) => row.storeId === id) ?? null,
              ),
            )}
            separate={stores.includes(',')}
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

function MethodTable({ rows }: { rows: Reading['methods'] }) {
  return (
    <section className="panel">
      <h2>Vendas a prazo por forma de recebimento</h2>
      <div className="table-wrap">
        <table className="report-table">
          <thead>
            <tr>
              {['Forma', 'Vendas', 'Participação', 'Saldo médio', 'Contratado', 'Efetivo'].map(
                (label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.method}>
                <th scope="row">{row.method}</th>
                <td>{brl(row.sales)}</td>
                <td>{pct(row.share)}</td>
                <td>{brl(row.balance)}</td>
                <td>{dayValue(row.contract)}</td>
                <td>{dayValue(row.actual)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SupplierTable({ rows }: { rows: Reading['suppliers'] }) {
  const [query, setQuery] = useState('');
  const visible = useMemo(
    () =>
      rows.filter(
        (row) => normalizeName(row.name).includes(normalizeName(query)) || row.id.includes(query),
      ),
    [rows, query],
  );
  const number = (value: string | null) => (value === null ? undefined : Number(value));
  return (
    <section className="panel analytics-table">
      <div className="panel-heading">
        <h2>Prazos por fornecedor</h2>
        <label className="table-search">
          Buscar fornecedor
          <input
            type="search"
            value={query}
            maxLength={80}
            placeholder="Nome ou código"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      <DataTable
        rows={visible}
        columns={[
          { accessorKey: 'name', header: 'Fornecedor' },
          {
            id: 'purchases',
            header: 'Compras',
            accessorFn: (row) => number(row.purchases),
            cell: ({ row }) => brl(row.original.purchases),
          },
          {
            id: 'share',
            header: 'Participação',
            accessorFn: (row) => number(row.share),
            cell: ({ row }) => pct(row.original.share),
          },
          {
            id: 'balance',
            header: 'Saldo médio',
            accessorFn: (row) => number(row.balance),
            cell: ({ row }) => brl(row.original.balance),
          },
          {
            id: 'contract',
            header: 'Contratado',
            accessorFn: (row) => number(row.contract),
            sortUndefined: 'last',
            cell: ({ row }) => dayValue(row.original.contract),
          },
          {
            id: 'actual',
            header: 'Efetivo',
            accessorFn: (row) => number(row.actual),
            sortUndefined: 'last',
            cell: ({ row }) => dayValue(row.original.actual),
          },
          {
            id: 'delay',
            header: 'Baixa após o vencimento',
            accessorFn: (row) => number(row.delay),
            sortUndefined: 'last',
            cell: ({ row }) => dayValue(row.original.delay),
          },
        ]}
      />
    </section>
  );
}

function CycleCriteria({ data, network }: { data: Reading; network: Values }) {
  return (
    <details className="panel">
      <summary>Como os valores são apurados</summary>
      <ul className="criteria">
        <li>
          Estoque: média dos saldos de fechamento de cada dia, a custo médio, das seções de
          mercadorias e matéria-prima. O saldo negativo médio incluído é de{' '}
          {brl(network.negativeStock)}.
        </li>
        <li>
          CMV: quantidade vendida × custo médio no PDV e no balcão. Vendas de{' '}
          {brl(network.salesWithoutCost)} estavam sem custo médio no ERP e entram com custo zero.
        </li>
        <li>
          Compras: títulos de mercadorias pela data de entrada da nota, menos {brl(network.returns)}{' '}
          em devoluções. Pedidos sem nota não entram.
        </li>
        <li>
          Vendas a prazo não incluem dinheiro. Os boletos que cobram convênios compõem o saldo a
          receber, sem repetir a venda.
        </li>
        <li>
          O consolidado soma os valores das lojas antes de calcular os prazos; não é a média das
          lojas.
        </li>
        {data.accounting && (
          <li>
            Conferência contábil da estocagem: {dayValue(data.accounting.stockDays)}, com estoque
            médio de {brl(data.accounting.stock)} e CMV de {brl(data.accounting.cogs)}. Os saldos
            contábeis são provisórios.
          </li>
        )}
      </ul>
    </details>
  );
}
