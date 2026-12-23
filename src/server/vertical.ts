import Decimal from 'decimal.js';
import { z } from 'zod';
import { db } from './db';
import { classifyAbc, defaultAbc, monthsBetween, wholeMonths } from '@/domain/finance';
import { incomeStatement, overNetRevenue, resultAvailable } from '@/domain/accounting';
import { ratio, salesGiveawaySection } from '@/domain/financial';
import { networkStores } from '@/domain/access';
import type { Actor } from '@/domain/access';
import {
  datasetCoverage,
  ledgers,
  salesAmounts,
  trailingMonths,
  type Demand,
  type Period,
} from './finance-core';
import { productFilter, productMonths, turnoverScope } from './turnover';
import { Prisma } from '@/generated/prisma/client';

export const abcInput = z
  .object({
    a: z.number().min(1).max(98),
    b: z.number().min(2).max(99.9),
  })
  .strict()
  .refine((value) => value.b > value.a, 'O limite da classe B deve ser maior que o da classe A.');
export async function abcThresholds() {
  const stored = await db.setting.findUnique({ where: { key: 'abc' } });
  const parsed = abcInput.safeParse(stored?.value);
  return parsed.success ? parsed.data : defaultAbc;
}

export async function verticalScope(actor: Actor, params: URLSearchParams) {
  const scope = await turnoverScope(actor, params);
  return {
    ...scope,
    products: params.get('view') === 'products',
    abc: z.enum(['', 'A', 'B', 'C']).parse(params.get('abc') ?? ''),
  };
}
export type VerticalScope = Awaited<ReturnType<typeof verticalScope>>;
export type VerticalLevel = 'section' | 'group' | 'subgroup' | 'product';

type Item = {
  id: string;
  name: string | null;
  unit: string | null;
  quantity: string | null;
  sales: string;
  replacementCost: string | null;
};
export const levelOf = (
  input: Pick<VerticalScope, 'products' | 'sectionId' | 'groupId' | 'subgroupId'>,
): VerticalLevel =>
  input.products || input.subgroupId !== undefined
    ? 'product'
    : input.groupId !== undefined
      ? 'subgroup'
      : input.sectionId
        ? 'group'
        : 'section';

async function monthlyItems(
  input: VerticalScope,
  level: Exclude<VerticalLevel, 'section'>,
  months: string[],
) {
  const column = Prisma.raw(
    { group: '"groupId"', subgroup: '"subgroupId"', product: '"productId"' }[level],
  );
  const product = level === 'product';
  const rows = await db.$queryRaw<Item[]>`
    SELECT ${column}::text AS "id",${product ? Prisma.sql`MAX("productName")` : Prisma.sql`NULL`} AS "name",
      ${product ? Prisma.sql`MAX("unit")` : Prisma.sql`NULL`} AS "unit",
      ${product ? Prisma.sql`SUM("soldQuantity")::text` : Prisma.sql`NULL`} AS "quantity",
      SUM("sales")::text AS "sales",SUM("replacementCost")::text AS "replacementCost"
    FROM "ProductMonth" WHERE "month" = ANY(${months}::text[]) AND "sectionId"<>${salesGiveawaySection}
      AND ${productFilter({ ...input, search: '' })}
    GROUP BY 1 HAVING SUM("sales")<>0 OR SUM("soldQuantity")<>0`;
  if (product) return rows;
  const names = await db.productGroup.findMany({ where: { sectionId: input.sectionId } });
  return rows.map((row) => ({
    ...row,
    name:
      names.find((item) =>
        level === 'group'
          ? item.groupId === Number(row.id) && item.subgroupId === 0
          : item.groupId === input.groupId && item.subgroupId === Number(row.id),
      )?.name ?? (Number(row.id) < 0 ? 'Não classificado' : `Código ${row.id}`),
  }));
}

