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
import { CycleTimeline } from './cycle-timeline';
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
import { Col, Num, ShareCell } from './ui/table';
import { PanelTitle } from './ui/panel-title';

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
                <PanelTitle title="Evolução mensal dos prazos">
                  Mostra os mesmos prazos dos indicadores acima, calculados mês a mês nos últimos 12
                  meses. Quando a linha do ciclo financeiro sobe, a empresa passa mais dias entre
                  pagar o fornecedor e receber do cliente.
                </PanelTitle>
                <AnalyticsChart
                  {...evolution}
                  unit="days"
                  dark={dark}
                  description="Prazos médios e ciclo financeiro em 12 meses"
                />
              </section>
              {data.stores.length > 1 && (
                <section className="panel">
                  <PanelTitle title="Prazos por loja">
                    Aplica as mesmas fórmulas aos valores de cada loja. O consolidado soma os
                    valores das lojas antes de calcular os prazos, por isso não é a média das lojas.
                  </PanelTitle>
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
                <PanelTitle title="Prazo contratado e prazo efetivo">
                  Contratado: dias entre a entrada e o vencimento dos títulos lançados no período.
                  Efetivo: dias entre a entrada e a baixa dos títulos baixados no período. Os dois
                  são ponderados pelo valor: um título de R$ 10.000,00 pesa dez vezes mais que um de
                  R$ 1.000,00.
                </PanelTitle>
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
      <PanelTitle title="Vendas a prazo por forma de recebimento">
        Mostra como as vendas que não foram em dinheiro serão recebidas. Participação = vendas da
        forma ÷ total das vendas a prazo. Saldo médio é quanto ficou a receber, em média, por dia.
        Contratado são os dias até o vencimento e efetivo, os dias até a baixa. Boleto de cliente
        cobra convênios já vendidos e por isso não repete a venda.
      </PanelTitle>
      <div className="table-wrap">
        <table className="report-table">
          <thead>
            <tr>
              <Col text>Forma</Col>
              <Col unit="currency">Vendas</Col>
              <Col>Participação</Col>
              <Col unit="currency">Saldo médio</Col>
              <Col unit="days">Contratado</Col>
              <Col unit="days">Efetivo</Col>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.method}>
                <th scope="row">{row.method}</th>
                <Num>{brl(row.sales)}</Num>
                <ShareCell share={row.share}>{pct(row.share)}</ShareCell>
                <Num>{brl(row.balance)}</Num>
                <Num>{dayValue(row.contract)}</Num>
                <Num>{dayValue(row.actual)}</Num>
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
        <PanelTitle title="Prazos por fornecedor">
          Compras são os títulos de mercadorias do fornecedor lançados no período. Participação =
          compras do fornecedor ÷ compras de todos. Saldo médio é quanto ficou a pagar, em média,
          por dia. Contratado são os dias até o vencimento, efetivo, os dias até o pagamento, e a
          última coluna, quantos dias o pagamento passou do vencimento.
        </PanelTitle>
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
          {
            accessorKey: 'name',
            header: 'Fornecedor',
            cell: ({ row }) => <span className="supplier-name">{row.original.name}</span>,
          },
          {
            id: 'purchases',
            header: 'Compras',
            meta: { unit: 'currency' },
            accessorFn: (row) => number(row.purchases),
            cell: ({ row }) => brl(row.original.purchases),
          },
          {
            id: 'share',
            header: 'Participação',
            meta: { numeric: true },
            accessorFn: (row) => number(row.share),
            cell: ({ row }) => pct(row.original.share),
          },
          {
            id: 'balance',
            header: 'Saldo médio',
            meta: { unit: 'currency' },
            accessorFn: (row) => number(row.balance),
            cell: ({ row }) => brl(row.original.balance),
          },
          {
            id: 'contract',
            header: 'Contratado',
            meta: { unit: 'days' },
            accessorFn: (row) => number(row.contract),
            sortUndefined: 'last',
            cell: ({ row }) => dayValue(row.original.contract),
          },
          {
            id: 'actual',
            header: 'Efetivo',
            meta: { unit: 'days' },
            accessorFn: (row) => number(row.actual),
            sortUndefined: 'last',
            cell: ({ row }) => dayValue(row.original.actual),
          },
          {
            id: 'delay',
            header: 'Baixa após o vencimento',
            meta: { unit: 'days' },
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
          CMV: quantidade vendida × custo médio no PDV, no balcão e nas notas fiscais de cliente.
          Vendas de {brl(network.salesWithoutCost)} estavam sem custo médio no ERP e entram com
          custo zero.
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
