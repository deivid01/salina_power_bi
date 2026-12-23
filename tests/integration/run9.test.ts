import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Decimal from 'decimal.js';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
import { merchandiseSections } from '../../src/domain/finance';

assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433')
  throw new Error('Exige PostgreSQL isolado de QA.');
const { db } = await import('../../src/server/db');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';
if (new URL(base).hostname !== '127.0.0.1') throw new Error('QA HTTP exige loopback.');
const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
  password: string;
  users: { id: string; email: string; role: string }[];
};
const user = qa.users.find((row) => row.role === 'diretoria')!;
const login = await fetch(base + '/api/auth/login', {
  method: 'POST',
  headers: { Origin: base, 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: user.email, password: qa.password }),
});
assert.equal(login.status, 200);
const cookie = login.headers
  .getSetCookie()
  .find((value) => value.startsWith('salina_session='))!
  .split(';')[0];
const call = (path: string, body?: unknown, origin = base) =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
const read = async (path: string) => {
  const response = await call(path);
  assert.equal(response.status, 200, path);
  return response.json();
};
const november = 'start=2026-11-01&end=2026-11-30';
const near = (actual: string, expected: Decimal.Value, tolerance = '0.000002') =>
  assert.ok(new Decimal(actual).minus(expected).abs().lte(tolerance), `${actual} ≠ ${expected}`);
after(async () => {
  await db.$disconnect();
});

test('rotas analíticas exigem sessão e recusam filtros inválidos', async () => {
  for (const path of ['cycle', 'turnover', 'liquidity', 'horizontal', 'vertical'])
    assert.equal((await fetch(`${base}/api/${path}?${november}`)).status, 401, path);
  for (const path of [
    'cycle?start=2026-11-30&end=2026-11-01',
    'cycle?start=2026-11-01&end=2099-01-01',
    `cycle?${november}&store=2`,
    `turnover?${november}&section=400000`,
    `turnover?${november}&sort=senha`,
    'liquidity?month=2026-13',
    `horizontal?${november}&baseStart=2026-10-01`,
    `vertical?${november}&abc=D`,
    `vertical?${november}&format=pdf`,
  ])
    assert.equal((await call('/api/' + path)).status, 400, path);
});

test('ciclo consolidado é recalculado pelos valores das lojas, e não pela média dos prazos', async () => {
  const report = await read('/api/cycle?' + november);
  assert.equal(report.complete, true);
  assert.equal(report.period.days, 30);
  const sum = (field: string) =>
    report.stores.reduce(
      (total: Decimal, row: Record<string, string>) => total.plus(row[field]),
      new Decimal(0),
    );
  for (const [days, balance, flow] of [
    ['stockDays', 'stock', 'cogs'],
    ['receiptDays', 'receivables', 'creditSales'],
    ['paymentDays', 'payables', 'netPurchases'],
  ]) {
    near(report.network[balance], sum(balance), '0.00001');
    near(report.network[days], sum(balance).div(sum(flow)).mul(30));
  }
  near(
    report.network.financial,
    new Decimal(report.network.stockDays)
      .plus(report.network.receiptDays)
      .minus(report.network.paymentDays),
    '0.000003',
  );
  const stored = await db.stockDaily.aggregate({
    where: {
      date: { gte: '2026-11-01', lte: '2026-11-30' },
      sectionId: { in: [...merchandiseSections] },
    },
    _sum: { stockValue: true, cogs: true },
  });
  near(report.network.stock, new Decimal(stored._sum.stockValue!.toString()).div(30));
  near(report.network.cogs, stored._sum.cogs!.toString());
});

test('giro por produto soma o mesmo CMV da visão por seção', async () => {
  const report = await read(`/api/turnover?${november}&section=2`);
  const facts = await db.productMonth.aggregate({
    where: { month: '2026-11', sectionId: 2 },
    _sum: { cogs: true, stockValueDays: true },
  });
  near(report.network.cogs, facts._sum.cogs!.toString(), '0.01');
  near(report.network.stock, new Decimal(facts._sum.stockValueDays!.toString()).div(30), '0.01');
  const idle = await read(`/api/turnover?${november}&situation=idle`);
  assert.ok(idle.total > 0);
  for (const row of idle.products) {
    assert.ok(new Decimal(row.soldQuantity).lte(0));
    assert.ok(new Decimal(row.closingQuantity).gt(0));
  }
  const [first] = report.products;
  const found = await read(`/api/turnover?${november}&q=${first.productId}`);
  assert.ok(found.products.some((row: { productId: string }) => row.productId === first.productId));
  const second = await read(`/api/turnover?${november}&section=2&page=2`);
  assert.equal(
    second.products.some((row: { productId: string }) => row.productId === first.productId),
    false,
  );
});

test('liquidez usa o balancete, distingue a situação do mês e explica o mês sem dados', async () => {
  const report = await read('/api/liquidity?month=2026-11&compareMonth=2025-12');
  const accounts = new Map(
    (await db.accountBalance.findMany({ where: { month: '2026-11' } })).map((row) => [
      row.code,
      new Decimal(row.closing.toString()),
    ]),
  );
  near(report.current.current, accounts.get('1.1')!.div(accounts.get('2.1')!.neg()));
  near(report.current.workingCapital, accounts.get('1.1')!.plus(accounts.get('2.1')!));
  assert.equal(report.current.status, 'provisional');
  assert.equal(report.comparison.status, 'closed');
  assert.equal(
    report.months.find((row: { month: string }) => row.month === '2026-12').status,
    'open',
  );
});

