import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isLocalPostgresTarget } from './local-postgres-config.mjs';
try {
  process.loadEnvFile();
} catch {}
const { db } = await import('../src/server/db');
const { synchronize } = await import('../src/server/sync');
const { closeOracle } = await import('../src/server/oracle');
const url = new URL(process.env.DATABASE_URL!);
if (!isLocalPostgresTarget(url))
  throw new Error('QA permitido apenas no PostgreSQL local dedicado.');
const digest = async () =>
  createHash('sha256')
    .update(
      JSON.stringify(
        await db.salesDaily.findMany({
          where: { storeId: 1, date: '2026-11-01' },
          select: { date: true, storeId: true, sectionId: true, sales: true, itemRows: true },
          orderBy: { sectionId: 'asc' },
        }),
      ),
    )
    .digest('hex');
try {
  const before = await digest();
  const checkpoint = await db.syncCheckpoint.findUnique({ where: { key: 'pdv:1' } });
  const originalPort = process.env.ORACLE_PORT;
  process.env.ORACLE_PORT = '1';
  let failure = false;
  try {
    await synchronize(
      { start: '2026-11-01', end: '2026-11-01', storeIds: [1] },
      'qa-network-failure',
    );
  } catch {
    failure = true;
  }
  assert.equal(failure, true);
  assert.equal(await digest(), before);
  assert.deepEqual(await db.syncCheckpoint.findUnique({ where: { key: 'pdv:1' } }), checkpoint);
  const failed = await db.syncRun.findFirstOrThrow({
    where: { status: 'failed', storeIds: { equals: [1] } },
    orderBy: { startedAt: 'desc' },
  });
  assert.ok(failed.errorCode);
  console.log('Falha de conexão controlada: fatos e checkpoint preservados, erro registrado.');
  process.env.ORACLE_PORT = originalPort;
  await closeOracle();
  const recovered = await synchronize(
    { start: '2026-11-01', end: '2026-11-01', storeIds: [1] },
    'qa-recovery',
  );
  assert.equal(recovered.status, 'success');
  assert.equal(await digest(), before);
  console.log('Recuperação: releitura real concluída sem duplicação dos valores.');
} finally {
  await closeOracle();
  await db.$disconnect();
}
