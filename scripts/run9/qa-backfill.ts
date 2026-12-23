import { readFile } from 'node:fs/promises';
import { assertLocalQaDatabase } from '../qa-environment';

process.loadEnvFile();
process.env.DATABASE_URL = (
  JSON.parse(await readFile('.local/qa-run3.json', 'utf8')) as { databaseUrl: string }
).databaseUrl;
assertLocalQaDatabase();
const { enqueueSync, workerTick, rollingStart } = await import('../../src/server/jobs');
const { closeOracle } = await import('../../src/server/oracle');
const { db } = await import('../../src/server/db');
const { localDay } = await import('../../src/domain/sync-jobs');

const today = localDay();
const datasets = process.argv.slice(2);
if (!datasets.length)
  throw new Error('Informe os conjuntos: accounting finance inventory sales losses');
for (const dataset of datasets)
  await enqueueSync(
    {
      dataset,
      start: rollingStart(today),
      end: today,
      storeIds: [1, 3, 4, 5],
      type: 'demand',
      commercial: true,
    },
    'worker',
  );
for (;;) {
  const started = Date.now();
  const result = await workerTick();
  if (result.status === 'idle') break;
  const batch = result.batchId
    ? await db.syncBatch.findUnique({ where: { id: result.batchId }, include: { job: true } })
    : null;
  console.log(
    result.status,
    result.code ?? '',
    batch?.job.dataset,
    batch?.startDate,
    batch?.endDate,
    batch?.storeIds.join(','),
    `${Date.now() - started} ms`,
  );
  if (result.status === 'retry') await new Promise((resolve) => setTimeout(resolve, 5000));
}
await db.$disconnect();
await closeOracle();