test('horizontal explica base negativa e não apura contabilidade por loja', async () => {
  const query = `/api/horizontal?${november}&baseStart=2026-10-01&baseEnd=2026-10-31`;
  const report = await read(query);
  const row = (data: typeof report, key: string) =>
    data.indicators.find((item: { key: string }) => item.key === key);
  const sales = row(report, 'sales');
  near(sales.absolute, new Decimal(sales.comparison).minus(sales.base));
  near(sales.percentage, new Decimal(sales.absolute).div(sales.base).mul(100));
  assert.equal(row(report, 'netIncome').percentage, null);
  assert.equal(row(report, 'netIncome').reason, 'Base negativa');
  assert.equal(row(report, 'margin').percentage, null);
  assert.notEqual(row(report, 'margin').points, null);
  // Regressão: seção sem venda na base completa vale zero, não "aguardando cobertura".
  const missing = report.sections.flatMap((item: { indicators: (typeof sales)[] }) =>
    item.indicators.filter((value) => value.key === 'sales' && value.base === null),
  );
  assert.deepEqual(missing, []);
  const store = await read(query + '&store=3');
  assert.equal(row(store, 'netIncome').comparison, null);
  assert.equal(row(store, 'netIncome').reason, 'Contabilidade confiável somente para a rede');
});

test('vertical fecha em 100% em cada nível e respeita limites ABC configurados', async () => {
  const share = (rows: { share: string }[]) =>
    rows.reduce((sum, row) => sum.plus(row.share), new Decimal(0));
  const report = await read('/api/vertical?' + november);
  near(share(report.rows).toString(), 100, '0.0001');
  near(share(report.distribution).toString(), 100, '0.0001');
  const groups = await read(`/api/vertical?${november}&section=2`);
  near(share(groups.rows).toString(), 100, '0.0001');
  near(groups.total, report.rows.find((row: { id: string }) => row.id === '2').sales, '0.01');
  const before = await db.setting.findUnique({ where: { key: 'abc' } });
  try {
    assert.equal(
      (await call('/api/settings/abc', { a: 50, b: 90 }, 'https://externo.example')).status,
      403,
    );
    assert.equal((await call('/api/settings/abc', { a: 90, b: 50 })).status, 400);
    assert.equal((await call('/api/settings/abc', { a: 50, b: 90 })).status, 200);
    const changed = await read('/api/vertical?' + november);
    assert.deepEqual(changed.thresholds, { a: 50, b: 90 });
    assert.equal(changed.distribution[0].count, 1);
  } finally {
    if (before)
      await db.setting.update({ where: { key: 'abc' }, data: { value: before.value as object } });
    else await db.setting.deleteMany({ where: { key: 'abc' } });
  }
});

test('exportações entregam todas as linhas e ficam na auditoria', async () => {
  const count = await db.audit.count({ where: { action: 'export' } });
  const report = await read(`/api/turnover?${november}&section=2`);
  const csv = await (await call(`/api/turnover?${november}&section=2&format=csv`)).text();
  assert.equal(csv.trim().split('\n').length, report.total + 3);
  for (const path of [
    'liquidity?month=2026-11',
    `horizontal?${november}&baseStart=2026-10-01&baseEnd=2026-10-31`,
    `vertical?${november}`,
  ]) {
    const response = await call(`/api/${path}&format=xlsx`);
    assert.equal(response.status, 200, path);
    const file = Buffer.from(await response.arrayBuffer());
    assert.equal(file.subarray(0, 2).toString(), 'PK', path);
  }
  assert.equal(await db.audit.count({ where: { action: 'export' } }), count + 4);
});

test('período já coberto não repete a extração e histórico ausente vira lote mensal', async () => {
  const ids: string[] = [];
  const request = async (start: string, end: string, dataset: string) => {
    const response = await call('/api/coverage', {
      ranges: [{ start, end, storeIds: [1, 3, 4, 5], dataset }],
    });
    assert.equal(response.status, 202);
    const [job] = (await response.json()).jobs;
    ids.push(job.id);
    return db.syncJob.findUniqueOrThrow({ where: { id: job.id }, include: { batches: true } });
  };
  try {
    const covered = await request('2026-10-01', '2026-10-31', 'inventory');
    assert.equal(covered.status, 'success');
    assert.equal(covered.batches.length, 0);
    const history = await request('2025-10-10', '2025-11-20', 'inventory');
    assert.equal(history.status, 'queued');
    assert.deepEqual(history.batches.map((batch) => [batch.startDate, batch.endDate]).sort(), [
      ['2025-10-01', '2025-10-31'],
      ['2025-11-01', '2025-11-30'],
    ]);
    const repeated = await request('2025-10-10', '2025-11-20', 'inventory');
    assert.equal(repeated.id, history.id);
    const report = await read('/api/cycle?start=2025-10-01&end=2025-10-31');
    assert.equal(report.complete, false);
    assert.equal(report.network, null);
    assert.ok(report.missing.length > 0);
  } finally {
    await db.syncBatch.deleteMany({ where: { jobId: { in: ids } } });
    await db.syncJob.deleteMany({ where: { id: { in: ids } } });
  }
});
