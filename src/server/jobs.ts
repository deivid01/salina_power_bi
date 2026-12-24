import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { db } from './db';
import { databaseUrl } from './config';
import { ApiError } from './errors';
import { jobInput, missingSyncBatches, localDay } from '@/domain/sync-jobs';
import { periodCoverage } from '@/domain/coverage';
import { synchronize } from './sync';
import { SOURCE_VERSION, COMMERCIAL_SOURCE_VERSION } from './oracle';
import { lossSourceVersion } from '@/domain/losses';
import { daysBetween, shiftDay, targetBaselines } from '@/domain/sales-targets';
import { networkStores } from '@/domain/access';
import {
  isMonthly,
  monthlyDatasets,
  monthlySourceVersions,
  openingPartition,
  productDailyCoverage,
  shiftMonth,
  type MonthlyDataset,
} from '@/domain/finance';
import { coverageStores, missingMonths, monthlyBatches } from '@/domain/monthly-sync';
import { monthWindow } from '@/domain/sales-targets';

export const syncDefaults = {
  enabled: true,
  intervalMinutes: 2,
  financeMinutes: 60,
  accountingMinutes: 360,
  inventoryMinutes: 360,
};
export async function syncSettings() {
  const stored = await db.setting.findUnique({ where: { key: 'sync' } });
  return { ...syncDefaults, ...(stored?.value as Partial<typeof syncDefaults> | undefined) };
}
const isWorkerReady = (heartbeat: { at?: string } | undefined) =>
  !!heartbeat?.at && Math.abs(Date.now() - Date.parse(heartbeat.at)) < 30000;
export async function workerReady() {
  const heartbeat = await db.setting.findUnique({ where: { key: 'worker-heartbeat' } });
  return isWorkerReady(heartbeat?.value as { at?: string } | undefined);
}
export const rollingStart = (today: string) =>
  targetBaselines(today.slice(0, 7)).previousYear.start;

// O estoque de um mês só conta como lido quando as vendas por dia e produto também foram gravadas.
async function monthlyCoverage(dataset: MonthlyDataset) {
  const rows = await db.datasetCoverage.findMany({
    where: { dataset, sourceVersion: monthlySourceVersions[dataset] },
  });
  if (dataset !== 'inventory') return rows;
  const detail = await db.datasetCoverage.findMany({ where: productDailyCoverage });
  return rows.filter((row) =>
    detail.some((item) => item.month === row.month && item.storeId === row.storeId),
  );
}

// Alinha o pedido a meses inteiros. Títulos exigem todos os meses entre o pedido e a janela já extraída.
async function monthlyRequest(input: ReturnType<typeof jobInput.parse>, dataset: MonthlyDataset) {
  const today = localDay();
  const coverage = await monthlyCoverage(dataset);
  const start = monthWindow(input.start.slice(0, 7)).start;
  let end = monthWindow(input.end.slice(0, 7)).end;
  const opening = coverage.find((row) => row.month === openingPartition)?.through;
  if (dataset === 'finance' && !input.reprocess && opening && start < opening)
    end = [end, shiftDay(opening, -1)].sort().at(-1)!;
  return {
    coverage,
    input: {
      ...input,
      start,
      end: end > today ? today : end,
      storeIds: dataset === 'inventory' ? input.storeIds : [...networkStores],
    },
  };
}

// Um pedido ativo por chave: o banco recusa o segundo, mesmo com cliques simultâneos.
function activeKey(
  job: { dataset: string; type: string; startDate: string; endDate: string },
  stores: number[],
) {
  const kind = job.type === 'refresh' ? 'refresh' : job.type === 'automatic';
  return createHash('sha256')
    .update(JSON.stringify([job.dataset, kind, job.startDate, job.endDate, stores]))
    .digest('hex');
}

