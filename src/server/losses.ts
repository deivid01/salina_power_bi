import { z } from 'zod';
import { db } from './db';
import { salesReport, salesScope } from './sales';
import { periodCoverage } from '@/domain/coverage';
import type { Actor } from '@/domain/access';
import { invisibleLossCode, lossRate, lossSourceVersion, visibleLossCodes } from '@/domain/losses';
import { accumulatedValues, daysBetween } from '@/domain/sales-targets';
import { sumComplete } from '@/domain/financial';
import type { Prisma } from '@/generated/prisma/client';

const integer = z.coerce.number().int().nonnegative();
export async function lossScope(actor: Actor, params: URLSearchParams) {
  const sales = await salesScope(actor, params);
  const optionalId = (key: string) =>
    params.get(key) ? integer.parse(params.get(key)) : undefined;
  return {
    ...sales,
    codes: z.enum(['visible', 'invisible', 'all']).parse(params.get('type') || 'all'),
    code: optionalId('code'),
    groupId: optionalId('group'),
    subgroupId: optionalId('subgroup'),
    productId: z
      .string()
      .max(40)
      .parse(params.get('product') ?? ''),
    search: z
      .string()
      .trim()
      .max(100)
      .parse(params.get('q') ?? ''),
    sort: z
      .enum(['replacementCost', 'quantity', 'retail'])
      .parse(params.get('sort') || 'replacementCost'),
    page: z.coerce
      .number()
      .int()
      .min(1)
      .max(9999)
      .parse(params.get('page') ?? 1),
  };
}

const typeOf = (code: number) => (code === invisibleLossCode ? 'invisible' : 'visible');
const valuation = {
  quantity: true,
  withoutTax: true,
  averageCost: true,
  replacementCost: true,
  retail: true,
} as const;
const sums = { _sum: valuation, _count: { ...valuation, _all: true } } as const;
type Totals = {
  _count: Record<keyof typeof valuation | '_all', number>;
  _sum: Record<keyof typeof valuation, { toString(): string } | null>;
};
function field(row: Totals, name: keyof typeof valuation) {
  return row._count[name] === row._count._all ? (row._sum[name]?.toString() ?? null) : null;
}
function signed(rows: Totals[]) {
  return rows.length ? sumComplete(rows.map((row) => field(row, 'replacementCost'))) : '0';
}

