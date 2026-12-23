import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import Decimal from 'decimal.js';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
try {
  process.loadEnvFile();
} catch {}
assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433') throw new Error('Run 6 exige QA isolado.');
const { db } = await import('../../src/server/db');
const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
  password: string;
  users: { id: string; email: string; role: string }[];
};
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002',
  ids = {
    indicators: [] as string[],
    cash: [] as string[],
    expenses: [] as string[],
    jobs: [] as string[],
  };
let cookie = '';
async function call(path: string, method = 'GET', body?: unknown) {
  if (!cookie) {
    const r = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: qa.users.find((u) => u.role === 'visualizador')!.email,
        password: qa.password,
      }),
    });
    assert.equal(r.status, 200);
    cookie = r.headers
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
  await db.target.deleteMany({ where: { indicatorId: { in: ids.indicators } } });
  await db.indicator.deleteMany({ where: { id: { in: ids.indicators } } });
  await db.cashScenario.deleteMany({ where: { id: { in: ids.cash } } });
  await db.$transaction(async (tx) => {
    await tx.expenseAllocation.deleteMany({ where: { expenseId: { in: ids.expenses } } });
    await tx.expense.deleteMany({ where: { id: { in: ids.expenses } } });
  });
  await db.syncBatch.deleteMany({ where: { jobId: { in: ids.jobs } } });
  await db.syncJob.deleteMany({ where: { id: { in: ids.jobs } } });
  await db.$disconnect();
});