export async function enqueueSync(body: unknown, actorId: string) {
  const parsed = jobInput.parse(body);
  const monthly = isMonthly(parsed.dataset) ? await monthlyRequest(parsed, parsed.dataset) : null;
  const input = monthly?.input ?? parsed;
  const stores = [...input.storeIds].sort((a, b) => a - b);
  const key = activeKey({ ...input, startDate: input.start, endDate: input.end }, stores);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(85190433)`;
    const exact = await tx.syncJob.findUnique({
      where: { activeKey: key },
      include: { batches: true },
    });
    if (exact) return { ...exact, duplicate: true };
    const overlaps = await tx.syncJob.findMany({
      where: {
        dataset: input.dataset,
        status: { in: ['queued', 'running'] },
        startDate: { lte: input.end },
        endDate: { gte: input.start },
        storeIds: { hasSome: stores },
      },
      include: { batches: { where: { status: { in: ['pending', 'running'] } } } },
    });
    // A leitura de hoje e a pedida na tela de vendas são curtas e não esperam as demais.
    const short = ['automatic', 'refresh'].includes(input.type);
    if (overlaps.length && input.reprocess && !short)
      throw new ApiError(
        409,
        'SYNC_OVERLAP',
        'Já existe uma atualização que inclui esse período. Aguarde sua conclusão.',
      );
    const range = { date: { gte: input.start, lte: input.end }, storeId: { in: stores } };
    const coverage =
      input.reprocess || monthly
        ? []
        : input.dataset === 'losses'
          ? await tx.lossCoverage.findMany({
              where: { ...range, sourceVersion: lossSourceVersion },
            })
          : await tx.syncCoverage.findMany({
              where: {
                ...range,
                sourceVersion: SOURCE_VERSION,
                ...(input.type === 'rolling' || input.commercial
                  ? { commercialVersion: COMMERCIAL_SOURCE_VERSION }
                  : {}),
              },
            });
    const completed = [...new Set(coverage.map((c) => c.date))].filter((day) =>
      stores.every((storeId) => coverage.some((c) => c.date === day && c.storeId === storeId)),
    );
    const pending = overlaps.flatMap((job) =>
      job.batches.flatMap((batch) =>
        daysBetween(batch.startDate, batch.endDate).flatMap((date) =>
          batch.storeIds.map((storeId) => ({ date, storeId })),
        ),
      ),
    );
    const batches = isMonthly(input.dataset)
      ? monthlyBatches(
          input.dataset,
          missingMonths(input.dataset, input.start, input.end, stores, [
            ...(input.reprocess ? [] : (monthly?.coverage ?? [])),
            ...pending.flatMap((row) =>
              coverageStores(input.dataset as MonthlyDataset, [row.storeId]).map((storeId) => ({
                month: row.date.slice(0, 7),
                storeId,
              })),
            ),
          ]),
          stores,
          localDay(),
        )
      : missingSyncBatches(input.start, input.end, stores, [...coverage, ...pending]);
    if (!batches.length && overlaps.length) return { ...overlaps[0], duplicate: true };
    const job = await tx.syncJob.create({
      data: {
        type: input.type,
        dataset: input.dataset,
        startDate: input.start,
        endDate: input.end,
        storeIds: stores,
        status: batches.length ? 'queued' : 'success',
        activeKey: batches.length ? key : null,
        createdBy: actorId,
        finishedAt: batches.length ? null : new Date(),
        batches: { create: batches },
      },
      include: { batches: true },
    });
    await tx.audit.create({
      data: {
        actorId,
        action: 'enqueue',
        entity: 'SyncJob',
        entityId: job.id,
        after: { ...input, batches: batches.length, skippedDates: completed.length },
      },
    });
    return { ...job, duplicate: false };
  });
}
export async function retrySync(id: string, actorId: string) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(85190433)`;
    const job = await tx.syncJob.findUnique({ where: { id } });
    if (!job || job.status !== 'failed')
      throw new ApiError(409, 'NOT_FAILED', 'Selecione uma atualização que falhou.');
    const overlap = await tx.syncJob.count({
      where: {
        dataset: job.dataset,
        status: { in: ['queued', 'running'] },
        startDate: { lte: job.endDate },
        endDate: { gte: job.startDate },
        storeIds: { hasSome: job.storeIds },
      },
    });
    if (overlap) throw new ApiError(409, 'SYNC_OVERLAP', 'Aguarde a atualização em andamento.');
    await tx.syncBatch.updateMany({
      where: { jobId: id, status: { in: ['failed', 'pending'] } },
      data: { status: 'pending', attempts: 0, nextAttemptAt: new Date(), errorCode: null },
    });
    await tx.syncJob.update({
      where: { id },
      data: {
        status: 'queued',
        finishedAt: null,
        activeKey: activeKey(
          job,
          [...job.storeIds].sort((a, b) => a - b),
        ),
      },
    });
    await tx.audit.create({ data: { actorId, action: 'retry', entity: 'SyncJob', entityId: id } });
    return { ok: true };
  });
}
export async function syncStatus(
  period?: { start: string; end: string; storeIds: number[] },
  jobId?: string,
) {
  const [jobs, runs, checkpoints, heartbeat, config, runningJob, latestSuccess] = await Promise.all(
    [
      db.syncJob.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: { batches: { orderBy: { startDate: 'asc' } } },
      }),
      db.syncRun.findMany({ orderBy: { startedAt: 'desc' }, take: 30 }),
      db.syncCheckpoint.findMany(),
      db.setting.findUnique({ where: { key: 'worker-heartbeat' } }),
      db.setting.findUnique({ where: { key: 'sync' } }),
      db.syncJob.findFirst({
        where: jobId ? { id: jobId } : { status: 'running' },
        orderBy: { createdAt: 'asc' },
        include: { batches: { orderBy: { startDate: 'asc' } } },
      }),
      db.syncRun.findFirst({ where: { status: 'success' }, orderBy: { finishedAt: 'desc' } }),
    ],
  );
  const worker = heartbeat?.value as
    { at?: string; connection?: string; connectionAt?: string; pid?: number } | undefined;
  const today = localDay();
  const historyStart = rollingStart(today);
  const stores = [...networkStores];
  const history = { date: { gte: historyStart, lte: today }, storeId: { in: stores } };
  const [salesDays, commercialDays, lossDays] = await Promise.all([
    db.syncCoverage.count({ where: { ...history, sourceVersion: SOURCE_VERSION } }),
    db.syncCoverage.count({
      where: {
        ...history,
        sourceVersion: SOURCE_VERSION,
        commercialVersion: COMMERCIAL_SOURCE_VERSION,
      },
    }),
    db.lossCoverage.count({ where: { ...history, sourceVersion: lossSourceVersion } }),
  ]);
  const hot = await db.syncCoverage.findMany({
    where: {
      date: today,
      storeId: { in: stores },
      sourceVersion: SOURCE_VERSION,
    },
  });
  const settings = { ...syncDefaults, ...(config?.value as Partial<typeof syncDefaults>) };
  const monthly = await db.datasetCoverage.findMany();
  const monthlyHistory = monthlyDatasets.map((dataset) => {
    const rows = monthly.filter(
      (row) => row.dataset === dataset && row.sourceVersion === monthlySourceVersions[dataset],
    );
    const last = today.slice(0, 7);
    const expected = missingMonths(dataset, historyStart, today, stores, []).length;
    const current = rows.filter((row) => row.month === last);
    return {
      dataset,
      expected,
      covered: expected - missingMonths(dataset, historyStart, today, stores, rows).length,
      through: current.map((row) => row.through).sort()[0] ?? null,
      completedAt: rows.map((row) => row.completedAt).sort((a, b) => +b - +a)[0] ?? null,
    };
  });
  const hotCurrent =
    hot.length === stores.length &&
    hot.every((c) => Date.now() - c.completedAt.getTime() < settings.intervalMinutes * 120000);
  return {
    history: {
      start: historyStart,
      end: today,
      salesDays,
      commercialDays,
      lossDays,
      expected: daysBetween(historyStart, today).length * stores.length,
    },
    coverage: period
      ? periodCoverage(
          period.start,
          period.end,
          period.storeIds,
          await db.syncCoverage.findMany({
            where: {
              date: { gte: period.start, lte: period.end },
              storeId: { in: period.storeIds },
              sourceVersion: SOURCE_VERSION,
            },
          }),
        )
      : null,
    hotCurrent,
    jobs: runningJob && !jobs.some((j) => j.id === runningJob.id) ? [runningJob, ...jobs] : jobs,
    runs,
    checkpoints,
    sourceVersion: SOURCE_VERSION,
    worker: {
      ...worker,
      ready: isWorkerReady(worker),
    },
    settings,
    monthly: monthlyHistory,
    lastSuccess: latestSuccess?.finishedAt ?? null,
  };
}

