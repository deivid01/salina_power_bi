import Decimal from 'decimal.js';
import { z } from 'zod';
import { db } from './db';
import {
  classifyAbc,
  defaultAbc,
  monthParts,
  monthsBetween,
  productDailyCoverage,
  wholeMonths,
} from '@/domain/finance';
import { incomeStatement, overNetRevenue, resultAvailable } from '@/domain/accounting';
import { ratio, salesGiveawaySection } from '@/domain/financial';
import type { HierarchyRow } from '@/domain/hierarchy';
import { normalizeName } from '@/domain/indicators';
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
  // O código do grupo só identifica um grupo dentro da seção, e o do subgrupo, dentro do grupo.
  const groupId = scope.sectionId ? scope.groupId : undefined;
  return {
    ...scope,
    groupId,
    subgroupId: groupId === undefined ? undefined : scope.subgroupId,
    view: z.enum(['', 'groups', 'subgroups', 'products']).parse(params.get('view') ?? ''),
    abc: z.enum(['', 'A', 'B', 'C']).parse(params.get('abc') ?? ''),
  };
}
export type VerticalScope = Awaited<ReturnType<typeof verticalScope>>;
export type VerticalLevel = 'section' | 'group' | 'subgroup' | 'product';

type Item = {
  id: string;
  sectionId: number;
  groupId: number | null;
  subgroupId: number | null;
  name: string | null;
  unit: string | null;
  quantity: string | null;
  sales: string;
  replacementCost: string | null;
};
const levels: VerticalLevel[] = ['section', 'group', 'subgroup', 'product'];
// O filtro define o primeiro nível possível; a visão escolhida pode descer além dele.
export function levelOf(
  input: Pick<VerticalScope, 'view' | 'sectionId' | 'groupId' | 'subgroupId'>,
): VerticalLevel {
  const first =
    input.subgroupId !== undefined ? 3 : input.groupId !== undefined ? 2 : input.sectionId ? 1 : 0;
  const chosen = ['', 'groups', 'subgroups', 'products'].indexOf(input.view);
  return levels[Math.max(first, chosen)];
}

/* Recorte disponível para grupo, subgrupo e produto. Meses incompletos usam as vendas por dia; sem
   elas, a consulta volta aos meses inteiros e avisa pelo campo "exact". */
async function salesDetail(period: Period, storeIds: number[]) {
  const months = await productMonths(period, storeIds);
  if (!months || months.end < period.start) return null;
  const end = period.end < months.end ? period.end : months.end;
  const parts = monthParts({ start: period.start, end });
  if (parts.partial.length) {
    const covered = await db.datasetCoverage.count({
      where: {
        ...productDailyCoverage,
        storeId: { in: storeIds },
        OR: parts.partial.map((part) => ({ month: part.month, through: { gte: part.end } })),
      },
    });
    if (covered !== parts.partial.length * storeIds.length)
      return {
        full: months.months,
        partial: [],
        start: months.start,
        end: months.end,
        exact: months.exact,
      };
  }
  return { ...parts, start: period.start, end, exact: true };
}
type SalesDetail = NonNullable<Awaited<ReturnType<typeof salesDetail>>>;

async function detailedItems(
  input: VerticalScope,
  level: Exclude<VerticalLevel, 'section'>,
  detail: SalesDetail,
) {
  const product = level === 'product';
  const id = {
    group: Prisma.sql`"sectionId"||'.'||"groupId"`,
    subgroup: Prisma.sql`"sectionId"||'.'||"groupId"||'.'||"subgroupId"`,
    product: Prisma.sql`"productId"`,
  }[level];
  const scope = Prisma.sql`p."sectionId"<>${salesGiveawaySection} AND ${productFilter(
    { ...input, search: '' },
    'p',
  )}`;
  const { full, partial } = detail;
  const facts = [
    Prisma.sql`SELECT p."sectionId",p."groupId",p."subgroupId",p."productId",p."productName",p."unit",
      p."soldQuantity" AS "quantity",p."sales",p."replacementCost"
      FROM "ProductMonth" p WHERE p."month" = ANY(${full}::text[]) AND ${scope}`,
    ...(partial.length
      ? [
          Prisma.sql`SELECT p."sectionId",p."groupId",p."subgroupId",p."productId",p."productName",p."unit",
      d."quantity",d."sales",d."replacementCost"
      FROM unnest(${partial.map((row) => row.month)}::text[],${partial.map((row) => row.start)}::text[],
        ${partial.map((row) => row.end)}::text[]) AS w("month","start","end")
      JOIN "ProductDaily" d ON d."storeId" = ANY(${input.storeIds}::int[]) AND d."date" BETWEEN w."start" AND w."end"
      JOIN "ProductMonth" p ON p."month"=w."month" AND p."storeId"=d."storeId" AND p."productId"=d."productId"
      WHERE ${scope}`,
        ]
      : []),
  ];
  const rows = await db.$queryRaw<Item[]>`
    SELECT ${id} AS "id",MAX("sectionId") AS "sectionId",MAX("groupId") AS "groupId",
      ${level === 'group' ? Prisma.sql`NULL::int` : Prisma.sql`MAX("subgroupId")`} AS "subgroupId",
      ${product ? Prisma.sql`MAX("productName")` : Prisma.sql`NULL`} AS "name",
      ${product ? Prisma.sql`MAX("unit")` : Prisma.sql`NULL`} AS "unit",
      ${product ? Prisma.sql`SUM("quantity")::text` : Prisma.sql`NULL`} AS "quantity",
      SUM("sales")::text AS "sales",SUM("replacementCost")::text AS "replacementCost"
    FROM (${Prisma.join(facts, ' UNION ALL ')}) f
    GROUP BY 1 HAVING SUM("sales")<>0 OR SUM("quantity")<>0`;
  if (product) return rows;
  const names = await groupNames();
  return rows.map((row) => ({
    ...row,
    name: names(row.sectionId, row.groupId!, row.subgroupId ?? 0),
  }));
}