test('run6: novos endpoints privados mantêm autenticação', async () => {
  for (const path of [
    '/api/indicators',
    '/api/industry',
    '/api/cash',
    '/api/executive?start=2026-11-01&end=2026-11-04',
    '/api/products?store=1&product=00010528',
  ])
    assert.equal((await fetch(base + path)).status, 401);
});
test('run6: indicador customizado, percentual, evidência manual, edição e histórico preservados', async () => {
  const name = 'QA RUN6 ' + randomBytes(5).toString('hex');
  const create = await call('/api/indicators', 'POST', { name, unit: 'percentage' });
  assert.equal(create.status, 201);
  const indicator = await create.json();
  ids.indicators.push(indicator.id);
  assert.match(indicator.id, /^custom_/);
  const value = {
    storeId: 3,
    sectionId: 0,
    month: '2096-04',
    kind: indicator.id,
    value: '31.5',
    manualValue: '30.2',
    evidenceNote: 'Relatório manual controlado QA',
  };
  const target = await call('/api/targets', 'POST', value);
  assert.equal(target.status, 201);
  const first = await target.json();
  assert.equal(new Decimal(first.value).toString(), '31.5');
  assert.equal(first.unit, 'percentage');
  const dashboard = await (
    await call('/api/executive?start=2096-04-01&end=2096-04-30&store=3')
  ).json();
  const measured = dashboard.manualIndicators.find((i: { id: string }) => i.id === first.id);
  assert.equal(measured.actual, '30.2');
  assert.equal(measured.difference, '-1.3');
  assert.equal(measured.evidence, value.evidenceNote);
  const other = await (await call('/api/executive?start=2096-04-01&end=2096-04-30&store=1')).json();
  assert.ok(!other.manualIndicators.some((i: { id: string }) => i.id === first.id));
  const second = await call('/api/targets', 'POST', {
    ...value,
    value: '32',
    version: first.version,
  });
  assert.equal(second.status, 201);
  assert.equal(
    (await call('/api/targets', 'POST', { ...value, value: '90', version: first.version })).status,
    409,
  );
  assert.equal(
    (await call('/api/indicators', 'POST', { name: name.toLowerCase(), unit: 'currency' })).status,
    409,
  );
  const rename = await call('/api/indicators', 'PATCH', {
    id: indicator.id,
    version: 1,
    name: name + ' revisado',
    active: false,
  });
  assert.equal(rename.status, 200);
  const historical = await db.target.findUniqueOrThrow({ where: { id: first.id } });
  assert.equal(historical.indicatorName, name);
  assert.equal(historical.unit, 'percentage');
  assert.equal(new Decimal(historical.value.toString()).toString(), '32');
  assert.equal((await call('/api/targets', 'POST', { ...value, month: '2097-05' })).status, 400);
  assert.ok((await db.audit.count({ where: { entityId: first.id } })) >= 2);
  assert.equal(
    (await call('/api/targets', 'POST', { ...value, kind: 'sales', manualValue: '2' })).status,
    400,
  );
});
test('run6: referências oficiais têm valores rastreáveis, são imutáveis e sugestão não sobrescreve meta', async () => {
  // As revisões são imutáveis e se acumulam no banco de QA: a original pode sair da primeira página.
  const references = [];
  for (let page = 1, size = 25; size === 25; page++) {
    const rows = await (await call(`/api/industry?page=${page}`)).json();
    references.push(...rows);
    size = rows.length;
  }
  const loss = references.find((r: { id: string }) => r.id === 'abras-loss-2025');
  assert.equal(new Decimal(loss.value).toString(), '1.82');
  assert.match(loss.sourceUrl, /abras.com.br/);
  const apas = references.filter(
    (r: { organization: string; verification: string }) =>
      r.organization === 'APAS' && r.verification === 'official_checked',
  );
  assert.equal(apas.length, 2);
  assert.ok(apas.every((r: { value: unknown }) => r.value === null));
  await assert.rejects(
    db.industryReference.update({ where: { id: loss.id }, data: { value: '50' } }),
  );
  const body = {
    storeId: 5,
    sectionId: 0,
    month: '2097-08',
    kind: 'loss',
    value: '2',
    referenceId: loss.id,
  };
  assert.equal((await call('/api/targets', 'POST', body)).status, 400);
  let targetId = '';
  try {
    const r = await call('/api/targets', 'POST', { ...body, methodologyConfirmed: true });
    assert.equal(r.status, 201);
    targetId = (await r.json()).id;
    assert.equal(
      (await call('/api/targets', 'POST', { ...body, value: '1.82', methodologyConfirmed: true }))
        .status,
      409,
    );
    assert.equal(
      (await db.target.findUniqueOrThrow({ where: { id: targetId } })).value.toString(),
      '2',
    );
  } finally {
    if (targetId) await db.target.delete({ where: { id: targetId } });
  }
});
test('run6: projeção inclui parcela da loja uma vez, bloqueia duplicação e preserva snapshots de compra', async () => {
  const expense = await call('/api/expenses', 'POST', {
    description: 'QA RUN6 despesa rateada',
    category: 'Administrativa',
    costCenter: 'QA RUN6',
    storeId: null,
    competence: '2096-04',
    dueDate: '2096-04-02',
    paymentDate: null,
    amount: '100',
    status: 'pending',
    sensitive: false,
    allocation: {
      mode: 'equal',
      parts: [
        { storeId: 1, costCenter: 'QA' },
        { storeId: 3, costCenter: 'QA' },
      ],
    },
  });
  assert.equal(expense.status, 201);
  const exp = await expense.json();
  ids.expenses.push(exp.id);
  const input = {
    name: 'QA RUN6 caixa',
    storeId: 1,
    startDate: '2096-04-01',
    endDate: '2096-04-05',
    openingBalance: '1000',
    reserve: '200',
    completenessConfirmed: true,
    products: [
      {
        code: 'QA',
        name: 'Produto QA',
        quantity: '10',
        unitCost: '10',
        unitPrice: '15',
        costSource: 'Cotação de teste auditada',
        stock: '0',
        dailySales: '1',
        leadDays: 1,
        coverageDays: 7,
        safetyStock: '0',
      },
    ],
    movements: [],
    installments: [{ date: '2096-04-02', percent: '100' }],
  };
  const response = await call('/api/cash', 'POST', { ...input, action: 'preview' });
  assert.equal(response.status, 200);
  const preview = await response.json();
  assert.equal(preview.result.commitments, '50.00');
  assert.equal(preview.result.capacity, '750.00');
  assert.equal(
    (
      await call('/api/cash', 'POST', {
        ...input,
        movements: [
          {
            id: 'manual',
            date: '2096-04-02',
            direction: 'payment',
            amount: '50',
            description: 'Duplicação de teste',
            sourceReference: 'NF-QA',
            expenseId: exp.id,
          },
        ],
        action: 'preview',
      })
    ).status,
    400,
  );
  const saved = await call('/api/cash', 'POST', { ...input, action: 'save' });
  assert.equal(saved.status, 201);
  const snapshot = await saved.json();
  ids.cash.push(snapshot.id);
  const second = await call('/api/cash', 'POST', {
    ...input,
    openingBalance: '2000',
    revisionOf: snapshot.id,
    action: 'save',
  });
  assert.equal(second.status, 201);
  const next = await second.json();
  ids.cash.push(next.id);
  assert.notEqual(next.id, snapshot.id);
  assert.equal(
    (
      await db.cashScenario.findUniqueOrThrow({ where: { id: snapshot.id } })
    ).openingBalance?.toString(),
    '1000',
  );
  const other = await call('/api/cash', 'POST', {
    ...input,
    storeId: 4,
    openingBalance: '100',
    action: 'preview',
  });
  assert.equal((await other.json()).result.capacity, '0.00');
  const missing = await call('/api/cash', 'POST', {
    ...input,
    openingBalance: null,
    action: 'preview',
  });
  assert.equal((await missing.json()).result.capacity, null);
});
test('run6: fila mensal deduplica solicitações, evita sobreposição e não consulta Oracle na requisição', async () => {
  const before = await db.syncRun.count();
  const body = {
    start: '2024-09-01',
    end: '2024-09-30',
    storeIds: [3],
    type: 'historical',
    reprocess: false,
  };
  const [a, b] = await Promise.all([
    call('/api/integration', 'POST', body),
    call('/api/integration', 'POST', body),
  ]);
  assert.equal(a.status, 202);
  assert.equal(b.status, 202);
  const ja = await a.json(),
    jb = await b.json();
  ids.jobs.push(ja.id);
  assert.equal(ja.id, jb.id);
  assert.equal(ja.batches.length, 8);
  assert.equal(await db.syncRun.count(), before);
  assert.equal(
    (
      await call('/api/integration', 'POST', {
        ...body,
        start: '2024-09-02',
        end: '2024-09-03',
        reprocess: true,
      })
    ).status,
    409,
  );
  assert.equal(
    (await call('/api/integration', 'POST', { ...body, end: '2098-01-01' })).status,
    400,
  );
});
test('run6: comparação usa cobertura completa, não inventa ticket ou receita e respeita as lojas', async () => {
  const response = await call('/api/executive?start=2026-11-01&end=2026-11-04&store=1');
  assert.equal(response.status, 200);
  const data = await response.json();
  const expected = await db.salesDaily.aggregate({
    where: { storeId: 1, date: { gte: '2026-11-01', lte: '2026-11-04' } },
    _sum: { sales: true },
  });
  assert.equal(data.sales, expected._sum.sales?.toFixed(6));
  assert.equal(data.previous.start, '2026-10-28');
  assert.equal(data.previous.end, '2026-10-31');
  assert.ok(data.stores.every((s: { id: number }) => s.id === 1));
  assert.equal(data.netRevenue, null);
  assert.equal(data.grossMargin, null);
  assert.equal(data.cashScope, 'separate_stores');
  const unavailable = await (await call('/api/executive?start=2097-01-01&end=2097-01-02')).json();
  assert.equal(unavailable.sales, null);
  assert.equal(unavailable.growth, null);
  assert.equal(unavailable.dailyComparison[0].current, null);
});