// Ordem de atendimento: leituras curtas, pedidos das telas e, por fim, o histórico.
export async function nextBatch() {
  for (const types of [['automatic', 'refresh'], ['manual', 'demand'], null]) {
    const batch = await db.syncBatch.findFirst({
      where: {
        status: 'pending',
        nextAttemptAt: { lte: new Date() },
        job: { status: { in: ['queued', 'running'] }, ...(types && { type: { in: types } }) },
      },
      orderBy: [{ job: { createdAt: 'asc' } }, { startDate: 'asc' }],
      include: { job: true },
    });
    if (batch) return batch;
  }
  return null;
}

export async function workerTick(connection = 'unknown') {
  let connectionAt = connection === 'unknown' ? undefined : new Date().toISOString();
  const pool = new Pool({
    connectionString: databaseUrl(true),
    max: 1,
    connectionTimeoutMillis: 5000,
  });
  const lock = await pool.connect();
  let acquired = false;
  try {
    acquired = (await lock.query('SELECT pg_try_advisory_lock(85190432) AS acquired')).rows[0]
      .acquired;
    if (!acquired) return { status: 'other_worker' };
    if (connection === 'unknown') {
      const previous = (await db.setting.findUnique({ where: { key: 'worker-heartbeat' } }))
        ?.value as { connection?: string; connectionAt?: string } | null;
      connection = previous?.connection ?? 'unknown';
      connectionAt = previous?.connectionAt;
    }
    const heartbeat = async () => {
      await db.setting.upsert({
        where: { key: 'worker-heartbeat' },
        create: {
          key: 'worker-heartbeat',
          value: {
            at: new Date().toISOString(),
            pid: process.pid,
            connection,
            ...(connectionAt ? { connectionAt } : {}),
          },
        },
        update: {
          value: {
            at: new Date().toISOString(),
            pid: process.pid,
            connection,
            ...(connectionAt ? { connectionAt } : {}),
          },
        },
      });
    };
    await heartbeat();
    await db.syncBatch.updateMany({
      where: { status: 'running' },
      data: { status: 'pending', errorCode: 'PROCESS_INTERRUPTED', nextAttemptAt: new Date() },
    });
    await db.syncJob.updateMany({
      where: { status: { in: ['queued', 'running'] }, batches: { every: { status: 'success' } } },
      data: { status: 'success', activeKey: null, finishedAt: new Date() },
    });
    const config = await syncSettings();
    if (config.enabled) {
      await scheduleAutomatic(config);
      await scheduleMonthly(config);
    }
    const batch = await nextBatch();
    if (!batch) return { status: 'idle' };
    await db.syncBatch.update({
      where: { id: batch.id },
      data: {
        status: 'running',
        startedAt: new Date(),
        attempts: { increment: 1 },
        completedUnits: 0,
      },
    });
    await db.syncJob.update({ where: { id: batch.jobId }, data: { status: 'running' } });
    const timer = setInterval(() => void heartbeat().catch(() => {}), 5000);
    try {
      const run = await synchronize(
        { start: batch.startDate, end: batch.endDate, storeIds: batch.storeIds },
        batch.job.createdBy,
        async (units) => {
          await db.syncBatch.update({ where: { id: batch.id }, data: { completedUnits: units } });
        },
        batch.id,
        batch.job.dataset,
      );
      await db.syncBatch.update({
        where: { id: batch.id },
        data: { status: 'success', runId: run.id, finishedAt: new Date(), errorCode: null },
      });
      const remaining = await db.syncBatch.count({
        where: { jobId: batch.jobId, status: { not: 'success' } },
      });
      if (!remaining)
        await db.syncJob.update({
          where: { id: batch.jobId },
          data: { status: 'success', activeKey: null, finishedAt: new Date() },
        });
      connection = 'connected';
      connectionAt = new Date().toISOString();
      await heartbeat();
      return { status: 'success', jobId: batch.jobId, batchId: batch.id };
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'SYNC_ERROR';
      const transient =
        /^(ORA-(03113|03114|12170|125\d\d)|DPI-|NJS-|ECONN|ETIMEDOUT|SYNC_RUNNING)/.test(code);
      const retry = transient && batch.attempts < 2;
      await db.syncBatch.update({
        where: { id: batch.id },
        data: {
          status: retry ? 'pending' : 'failed',
          errorCode: code,
          nextAttemptAt: new Date(Date.now() + 30000 * 2 ** batch.attempts),
          finishedAt: retry ? null : new Date(),
        },
      });
      if (!retry)
        await db.syncJob.update({
          where: { id: batch.jobId },
          data: { status: 'failed', activeKey: null, finishedAt: new Date() },
        });
      if (/^(ORA-|DPI-|NJS-|ORACLE_|ECONN|ETIMEDOUT)/.test(code)) {
        connection = 'failed';
        connectionAt = new Date().toISOString();
      }
      await heartbeat();
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          module: 'worker',
          operation: 'batch',
          jobId: batch.jobId,
          batchId: batch.id,
          code,
          retry,
        }),
      );
      return { status: retry ? 'retry' : 'failed', code };
    } finally {
      clearInterval(timer);
    }
  } finally {
    if (acquired) await lock.query('SELECT pg_advisory_unlock(85190432)');
    lock.release();
    await pool.end();
  }
}

