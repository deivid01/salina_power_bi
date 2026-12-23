import Decimal from 'decimal.js';
import { Prisma } from '@/generated/prisma/client';
import { db } from './db';
import { COMMERCIAL_SOURCE_VERSION, SOURCE_VERSION } from './oracle';
import {
  averagePeriod,
  cycles,
  merchandiseSections,
  minus,
  monthlySourceVersions,
  monthsBetween,
  openingPartition,
  shiftMonth,
  turnover,
  type MonthlyDataset,
} from '@/domain/finance';
import { networkCoverage } from '@/domain/monthly-sync';
import { ratio, salesGiveawaySection } from '@/domain/financial';
import { invisibleLossCode, lossSourceVersion, visibleLossCodes } from '@/domain/losses';
import { ledger, monthStatus } from '@/domain/accounting';
import { dayCount, monthWindow, shiftDay } from '@/domain/sales-targets';
import { localDay } from '@/domain/sync-jobs';

export type Period = { start: string; end: string };
export type Demand = Period & { storeIds: number[]; dataset: MonthlyDataset | 'sales' | 'losses' };
type Text = string | null;

export async function datasetCoverage(storeIds: number[]) {
  const rows = (await db.datasetCoverage.findMany()).filter(
    (row) => row.sourceVersion === monthlySourceVersions[row.dataset as MonthlyDataset],
  );
  const today = localDay();
  const currentMonth = today.slice(0, 7);
  const find = (dataset: MonthlyDataset, month: string, storeId: number) =>
    rows.find((r) => r.dataset === dataset && r.month === month && r.storeId === storeId);
  const opening = find('finance', openingPartition, networkCoverage)?.through ?? null;
  const financeRow = find('finance', currentMonth, networkCoverage);
  const financeThrough = financeRow ? shiftDay(localDay(financeRow.completedAt), -1) : null;
  const inventoryThrough =
    storeIds
      .map(
        (id) =>
          rows
            .filter((r) => r.dataset === 'inventory' && r.storeId === id && r.through)
            .map((r) => r.through)
            .sort()
            .at(-1) ?? '',
      )
      .sort()[0] || null;
  const yesterday = shiftDay(today, -1);

  // Último dia com saldo de estoque e títulos fechados, limitado ao fim solicitado.
  function closed(period: Period, datasets: MonthlyDataset[]) {
    const limits = [period.end, yesterday];
    if (datasets.includes('inventory') && inventoryThrough) limits.push(inventoryThrough);
    if (datasets.includes('finance') && financeThrough) limits.push(financeThrough);
    const end = limits.sort()[0];
    return end < period.start ? null : { start: period.start, end };
  }
  function status(period: Period, dataset: MonthlyDataset) {
    const months = monthsBetween(period.start, period.end);
    if (dataset === 'inventory') {
      const pairs = months.flatMap((month) => storeIds.map((storeId) => ({ month, storeId })));
      return {
        missing: pairs.some((pair) => !find(dataset, pair.month, pair.storeId)),
        unavailable: pairs.some((pair) => find(dataset, pair.month, pair.storeId)?.through === ''),
      };
    }
    if (dataset === 'accounting')
      return {
        missing: months.some((month) => !find(dataset, month, networkCoverage)),
        unavailable: months.some((month) => find(dataset, month, networkCoverage)?.through === ''),
      };
    // O saldo de um dia depende de todas as entradas anteriores e das baixas posteriores.
    const needed = opening && opening <= period.start ? monthsBetween(opening, today) : null;
    return {
      missing: !needed || needed.some((month) => !find(dataset, month, networkCoverage)),
      unavailable: false,
    };
  }
  const ready = (period: Period | null, dataset: MonthlyDataset) => {
    if (!period) return false;
    const state = status(period, dataset);
    return !state.missing && !state.unavailable;
  };
  const demand = (period: Period, datasets: MonthlyDataset[]): Demand[] =>
    datasets
      .filter((dataset) => status(period, dataset).missing)
      .map((dataset) => ({ ...period, storeIds, dataset }));
  const updated = (datasets: MonthlyDataset[]) =>
    rows
      .filter((row) => datasets.includes(row.dataset as MonthlyDataset))
      .map((row) => row.completedAt)
      .sort((a, b) => +b - +a)[0] ?? null;
  return { opening, inventoryThrough, closed, status, ready, demand, updated, find, today };
}
export type Coverage = Awaited<ReturnType<typeof datasetCoverage>>;

