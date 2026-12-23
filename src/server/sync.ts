import { Pool } from 'pg';
import { db } from './db';
import { readOracle, SOURCE_VERSION, COMMERCIAL_SOURCE_VERSION } from './oracle';
import { ApiError } from './errors';
import { periodInput } from '@/domain/validation';
import { z } from 'zod';
import { databaseUrl } from './config';
import { salesExitTypes } from '@/domain/financial';
import { lossSourceVersion } from '@/domain/losses';
import { daysBetween } from '@/domain/sales-targets';
import { isMonthly, monthsBetween } from '@/domain/finance';
import { synchronizeMonthly } from './sync-monthly';
import type { Prisma } from '@/generated/prisma/client';

type AdjustmentRow = {
  SOURCE_ID: string;
  PRODUCT_ID: string;
  PRODUCT_NAME: string | null;
  SECTION_ID: number | null;
  GROUP_ID: number | null;
  SUBGROUP_ID: number | null;
  UNIT: string | null;
  CODE: number;
  QUANTITY: string;
  WITHOUT_TAX: string | null;
  AVERAGE_COST: string | null;
  REPLACEMENT_COST: string | null;
  RETAIL: string | null;
};

async function synchronizeAdjustments(
  dates: string[],
  stores: number[],
  runId: string,
  actorId: string,
  progress?: (units: number) => Promise<void>,
  batchId?: string,
) {
  const facts: Prisma.InventoryAdjustmentCreateManyInput[] = [];
  let units = 0;
  for (const date of dates)
    for (const storeId of stores) {
      const rows = await readOracle<AdjustmentRow>('adjustments', { storeId, dateValue: date });
      facts.push(
        ...rows.map((row) => ({
          sourceId: [row.SOURCE_ID, row.PRODUCT_ID, storeId].join(':'),
          date,
          storeId,
          sectionId: row.SECTION_ID,
          groupId: row.GROUP_ID,
          subgroupId: row.SUBGROUP_ID,
          productId: row.PRODUCT_ID,
          productName: row.PRODUCT_NAME ?? `Produto ${row.PRODUCT_ID}`,
          unit: row.UNIT,
          code: row.CODE,
          quantity: row.QUANTITY,
          withoutTax: row.WITHOUT_TAX,
          averageCost: row.AVERAGE_COST,
          replacementCost: row.REPLACEMENT_COST,
          retail: row.RETAIL,
        })),
      );
      if (progress) await progress(++units);
    }
  const now = new Date();
  await db.$transaction(
    async (tx) => {
      await tx.inventoryAdjustment.deleteMany({
        where: { date: { in: dates }, storeId: { in: stores } },
      });
      for (let offset = 0; offset < facts.length; offset += 1000)
        await tx.inventoryAdjustment.createMany({ data: facts.slice(offset, offset + 1000) });
      for (const date of dates)
        for (const storeId of stores) {
          const data = { date, storeId, completedAt: now, sourceVersion: lossSourceVersion };
          await tx.lossCoverage.upsert({
            where: { date_storeId: { date, storeId } },
            create: data,
            update: data,
          });
        }
      await tx.syncRun.update({
        where: { id: runId },
        data: { status: 'success', rowCount: facts.length, finishedAt: now },
      });
      if (batchId)
        await tx.syncBatch.update({
          where: { id: batchId },
          data: { status: 'success', runId, finishedAt: now, errorCode: null },
        });
      await tx.audit.create({
        data: {
          actorId,
          action: 'synchronize',
          entity: 'SyncRun',
          entityId: runId,
          after: {
            dataset: 'losses',
            dates,
            stores,
            sourceVersion: lossSourceVersion,
            rowCount: facts.length,
          },
        },
      });
    },
    { timeout: 30000 },
  );
  return { id: runId, status: 'success', rowCount: facts.length };
}
export async function synchronize(
  input: { start: string; end: string; storeIds: number[] },
  actorId = 'worker',
  progress?: (units: number) => Promise<void>,
  batchId?: string,
  dataset = 'sales',
) {
  const { start, end } = periodInput.parse(input);
  const monthly = isMonthly(dataset);
  const stores = z
    .array(
      z
        .number()
        .int()
        .refine((v) => [1, 3, 4, 5].includes(v)),
    )
    .min(1)
    .max(4)
    .parse(input.storeIds);
  if (
    new Set(stores).size !== stores.length ||
    (monthly
      ? monthsBetween(start, end).length > 4
      : (Date.parse(end) - Date.parse(start)) / 86400000 > 3)
  )
    throw new ApiError(
      400,
      'SYNC_RANGE',
      `Sincronize no máximo quatro ${monthly ? 'meses' : 'dias'} e quatro lojas por execução.`,
    );
  const lockPool = new Pool({
    connectionString: databaseUrl(true),
    max: 1,
    connectionTimeoutMillis: 5000,
  });
  const lock = await lockPool.connect();
  let runId: string | undefined;
  try {
    const result = await lock.query('SELECT pg_try_advisory_lock(85190431) AS acquired');
    if (!result.rows[0].acquired)
      throw new ApiError(409, 'SYNC_RUNNING', 'Já existe uma sincronização em andamento.');
    await db.syncRun.updateMany({
      where: { status: 'running' },
      data: { status: 'interrupted', errorCode: 'PROCESS_INTERRUPTED', finishedAt: new Date() },
    });
    const run = await db.syncRun.create({
      data: { startDate: start, endDate: end, storeIds: stores, status: 'running' },
    });
    runId = run.id;
    if (monthly)
      return await synchronizeMonthly(
        dataset,
        { start, end, storeIds: stores },
        run.id,
        actorId,
        progress,
        batchId,
      );
    if (dataset === 'losses')
      return await synchronizeAdjustments(
        daysBetween(start, end),
        stores,
        run.id,
        actorId,
        progress,
        batchId,
      );
    const storeRows = await readOracle<{
      COD_LOJA: number;
      DES_FANTASIA: string;
      FLG_DESATIVADA: string;
    }>('stores');
    const sections = await readOracle<{ COD_SECAO: number; DES_SECAO: string }>('sections');
    const extractedAt = new Date();
    const facts: {
      date: string;
      storeId: number;
      sectionId: number;
      sales: string | null;
      commercialSales: string | null;
      replacementCost: string | null;
      itemRows: number;
      source: string;
      quality: string;
      sourceVersion: string;
      syncedAt: Date;
    }[] = [];
    let units = 0;
    for (let d = Date.parse(start); d <= Date.parse(end); d += 86400000) {
      const dateValue = new Date(d).toISOString().slice(0, 10);
      for (const storeId of stores) {
        const rows = await readOracle<{
          SECTION_ID: number;
          SALES: string | null;
          COMMERCIAL_SALES: string | null;
          REPLACEMENT_COST: string | null;
          ITEM_ROWS: number;
        }>('daily', { storeId, dateValue });
        for (const row of rows)
          facts.push({
            date: dateValue,
            storeId,
            sectionId: row.SECTION_ID,
            sales: row.SALES,
            commercialSales: row.COMMERCIAL_SALES,
            replacementCost: row.REPLACEMENT_COST,
            itemRows: row.ITEM_ROWS,
            source: `INTERSOLID.TAB_PRODUTO_PDV.VAL_TOTAL_PRODUTO; TIPO_SAIDA ${salesExitTypes.join(',')} (sales: somente 0); FLG_CUPOM_CANCELADO=N`,
            quality: 'provisional',
            sourceVersion: SOURCE_VERSION,
            syncedAt: extractedAt,
          });
        if (progress) await progress(++units);
      }
    }
    const now = new Date();
    await db.$transaction(
      async (tx) => {
        for (const s of storeRows)
          await tx.store.upsert({
            where: { id: s.COD_LOJA },
            create: { id: s.COD_LOJA, name: s.DES_FANTASIA, active: s.FLG_DESATIVADA === 'N' },
            update: { name: s.DES_FANTASIA, active: s.FLG_DESATIVADA === 'N' },
          });
        for (const s of sections)
          await tx.section.upsert({
            where: { id: s.COD_SECAO },
            create: { id: s.COD_SECAO, name: s.DES_SECAO },
            update: { name: s.DES_SECAO },
          });
        await tx.salesDaily.deleteMany({
          where: { date: { gte: start, lte: end }, storeId: { in: stores } },
        });
        if (facts.length) await tx.salesDaily.createMany({ data: facts });
        for (let d = Date.parse(start); d <= Date.parse(end); d += 86400000) {
          const date = new Date(d).toISOString().slice(0, 10);
          for (const storeId of stores)
            await tx.syncCoverage.upsert({
              where: { date_storeId: { date, storeId } },
              create: {
                date,
                storeId,
                completedAt: now,
                commercialAt: now,
                commercialVersion: COMMERCIAL_SOURCE_VERSION,
                sourceVersion: SOURCE_VERSION,
              },
              update: {
                completedAt: now,
                commercialAt: now,
                commercialVersion: COMMERCIAL_SOURCE_VERSION,
                sourceVersion: SOURCE_VERSION,
              },
            });
        }
        for (const storeId of stores) {
          const previous = await tx.syncCheckpoint.findUnique({ where: { key: `pdv:${storeId}` } });
          await tx.syncCheckpoint.upsert({
            where: { key: `pdv:${storeId}` },
            create: {
              key: `pdv:${storeId}`,
              completedThrough: end,
              completedAt: now,
              sourceVersion: SOURCE_VERSION,
            },
            update: {
              completedThrough:
                previous && previous.completedThrough > end ? previous.completedThrough : end,
              completedAt: now,
              sourceVersion: SOURCE_VERSION,
            },
          });
        }
        await tx.syncRun.update({
          where: { id: run.id },
          data: { status: 'success', rowCount: facts.length, finishedAt: now },
        });
        if (batchId)
          await tx.syncBatch.update({
            where: { id: batchId },
            data: { status: 'success', runId: run.id, finishedAt: now, errorCode: null },
          });
        await tx.audit.create({
          data: {
            actorId,
            action: 'synchronize',
            entity: 'SyncRun',
            entityId: run.id,
            after: {
              start,
              end,
              storeIds: stores,
              rowCount: facts.length,
              sourceVersion: SOURCE_VERSION,
            },
          },
        });
      },
      { timeout: 30000 },
    );
    return { id: run.id, status: 'success', rowCount: facts.length };
  } catch (error) {
    if (runId)
      await db.syncRun.update({
        where: { id: runId },
        data: {
          status: 'failed',
          errorCode: (error as { code?: string }).code || 'SYNC_ERROR',
          finishedAt: new Date(),
        },
      });
    throw error;
  } finally {
    await lock.query('SELECT pg_advisory_unlock(85190431)');
    lock.release();
    await lockPool.end();
  }
}