const rollingChecked = new Map<string, number>();
async function scheduleAutomatic(config: typeof syncDefaults) {
  const today = localDay();
  const yesterday = shiftDay(today, -1);
  for (const dataset of ['sales', 'losses'] as const) {
    for (const [type, interval, start, end, reprocess] of [
      ['automatic', config.intervalMinutes, today, today, true],
      ['reconcile', 60, shiftDay(today, -3), yesterday, true],
      ['rolling', 0, rollingStart(today), yesterday, false],
    ] as const) {
      const last = await db.syncJob.findFirst({
        where: { dataset, type },
        orderBy: { createdAt: 'desc' },
      });
      if (
        last &&
        (['queued', 'running'].includes(last.status) ||
          Date.now() - last.createdAt.getTime() <
            (last.status === 'failed' ? Math.max(5, interval) : interval) * 60000)
      )
        continue;
      let from = start;
      let to = end;
      if (type === 'rolling') {
        if (Date.now() - (rollingChecked.get(dataset) ?? 0) < 60000) continue;
        const range = { date: { gte: start, lte: end }, storeId: { in: [...networkStores] } };
        const covered =
          dataset === 'sales'
            ? await db.syncCoverage.findMany({
                where: {
                  ...range,
                  sourceVersion: SOURCE_VERSION,
                  commercialVersion: COMMERCIAL_SOURCE_VERSION,
                },
                select: { date: true, storeId: true },
              })
            : await db.lossCoverage.findMany({
                where: { ...range, sourceVersion: lossSourceVersion },
                select: { date: true, storeId: true },
              });
        const gap = missingSyncBatches(start, end, [...networkStores], covered).at(-1);
        if (!gap) {
          rollingChecked.set(dataset, Date.now());
          continue;
        }
        to = gap.endDate;
        from = shiftDay(to, -27) < start ? start : shiftDay(to, -27);
      }
      try {
        await enqueueSync(
          { dataset, start: from, end: to, storeIds: [...networkStores], type, reprocess },
          'worker',
        );
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 409)) throw error;
      }
    }
  }
}

