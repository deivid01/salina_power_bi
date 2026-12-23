import Decimal from 'decimal.js';
import type { Actor } from '@/domain/access';
import { ratio, variation, sumComplete } from '@/domain/financial';
import { localDay } from '@/domain/sync-jobs';
import { analytics } from './analytics';
import { db } from './db';
import { scope } from './auth';
import { storeIds } from '@/domain/filters';

export async function executive(user: Actor, params: URLSearchParams) {
  const current = await analytics(user, params);
  const days = (Date.parse(current.end) - Date.parse(current.start)) / 86400000 + 1;
  const previousEnd = new Date(Date.parse(current.start) - 86400000).toISOString().slice(0, 10),
    previousStart = new Date(Date.parse(current.start) - days * 86400000)
      .toISOString()
      .slice(0, 10);
  const today = localDay();
  const make = (start: string, end: string) =>
    new URLSearchParams({ ...Object.fromEntries(params), start, end });
  const [previous, todayData, monthData, expenses, scenarios, salesTargets, manualTargets] =
    await Promise.all([
      analytics(user, make(previousStart, previousEnd)),
      analytics(user, make(today, today)),
      analytics(user, make(today.slice(0, 7) + '-01', today)),
      db.expense.findMany({
        where: { deletedAt: null, competence: current.start.slice(0, 7) },
        include: { allocations: true },
        take: 5001,
      }),
      db.cashScenario.findMany({
        where: {
          storeId: {
            in: scope(user, storeIds(params.get('store'))),
          },
          endDate: { gte: today },
          startDate: { lte: today },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      db.target.findMany({
        where: {
          kind: 'sales',
          unit: 'currency',
          month: current.start.slice(0, 7),
          storeId: { in: current.stores.map((s) => s.id) },
        },
      }),
      db.target.findMany({
        where: {
          month: current.start.slice(0, 7),
          storeId: { in: current.stores.map((s) => s.id) },
          manualValue: { not: null },
          ...(params.get('section') ? { sectionId: Number(params.get('section')) } : {}),
        },
        take: 501,
      }),
    ]);
  const monthlyTarget = (storeId: number, sectionId: number) =>
    current.start.slice(0, 7) === current.end.slice(0, 7)
      ? (salesTargets
          .find((t) => t.storeId === storeId && t.sectionId === sectionId)
          ?.value.toString() ?? null)
      : null;
  const covered = (data: typeof current, store: number) =>
    data.coverage.filter((c) => c.storeId === store).length === days;
  const sumObserved = (values: (string | null)[]) => (values.length ? sumComplete(values) : '0');
  const storeSum = (data: typeof current, store: number) =>
    covered(data, store)
      ? sumObserved(data.daily.filter((r) => r.storeId === store).map((r) => r.sales))
      : null;
  const stores = current.stores
    .map((store) => {
      const sales = storeSum(current, store.id),
        prior = storeSum(previous, store.id);
      return {
        ...store,
        sales,
        previous: prior,
        growth: variation(sales, prior),
        complete: covered(current, store.id),
        target: monthlyTarget(store.id, Number(params.get('section') ?? 0)),
        achievement: ratio(sales, monthlyTarget(store.id, Number(params.get('section') ?? 0))),
      };
    })
    .sort((a, b) =>
      current.complete ? new Decimal(b.sales ?? -1).comparedTo(a.sales ?? -1) : a.id - b.id,
    );
  const breakdown = current.breakdown.map((row) => {
    const previousRow = previous.breakdown.find(
      (r) => r.storeId === row.storeId && r.sectionId === row.sectionId,
    );
    const prior = covered(previous, row.storeId) ? (previousRow ? previousRow.sales : '0') : null;
    return {
      ...row,
      previous: prior,
      growth: variation(covered(current, row.storeId) ? row.sales : null, prior),
      target: monthlyTarget(row.storeId, row.sectionId),
      achievement: ratio(
        covered(current, row.storeId) ? row.sales : null,
        monthlyTarget(row.storeId, row.sectionId),
      ),
      complete: covered(current, row.storeId),
      participation: current.complete ? ratio(row.sales, current.sales) : null,
    };
  });
  const daily = [];
  let accumulated: Decimal | null = new Decimal(0),
    previousAccumulated: Decimal | null = new Decimal(0);
  for (let n = 0; n < days; n++) {
    const date = new Date(Date.parse(current.start) + n * 86400000).toISOString().slice(0, 10),
      priorDate = new Date(Date.parse(previousStart) + n * 86400000).toISOString().slice(0, 10);
    const value = current.stores.every((s) =>
      current.coverage.some((c) => c.date === date && c.storeId === s.id),
    )
      ? sumObserved(current.daily.filter((r) => r.date === date).map((r) => r.sales))
      : null;
    const prior = previous.stores.every((s) =>
      previous.coverage.some((c) => c.date === priorDate && c.storeId === s.id),
    )
      ? sumObserved(previous.daily.filter((r) => r.date === priorDate).map((r) => r.sales))
      : null;
    accumulated = accumulated === null || value === null ? null : accumulated.plus(value);
    previousAccumulated =
      previousAccumulated === null || prior === null ? null : previousAccumulated.plus(prior);
    daily.push({
      date,
      current: value,
      previous: prior,
      accumulated: accumulated?.toFixed(6) ?? null,
      previousAccumulated: previousAccumulated?.toFixed(6) ?? null,
    });
  }
  const selectedStores = current.stores.map((s) => s.id);
  const storeExpense = (storeId: number) =>
    expenses
      .filter((e) => e.storeId === storeId || e.allocations.some((a) => a.storeId === storeId))
      .reduce(
        (sum, e) =>
          sum.plus(
            e.allocations.length
              ? e.allocations
                  .filter((a) => a.storeId === storeId)
                  .reduce((s, a) => s.plus(a.amount.toString()), new Decimal(0))
              : e.amount.toString(),
          ),
        new Decimal(0),
      )
      .toFixed(2);
  const cash = current.stores.map((store) => {
    const row = scenarios.find((s) => s.storeId === store.id);
    const result = row?.result as
      | { complete?: boolean; capacity?: string; minimum?: string; shortageDate?: string }
      | undefined;
    return {
      storeId: store.id,
      id: row?.id,
      asOf: row?.createdAt,
      capacity: result?.complete ? result.capacity : null,
      minimum: result?.complete ? result.minimum : null,
      shortageDate: result?.shortageDate ?? null,
    };
  });
  const cashComplete = cash.every((s) => s.capacity != null);
  const corporate = expenses
    .filter((e) => e.allocationMode === 'corporate')
    .reduce((sum, e) => sum.plus(e.amount.toString()), new Decimal(0));
  return {
    ...current,
    previous: {
      start: previousStart,
      end: previousEnd,
      sales: previous.sales,
      complete: previous.complete,
    },
    growth: variation(current.sales, previous.sales),
    achievement: ratio(monthData.sales, monthData.target),
    todaySales: todayData.sales,
    monthSales: monthData.sales,
    monthTarget: monthData.target,
    stores,
    breakdown,
    dailyComparison: daily,
    expenseAmount:
      expenses.length === 0 || expenses.length > 5000
        ? null
        : selectedStores
            .reduce((s, id) => s.plus(storeExpense(id)), new Decimal(0))
            .plus(params.get('store') ? 0 : corporate)
            .toFixed(2),
    cash,
    cashCapacity: cashComplete ? sumComplete(cash.map((c) => c.capacity)) : null,
    cashScope: 'separate_stores',
    manualIndicators: manualTargets.slice(0, 500).map((t) => ({
      id: t.id,
      storeId: t.storeId,
      sectionId: t.sectionId,
      name: t.indicatorName,
      month: t.month,
      unit: t.unit,
      target: t.value.toString(),
      actual: t.manualValue!.toString(),
      difference: t.manualValue!.minus(t.value).toString(),
      evidence: t.evidenceNote,
    })),
    manualIndicatorsTruncated: manualTargets.length > 500,
    financialStatus: {
      netRevenue: 'awaiting_accounting',
      cogs: 'awaiting_accounting',
      grossMargin: 'awaiting_accounting',
      ticket: 'missing_receipt_denominator',
      loss: 'missing_validated_loss_source',
    },
  };
}
