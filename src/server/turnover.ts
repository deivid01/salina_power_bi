import Decimal from 'decimal.js';
import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db } from './db';
import {
  averagePeriod,
  merchandiseSections,
  monthsBetween,
  monthlySourceVersions,
  turnover,
  wholeMonths,
} from '@/domain/finance';
import { ratio } from '@/domain/financial';
import { dayCount, monthWindow } from '@/domain/sales-targets';
import type { Actor } from '@/domain/access';
import {
  datasetCoverage,
  stockAmounts,
  stockMeasures,
  trailingMonths,
  type Period,
} from './finance-core';
import { salesScope } from './sales';

export const productSorts = {
  name: 'productName',
  stock: 'closingValue',
  average: 'averageValue',
  sold: 'soldQuantity',
  cogs: 'cogs',
  turnover: 'turnover',
  days: 'stockDays',
  coverage: 'coverageDays',
  lastSale: 'lastSale',
} as const;
const identifier = z.coerce.number().int();
export async function turnoverScope(actor: Actor, params: URLSearchParams) {
  const scope = await salesScope(actor, params);
  const optional = (key: string) =>
    params.get(key) ? identifier.parse(params.get(key)) : undefined;
  return {
    ...scope,
    groupId: optional('group'),
    subgroupId: optional('subgroup'),
    search: z
      .string()
      .trim()
      .max(100)
      .parse(params.get('q') ?? ''),
    situation: z.enum(['all', 'idle', 'negative', 'sold']).parse(params.get('situation') || 'all'),
    sort: z
      .enum(Object.keys(productSorts) as [keyof typeof productSorts])
      .parse(params.get('sort') || 'stock'),
    direction: z.enum(['asc', 'desc']).parse(params.get('direction') || 'desc'),
    page: z.coerce
      .number()
      .int()
      .min(1)
      .max(9999)
      .parse(params.get('page') ?? 1),
  };
}
export type TurnoverScope = Awaited<ReturnType<typeof turnoverScope>>;

/* O detalhe por produto existe em meses inteiros: um período parcial usa todos os meses que toca. */
export async function productMonths(period: Period, storeIds: number[]) {
  const months = monthsBetween(period.start, period.end);
  const rows = await db.datasetCoverage.findMany({
    where: {
      dataset: 'inventory',
      month: { in: months },
      storeId: { in: storeIds },
      sourceVersion: monthlySourceVersions.inventory,
      through: { not: '' },
    },
  });
  if (rows.length !== months.length * storeIds.length) return null;
  const last = rows
    .filter((row) => row.month === months.at(-1))
    .map((row) => row.through)
    .sort()[0];
  const start = monthWindow(months[0]).start;
  if (last < monthWindow(months.at(-1)!).start) return null;
  return {
    months,
    start,
    end: last,
    days: dayCount(start, last),
    exact: period.start === start && (period.end === last || wholeMonths(period.start, period.end)),
  };
}
export type ProductMonths = NonNullable<Awaited<ReturnType<typeof productMonths>>>;

export function productFilter(
  input: {
    storeIds: number[];
    sectionId: number;
    groupId?: number;
    subgroupId?: number;
    search?: string;
  },
  table = 'ProductMonth',
) {
  const column = (name: string) => Prisma.raw(`"${table}"."${name}"`);
  return Prisma.sql`${column('storeId')} = ANY(${input.storeIds}::int[])
  AND (${input.sectionId}=0 OR ${column('sectionId')}=${input.sectionId})
  ${input.groupId === undefined ? Prisma.empty : Prisma.sql`AND ${column('groupId')}=${input.groupId}`}
  ${input.subgroupId === undefined ? Prisma.empty : Prisma.sql`AND ${column('subgroupId')}=${input.subgroupId}`}
  ${
    input.search
      ? Prisma.sql`AND (position(${input.search} in ${column('productId')})>0
        OR position(lower(${input.search}) in lower(${column('productName')}))>0)`
      : Prisma.empty
  }`;
}

