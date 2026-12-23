import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433') throw new Error('Exige QA 15433.');
const { db } = await import('../../src/server/db');
const qa = JSON.parse(await readFile('.local/qa.json', 'utf8'));
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';
let cookie = '';
const indicators: string[] = [],
  jobs: string[] = [];
async function call(path: string, method = 'GET', body?: unknown) {
  if (!cookie) {
    const login = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: qa.users.find((u: { role: string }) => u.role === 'diretoria').email,
        password: qa.password,
      }),
    });
    assert.equal(login.status, 200);
    cookie = login.headers
      .getSetCookie()
      .find((c) => c.startsWith('salina_session='))!
      .split(';')[0];
  }
  return fetch(base + path, {
    method,
    headers: { Origin: base, Cookie: cookie, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}
after(async () => {
  await db.target.deleteMany({ where: { indicatorId: { in: indicators } } });
  await db.indicator.deleteMany({ where: { id: { in: indicators } } });
  await db.syncBatch.deleteMany({ where: { jobId: { in: jobs } } });
  await db.syncJob.deleteMany({ where: { id: { in: jobs } } });
  await db.$disconnect();
});
test('run7: subconjuntos de lojas filtram cada card, evolução, detalhe e exportação', async () => {
  for (const store of ['1', '3', '1,4', '1,3,4,5']) {
    const p = `start=2026-11-01&end=2026-11-04&store=${store}&section=1`;
    const response = await call('/api/executive?' + p);
    assert.equal(response.status, 200);
    const data = await response.json(),
      ids = store.split(',').map(Number);
    assert.deepEqual(
      data.stores.map((s: { id: number }) => s.id).sort((a: number, b: number) => a - b),
      ids,
    );
    assert.ok(
      data.breakdown.every(
        (r: { storeId: number; sectionId: number }) => ids.includes(r.storeId) && r.sectionId === 1,
      ),
    );
    const sql = await db.salesDaily.aggregate({
      where: { date: { gte: '2026-11-01', lte: '2026-11-04' }, storeId: { in: ids }, sectionId: 1 },
      _sum: { sales: true },
    });
    assert.equal(Number(data.sales), Number(sql._sum.sales));
    assert.equal((await call('/api/export?' + p + '&format=csv')).status, 200);
  }
  for (const store of ['2', '1,2', '1,1', 'abc'])
    assert.equal(
      (await call('/api/executive?start=2026-11-01&end=2026-11-04&store=' + store)).status,
      400,
    );
});
test('run7: integração e painel compartilham a cobertura SQL real de 1–9/11', async () => {
  const p = 'start=2026-11-01&end=2026-11-09&store=1,4';
  const dashboard = await (await call('/api/executive?' + p)).json(),
    state = await (await call('/api/integration?' + p)).json();
  const count = await db.syncCoverage.count({
    where: {
      date: { gte: '2026-11-01', lte: '2026-11-09' },
      storeId: { in: [1, 4] },
      sourceVersion: 'pdv-v1-unreconciled',
    },
  });
  assert.equal(dashboard.missingCount, 18 - count);
  assert.equal(state.coverage.missingCount, dashboard.missingCount);
  assert.deepEqual(state.coverage.missing, dashboard.missing);
  if (dashboard.missingCount) {
    assert.equal(dashboard.sales, null);
    for (const missing of dashboard.missing)
      assert.equal(
        dashboard.dailyComparison.find((d: { date: string }) => d.date === missing.date).current,
        null,
      );
  }
  assert.deepEqual(state.coverage.storeIds, [1, 4]);
});
test('run7: completar período agenda apenas pares faltantes e deduplica requisições', async () => {
  const body = {
    start: '2026-11-01',
    end: '2026-11-09',
    storeIds: [1, 4],
    type: 'historical',
    reprocess: false,
  };
  const response = await call('/api/integration', 'POST', body);
  assert.equal(response.status, 202);
  const job = await response.json();
  jobs.push(job.id);
  const coverage = await db.syncCoverage.findMany({
    where: {
      date: { gte: body.start, lte: body.end },
      storeId: { in: body.storeIds },
      sourceVersion: 'pdv-v1-unreconciled',
    },
  });
  for (const batch of job.batches)
    for (
      let date = Date.parse(batch.startDate);
      date <= Date.parse(batch.endDate);
      date += 86400000
    )
      for (const id of batch.storeIds)
        assert.ok(
          !coverage.some(
            (r) => r.date === new Date(date).toISOString().slice(0, 10) && r.storeId === id,
          ),
        );
  if (job.status !== 'success') {
    const duplicate = await (await call('/api/integration', 'POST', body)).json();
    assert.equal(duplicate.id, job.id);
    assert.equal(duplicate.duplicate, true);
  }
});
test('run7: unidade da meta é editável e persistente; indicador normalizado mantém identidade', async () => {
  const name = 'Índice QA ' + randomUUID();
  const response = await call('/api/indicators', 'POST', { name, unit: 'percentage' });
  assert.equal(response.status, 201);
  const indicator = await response.json();
  indicators.push(indicator.id);
  assert.equal(
    (
      await call('/api/indicators', 'POST', {
        name: name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase(),
        unit: 'currency',
      })
    ).status,
    409,
  );
  let version;
  for (const [unit, value] of [
    ['percentage', '31.5'],
    ['currency', '1234.56'],
    ['quantity', '1500'],
  ]) {
    const r = await call('/api/targets', 'POST', {
      storeId: 1,
      sectionId: 0,
      month: '2095-07',
      kind: indicator.id,
      unit,
      value,
      version,
    });
    assert.equal(r.status, 201);
    const saved = await r.json();
    assert.equal(saved.unit, unit);
    assert.equal(Number(saved.value), Number(value));
    version = saved.version;
  }
  const last = await call('/api/targets', 'POST', {
    storeId: 1,
    sectionId: 0,
    month: '2095-07',
    kind: indicator.id,
    value: '1200',
    version,
  });
  assert.equal(last.status, 201);
  assert.equal((await last.json()).unit, 'quantity');
  assert.equal(
    (
      await call('/api/targets', 'POST', {
        storeId: 1,
        month: '2095-08',
        kind: indicator.id,
        unit: 'percentage',
        value: '101',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call('/api/targets', 'POST', {
        storeId: 1,
        month: '2095-08',
        kind: indicator.id,
        unit: 'currency',
        value: '1.234',
      })
    ).status,
    400,
  );
  assert.equal(
    (await db.indicator.findUniqueOrThrow({ where: { id: indicator.id } })).unit,
    'percentage',
  );
});
test('run7: biblioteca pesquisa acentos, aliases, fontes, anos e ausência sem benchmark inventado', async () => {
  for (const [q, key] of [
    ['lucro liquido', 'net_profit'],
    ['LÚCRO LÍQUIDO', 'net_profit'],
    ['hortifruti', 'flvo_loss'],
    ['quebras hortifruti', 'flvo_loss'],
    ['perdas', 'loss'],
    ['APAS', 'ivs'],
  ]) {
    const r = await call('/api/industry?q=' + encodeURIComponent(q));
    assert.equal(r.status, 200);
    const rows = await r.json();
    assert.ok(rows.some((r: { metricKey: string }) => r.metricKey === key));
  }
  const profit = await (
    await call(
      '/api/industry?q=lucro%20liquido&year=2024&organization=ABRAS&category=rentabilidade&documentType=pesquisa',
    )
  ).json();
  assert.equal(profit.length, 1);
  assert.equal(Number(profit[0].value), 2.9);
  assert.equal(profit[0].classification, 'historical_average');
  assert.match(profit[0].methodology, /413/);
  assert.deepEqual(await (await call('/api/industry?q=inexistenteZZX999')).json(), []);
  assert.deepEqual(await (await call('/api/industry?q=margem%20bruta')).json(), []);
});
test('run7: registro autorizado de revisão preserva publicação, autoria e índice local', async () => {
  const original = await db.industryReference.findUniqueOrThrow({
    where: { id: 'abras-loss-2025' },
  });
  const body = {
    organization: 'ABRAS',
    metricKey: 'loss',
    name: 'Perdas operacionais — revisão conferida QA',
    value: original.value!.toString(),
    unit: original.unit,
    period: original.period,
    publishedDate: original.publishedDate,
    sourceUrl: original.sourceUrl,
    methodology: original.methodology,
    revisionOf: original.id,
    category: 'perdas',
    aliases: 'revisao controlada ' + randomUUID(),
    referenceYear: 2025,
    documentType: 'noticia',
    classification: 'sector_observation',
    publicationTitle: 'Pesquisa de Eficiência Operacional ABRAS 2026',
  };
  const response = await call('/api/industry', 'POST', body);
  assert.equal(response.status, 201);
  const revision = await response.json();
  assert.equal(revision.revisionOf, original.id);
  assert.equal(revision.verification, 'company_review');
  assert.equal(Number(revision.value), 1.82);
  assert.ok(
    await db.audit.count({ where: { entity: 'IndustryReference', entityId: revision.id } }),
  );
  assert.equal(
    (
      await db.industryReference.findUniqueOrThrow({ where: { id: original.id } })
    ).value?.toString(),
    '1.82',
  );
  const indexed = await (await call('/api/industry?q=' + encodeURIComponent(body.aliases))).json();
  assert.equal(indexed[0].id, revision.id);
  await assert.rejects(
    db.industryReference.update({ where: { id: revision.id }, data: { value: '50' } }),
  );
  assert.equal(
    (
      await fetch(base + '/api/industry', {
        method: 'POST',
        headers: { Origin: base, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).status,
    401,
  );
  // Revisão de uma fonte real fica no histórico imutável do QA; nenhum valor fictício foi cadastrado.
});
