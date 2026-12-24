import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433') throw new Error('Exige QA 15433.');
const { db } = await import('../../src/server/db');
const { enqueueSync, nextBatch } = await import('../../src/server/jobs');
const { localDay } = await import('../../src/domain/sync-jobs');
const qa = JSON.parse(await readFile('.local/qa.json', 'utf8'));
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';
const endpoint = '/api/sales/refresh';
const range = { start: '2026-10-05', end: '2026-10-06', storeIds: [3, 5] };
const query = `?start=${range.start}&end=${range.end}&store=3,5`;
// Só este arquivo altera o sinal de vida do processamento: os arquivos rodam em paralelo.
const key = 'worker-heartbeat';
const started = new Date();
let cookie = '';
let heartbeat: Awaited<ReturnType<typeof db.setting.findUnique>>;

async function call(path: string, method = 'GET', body?: unknown, headers = {}) {
  return fetch(base + path, {
    method,
    headers: { Origin: base, Cookie: cookie, 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function beat(at: Date) {
  const value = { at: at.toISOString(), connection: 'connected' };
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}
async function clear() {
  const where = { createdAt: { gte: started }, type: 'refresh' };
  await db.syncBatch.deleteMany({ where: { job: where } });
  await db.syncJob.deleteMany({ where });
}
const finish = (id: string, status: string) =>
  db.syncJob.update({
    where: { id },
    data: { status, activeKey: null, finishedAt: new Date() },
  });

before(async () => {
  heartbeat = await db.setting.findUnique({ where: { key } });
  const login = await call('/api/auth/login', 'POST', {
    username: qa.users.find((u: { role: string }) => u.role === 'gerente_loja').email,
    password: qa.password,
  });
  assert.equal(login.status, 200);
  cookie = login.headers
    .getSetCookie()
    .find((c) => c.startsWith('salina_session='))!
    .split(';')[0];
});
after(async () => {
  await clear();
  if (heartbeat)
    await db.setting.update({ where: { key }, data: { value: heartbeat.value as object } });
  else await db.setting.deleteMany({ where: { key } });
  await db.$disconnect();
});

test('cliques simultâneos criam uma única leitura, liberada só quando ela termina', async () => {
  await beat(new Date());
  const responses = await Promise.all(
    Array.from({ length: 5 }, () => call(endpoint, 'POST', range)),
  );
  assert.deepEqual(
    responses.map((r) => r.status),
    [202, 202, 202, 202, 202],
  );
  const ids = new Set((await Promise.all(responses.map((r) => r.json()))).map((r) => r.job.id));
  assert.equal(ids.size, 1);
  const [id] = ids;
  const jobs = await db.syncJob.findMany({
    where: { type: 'refresh', createdAt: { gte: started } },
    include: { batches: true },
  });
  assert.equal(jobs.length, 1);
  assert.deepEqual(
    jobs[0].batches.map((b) => [b.startDate, b.endDate, b.storeIds]),
    [[range.start, range.end, range.storeIds]],
  );

  // Outra tela com parte do mesmo recorte também enxerga a leitura em andamento.
  const waiting = await (await call(`${endpoint}?start=2026-10-06&end=2026-10-08`)).json();
  assert.deepEqual(waiting.job, { id, status: 'queued', retrying: false });
  const elsewhere = await (
    await call(`${endpoint}?start=2026-10-06&end=2026-10-08&store=1`)
  ).json();
  assert.equal(elsewhere.job, null);

  await finish(id, 'success');
  assert.equal((await (await call(endpoint + query)).json()).job, null);
  assert.equal((await (await call(`${endpoint + query}&job=${id}`)).json()).job.status, 'success');
  const again = await (await call(endpoint, 'POST', range)).json();
  assert.notEqual(again.job.id, id);
  await finish(again.job.id, 'failed');
  assert.equal(
    (await (await call(`${endpoint + query}&job=${again.job.id}`)).json()).job.status,
    'failed',
  );
  await clear();
});

test('a leitura manual não é barrada pela automática nem espera as cargas longas', async () => {
  await beat(new Date());
  const input = { ...range, dataset: 'sales' };
  const automatic = await enqueueSync({ ...input, type: 'automatic', reprocess: true }, 'worker');
  const demand = await enqueueSync({ ...input, type: 'demand' }, 'worker');
  await finish(automatic.id, 'success');
  const historical = await enqueueSync(
    { ...input, start: '2026-09-01', end: '2026-09-30', type: 'manual', reprocess: true },
    'worker',
  );
  const response = await call(endpoint, 'POST', range);
  assert.equal(response.status, 202);
  const { job } = await response.json();
  assert.ok(![automatic.id, demand.id, historical.id].includes(job.id));
  // As outras leituras pedidas antes ficam na fila; a da tela de vendas passa na frente.
  await db.syncJob.update({ where: { id: historical.id }, data: { createdAt: new Date(1000) } });
  await db.syncJob.update({ where: { id: job.id }, data: { createdAt: new Date(2000) } });
  assert.equal((await nextBatch())?.jobId, job.id);
  const ids = [automatic.id, demand.id, historical.id, job.id];
  await db.syncBatch.deleteMany({ where: { jobId: { in: ids } } });
  await db.syncJob.deleteMany({ where: { id: { in: ids } } });
});

test('uma nova tentativa agendada aparece como espera, não como falha', async () => {
  await beat(new Date());
  const { job } = await (await call(endpoint, 'POST', range)).json();
  await db.syncBatch.updateMany({
    where: { jobId: job.id },
    data: { attempts: 1, errorCode: 'ORA-12541', nextAttemptAt: new Date(Date.now() + 30000) },
  });
  const state = await (await call(`${endpoint + query}&job=${job.id}`)).json();
  assert.deepEqual(state.job, { id: job.id, status: 'queued', retrying: true });
  assert.equal(JSON.stringify(state).includes('ORA-'), false);
  await clear();
});

test('com o processamento parado, o pedido é recusado e nada entra na fila', async () => {
  await beat(new Date(Date.now() - 60000));
  const response = await call(endpoint, 'POST', range);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'WORKER_OFFLINE');
  assert.equal((await (await call(endpoint + query)).json()).worker, false);
  assert.equal(
    await db.syncJob.count({ where: { type: 'refresh', createdAt: { gte: started } } }),
    0,
  );
});

test('o aviso usa o agendamento salvo na Integração', async () => {
  const { syncSettings } = await import('../../src/server/jobs');
  const saved = await syncSettings();
  const state = await (await call(endpoint + query)).json();
  assert.equal(state.automatic, saved.enabled);
  assert.equal(state.intervalMinutes, saved.intervalMinutes);
});

test('período longo, data futura, outra origem e sessão ausente são recusados', async () => {
  await beat(new Date());
  const tomorrow = localDay(new Date(Date.now() + 86400000));
  for (const body of [
    { ...range, start: '2026-09-01' },
    { ...range, end: '2026-10-04' },
    { ...range, start: tomorrow, end: tomorrow },
    { ...range, storeIds: [2] },
    { ...range, storeIds: [] },
    { ...range, type: 'historical' },
  ])
    assert.equal((await call(endpoint, 'POST', body)).status, 400, JSON.stringify(body));
  const foreign = { Origin: 'https://example.com' };
  assert.equal((await call(endpoint, 'POST', range, foreign)).status, 403);
  assert.equal((await call(endpoint, 'POST', range, { Cookie: '' })).status, 401);
  assert.equal((await call(endpoint + query, 'GET', undefined, { Cookie: '' })).status, 401);
  assert.equal(
    await db.syncJob.count({ where: { type: 'refresh', createdAt: { gte: started } } }),
    0,
  );
});

test('run6: automático exige heartbeat válido e recente; desligar preserva auditoria', async () => {
  for (const at of ['2000-01-01T00:00:00Z', 'inválido']) {
    const value = { at };
    await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    const response = await call('/api/settings', 'POST', { enabled: true, intervalMinutes: 5 });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'WORKER_OFFLINE');
  }
  const response = await call('/api/settings', 'POST', { enabled: false, intervalMinutes: 5 });
  assert.equal(response.status, 200);
  assert.ok(await db.audit.count({ where: { entity: 'Setting', entityId: 'sync' } }));
});