type ProductRow = {
  productId: string;
  productName: string;
  unit: string | null;
  sectionId: number;
  groupId: number;
  subgroupId: number;
  closingQuantity: string;
  closingValue: string;
  averageQuantity: string;
  averageValue: string;
  soldQuantity: string;
  cogs: string;
  turnover: string | null;
  stockDays: string | null;
  coverageDays: string | null;
  lastSale: string | null;
  total: number;
};
async function products(
  input: TurnoverScope,
  detail: ProductMonths,
  latest: string,
  limit: number,
) {
  const { months, days } = detail;
  const inPeriod = Prisma.sql`FILTER (WHERE "month" = ANY(${months}::text[]))`;
  const column = Prisma.raw(`"${productSorts[input.sort]}"`);
  const situation = {
    all: Prisma.empty,
    idle: Prisma.sql`WHERE "soldQuantity"<=0 AND "closingQuantity">0`,
    negative: Prisma.sql`WHERE "closingQuantity"<0`,
    sold: Prisma.sql`WHERE "soldQuantity">0`,
  }[input.situation];
  return db.$queryRaw<ProductRow[]>`
    WITH facts AS (
      SELECT "productId",MAX("productName") AS "productName",MAX("unit") AS "unit",
        MAX("sectionId") AS "sectionId",MAX("groupId") AS "groupId",MAX("subgroupId") AS "subgroupId",
        COALESCE(SUM("closingQuantity") FILTER (WHERE "month"=${latest}),0) AS "closingQuantity",
        COALESCE(SUM("closingValue") FILTER (WHERE "month"=${latest}),0) AS "closingValue",
        COALESCE(SUM("stockQuantityDays") ${inPeriod},0)/${days} AS "averageQuantity",
        COALESCE(SUM("stockValueDays") ${inPeriod},0)/${days} AS "averageValue",
        COALESCE(SUM("soldQuantity") ${inPeriod},0) AS "soldQuantity",COALESCE(SUM("cogs") ${inPeriod},0) AS "cogs",MAX("lastSale") AS "lastSale"
      FROM "ProductMonth" WHERE "month" = ANY(${[...months, latest]}::text[]) AND ${productFilter(input)}
        AND "sectionId" = ANY(${[...merchandiseSections]}::int[])
      GROUP BY "productId"
    ), measures AS (
      SELECT *,CASE WHEN "averageValue">0 THEN "cogs"/"averageValue" END AS "turnover",
        CASE WHEN "averageValue">=0 AND "cogs">0 THEN "averageValue"/"cogs"*${days} END AS "stockDays",
        CASE WHEN "closingQuantity">=0 AND "soldQuantity">0 THEN "closingQuantity"/"soldQuantity"*${days} END AS "coverageDays"
      FROM facts
    )
    SELECT "productId","productName","unit","sectionId","groupId","subgroupId","lastSale",
      "closingQuantity"::text,"closingValue"::text,"averageQuantity"::numeric(24,6)::text,
      "averageValue"::numeric(24,6)::text,"soldQuantity"::text,"cogs"::text,
      "turnover"::numeric(24,6)::text,"stockDays"::numeric(24,6)::text,"coverageDays"::numeric(24,6)::text,
      COUNT(*) OVER()::int AS "total"
    FROM measures ${situation}
    ORDER BY measures.${column} ${Prisma.raw(input.direction === 'asc' ? 'ASC' : 'DESC')} NULLS LAST,"productId"
    LIMIT ${limit} OFFSET ${(input.page - 1) * limit}`;
}

async function groups(input: TurnoverScope, detail: ProductMonths, latest: string) {
  const inPeriod = Prisma.sql`FILTER (WHERE "month" = ANY(${detail.months}::text[]))`;
  if (!input.sectionId) return [];
  const level = input.groupId === undefined ? 'groupId' : 'subgroupId';
  const column = Prisma.raw(`"${level}"`);
  const rows = await db.$queryRaw<
    { id: number; stockDays: string; cogs: string; closing: string }[]
  >`
    SELECT ${column} AS "id",COALESCE(SUM("stockValueDays") ${inPeriod},0)::text AS "stockDays",
      COALESCE(SUM("cogs") ${inPeriod},0)::text AS "cogs",
      COALESCE(SUM("closingValue") FILTER (WHERE "month"=${latest}),0)::text AS "closing"
    FROM "ProductMonth" WHERE "month" = ANY(${[...detail.months, latest]}::text[])
      AND ${productFilter({ ...input, subgroupId: undefined, search: '' })}
    GROUP BY 1`;
  const names = await db.productGroup.findMany({ where: { sectionId: input.sectionId } });
  return rows
    .map((row) => {
      const stock = new Decimal(row.stockDays).div(detail.days).toFixed(6);
      const name = names.find((item) =>
        level === 'groupId'
          ? item.groupId === row.id && item.subgroupId === 0
          : item.groupId === input.groupId && item.subgroupId === row.id,
      )?.name;
      return {
        id: row.id,
        name: name ?? (row.id < 0 ? 'Não classificado' : `Código ${row.id}`),
        stock,
        closing: row.closing,
        cogs: row.cogs,
        turnover: turnover(row.cogs, stock),
        stockDays: averagePeriod(stock, row.cogs, detail.days),
      };
    })
    .sort((a, b) => new Decimal(b.stock).comparedTo(a.stock));
}

