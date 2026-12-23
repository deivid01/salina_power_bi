import Decimal from 'decimal.js';
import { networkStores } from '@/domain/access';
import {
  horizontalChange,
  monthsBetween,
  wholeMonths,
  type MonthlyDataset,
} from '@/domain/finance';
import { incomeStatement, resultAvailable } from '@/domain/accounting';
import { ratio } from '@/domain/financial';
import { dayCount } from '@/domain/sales-targets';
import {
  cycleMeasures,
  datasetCoverage,
  ledgers,
  lossAmounts,
  salesAmounts,
  stockAmounts,
  stockMeasures,
  trailingMonths,
  type Demand,
  type Period,
} from './finance-core';

type Text = string | null;
export const horizontalIndicators = [
  { key: 'sales', name: 'Vendas', unit: 'currency' },
  { key: 'purchases', name: 'Compras líquidas', unit: 'currency' },
  { key: 'cogs', name: 'CMV', unit: 'currency' },
  { key: 'profit', name: 'Lucro bruto comercial', unit: 'currency' },
  { key: 'margin', name: 'Margem bruta comercial', unit: 'percentage' },
  { key: 'netIncome', name: 'Lucro líquido', unit: 'currency' },
  { key: 'expenses', name: 'Despesas operacionais', unit: 'currency' },
  { key: 'visibleLoss', name: 'Quebras visíveis', unit: 'currency' },
  { key: 'invisibleLoss', name: 'Quebras invisíveis', unit: 'currency' },
  { key: 'stock', name: 'Estoque médio', unit: 'currency' },
  { key: 'turnover', name: 'Giro de estoque', unit: 'ratio' },
  { key: 'financial', name: 'Ciclo financeiro', unit: 'days' },
] as const;
export type HorizontalKey = (typeof horizontalIndicators)[number]['key'];
export type HorizontalValues = Record<HorizontalKey, Text>;
export type HorizontalScope = {
  base: Period;
  comparison: Period;
  storeIds: number[];
  sectionId: number;
};

const total = (values: Text[]) =>
  values.some((value) => value === null)
    ? null
    : values.reduce<Decimal>((sum, value) => sum.plus(value!), new Decimal(0)).toFixed(6);

/* Apura todos os indicadores para cada janela. Um indicador sem cobertura completa fica nulo; os
   demais continuam disponíveis. */
async function measures(periods: Period[], input: Pick<HorizontalScope, 'storeIds' | 'sectionId'>) {
  const { storeIds, sectionId } = input;
  const coverage = await datasetCoverage(storeIds);
  const months = [...new Set(periods.flatMap((p) => monthsBetween(p.start, p.end)))];
  const [sales, losses, stock, cycle, books] = await Promise.all([
    salesAmounts(periods, storeIds, sectionId),
    lossAmounts(periods, storeIds, sectionId),
    stockAmounts(periods, storeIds, sectionId),
    cycleMeasures(
      periods.map((period) => (sectionId ? null : period)),
      storeIds,
      coverage,
    ),
    ledgers(months),
  ]);
  const network = storeIds.length === networkStores.length && !sectionId;
  // As mesmas seções em todas as janelas: sem movimento em período completo é zero, não ausência.
  const sectionIds = [
    ...new Set(
      [...sales.rows, ...stock].filter((row) => row.window < 2).map((row) => row.sectionId),
    ),
  ];
  return periods.map((period, id) => {
    const days = dayCount(period.start, period.end);
    const stockReady = coverage.ready(period, 'inventory');
    const values = (storeId?: number, section?: number): HorizontalValues => {
      const pick = <T extends { window: number; storeId: number; sectionId: number | null }>(
        rows: T[],
      ) =>
        rows.filter(
          (row) =>
            row.window === id &&
            (storeId === undefined || row.storeId === storeId) &&
            (section === undefined || row.sectionId === section),
        );
      const revenue = sales.complete[id] ? total(pick(sales.rows).map((row) => row.sales)) : null;
      const cost = sales.complete[id]
        ? total(pick(sales.rows).map((row) => row.replacementCost))
        : null;
      const profit =
        revenue === null || cost === null ? null : new Decimal(revenue).minus(cost).toFixed(6);
      const loss = (invisible: boolean) => {
        const signed = losses.complete[id]
          ? total(
              pick(losses.rows)
                .filter((row) => row.invisible === invisible)
                .map((row) => row.amount),
            )
          : null;
        return signed === null ? null : new Decimal(signed).abs().toFixed(6);
      };
      const inventory = stockReady ? stockMeasures(pick(stock), days) : null;
      const finance =
        section !== undefined
          ? null
          : storeId === undefined
            ? cycle[id]?.network
            : cycle[id]?.stores.find((row) => row.storeId === storeId);
      return {
        sales: revenue,
        purchases: finance?.netPurchases ?? null,
        cogs: inventory?.cogs ?? null,
        profit,
        margin: ratio(profit, revenue),
        netIncome: null,
        expenses: null,
        visibleLoss: loss(false),
        invisibleLoss: loss(true),
        stock: inventory?.stock ?? null,
        turnover: inventory?.turnover ?? null,
        financial: finance?.financial ?? null,
      };
    };
    const consolidated = values();
    if (network && wholeMonths(period.start, period.end)) {
      const selected = monthsBetween(period.start, period.end).map((month) => books.get(month));
      if (selected.every((row) => row && resultAvailable(row.status))) {
        const statement = incomeStatement(selected.map((row) => row!.book));
        consolidated.netIncome = statement.netIncome;
        consolidated.expenses = statement.operatingExpenses;
      }
    }
    return {
      period: { ...period, days },
      consolidated,
      complete: {
        sales: sales.complete[id],
        losses: losses.complete[id],
        inventory: stockReady,
        finance: coverage.ready(period, 'finance'),
      },
      stores: storeIds.map((storeId) => ({ id: storeId, values: values(storeId) })),
      sections: sectionIds.map((section) => ({
        id: section,
        values: values(undefined, section),
      })),
    };
  });
}