const windows = (periods: Period[]) => Prisma.sql`(SELECT * FROM unnest(
  ${periods.map((_, i) => i)}::int[], ${periods.map((p) => p.start)}::text[], ${periods.map((p) => p.end)}::text[]
) AS w("id","start","end")) w`;
const sum = (rows: Text[]) =>
  rows.reduce<Decimal>((total, value) => total.plus(value ?? 0), new Decimal(0)).toFixed(6);

export type StockAmounts = {
  window: number;
  storeId: number;
  sectionId: number;
  stockDays: string;
  negativeDays: string;
  cogs: string;
  salesWithoutCost: string;
};
export const stockAmounts = (periods: Period[], storeIds: number[], sectionId = 0) =>
  db.$queryRaw<StockAmounts[]>`
    SELECT w."id" AS "window",d."storeId",d."sectionId",SUM(d."stockValue")::text AS "stockDays",
      SUM(d."negativeValue")::text AS "negativeDays",SUM(d."cogs")::text AS "cogs",
      SUM(d."salesWithoutCost")::text AS "salesWithoutCost"
    FROM ${windows(periods)} JOIN "StockDaily" d ON d."date" BETWEEN w."start" AND w."end"
    WHERE d."storeId" = ANY(${storeIds}::int[])
      AND d."sectionId" = ANY(${sectionId ? [sectionId] : [...merchandiseSections]}::int[])
      AND d."sectionId" = ANY(${[...merchandiseSections]}::int[])
    GROUP BY 1,2,3`;

export type TitleAmounts = {
  window: number;
  key: string;
  role: string;
  label: string | null;
  balanceDays: string;
  flow: string;
  contractDays: string;
  settled: string;
  settledDays: string;
  delayDays: string;
};
/* Um título compõe o saldo do dia quando entrou até ele e foi baixado depois dele, a mesma
   convenção de fechamento diário do estoque. */
export function titleAmounts(
  periods: Period[],
  storeIds: number[],
  opening: string,
  by: 'store' | 'supplier' | 'method' = 'store',
) {
  const key =
    by === 'store'
      ? Prisma.sql`t."storeId"::text`
      : by === 'supplier'
        ? Prisma.sql`t."supplierId"::text`
        : Prisma.sql`t."method"`;
  const roles =
    by === 'supplier'
      ? ['merchandise']
      : by === 'method'
        ? ['sale', 'billing']
        : ['merchandise', 'supplier_return', 'sale', 'billing'];
  // OFFSET 0 mantém a conversão das datas em uma vez por janela, e não por título.
  return db.$queryRaw<TitleAmounts[]>`
    SELECT w."id" AS "window",${key} AS "key",t."role",MAX(t."supplierName") AS "label",
      SUM(t."amount"*GREATEST(0,LEAST(w."to"+1,COALESCE(t."settledDate",w."to"+1))
        -GREATEST(w."from",t."entryDate")))::text AS "balanceDays",
      COALESCE(SUM(t."amount") FILTER (WHERE t."entryDate">=w."from"),0)::text AS "flow",
      COALESCE(SUM(t."amount"*(t."dueDate"-t."entryDate")) FILTER (WHERE t."entryDate">=w."from"),0)::text AS "contractDays",
      COALESCE(SUM(t."amount") FILTER (WHERE t."settledDate"<=w."to"),0)::text AS "settled",
      COALESCE(SUM(t."amount"*(t."settledDate"-t."entryDate")) FILTER (WHERE t."settledDate"<=w."to"),0)::text AS "settledDays",
      COALESCE(SUM(t."amount"*(t."settledDate"-t."dueDate")) FILTER (WHERE t."settledDate"<=w."to"),0)::text AS "delayDays"
    FROM (SELECT "id","start"::date AS "from","end"::date AS "to" FROM ${windows(periods)} OFFSET 0) w JOIN "FinanceTitle" t
      ON t."entryDate"<=w."to" AND (t."settledDate" IS NULL OR t."settledDate">=w."from")
    WHERE t."storeId" = ANY(${storeIds}::int[]) AND t."role" = ANY(${roles}::text[])
      AND (t."month"=${openingPartition} OR t."month">=${opening.slice(0, 7)})
    GROUP BY 1,2,3`;
}

