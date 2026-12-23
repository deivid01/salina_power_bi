/* Exercita em QA o agendamento mensal com o consumidor real: agenda, relê o ERP, não duplica e não
   agenda de novo antes do intervalo. Restaura a configuração ao final. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertLocalQaDatabase } from '../qa-environment';

process.loadEnvFile();
process.env.DATABASE_URL = (
  JSON.parse(await readFile('.local/qa-run3.json', 'utf8')) as { databaseUrl: string }
).databaseUrl;
assertLocalQaDatabase();
const { workerTick } = await import('../../src/server/jobs');
const { closeOracle } = await import('../../src/server/oracle');
const { db } = await import('../../src/server/db');
const datasets = ['inventory', 'finance', 'accounting'];
const snapshot = async () => ({
  estoque: await db.stockDaily.aggregate({
    where: { date: { lt: '2026-12-01' } },
    _sum: { stockValue: true, cogs: true },
    _count: true,
  }),
  contas: await db.accountBalance.aggregate({
    where: { month: { lt: '2026-11' } },
    _sum: { closing: true },
    _count: true,
  }),
  titulos: await db.financeTitle.aggregate({
    where: { month: { lt: '2026-09' } },
    _sum: { amount: true },
    _count: true,
  }),
});
const before = await db.setting.findUnique({ where: { key: 'sync' } });
const started = new Date();
const jobs = () =>
  db.syncJob.findMany({
    where: { dataset: { in: datasets }, createdBy: 'worker', createdAt: { gte: started } },
    select: { dataset: true, type: true, status: true, startDate: true, endDate: true },
  });
try {
  const facts = JSON.stringify(await snapshot());
  await db.setting.upsert({
    where: { key: 'sync' },
    create: { key: 'sync', value: { enabled: true, intervalMinutes: 2 } },
    update: { value: { enabled: true, intervalMinutes: 2 } },
  });
  // Envelhece as execuções anteriores de QA para que todas as releituras estejam vencidas.
  await db.$executeRaw`UPDATE "SyncJob" SET "createdAt"="createdAt"-interval '8 days'
    WHERE "dataset" IN ('inventory','finance','accounting') AND "createdAt">now()-interval '8 days'`;
  let created = await jobs();
  for (let i = 0; i < 40; i++) {
    const result = await workerTick('connected');
    created = await jobs();
    console.log(Math.round((Date.now() - started.getTime()) / 1000) + ' s', result.status);
    if (created.length >= 3 && created.every((job) => job.status === 'success')) break;
  }
  console.table(created);
  assert.deepEqual(created.map((job) => job.dataset).sort(), [...datasets].sort());
  assert.ok(created.every((job) => job.status === 'success'));
  await workerTick('connected');
  assert.equal((await jobs()).length, created.length, 'Reagendou antes do intervalo.');
  assert.equal(JSON.stringify(await snapshot()), facts, 'Meses fora da releitura mudaram.');
  console.log('Agendamento mensal aprovado; meses anteriores inalterados.');
} finally {
  if (before)
    await db.setting.update({ where: { key: 'sync' }, data: { value: before.value as object } });
  else await db.setting.deleteMany({ where: { key: 'sync' } });
  await db.$disconnect();
  await closeOracle();
}