export async function lossReport(
  input: Awaited<ReturnType<typeof lossScope>>,
  limit = 25,
  detail = true,
) {
  const {
    start,
    end,
    storeIds,
    sectionId,
    groupId,
    subgroupId,
    productId,
    search,
    code,
    codes,
    sort,
    page,
  } = input;
  const range = { date: { gte: start, lte: end }, storeId: { in: storeIds } };
  const eligible =
    codes === 'invisible'
      ? [invisibleLossCode]
      : codes === 'visible'
        ? [...visibleLossCodes]
        : [...visibleLossCodes, invisibleLossCode];
  const where: Prisma.InventoryAdjustmentWhereInput = {
    ...range,
    ...(sectionId ? { sectionId } : {}),
    groupId,
    subgroupId,
    code: { in: code === undefined ? eligible : eligible.filter((id) => id === code) },
    ...(productId ? { productId } : {}),
    ...(search
      ? {
          OR: [
            { productId: { contains: search } },
            { productName: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const exactDenominator =
    groupId === undefined && subgroupId === undefined && !productId && !search;
  const groupKeys = [
    'productId',
    'productName',
    'sectionId',
    'groupId',
    'subgroupId',
    'unit',
    'code',
  ] as const;
  const [sales, extracted, targets] = await Promise.all([
    exactDenominator ? salesReport(input, true) : null,
    db.$transaction(
      async (tx) => {
        const coverage = await tx.lossCoverage.findMany({
          where: { ...range, sourceVersion: lossSourceVersion },
        });
        const byDay = await tx.inventoryAdjustment.groupBy({
          by: ['date', 'storeId', 'sectionId', 'code'],
          where,
          ...sums,
        });
        const products = detail
          ? await tx.inventoryAdjustment.groupBy({
              by: [...groupKeys],
              where,
              ...sums,
              orderBy: [
                { _sum: { [sort]: 'asc' } },
                { productId: 'asc' },
                { productName: 'asc' },
                { sectionId: 'asc' },
                { groupId: 'asc' },
                { subgroupId: 'asc' },
                { unit: 'asc' },
                { code: 'asc' },
              ],
              skip: (page - 1) * limit,
              take: limit + 1,
            })
          : [];
        const dimensions = detail
          ? await tx.inventoryAdjustment.groupBy({
              by: ['groupId', 'subgroupId'],
              where: { ...range, ...(sectionId ? { sectionId } : {}) },
              orderBy: [{ groupId: 'asc' }, { subgroupId: 'asc' }],
              take: 2000,
            })
          : [];
        return { coverage, byDay, products, dimensions };
      },
      { isolationLevel: 'RepeatableRead' },
    ),
    exactDenominator && code === undefined && start.slice(0, 7) === end.slice(0, 7)
      ? db.target.findMany({
          where: {
            storeId: { in: storeIds },
            sectionId,
            month: start.slice(0, 7),
            unit: 'percentage',
            kind: { in: ['loss_visible', 'loss_invisible'] },
          },
        })
      : [],
  ]);
  const { coverage, byDay, products, dimensions } = extracted;
  const status = periodCoverage(start, end, storeIds, coverage);
  const covered = new Set(coverage.map((row) => row.date + ':' + row.storeId));
  const dates = daysBetween(start, end);
  function totals(rows: typeof byDay, ok: boolean, denominator: string | null) {
    const get = (type: 'visible' | 'invisible') => {
      if (!ok || !eligible.some((id) => typeOf(id) === type && (code === undefined || code === id)))
        return { amount: null, rate: null, signed: null };
      const value = signed(rows.filter((row) => typeOf(row.code) === type));
      return { ...lossRate(value, denominator), signed: value };
    };
    return { sales: denominator, visible: get('visible'), invisible: get('invisible') };
  }
  const daily = dates.map((date, index) => ({
    date,
    ...totals(
      byDay.filter((row) => row.date === date),
      storeIds.every((id) => covered.has(date + ':' + id)),
      sales?.daily[index].sales ?? null,
    ),
  }));
  const visibleRunning = accumulatedValues(daily.map((day) => day.visible.signed));
  const invisibleRunning = accumulatedValues(daily.map((day) => day.invisible.signed));
  const stores = storeIds.map((id) => ({
    storeId: id,
    ...totals(
      byDay.filter((row) => row.storeId === id),
      dates.every((date) => covered.has(date + ':' + id)),
      sales?.stores.find((row) => row.storeId === id)?.sales ?? null,
    ),
  }));
  return {
    ...status,
    salesMissing: sales?.missingCount ?? 0,
    denominatorAvailable: exactDenominator,
    ...totals(byDay, status.complete, sales?.sales ?? null),
    daily: daily.map((day, index) => ({
      ...day,
      visibleAccumulated: lossRate(visibleRunning[index], null).amount,
      invisibleAccumulated: lossRate(invisibleRunning[index], null).amount,
    })),
    stores,
    targets: targets
      .filter(
        (target) =>
          codes === 'all' ||
          target.kind === (codes === 'visible' ? 'loss_visible' : 'loss_invisible'),
      )
      .map((target) => {
        const type = target.kind === 'loss_visible' ? 'visible' : 'invisible';
        return {
          id: target.id,
          type,
          storeId: target.storeId,
          target: target.value.toString(),
          actual: stores.find((store) => store.storeId === target.storeId)?.[type].rate ?? null,
        };
      }),
    sections: [
      ...new Set([
        ...byDay.map((row) => row.sectionId),
        ...(sales?.sections.map((row) => row.sectionId) ?? []),
      ]),
    ].map((id) => ({
      sectionId: id,
      ...totals(
        byDay.filter((row) => row.sectionId === id),
        status.complete,
        sales?.sections.find((row) => row.sectionId === id)?.sales ?? null,
      ),
    })),
    products: products.slice(0, limit).map((row) => ({
      productId: row.productId,
      productName: row.productName,
      sectionId: row.sectionId,
      groupId: row.groupId,
      subgroupId: row.subgroupId,
      unit: row.unit,
      code: row.code,
      type: typeOf(row.code),
      quantity: field(row, 'quantity'),
      withoutTax: field(row, 'withoutTax'),
      averageCost: field(row, 'averageCost'),
      replacementCost: field(row, 'replacementCost'),
      retail: field(row, 'retail'),
    })),
    hasNext: products.length > limit,
    dimensions,
  };
}