async function groupNames() {
  const rows = new Map(
    (await db.productGroup.findMany()).map((row) => [
      `${row.sectionId}.${row.groupId}.${row.subgroupId}`,
      row.name,
    ]),
  );
  return (sectionId: number, groupId: number, subgroupId: number) =>
    rows.get(`${sectionId}.${groupId}.${subgroupId}`) ??
    (groupId < 0 || subgroupId < 0
      ? 'Não classificado'
      : `Código ${subgroupId ? subgroupId : groupId}`);
}

// Grupos e subgrupos que já tiveram venda, para os filtros por nome.
export async function salesHierarchy(): Promise<HierarchyRow[]> {
  const used = await db.$queryRaw<{ sectionId: number; groupId: number; subgroupId: number }[]>`
    SELECT DISTINCT "sectionId","groupId","subgroupId" FROM "ProductMonth"
    WHERE "sales"<>0 AND "sectionId"<>${salesGiveawaySection}`;
  const [names, sections] = await Promise.all([groupNames(), db.section.findMany()]);
  const sectionName = (id: number) =>
    sections.find((row) => row.id === id)?.name ?? 'Sem seção identificada';
  const groups = new Map(
    used.map((row) => [
      `${row.sectionId}.${row.groupId}`,
      { sectionId: row.sectionId, groupId: row.groupId },
    ]),
  );
  return [
    ...[...groups.values()].map((row) => ({
      ...row,
      subgroupId: null,
      name: names(row.sectionId, row.groupId, 0),
      section: sectionName(row.sectionId),
      group: null,
    })),
    ...used.map((row) => ({
      ...row,
      name: names(row.sectionId, row.groupId, row.subgroupId),
      section: sectionName(row.sectionId),
      group: names(row.sectionId, row.groupId, 0),
    })),
  ].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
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
  const detail = level === 'section' ? null : await salesDetail(period, storeIds);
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
        sectionId: id,
        groupId: null,
        subgroupId: null,
        name: nameOf(id),
        unit: null,
        quantity: null,
        sales: rows.reduce((sum, row) => sum.plus(row.sales ?? 0), new Decimal(0)).toFixed(6),
        replacementCost: rows.some((row) => row.replacementCost === null)
          ? null
          : rows.reduce((sum, row) => sum.plus(row.replacementCost!), new Decimal(0)).toFixed(6),
      }));
  } else if (detail) items = await detailedItems(input, level, detail);
  const { total, rows } = classifyAbc(items, thresholds);
  const profits = rows.map((row) =>
    row.replacementCost === null
      ? null
      : new Decimal(row.sales).minus(row.replacementCost).toFixed(6),
  );
  const profitTotal = profits.some((value) => value === null)
    ? null
    : profits.reduce<Decimal>((sum, value) => sum.plus(value!), new Decimal(0)).toFixed(6);
  const names = level === 'section' || level === 'group' ? null : await groupNames();
  const ranked = rows.map((row, i) => ({
    ...row,
    // Onde o item está cadastrado, sem repetir o que o filtro já fixou.
    place: [
      ...(level !== 'section' && !sectionId ? [nameOf(row.sectionId)] : []),
      ...(names && input.groupId === undefined ? [names(row.sectionId, row.groupId!, 0)] : []),
      ...(names && level === 'product' && input.subgroupId === undefined
        ? [names(row.sectionId, row.groupId!, row.subgroupId!)]
        : []),
    ].join(' › '),
    rank: i + 1,
    profit: profits[i],
    profitShare:
      profitTotal && new Decimal(profitTotal).gt(0) ? ratio(profits[i], profitTotal) : null,
    margin: new Decimal(row.sales).gt(0) ? ratio(profits[i], row.sales) : null,
    markup:
      row.replacementCost && new Decimal(row.replacementCost).gt(0)
        ? ratio(profits[i], row.replacementCost)
        : null,
  }));
  const needle = normalizeName(input.search);
  const filtered = ranked.filter(
    (row) =>
      (!input.abc || row.abc === input.abc) &&
      (!needle ||
        row.id.split('.').at(-1)!.includes(input.search) ||
        normalizeName(row.name ?? '').includes(needle)),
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
    // Peso do recorte no total da empresa, quando os dois usam exatamente as mesmas datas.
    shareOfAll:
      sectionId && detail?.exact && detail.end === period.end && complete && items.length
        ? ratio(
            total,
            sales.rows
              .filter((row) => row.window === 0)
              .reduce((sum, row) => sum.plus(row.sales ?? 0), new Decimal(0))
              .toString(),
          )
        : null,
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
  const names = await groupNames();
  const { sectionId, groupId, subgroupId } = input;
  return [
    { level: 'section' as const, id: sectionId, name: section! },
    ...(groupId !== undefined
      ? [{ level: 'group' as const, id: groupId, name: names(sectionId, groupId, 0) }]
      : []),
    ...(groupId !== undefined && subgroupId !== undefined
      ? [
          {
            level: 'subgroup' as const,
            id: subgroupId,
            name: names(sectionId, groupId, subgroupId),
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
