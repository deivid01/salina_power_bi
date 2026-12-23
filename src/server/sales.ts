import { z } from 'zod';
import { reportPeriodInput } from '@/domain/validation';
import { storeIds } from '@/domain/filters';
import { periodCoverage } from '@/domain/coverage';
import { commercialIndicators, salesGiveawaySection, sumComplete } from '@/domain/financial';
import { accumulatedValues, daysBetween } from '@/domain/sales-targets';
import { localDay } from '@/domain/sync-jobs';
import type { Actor } from '@/domain/access';
import { scope } from './auth';
import { validateSection } from './references';
import { db } from './db';
import { COMMERCIAL_SOURCE_VERSION, SOURCE_VERSION } from './oracle';

export type SalesScope = { start: string; end: string; storeIds: number[]; sectionId: number };

export async function salesScope(user: Actor, params: URLSearchParams): Promise<SalesScope> {
  const today = localDay();
  const period = reportPeriodInput.parse({
    start: params.get('start') ?? today,
    end: params.get('end') ?? today,
  });
  z.string()
    .refine((v) => v <= today, 'Selecione um período até hoje.')
    .parse(period.end);
  const sectionId = z.coerce
    .number()
    .int()
    .nonnegative()
    .parse(params.get('section') ?? 0);
  await validateSection(sectionId);
  return { ...period, sectionId, storeIds: scope(user, storeIds(params.get('store'))) };
}

type Money = { sales: string | null; replacementCost: string | null };

export async function salesReport(input: SalesScope, withSections = false) {
  const { start, end, sectionId, storeIds } = input;
  const range = {
    date: { gte: start, lte: end },
    storeId: { in: storeIds },
    sourceVersion: SOURCE_VERSION,
  };
  const filter = {
    ...range,
    sectionId: { ...(sectionId ? { equals: sectionId } : {}), not: salesGiveawaySection },
  };
  const aggregate = {
    where: filter,
    _sum: { commercialSales: true, replacementCost: true },
    _count: { commercialSales: true, replacementCost: true, _all: true },
  } as const;
  const [coverage, facts, sections] = await db.$transaction(
    [
      db.syncCoverage.findMany({
        where: { ...range, commercialVersion: COMMERCIAL_SOURCE_VERSION },
      }),
      db.salesDaily.groupBy({ by: ['date', 'storeId'], ...aggregate }),
      withSections
        ? db.salesDaily.groupBy({ by: ['sectionId'], ...aggregate })
        : db.salesDaily.groupBy({
            by: ['sectionId'],
            ...aggregate,
            where: { ...filter, storeId: { in: [] } },
          }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  const coverageByPair = new Map(coverage.map((row) => [row.date + ':' + row.storeId, row]));
  const byPair = new Map(facts.map((row) => [row.date + ':' + row.storeId, row]));
  function field(
    row: (typeof facts)[number] | (typeof sections)[number] | undefined,
    key: 'commercialSales' | 'replacementCost',
  ) {
    return row
      ? row._count[key] === row._count._all
        ? (row._sum[key]?.toString() ?? null)
        : null
      : '0';
  }
  function total(rows: Money[]) {
    return commercialIndicators(
      sumComplete(rows.map((row) => row.sales)),
      sumComplete(rows.map((row) => row.replacementCost)),
    );
  }
  const dates = daysBetween(start, end);
  const stores = storeIds.map((storeId) => {
    const days = dates.map((date) => {
      const key = date + ':' + storeId;
      const extracted = coverageByPair.get(key);
      return {
        date,
        sales: extracted ? field(byPair.get(key), 'commercialSales') : null,
        replacementCost: extracted ? field(byPair.get(key), 'replacementCost') : null,
      };
    });
    const accumulated = accumulatedValues(days.map((row) => row.sales));
    return {
      storeId,
      ...total(days),
      daily: days.map((row, i) => ({ ...row, accumulated: accumulated[i] })),
    };
  });
  const combined = dates.map((date, i) => ({ date, ...total(stores.map((row) => row.daily[i])) }));
  const accumulated = accumulatedValues(combined.map((row) => row.sales));
  const coverageStatus = periodCoverage(start, end, storeIds, coverage);
  return {
    ...coverageStatus,
    sourceVersion: COMMERCIAL_SOURCE_VERSION,
    ...total(combined),
    stores,
    daily: combined.map((row, i) => ({ ...row, accumulated: accumulated[i] })),
    sections: coverageStatus.complete
      ? sections.map((row) => ({
          sectionId: row.sectionId,
          ...commercialIndicators(field(row, 'commercialSales'), field(row, 'replacementCost')),
        }))
      : [],
  };
}
