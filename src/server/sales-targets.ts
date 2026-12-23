import Decimal from 'decimal.js';
import { z } from 'zod';
import { month } from '@/domain/validation';
import {
  dailyTarget,
  daysBetween,
  monetaryTarget,
  monthWindow,
  targetBaselines,
  targetProgress,
} from '@/domain/sales-targets';
import { sumComplete } from '@/domain/financial';
import { localDay } from '@/domain/sync-jobs';
import { ApiError } from './errors';
import { snapshot } from './audit';
import { db } from './db';
import { COMMERCIAL_SOURCE_VERSION } from './oracle';
import { salesReport } from './sales';

const validMonth = month.refine((m) => m >= '1901-01', 'Mês inválido.');
const targetScope = z.object({
  storeId: z.number().int().positive(),
  sectionId: z.number().int().nonnegative().default(0),
  month: validMonth,
});
export const salesTargetInput = targetScope
  .extend({
    growth: z
      .string()
      .regex(/^\d{1,6}(\.\d{1,6})?$/, 'Informe um percentual de crescimento válido.'),
    version: z.number().int().nonnegative().default(0),
  })
  .strict();
export const salesTargetDeletion = targetScope
  .extend({ version: z.number().int().positive() })
  .strict();

export async function targetPreview(input: z.infer<typeof salesTargetInput>) {
  const baseline = targetBaselines(input.month);
  const scope = { storeIds: [input.storeId], sectionId: input.sectionId };
  const today = localDay();
  const references = await Promise.all(
    Object.entries(baseline).map(async ([key, range]) => {
      const report = range.end <= today ? await salesReport({ ...range, ...scope }) : null;
      const sales = report?.sales ?? null;
      return {
        key,
        start: range.start,
        end: range.end,
        sales,
        target: monetaryTarget(sales, input.growth),
        missing: report?.missingCount ?? 0,
      };
    }),
  );
  return { references };
}

export async function saveSalesTarget(input: z.infer<typeof salesTargetInput>, actorId: string) {
  const { references } = await targetPreview(input);
  const [previousMonth, previousYear] = references;
  if (previousMonth.sales === null || previousYear.sales === null)
    throw new ApiError(
      409,
      'BASELINE_UNAVAILABLE',
      'Aguarde a apuração completa das duas bases históricas.',
    );
  const baseline = {
    previousMonthSales: previousMonth.sales,
    previousYearSales: previousYear.sales,
  };
  const { version, ...scope } = input;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(85190434)`;
    const where = { storeId: input.storeId, sectionId: input.sectionId, month: input.month };
    const before = await tx.salesTargetRevision.findFirst({ where, orderBy: { version: 'desc' } });
    const active = before && !before.deleted ? before : null;
    if ((active?.version ?? 0) !== version)
      throw new ApiError(
        409,
        'CONFLICT',
        'A meta mudou desde a última leitura. Atualize a consulta.',
      );
    const result = await tx.salesTargetRevision.create({
      data: {
        ...scope,
        ...baseline,
        version: (before?.version ?? 0) + 1,
        createdBy: actorId,
        sourceVersion: COMMERCIAL_SOURCE_VERSION + ':meta-v1',
      },
    });
    await tx.audit.create({
      data: {
        actorId,
        action: active ? 'update' : 'create',
        entity: 'SalesTargetRevision',
        entityId: [input.storeId, input.sectionId, input.month, result.version].join(':'),
        before: active ? snapshot(active) : undefined,
        after: snapshot(result),
      },
    });
    return result;
  });
}

export async function deleteSalesTarget(
  input: z.infer<typeof salesTargetDeletion>,
  actorId: string,
) {
  const { version, ...where } = input;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(85190434)`;
    const before = await tx.salesTargetRevision.findFirst({ where, orderBy: { version: 'desc' } });
    if (!before || before.deleted)
      throw new ApiError(404, 'NOT_FOUND', 'Meta de vendas não encontrada.');
    if (before.version !== version)
      throw new ApiError(
        409,
        'CONFLICT',
        'A meta mudou desde a última leitura. Atualize a consulta.',
      );
    const deleted = await tx.salesTargetRevision.create({
      data: {
        ...where,
        version: version + 1,
        growth: before.growth,
        previousMonthSales: before.previousMonthSales,
        previousYearSales: before.previousYearSales,
        sourceVersion: before.sourceVersion,
        createdBy: actorId,
        deleted: true,
      },
    });
    await tx.audit.create({
      data: {
        actorId,
        action: 'delete',
        entity: 'SalesTargetRevision',
        entityId: [input.storeId, input.sectionId, input.month, deleted.version].join(':'),
        before: snapshot(before),
        after: snapshot(deleted),
      },
    });
    return { deleted: true };
  });
}