/* Estoque, títulos e saldos contábeis têm agendas próprias: o mês aberto é relido com frequência,
   o histórico completo uma vez por dia (títulos) ou por semana (saldos), e lacunas são preenchidas. */
async function scheduleMonthly(config: typeof syncDefaults) {
  const today = localDay();
  const month = today.slice(0, 7);
  const history = rollingStart(today);
  const day = 1440;
  const plans: [MonthlyDataset, string, number, string][] = [
    // A releitura longa vem antes porque também conta como a curta do mesmo conjunto.
    ['finance', 'historical', day, history],
    ['finance', 'reconcile', config.financeMinutes, `${shiftMonth(month, -3)}-01`],
    ['accounting', 'historical', 7 * day, history],
    ['accounting', 'reconcile', config.accountingMinutes, `${shiftMonth(month, -1)}-01`],
    ['inventory', 'historical', day, `${shiftMonth(month, -1)}-01`],
    ['inventory', 'reconcile', config.inventoryMinutes, `${month}-01`],
  ];
  const enqueue = async (
    dataset: MonthlyDataset,
    type: string,
    start: string,
    reprocess: boolean,
  ) => {
    try {
      await enqueueSync(
        { dataset, start, end: today, storeIds: [...networkStores], type, reprocess },
        'worker',
      );
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 409)) throw error;
    }
  };
  for (const dataset of monthlyDatasets) {
    const active = await db.syncJob.count({
      where: { dataset, status: { in: ['queued', 'running'] } },
    });
    if (active) continue;
    const coverage = await monthlyCoverage(dataset);
    // O saldo de ontem só existe depois que o ERP processa a virada do dia.
    const behind = coverage.some((row) => row.month === month && row.through < shiftDay(today, -1));
    if (missingMonths(dataset, history, today, [...networkStores], coverage).length) {
      const failed = await db.syncJob.findFirst({
        where: { dataset, type: 'rolling' },
        orderBy: { createdAt: 'desc' },
      });
      if (failed?.status !== 'failed' || Date.now() - failed.createdAt.getTime() > 15 * 60000)
        await enqueue(dataset, 'rolling', history, false);
      continue;
    }
    for (const [name, type, minutes, start] of plans) {
      if (name !== dataset) continue;
      const last = await db.syncJob.findFirst({
        where: {
          dataset,
          createdBy: 'worker',
          type:
            type === 'reconcile'
              ? { in: ['reconcile', 'historical', 'rolling'] }
              : { in: [type, 'rolling'] },
        },
        orderBy: { createdAt: 'desc' },
      });
      const limit = dataset === 'inventory' && behind ? 30 : minutes;
      const wait = last?.status === 'failed' ? Math.max(15, Math.min(limit, 60)) : limit;
      if (last && Date.now() - last.createdAt.getTime() < wait * 60000) continue;
      await enqueue(dataset, type, start, true);
      break;
    }
  }
}
