import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Decimal from 'decimal.js';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
import type { HierarchyRow } from '../../src/domain/hierarchy';

assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433')
  throw new Error('Exige PostgreSQL isolado de QA.');
const { db } = await import('../../src/server/db');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';
if (new URL(base).hostname !== '127.0.0.1') throw new Error('QA HTTP exige loopback.');
const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
  password: string;
  users: { email: string; role: string }[];
};
const login = await fetch(base + '/api/auth/login', {
  method: 'POST',
  headers: { Origin: base, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    username: qa.users.find((row) => row.role === 'comprador')!.email,
    password: qa.password,
  }),
});
assert.equal(login.status, 200);
const cookie = login.headers
  .getSetCookie()
  .find((value) => value.startsWith('salina_session='))!
  .split(';')[0];
const call = (query: string) => fetch(`${base}/api/vertical${query}`, { headers: { cookie } });
const read = async (query: string) => {
  const response = await call(query);
  assert.equal(response.status, 200, query);
  return response.json();
};
const equal = (actual: string, expected: Decimal.Value, label: string) =>
  assert.equal(new Decimal(actual).toFixed(2), new Decimal(expected).toFixed(2), label);
after(async () => {
  await db.$disconnect();
});
const week = 'start=2026-11-10&end=2026-11-16';

test('hierarquia exige sessão e liga cada subgrupo ao seu grupo e seção', async () => {
  assert.equal((await fetch(base + '/api/vertical/hierarchy')).status, 401);
  const rows: HierarchyRow[] = await read('/hierarchy');
  const names = await db.productGroup.findMany();
  assert.ok(rows.length > 0);
  for (const row of rows.filter((item) => item.subgroupId !== null && item.subgroupId > 0)) {
    const found = names.find(
      (item) =>
        item.sectionId === row.sectionId &&
        item.groupId === row.groupId &&
        item.subgroupId === row.subgroupId,
    );
    if (found) assert.equal(row.name, found.name);
    assert.ok(row.group && row.section);
  }
  assert.equal(
    rows.some((row) => row.sectionId === 200),
    false,
  );
});

test('uma semana fecha em todos os níveis com as vendas por seção', async () => {
  const sections = await read(`?${week}`);
  assert.equal(sections.level, 'section');
  for (const view of ['groups', 'subgroups', 'products']) {
    const report = await read(`?${week}&view=${view}`);
    assert.equal(report.exact, true, view);
    assert.deepEqual(report.period, { start: '2026-11-10', end: '2026-11-16' });
    equal(report.total, sections.total, view);
    equal(report.profit, sections.profit, view);
  }
  const store = await read(`?${week}&store=3`);
  equal((await read(`?${week}&store=3&view=products`)).total, store.total, 'loja 3');
});

test('seção, grupo e subgrupo descem com o mesmo valor da linha escolhida', async () => {
  // A visão por seção guarda a seção do dia da carga; o detalhe usa o cadastro atual. Um produto que
  // muda de seção desloca valor entre duas seções, então o fechamento exato é o da soma de todas.
  const whole = await read(`?${week}`);
  const [section] = whole.rows;
  assert.equal(whole.count, whole.rows.length);
  let sum = new Decimal(0);
  for (const row of whole.rows)
    sum = sum.plus((await read(`?${week}&section=${row.sectionId}`)).total ?? 0);
  equal(sum.toString(), whole.total, 'soma das seções');
  const groups = await read(`?${week}&section=${section.sectionId}`);
  assert.equal(groups.level, 'group');
  equal(
    (await read(`?${week}&section=${section.sectionId}&view=products`)).total,
    groups.total,
    'seção',
  );
  const [group] = groups.rows;
  const subgroups = await read(`?${week}&section=${section.sectionId}&group=${group.groupId}`);
  assert.equal(subgroups.level, 'subgroup');
  equal(subgroups.total, group.sales, 'grupo');
  const [subgroup] = subgroups.rows;
  const scope = `section=${section.sectionId}&group=${group.groupId}&subgroup=${subgroup.subgroupId}`;
  const products = await read(`?${week}&${scope}`);
  assert.equal(products.level, 'product');
  equal(products.total, subgroup.sales, 'subgrupo');
  assert.deepEqual(
    products.path.map((row: { name: string }) => row.name),
    [section.name, group.name, subgroup.name],
  );
  assert.ok(
    new Decimal(products.shareOfAll)
      .minus(new Decimal(subgroup.sales).div((await read(`?${week}`)).total).mul(100))
      .abs()
      .lt('0.0001'),
  );
});

test('período que cruza meses soma dias avulsos e mês inteiro', async () => {
  const query = 'start=2026-10-15&end=2026-11-30';
  equal((await read(`?${query}&view=groups`)).total, (await read(`?${query}`)).total, 'período');
});

test('vendas por dia repetem o total mensal de cada loja', async () => {
  const rows = await db.$queryRaw<{ month: string; storeId: number; diff: string }[]>`
    SELECT m."month",m."storeId",(m.v-d.v)::text AS diff
    FROM (SELECT "month","storeId",SUM("sales") v FROM "ProductMonth" GROUP BY 1,2) m
    JOIN (SELECT left("date",7) AS "month","storeId",SUM("sales") v FROM "ProductDaily" GROUP BY 1,2) d
      ON d."month"=m."month" AND d."storeId"=m."storeId"`;
  assert.ok(rows.length >= 48);
  for (const row of rows) equal(row.diff, 0, `${row.month} loja ${row.storeId}`);
});

test('grupo só vale dentro de uma seção, e visão desconhecida é recusada', async () => {
  const report = await read(`?${week}&group=1&subgroup=10`);
  assert.equal(report.level, 'section');
  assert.deepEqual(report.path, []);
  assert.equal((await call(`?${week}&view=tudo`)).status, 400);
});

test('sem vendas por dia, a consulta volta aos meses inteiros e avisa', async () => {
  const key = {
    dataset_month_storeId: { dataset: 'productDaily', month: '2026-11', storeId: 3 },
  };
  const before = await db.datasetCoverage.findUniqueOrThrow({ where: key });
  try {
    await db.datasetCoverage.delete({ where: key });
    const report = await read(`?${week}&view=groups`);
    assert.equal(report.exact, false);
    assert.deepEqual(report.period, { start: '2026-11-01', end: '2026-11-30' });
  } finally {
    await db.datasetCoverage.create({ data: before });
  }
});