export async function listSalesTargets(targetMonth: string, storeIds: number[]) {
  const revisions = await db.salesTargetRevision.findMany({
    where: { month: validMonth.parse(targetMonth), storeId: { in: storeIds } },
    orderBy: [{ storeId: 'asc' }, { sectionId: 'asc' }, { version: 'desc' }],
    distinct: ['storeId', 'sectionId'],
  });
  return revisions
    .filter((row) => !row.deleted)
    .map((row) => ({
      sectionId: row.sectionId,
      version: row.version,
      growth: row.growth.toString(),
      mainTarget: monetaryTarget(row.previousYearSales.toString(), row.growth.toString()),
    }));
}

export async function salesTargetProgress(
  targetMonth: string,
  storeIds: number[],
  sectionId: number,
) {
  validMonth.parse(targetMonth);
  const today = localDay();
  const window = monthWindow(targetMonth);
  const end = today < window.end ? today : window.end;
  const where = { month: targetMonth, storeId: { in: storeIds }, sectionId };
  const [revisions, legacy, actual] = await Promise.all([
    db.salesTargetRevision.findMany({
      where,
      orderBy: [{ storeId: 'asc' }, { version: 'desc' }],
      distinct: ['storeId'],
    }),
    db.target.findMany({ where: { ...where, kind: 'sales', unit: 'currency' } }),
    end >= window.start ? salesReport({ start: window.start, end, storeIds, sectionId }) : null,
  ]);
  const stores = storeIds.map((storeId) => {
    const current = revisions.find((row) => row.storeId === storeId && !row.deleted);
    const prior = legacy.find((row) => row.storeId === storeId);
    const actualSales = actual?.stores.find((row) => row.storeId === storeId)?.sales ?? null;
    return {
      storeId,
      actual: actualSales,
      version: current?.version ?? 0,
      growth: current?.growth.toString() ?? null,
      previousYearSales: current?.previousYearSales.toString() ?? null,
      previousMonthSales: current?.previousMonthSales.toString() ?? null,
      previousYearTarget: current
        ? monetaryTarget(current.previousYearSales.toString(), current.growth.toString())
        : null,
      previousMonthTarget: current
        ? monetaryTarget(current.previousMonthSales.toString(), current.growth.toString())
        : null,
      legacyTarget: prior?.value.toString() ?? null,
    };
  });
  const consolidated = progressFor(window, stores, actual, actual?.missingCount ?? 0);
  const individual =
    consolidated.previousYearTarget === null
      ? stores
          .filter((s) => s.growth !== null)
          .map((store) =>
            progressFor(
              window,
              [store],
              actual?.stores.find((s) => s.storeId === store.storeId),
              actual?.missing.filter((pair) => pair.storeId === store.storeId).length ?? 0,
            ),
          )
      : [];
  return { ...consolidated, individual };
}

function progressFor(
  window: ReturnType<typeof monthWindow>,
  stores: {
    storeId: number;
    actual: string | null;
    version: number;
    growth: string | null;
    previousYearSales: string | null;
    previousMonthSales: string | null;
    previousYearTarget: string | null;
    previousMonthTarget: string | null;
    legacyTarget: string | null;
  }[],
  actual:
    | {
        sales: string | null;
        daily: { sales: string | null; accumulated: string | null }[];
      }
    | null
    | undefined,
  missing: number,
) {
  const sales = actual?.sales ?? null;
  const previousYearTarget = sumComplete(stores.map((s) => s.previousYearTarget));
  const previousMonthTarget = sumComplete(stores.map((s) => s.previousMonthTarget));
  const dates = daysBetween(window.start, window.end);
  return {
    ...window,
    stores,
    sales,
    previousYearTarget,
    previousMonthTarget,
    missing,
    yearProgress: targetProgress(
      sales,
      previousYearTarget,
      sumComplete(stores.map((s) => s.previousYearSales)),
    ),
    monthProgress: targetProgress(
      sales,
      previousMonthTarget,
      sumComplete(stores.map((s) => s.previousMonthSales)),
    ),
    daily: dates.map((date, i) => {
      const value = actual?.daily[i]?.sales ?? null;
      const metrics = dailyTarget(previousYearTarget, value, window.days, i + 1);
      const running = actual?.daily[i]?.accumulated ?? null;
      return {
        date,
        sales: value,
        accumulated: running,
        ...metrics,
        deviation:
          running !== null && metrics.expectedAccumulated !== null
            ? new Decimal(running).minus(metrics.expectedAccumulated).toString()
            : null,
      };
    }),
  };
}