export async function turnoverReport(input: TurnoverScope, limit = 25) {
  const { storeIds, sectionId } = input;
  const requested = { start: input.start, end: input.end };
  const coverage = await datasetCoverage(storeIds);
  const period = coverage.closed(requested, ['inventory']);
  const target = period ?? requested;
  const state = coverage.status(target, 'inventory');
  const base = {
    requested,
    storeIds,
    unavailable: state.unavailable,
    missing: coverage.demand(target, ['inventory']),
    lastUpdate: coverage.updated(['inventory']),
  };
  const months = period ? trailingMonths(period.end, 12) : [];
  if (!period || !coverage.ready(period, 'inventory'))
    return {
      ...base,
      complete: false,
      period: null,
      network: null,
      closing: null,
      closingDay: null,
      stores: [],
      sections: [],
      groups: [],
      months: [],
      targets: [],
      products: [],
      total: 0,
      detail: null,
    };
  const through = coverage.inventoryThrough!;
  const latest = through.slice(0, 7);
  const windows: Period[] = [period, { start: through, end: through }, ...months];
  const covered = windows.map((window) => coverage.ready(window, 'inventory'));
  const [rows, detail, targets] = await Promise.all([
    stockAmounts(windows, storeIds, sectionId),
    productMonths(period, storeIds),
    db.target.findMany({
      where: {
        storeId: { in: storeIds },
        month: period.end.slice(0, 7),
        kind: { in: ['stock_turnover', 'stock_days'] },
        unit: { in: ['ratio', 'days'] },
        ...(sectionId ? { sectionId } : {}),
      },
      orderBy: [{ storeId: 'asc' }, { sectionId: 'asc' }, { kind: 'asc' }],
    }),
  ]);
  const days = dayCount(period.start, period.end);
  const monthDays = monthWindow(period.end.slice(0, 7)).days;
  const pick = (window: number, storeId?: number, section?: number) =>
    rows.filter(
      (row) =>
        row.window === window &&
        (storeId === undefined || row.storeId === storeId) &&
        (section === undefined || row.sectionId === section),
    );
  const measure = (storeId?: number, section?: number) => ({
    ...stockMeasures(pick(0, storeId, section), days),
    closing: stockMeasures(pick(1, storeId, section), 1).stock,
  });
  const network = measure();
  const [list, children] = detail
    ? await Promise.all([products(input, detail, latest, limit), groups(input, detail, latest)])
    : [[], []];
  const sectionIds = [...new Set(pick(0).map((row) => row.sectionId))];
  return {
    ...base,
    complete: true,
    period: { ...period, days },
    network,
    closing: network.closing,
    closingDay: through,
    stores: storeIds.map((storeId) => ({ storeId, ...measure(storeId) })),
    sections: sectionIds
      .map((id) => ({
        sectionId: id,
        ...measure(undefined, id),
        share: ratio(measure(undefined, id).stock, network.stock),
      }))
      .sort((a, b) => new Decimal(b.stock).comparedTo(a.stock)),
    groups: children,
    months: months.map((month, i) => ({
      ...month,
      measures: covered[i + 2]
        ? stockMeasures(pick(i + 2), dayCount(month.start, month.end))
        : null,
    })),
    targets: targets.map((row) => {
      const actual = measure(row.storeId, row.sectionId || undefined);
      return {
        id: row.id,
        kind: row.kind,
        name: row.indicatorName,
        storeId: row.storeId,
        sectionId: row.sectionId,
        target: row.value.toString(),
        // A meta de giro é mensal; o giro do período é levado aos dias do mês para comparação.
        actual:
          row.kind === 'stock_turnover'
            ? actual.turnover && new Decimal(actual.turnover).div(days).mul(monthDays).toFixed(6)
            : actual.stockDays,
      };
    }),
    detail,
    products: list,
    total: list[0]?.total ?? 0,
  };
}