test('run6: automático exige heartbeat válido e recente; desligar preserva auditoria', async () => {
  const previous = await db.setting.findUnique({ where: { key: 'worker-heartbeat' } });
  try {
    for (const at of ['2000-01-01T00:00:00Z', 'inválido']) {
      await db.setting.upsert({
        where: { key: 'worker-heartbeat' },
        create: { key: 'worker-heartbeat', value: { at } },
        update: { value: { at } },
      });
      const response = await call('/api/settings', 'POST', { enabled: true, intervalMinutes: 5 });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).code, 'WORKER_OFFLINE');
    }
    const response = await call('/api/settings', 'POST', { enabled: false, intervalMinutes: 5 });
    assert.equal(response.status, 200);
    assert.ok(await db.audit.count({ where: { entity: 'Setting', entityId: 'sync' } }));
  } finally {
    if (previous)
      await db.setting.update({
        where: { key: 'worker-heartbeat' },
        data: { value: previous.value! },
      });
    else await db.setting.delete({ where: { key: 'worker-heartbeat' } });
  }
});

test('run6: lote em execução continua visível após trinta solicitações mais recentes', async () => {
  const running = await db.syncJob.create({
    data: {
      type: 'historical',
      startDate: '2026-08-01',
      endDate: '2026-08-01',
      storeIds: [1],
      status: 'running',
      createdBy: 'qa-run6',
      createdAt: new Date('2026-01-01'),
    },
  });
  ids.jobs.push(running.id);
  for (let i = 0; i < 31; i++) {
    const row = await db.syncJob.create({
      data: {
        type: 'historical',
        startDate: '2026-07-01',
        endDate: '2026-07-01',
        storeIds: [1],
        status: 'success',
        createdBy: 'qa-run6',
      },
    });
    ids.jobs.push(row.id);
  }
  const status = await (await call('/api/integration')).json();
  assert.ok(
    status.jobs.some(
      (j: { id: string; status: string }) => j.id === running.id && j.status === 'running',
    ),
  );
  assert.ok(status.lastSuccess);
  await db.syncJob.deleteMany({
    where: {
      id: { in: [running.id, ...ids.jobs.filter((id) => id !== running.id)] },
      createdBy: 'qa-run6',
    },
  });
});
