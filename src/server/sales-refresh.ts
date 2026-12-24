import { db } from './db';
import { ApiError } from './errors';
import { enqueueSync, syncSettings, workerReady } from './jobs';

type Range = { start: string; end: string; storeIds: number[] };

const summary = (job: { id: string; status: string; batches: { errorCode: string | null }[] }) => ({
  id: job.id,
  status: job.status,
  retrying: ['queued', 'running'].includes(job.status) && job.batches.some((b) => b.errorCode),
});

// Sem o identificador, procura uma leitura em andamento que toque o mesmo recorte.
export async function salesRefreshState({ start, end, storeIds }: Range, jobId?: string) {
  const [settings, worker, job] = await Promise.all([
    syncSettings(),
    workerReady(),
    db.syncJob.findFirst({
      where: {
        dataset: 'sales',
        type: 'refresh',
        ...(jobId
          ? { id: jobId }
          : {
              status: { in: ['queued', 'running'] },
              startDate: { lte: end },
              endDate: { gte: start },
              storeIds: { hasSome: storeIds },
            }),
      },
      orderBy: { createdAt: 'desc' },
      include: { batches: true },
    }),
  ]);
  return {
    automatic: settings.enabled,
    intervalMinutes: settings.intervalMinutes,
    worker,
    job: job && summary(job),
  };
}

export async function requestSalesRefresh(range: Range, actorId: string) {
  if (!(await workerReady()))
    throw new ApiError(
      409,
      'WORKER_OFFLINE',
      'A leitura do Solidus está parada. Avise a TI para reiniciar o processamento.',
    );
  const job = await enqueueSync(
    { ...range, dataset: 'sales', type: 'refresh', reprocess: true },
    actorId,
  );
  return summary(job);
}
