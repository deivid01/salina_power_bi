import { db } from './db';
import { liquidity, monthlySourceVersions, openingPartition, shiftMonth } from '@/domain/finance';
import { accountsOf, balanceSheet, type Ledger, type MonthStatus } from '@/domain/accounting';
import { aging } from '@/domain/aging';
import { networkStores } from '@/domain/access';
import { monthWindow } from '@/domain/sales-targets';
import { rollingStart } from './jobs';
import { datasetCoverage, ledgers } from './finance-core';

function position(month: string, book: Ledger, status: MonthStatus) {
  const sheet = balanceSheet(book);
  return { month, status, ...sheet, ...liquidity(sheet) };
}
async function openTitles(day: string, opening: string) {
  const rows = await db.$queryRaw<{ kind: string; days: number; amount: string }[]>`
    SELECT "kind",(${day}::date-"dueDate")::int AS "days",SUM("amount")::text AS "amount"
    FROM "FinanceTitle"
    WHERE "entryDate"<=${day}::date AND ("settledDate" IS NULL OR "settledDate">${day}::date)
      AND "role" = ANY(${['merchandise', 'other', 'sale', 'billing']}::text[])
      AND ("month"=${openingPartition} OR "month">=${opening.slice(0, 7)})
    GROUP BY 1,2`;
  return {
    payable: aging(rows.filter((row) => row.kind === 'payable')),
    receivable: aging(rows.filter((row) => row.kind === 'receivable')),
  };
}

export async function liquidityReport(input: { month?: string; compare?: string }) {
  const stores = [...networkStores];
  const coverage = await datasetCoverage(stores);
  const { today } = coverage;
  const covered = await db.datasetCoverage.findMany({
    where: {
      dataset: 'accounting',
      sourceVersion: monthlySourceVersions.accounting,
      through: { not: '' },
    },
    orderBy: { month: 'asc' },
  });
  const window = { start: rollingStart(today), end: today };
  const books = await ledgers(covered.map((row) => row.month));
  const months = [...books]
    .map(([month, { book, status }]) => position(month, book, status))
    .sort((a, b) => (a.month < b.month ? -1 : 1));
  // O mês aberto ainda não tem todos os lançamentos; a visão inicial é o último mês completo.
  const fallback = months.findLast((row) => row.status !== 'open')?.month ?? months.at(-1)?.month;
  const selected = input.month ?? fallback;
  const compared = input.compare ?? (selected ? shiftMonth(selected, -1) : undefined);
  const requested = [selected, compared].filter((month) => month !== undefined);
  const missing = [
    ...coverage.demand(window, ['accounting', 'finance']),
    ...requested
      .filter(
        (month) =>
          coverage.status({ start: `${month}-01`, end: `${month}-01` }, 'accounting').missing,
      )
      .map((month) => ({
        start: `${month}-01`,
        end: `${month}-01`,
        storeIds: stores,
        dataset: 'accounting' as const,
      })),
  ];
  const detail = async (month: string | undefined) => {
    const entry = month ? books.get(month) : undefined;
    if (!month || !entry) return null;
    const end = monthWindow(month).end;
    const day = coverage.closed({ start: '1900-01-01', end }, ['finance'])!.end;
    const { book, status } = entry;
    return {
      ...position(month, book, status),
      titlesDay: day,
      titles: coverage.ready({ start: day, end: day }, 'finance')
        ? await openTitles(day, coverage.opening!)
        : null,
      assets: accountsOf(book, '1.1'),
      liabilities: accountsOf(book, '2.1', true),
      longTermLiabilities: accountsOf(book, '2.2', true),
      cashAccounts: accountsOf(book, '1.1.1'),
      investments: accountsOf(book, '1.1').find((row) => row.code === '1.1.3')?.value ?? '0',
      suppliers: accountsOf(book, '2.1', true).find((row) => row.code === '2.1.1')?.value ?? null,
      customers: accountsOf(book, '1.1').find((row) => row.code === '1.1.2')?.value ?? null,
    };
  };
  const [current, comparison] = await Promise.all([detail(selected), detail(compared)]);
  return {
    selected: selected ?? null,
    compared: compared ?? null,
    available: months.map(({ month, status }) => ({ month, status })),
    months: months.slice(-13),
    current,
    comparison,
    missing,
    lastUpdate: coverage.updated(['accounting']),
  };
}