// Explica por que um indicador não foi apurado no recorte.
function limitation(key: HorizontalKey, input: HorizontalScope, periods: Period[]) {
  if (key === 'purchases' || key === 'financial')
    return input.sectionId ? 'Títulos não são registrados por seção' : null;
  if (key !== 'netIncome' && key !== 'expenses') return null;
  if (input.sectionId || input.storeIds.length !== networkStores.length)
    return 'Contabilidade confiável somente para a rede';
  if (periods.some((period) => !wholeMonths(period.start, period.end)))
    return 'Exige meses inteiros';
  return 'Mês sem resultado contábil apurável';
}

export async function horizontalReport(input: HorizontalScope) {
  const { storeIds, sectionId } = input;
  const coverage = await datasetCoverage(storeIds);
  const datasets: MonthlyDataset[] = sectionId ? ['inventory'] : ['inventory', 'finance'];
  const [base, comparison] = [input.base, input.comparison].map(
    (period) => coverage.closed(period, datasets) ?? period,
  );
  const latest = [base.end, comparison.end].sort().at(-1)!;
  const months = trailingMonths(latest, 12);
  const [first, second, ...history] = await measures([base, comparison, ...months], input);
  const missing: Demand[] = [
    ...coverage.demand(base, datasets),
    ...coverage.demand(comparison, datasets),
    ...[first, second].flatMap(({ period, complete }) => [
      ...(complete.sales
        ? []
        : [{ start: period.start, end: period.end, storeIds, dataset: 'sales' as const }]),
      ...(complete.losses
        ? []
        : [{ start: period.start, end: period.end, storeIds, dataset: 'losses' as const }]),
    ]),
  ];
  const available = (key: HorizontalKey) =>
    [first.complete, second.complete].every((complete) =>
      key === 'financial'
        ? complete.finance && complete.inventory
        : key === 'turnover'
          ? complete.inventory
          : key === 'margin' && complete.sales,
    );
  const compare = (before: HorizontalValues | undefined, after: HorizontalValues | undefined) =>
    horizontalIndicators.map(({ key, name, unit }) => {
      const values = { base: before?.[key] ?? null, comparison: after?.[key] ?? null };
      const change = horizontalChange(values.base, values.comparison, unit === 'percentage');
      return {
        key,
        name,
        unit,
        ...values,
        ...change,
        reason:
          values.base === null || values.comparison === null
            ? (limitation(key, { ...input, base, comparison }, [base, comparison]) ??
              (available(key) ? 'Sem denominador válido' : 'Aguardando cobertura'))
            : change.reason,
      };
    });
  const pair = (kind: 'stores' | 'sections') =>
    [...new Set([...first[kind], ...second[kind]].map((row) => row.id))].map((id) => ({
      id,
      indicators: compare(
        first[kind].find((row) => row.id === id)?.values,
        second[kind].find((row) => row.id === id)?.values,
      ),
    }));
  return {
    storeIds,
    sectionId,
    base: first.period,
    comparison: second.period,
    requested: { base: input.base, comparison: input.comparison },
    complete: { base: first.complete, comparison: second.complete },
    missing,
    indicators: compare(first.consolidated, second.consolidated),
    stores: pair('stores'),
    sections: pair('sections'),
    history: history.map((row) => ({ ...row.period, values: row.consolidated })),
    lastUpdate: coverage.updated(['inventory', 'finance']),
  };
}
