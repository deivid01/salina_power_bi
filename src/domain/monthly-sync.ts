import { monthsBetween, openingPartition, shiftMonth, type MonthlyDataset } from './finance';
import { monthWindow } from './sales-targets';

export type MonthCoverage = { month: string; storeId: number };
// Contabilidade e títulos são extraídos para a rede inteira; o estoque, por loja.
export const networkCoverage = 0;
export const coverageStores = (dataset: MonthlyDataset, storeIds: number[]) =>
  dataset === 'inventory' ? storeIds : [networkCoverage];

export function missingMonths(
  dataset: MonthlyDataset,
  start: string,
  end: string,
  storeIds: number[],
  coverage: MonthCoverage[],
) {
  const covered = new Set(coverage.map((row) => `${row.month}:${row.storeId}`));
  return monthsBetween(start, end).flatMap((month) =>
    coverageStores(dataset, storeIds)
      .filter((storeId) => !covered.has(`${month}:${storeId}`))
      .map((storeId) => ({ month, storeId })),
  );
}

const batchMonths: Record<MonthlyDataset, number> = { inventory: 1, finance: 4, accounting: 4 };
export function monthlyBatches(
  dataset: MonthlyDataset,
  missing: MonthCoverage[],
  storeIds: number[],
  today: string,
) {
  const window = (first: string, last: string, stores: number[]) => {
    const end = monthWindow(last).end;
    return { startDate: `${first}-01`, endDate: end > today ? today : end, storeIds: stores };
  };
  if (dataset === 'inventory') {
    const byMonth = Map.groupBy(missing, (row) => row.month);
    return [...byMonth].map(([month, rows]) =>
      window(
        month,
        month,
        rows.map((row) => row.storeId),
      ),
    );
  }
  const groups: string[][] = [];
  for (const { month } of missing) {
    const last = groups.at(-1);
    if (last && last.length < batchMonths[dataset] && shiftMonth(last.at(-1)!, 1) === month)
      last.push(month);
    else groups.push([month]);
  }
  return groups.map((group) => window(group[0], group.at(-1)!, storeIds));
}

// Primeiro mês a partir do qual todas as entradas até o mês corrente foram extraídas.
export function contiguousStart(months: Iterable<string>, currentMonth: string) {
  const covered = new Set(months);
  let first: string | null = null;
  for (let month = currentMonth; covered.has(month); month = shiftMonth(month, -1)) first = month;
  return first;
}
export const isOpening = (month: string) => month === openingPartition;