const average = (total: string, days: number) => new Decimal(total).div(days).toFixed(6);
export function stockMeasures(rows: Omit<StockAmounts, 'window'>[], days: number) {
  const stock = average(sum(rows.map((row) => row.stockDays)), days);
  const cogs = sum(rows.map((row) => row.cogs));
  const rotation = turnover(cogs, stock);
  return {
    stock,
    negativeStock: average(sum(rows.map((row) => row.negativeDays)), days),
    cogs,
    salesWithoutCost: sum(rows.map((row) => row.salesWithoutCost)),
    turnover: rotation,
    stockDays: averagePeriod(stock, cogs, days),
  };
}
export function titleMeasures(rows: Omit<TitleAmounts, 'window'>[], days: number) {
  const pick = (
    roles: string[],
    field: 'balanceDays' | 'flow' | 'contractDays' | 'settled' | 'settledDays' | 'delayDays',
  ) => sum(rows.filter((row) => roles.includes(row.role)).map((row) => row[field]));
  const purchases = pick(['merchandise'], 'flow');
  const returns = pick(['supplier_return'], 'flow');
  const netPurchases = minus(purchases, returns);
  const creditSales = pick(['sale'], 'flow');
  const payables = average(pick(['merchandise'], 'balanceDays'), days);
  const receivables = average(pick(['sale', 'billing'], 'balanceDays'), days);
  return {
    purchases,
    returns,
    netPurchases,
    payables,
    creditSales,
    receivables,
    paymentDays: averagePeriod(payables, netPurchases, days),
    receiptDays: averagePeriod(receivables, creditSales, days),
    paymentContract: ratio(pick(['merchandise'], 'contractDays'), purchases, false),
    paymentActual: ratio(
      pick(['merchandise'], 'settledDays'),
      pick(['merchandise'], 'settled'),
      false,
    ),
    paymentDelay: ratio(
      pick(['merchandise'], 'delayDays'),
      pick(['merchandise'], 'settled'),
      false,
    ),
    receiptContract: ratio(pick(['sale'], 'contractDays'), creditSales, false),
    receiptActual: ratio(pick(['sale'], 'settledDays'), pick(['sale'], 'settled'), false),
    receiptDelay: ratio(pick(['sale'], 'delayDays'), pick(['sale'], 'settled'), false),
  };
}
export type CycleMeasures = ReturnType<typeof stockMeasures> &
  ReturnType<typeof titleMeasures> &
  ReturnType<typeof cycles>;

// Cada janela é apurada pelos valores somados das lojas; razões nunca são médias de razões.
export async function cycleMeasures(
  periods: (Period | null)[],
  storeIds: number[],
  coverage: Coverage,
) {
  const valid = periods.map(
    (period) => coverage.ready(period, 'inventory') && coverage.ready(period, 'finance'),
  );
  const usable = periods.filter((_, i) => valid[i]) as Period[];
  const [stock, titles] = usable.length
    ? await Promise.all([
        stockAmounts(usable, storeIds),
        titleAmounts(usable, storeIds, coverage.opening!),
      ])
    : [[], []];
  let next = 0;
  return periods.map((period, i) => {
    if (!valid[i] || !period) return null;
    const id = next++;
    const days = dayCount(period.start, period.end);
    const measure = (ids: number[]): CycleMeasures => {
      const inventory = stockMeasures(
        stock.filter((row) => row.window === id && ids.includes(row.storeId)),
        days,
      );
      const finance = titleMeasures(
        titles.filter((row) => row.window === id && ids.includes(Number(row.key))),
        days,
      );
      return {
        ...inventory,
        ...finance,
        ...cycles(inventory.stockDays, finance.receiptDays, finance.paymentDays),
      };
    };
    return {
      ...period,
      days,
      network: measure(storeIds),
      stores: storeIds.map((storeId) => ({ storeId, ...measure([storeId]) })),
    };
  });
}

// Meses encerrados até o fim informado, com o último limitado ao dia fechado.
export function trailingMonths(end: string, count: number): Period[] {
  const last = end.slice(0, 7);
  return Array.from({ length: count }, (_, i) => {
    const window = monthWindow(shiftMonth(last, i - count + 1));
    return { start: window.start, end: window.end > end ? end : window.end };
  });
}

