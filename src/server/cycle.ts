import Decimal from 'decimal.js';
import { averagePeriod } from '@/domain/finance';
import { ratio } from '@/domain/financial';
import { dayCount } from '@/domain/sales-targets';
import {
  cycleMeasures,
  datasetCoverage,
  ledgers,
  titleAmounts,
  trailingMonths,
  type Period,
} from './finance-core';
import { incomeStatement, balanceSheet, resultAvailable } from '@/domain/accounting';
import { shiftMonth, wholeMonths, monthsBetween } from '@/domain/finance';
import { networkStores } from '@/domain/access';
import { db } from './db';

export type CycleScope = Period & { storeIds: number[] };

export async function cycleReport(input: CycleScope, summary = false) {
  const { storeIds } = input;
  const requested = { start: input.start, end: input.end };
  const coverage = await datasetCoverage(storeIds);
  const period = coverage.closed(requested, ['inventory', 'finance']);
  const target = period ?? requested;
  const inventory = coverage.status(target, 'inventory');
  const months = period && !summary ? trailingMonths(period.end, 12) : [];
  const [current, ...history] = await cycleMeasures([period, ...months], storeIds, coverage);
  const financeReady = coverage.ready(period, 'finance');
  const [suppliers, methods, check, targets] = await Promise.all([
    financeReady && period && !summary
      ? titleAmounts([period], storeIds, coverage.opening!, 'supplier')
      : [],
    financeReady && period && !summary
      ? titleAmounts([period], storeIds, coverage.opening!, 'method')
      : [],
    period && !summary ? accountingStockDays(period, storeIds) : null,
    db.target.findMany({
      where: {
        storeId: { in: storeIds },
        sectionId: 0,
        month: target.end.slice(0, 7),
        unit: 'days',
        kind: { in: ['stock_days', 'payment_days', 'receipt_days', 'financial_cycle'] },
      },
      orderBy: [{ storeId: 'asc' }, { kind: 'asc' }],
    }),
  ]);
  const days = period ? dayCount(period.start, period.end) : 0;
  const paid = suppliers.reduce((sum, row) => sum.plus(row.flow), new Decimal(0));
  const actuals = {
    stock_days: 'stockDays',
    payment_days: 'paymentDays',
    receipt_days: 'receiptDays',
    financial_cycle: 'financial',
  } as const;
  return {
    requested,
    period: period && { ...period, days },
    storeIds,
    complete: Boolean(current),
    unavailable: inventory.unavailable,
    missing: coverage.demand(target, ['inventory', 'finance']),
    lastUpdate: coverage.updated(['inventory', 'finance']),
    network: current?.network ?? null,
    stores: current?.stores ?? [],
    months: months.map((month, i) => ({ ...month, measures: history[i]?.network ?? null })),
    suppliers: suppliers
      .filter((row) => new Decimal(row.flow).gt(0) || new Decimal(row.balanceDays).gt(0))
      .map((row) => {
        const balance = new Decimal(row.balanceDays).div(days).toFixed(6);
        return {
          id: row.key,
          name: row.label ?? `Fornecedor ${row.key}`,
          purchases: row.flow,
          share: ratio(row.flow, paid.toString()),
          balance,
          periodDays: averagePeriod(balance, row.flow, days),
          contract: ratio(row.contractDays, row.flow, false),
          actual: ratio(row.settledDays, row.settled, false),
          delay: ratio(row.delayDays, row.settled, false),
          paid: row.settled,
        };
      })
      .sort((a, b) => new Decimal(b.purchases).comparedTo(a.purchases)),
    methods: receiptMethods(methods, days),
    accounting: check,
    targets: targets.flatMap((row) => {
      const field = actuals[row.kind as keyof typeof actuals];
      const store = current?.stores.find((item) => item.storeId === row.storeId);
      return [
        {
          id: row.id,
          name: row.indicatorName,
          storeId: row.storeId,
          target: row.value.toString(),
          actual: store?.[field] ?? null,
        },
      ];
    }),
  };
}

function receiptMethods(rows: Awaited<ReturnType<typeof titleAmounts>>, days: number) {
  const total = rows
    .filter((row) => row.role === 'sale')
    .reduce((sum, row) => sum.plus(row.flow), new Decimal(0));
  return [...Map.groupBy(rows, (row) => row.key)]
    .map(([method, group]) => {
      const sale = group.find((row) => row.role === 'sale');
      return {
        method,
        sales: sale?.flow ?? '0',
        share: ratio(sale?.flow ?? '0', total.toString()),
        balance: group
          .reduce((sum, row) => sum.plus(row.balanceDays), new Decimal(0))
          .div(days)
          .toFixed(6),
        received: sale?.settled ?? '0',
        contract: sale ? ratio(sale.contractDays, sale.flow, false) : null,
        actual: sale ? ratio(sale.settledDays, sale.settled, false) : null,
      };
    })
    .sort((a, b) => new Decimal(b.sales).comparedTo(a.sales));
}

// Conferência do prazo de estocagem pelos saldos contábeis: só a rede e meses inteiros com resultado apurável.
async function accountingStockDays(period: Period, storeIds: number[]) {
  if (storeIds.length !== networkStores.length || !wholeMonths(period.start, period.end))
    return null;
  const months = monthsBetween(period.start, period.end);
  const books = await ledgers([shiftMonth(months[0], -1), ...months]);
  const selected = months.map((month) => books.get(month));
  const before = books.get(shiftMonth(months[0], -1));
  if (!before || selected.some((row) => !row || !resultAvailable(row.status))) return null;
  const statement = incomeStatement(selected.map((row) => row!.book));
  const points = [before, ...selected].map((row) => balanceSheet(row!.book).inventories!);
  // Média das médias mensais entre saldo inicial e final de cada mês.
  const average = points
    .slice(1)
    .reduce((sum, value, i) => sum.plus(new Decimal(value).plus(points[i]).div(2)), new Decimal(0))
    .div(months.length)
    .toFixed(6);
  const days = dayCount(period.start, period.end);
  return {
    stock: average,
    cogs: statement.cogs,
    stockDays: averagePeriod(average, statement.cogs, days),
  };
}