export async function verticalReport(input: VerticalScope, limit = 25, summary = false) {
  const { storeIds, sectionId } = input;
  const period: Period = { start: input.start, end: input.end };
  const level = levelOf(input);
  const [thresholds, coverage, sectionNames] = await Promise.all([
    abcThresholds(),
    datasetCoverage(storeIds),
    db.section.findMany(),
  ]);
  const months = summary ? [] : trailingMonths(period.end, 12);
  const sales = await salesAmounts([period, ...months], storeIds);
  const complete = sales.complete[0];
  const nameOf = (id: number) =>
    sectionNames.find((row) => row.id === id)?.name ?? 'Sem seção identificada';
  const detail = level === 'section' ? null : await productMonths(period, storeIds);
  let items: Item[] = [];
  if (level === 'section') {
    if (complete)
      items = [
        ...Map.groupBy(
          sales.rows.filter((row) => row.window === 0),
          (row) => row.sectionId,
        ),
      ].map(([id, rows]) => ({
        id: String(id),
        name: nameOf(id),
        unit: null,
        quantity: null,
        sales: rows.reduce((sum, row) => sum.plus(row.sales ?? 0), new Decimal(0)).toFixed(6),
        replacementCost: rows.some((row) => row.replacementCost === null)
          ? null
          : rows.reduce((sum, row) => sum.plus(row.replacementCost!), new Decimal(0)).toFixed(6),
      }));
  } else if (detail) items = await monthlyItems(input, level, detail.months);
  const { total, rows } = classifyAbc(items, thresholds);
  const profits = rows.map((row) =>
    row.replacementCost === null
      ? null
      : new Decimal(row.sales).minus(row.replacementCost).toFixed(6),
  );
  const profitTotal = profits.some((value) => value === null)
    ? null
    : profits.reduce<Decimal>((sum, value) => sum.plus(value!), new Decimal(0)).toFixed(6);
  const ranked = rows.map((row, i) => ({
    ...row,
    rank: i + 1,
    profit: profits[i],
    profitShare:
      profitTotal && new Decimal(profitTotal).gt(0) ? ratio(profits[i], profitTotal) : null,
    margin: new Decimal(row.sales).gt(0) ? ratio(profits[i], row.sales) : null,
  }));
  const needle = input.search.toLocaleLowerCase('pt-BR');
  const filtered = ranked.filter(
    (row) =>
      (!input.abc || row.abc === input.abc) &&
      (!needle ||
        row.id.includes(input.search) ||
        row.name?.toLocaleLowerCase('pt-BR').includes(needle)),
  );
  const missing: Demand[] = [
    ...(level === 'section' && !complete
      ? [{ ...period, storeIds, dataset: 'sales' as const }]
      : []),
    ...(level === 'section' ? [] : coverage.demand(period, ['inventory'])),
  ];
  const storeTotals = storeIds.map((storeId) =>
    sales.rows
      .filter((row) => row.window === 0 && row.storeId === storeId)
      .reduce((sum, row) => sum.plus(row.sales ?? 0), new Decimal(0)),
  );
  return {
    storeIds,
    level,
    thresholds,
    period: detail ? { start: detail.start, end: detail.end } : period,
    requested: period,
    exact: detail?.exact ?? true,
    complete: level === 'section' ? complete : Boolean(detail),
    missing,
    total: items.length ? total : null,
    profit: items.length ? profitTotal : null,
    path: await path(input, sectionId ? nameOf(sectionId) : null),
    distribution: (['A', 'B', 'C'] as const).map((abc) => {
      const group = ranked.filter((row) => row.abc === abc);
      const amount = group.reduce((sum, row) => sum.plus(row.sales), new Decimal(0)).toFixed(6);
      return { abc, count: group.length, sales: amount, share: ratio(amount, total) };
    }),
    pareto: ranked
      .slice(0, 20)
      .map(({ id, name, sales: value, cumulative }) => ({ id, name, sales: value, cumulative })),
    rows: filtered.slice((input.page - 1) * limit, input.page * limit),
    count: filtered.length,
    itemCount: ranked.length,
    stores:
      level === 'section' && complete
        ? ranked.map((row) => ({
            id: row.id,
            name: row.name,
            shares: storeIds.map((storeId, i) => ({
              storeId,
              share: storeTotals[i].gt(0)
                ? ratio(
                    sales.rows.find(
                      (item) =>
                        item.window === 0 &&
                        item.storeId === storeId &&
                        String(item.sectionId) === row.id,
                    )?.sales ?? '0',
                    storeTotals[i].toString(),
                  )
                : null,
            })),
          }))
        : [],
    history: months.map((month, i) => {
      const facts = sales.rows.filter((row) => row.window === i + 1);
      const amount = facts.reduce((sum, row) => sum.plus(row.sales ?? 0), new Decimal(0));
      return {
        ...month,
        shares: sales.complete[i + 1]
          ? [...Map.groupBy(facts, (row) => row.sectionId)].map(([id, group]) => ({
              id,
              name: nameOf(id),
              share: ratio(
                group.reduce((sum, row) => sum.plus(row.sales ?? 0), new Decimal(0)).toString(),
                amount.toString(),
              ),
            }))
          : null,
      };
    }),
    statement: summary ? null : await statement(period, storeIds, coverage.today),
    lastUpdate: coverage.updated(['inventory']),
  };
}

async function path(input: VerticalScope, section: string | null) {
  if (!input.sectionId) return [];
  const names = await db.productGroup.findMany({ where: { sectionId: input.sectionId } });
  const find = (groupId: number, subgroupId: number) =>
    names.find((row) => row.groupId === groupId && row.subgroupId === subgroupId)?.name;
  return [
    { level: 'section' as const, id: input.sectionId, name: section! },
    ...(input.groupId !== undefined
      ? [
          {
            level: 'group' as const,
            id: input.groupId,
            name: find(input.groupId, 0) ?? 'Não classificado',
          },
        ]
      : []),
    ...(input.groupId !== undefined && input.subgroupId !== undefined
      ? [
          {
            level: 'subgroup' as const,
            id: input.subgroupId,
            name: find(input.groupId, input.subgroupId) ?? 'Não classificado',
          },
        ]
      : []),
  ];
}

// Demonstração consolidada sobre a receita líquida, nos meses do período com resultado apurável.
async function statement(period: Period, storeIds: number[], today: string) {
  if (storeIds.length !== networkStores.length)
    return { lines: null, months: [], excluded: [], reason: 'stores' as const };
  const months = monthsBetween(period.start, period.end);
  const books = await ledgers(months);
  const valid = months.filter((month) => {
    const entry = books.get(month);
    return entry && resultAvailable(entry.status);
  });
  return {
    lines: valid.length
      ? overNetRevenue(incomeStatement(valid.map((month) => books.get(month)!.book)))
      : null,
    months: valid,
    excluded: months
      .filter((month) => !valid.includes(month))
      .map((month) => ({ month, status: books.get(month)?.status ?? null })),
    reason:
      valid.length === months.length && wholeMonths(period.start, period.end) && period.end < today
        ? null
        : ('partial' as const),
  };
}