export type SalesAmounts = {
  window: number;
  storeId: number;
  sectionId: number;
  sales: Text;
  replacementCost: Text;
};
export async function salesAmounts(periods: Period[], storeIds: number[], sectionId = 0) {
  const [rows, covered] = await Promise.all([
    db.$queryRaw<SalesAmounts[]>`
      SELECT w."id" AS "window",s."storeId",s."sectionId",
        CASE WHEN COUNT(s."commercialSales")=COUNT(*) THEN SUM(s."commercialSales")::text END AS "sales",
        CASE WHEN COUNT(s."replacementCost")=COUNT(*) THEN SUM(s."replacementCost")::text END AS "replacementCost"
      FROM ${windows(periods)} JOIN "SalesDaily" s ON s."date" BETWEEN w."start" AND w."end"
      WHERE s."storeId" = ANY(${storeIds}::int[]) AND s."sourceVersion"=${SOURCE_VERSION}
        AND s."sectionId"<>${salesGiveawaySection} AND (${sectionId}=0 OR s."sectionId"=${sectionId})
      GROUP BY 1,2,3`,
    db.$queryRaw<{ window: number; storeId: number; days: number }[]>`
      SELECT w."id" AS "window",c."storeId",COUNT(*)::int AS "days"
      FROM ${windows(periods)} JOIN "SyncCoverage" c ON c."date" BETWEEN w."start" AND w."end"
      WHERE c."storeId" = ANY(${storeIds}::int[]) AND c."sourceVersion"=${SOURCE_VERSION}
        AND c."commercialVersion"=${COMMERCIAL_SOURCE_VERSION}
      GROUP BY 1,2`,
  ]);
  return { rows, complete: completeWindows(periods, storeIds, covered) };
}
const completeWindows = (
  periods: Period[],
  storeIds: number[],
  covered: { window: number; storeId: number; days: number }[],
) =>
  periods.map((period, id) =>
    storeIds.every(
      (storeId) =>
        covered.find((row) => row.window === id && row.storeId === storeId)?.days ===
        dayCount(period.start, period.end),
    ),
  );

export async function lossAmounts(periods: Period[], storeIds: number[], sectionId = 0) {
  const [rows, covered] = await Promise.all([
    db.$queryRaw<
      {
        window: number;
        storeId: number;
        sectionId: number | null;
        invisible: boolean;
        amount: Text;
      }[]
    >`
      SELECT w."id" AS "window",a."storeId",a."sectionId",a."code"=${invisibleLossCode} AS "invisible",
        CASE WHEN COUNT(a."replacementCost")=COUNT(*) THEN SUM(a."replacementCost")::text END AS "amount"
      FROM ${windows(periods)} JOIN "InventoryAdjustment" a ON a."date" BETWEEN w."start" AND w."end"
      WHERE a."storeId" = ANY(${storeIds}::int[]) AND (${sectionId}=0 OR a."sectionId"=${sectionId})
        AND a."code" = ANY(${[...visibleLossCodes, invisibleLossCode]}::int[])
      GROUP BY 1,2,3,4`,
    db.$queryRaw<{ window: number; storeId: number; days: number }[]>`
      SELECT w."id" AS "window",c."storeId",COUNT(*)::int AS "days"
      FROM ${windows(periods)} JOIN "LossCoverage" c ON c."date" BETWEEN w."start" AND w."end"
      WHERE c."storeId" = ANY(${storeIds}::int[]) AND c."sourceVersion"=${lossSourceVersion}
      GROUP BY 1,2`,
  ]);
  return { rows, complete: completeWindows(periods, storeIds, covered) };
}

export async function ledgers(months: string[]) {
  const today = localDay();
  const rows = await db.accountBalance.findMany({ where: { month: { in: months } } });
  const grouped = Map.groupBy(rows, (row) => row.month);
  return new Map(
    [...grouped].map(([month, accounts]) => {
      const book = ledger(
        accounts.map((row) => ({
          code: row.code,
          name: row.name,
          level: row.level,
          opening: row.opening.toString(),
          debit: row.debit.toString(),
          credit: row.credit.toString(),
          closing: row.closing.toString(),
        })),
      );
      return [month, { book, status: monthStatus(book, month, today) }];
    }),
  );
}
