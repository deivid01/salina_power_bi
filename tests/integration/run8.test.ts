import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import Decimal from 'decimal.js';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
import { localDay } from '../../src/domain/sync-jobs';

assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433')
  throw new Error('Exige PostgreSQL isolado de QA.');
const { db } = await import('../../src/server/db');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';
if (new URL(base).hostname !== '127.0.0.1') throw new Error('QA HTTP exige loopback.');
// Valores dos relatórios do Solidus. Ficam fora do Git por serem dados reais da empresa.
const controlFile = 'tests/private/solidus.json';
const control = existsSync(controlFile)
  ? (JSON.parse(readFileSync(controlFile, 'utf8')) as {
      novemberSales: string[][];
      novemberCustomerInvoices: string[][];
      store5Losses: [number, string, string, string, string, string][];
    })
  : null;
const needsControl = { skip: control ? false : `Requer ${controlFile}.` };
let cookie = '';
async function call(path: string, body?: unknown, origin = base, method = body ? 'POST' : 'GET') {
  if (!cookie) {
    const qa = JSON.parse(await readFile('.local/qa.json', 'utf8'));
    const user = qa.users.find((row: { role: string }) => row.role === 'diretoria');
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: user.email, password: qa.password }),
    });
    assert.equal(response.status, 200);
    cookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('salina_session='))!
      .split(';')[0];
  }
  return fetch(base + path, {
    method,
    headers: {
      Origin: origin,
      Cookie: cookie,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
after(async () => {
  await db.$disconnect();
});

test('Run 8: vendas hoje, cobertura e filtros de seção e loja', async () => {
  const response = await call('/api/sales');
  assert.equal(response.status, 200);
  const defaultReport = await response.json();
  assert.equal(defaultReport.start, localDay());
  assert.equal(defaultReport.end, localDay());
  assert.deepEqual(defaultReport.storeIds, [1, 3, 4, 5]);
  const selection = '/api/sales?start=2026-11-01&end=2026-11-04&section=1&store=4,5';
  const report = await (await call(selection)).json();
  assert.equal(report.complete, true);
  assert.deepEqual(report.storeIds, [4, 5]);
  const expected = await db.salesDaily.aggregate({
    where: {
      date: { gte: '2026-11-01', lte: '2026-11-04' },
      sectionId: 1,
      storeId: { in: [4, 5] },
    },
    _sum: { commercialSales: true },
  });
  assert.equal(new Decimal(report.sales).eq(expected._sum.commercialSales!.toString()), true);
  assert.equal(new Decimal(report.daily.at(-1).accumulated).eq(report.sales), true);
  assert.equal((await call(selection.replace('section=1', 'section=400000'))).status, 400);
  assert.equal((await call(selection.replace('4,5', '2'))).status, 400);
});

test('Run 8: meta de dezembro a 5% obtém as duas bases do ERP e preserva versões', async () => {
  const endpoint = '/api/sales-targets';
  const range = { month: '2026-12', storeId: 5, sectionId: 5 };
  const before = await db.salesTargetRevision.findFirst({
    where: range,
    orderBy: { version: 'desc' },
  });
  const initial = before?.version ?? 0;
  try {
    const preview = await (
      await call(endpoint + '?month=2026-12&store=5&section=5&growth=5')
    ).json();
    assert.deepEqual(
      preview.references.map((v: { start: string }) => v.start),
      ['2026-11-01', '2025-12-01'],
    );
    for (const { sales, target } of preview.references)
      assert.equal(new Decimal(sales).mul('1.05').eq(target), true);
    const input = { ...range, growth: '5', version: before?.deleted ? 0 : initial };
    assert.equal((await call(endpoint, input, 'http://localhost:8181')).status, 403);
    const saved = await call(endpoint, input);
    assert.equal(saved.status, 201);
    assert.equal((await call(endpoint, input)).status, 409);
    const second = await call(endpoint, { ...input, version: initial + 1, growth: '5.1' });
    assert.equal(second.status, 201);
    const revisions = await db.salesTargetRevision.findMany({
      where: { ...range, version: { gt: initial } },
      orderBy: { version: 'asc' },
    });
    assert.deepEqual(
      revisions.map((row) => row.growth.toString()),
      ['5', '5.1'],
    );
    const deletion = { ...range, version: initial + 2 };
    assert.equal((await call(endpoint, deletion, 'http://localhost:8181', 'DELETE')).status, 403);
    assert.equal(
      (await call(endpoint, { ...deletion, version: initial + 1 }, base, 'DELETE')).status,
      409,
    );
    assert.equal((await call(endpoint, deletion, base, 'DELETE')).status, 200);
    const progress = await (await call(endpoint + '?month=2026-12&store=5&section=5')).json();
    assert.equal(progress.previousYearTarget, null);
    const listed = await (await call(endpoint + '?month=2026-12&store=5&list=1')).json();
    assert.equal(
      listed.some((row: { sectionId: number }) => row.sectionId === 5),
      false,
    );
    const recreated = await call(endpoint, { ...range, growth: '3', version: 0 });
    assert.equal(recreated.status, 201);
    assert.equal((await recreated.json()).version, initial + 4);
    assert.equal((await call(endpoint, deletion, base, 'DELETE')).status, 409);
    assert.equal(
      (await call('/api/targets', { ...range, kind: 'sales', unit: 'currency', value: '4000' }))
        .status,
      400,
    );
  } finally {
    await db.salesTargetRevision.deleteMany({ where: { ...range, version: { gt: initial } } });
  }
});

test(
  'Run 8: vendas ABC de novembro reproduzem vendas, reposição, lucro e percentuais do Solidus',
  needsControl,
  async () => {
    const res = await call('/api/sales?start=2026-11-01&end=2026-11-30');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.sourceVersion, 'solidus-abc-pdv-balcao-nf-v2');
    assert.equal(data.complete, true);
    assert.deepEqual(
      data.stores.map((row: Record<string, string>) =>
        ['sales', 'replacementCost', 'profit', 'markup', 'markdown'].map((key) =>
          new Decimal(row[key]).toFixed(2),
        ),
      ),
      // O relatório de controle foi emitido sem marcar N.F. de Cliente; as notas entram à parte.
      control!.novemberSales.map(([sales, cost], i) => {
        const [invoiced, invoicedCost] = control!.novemberCustomerInvoices[i];
        const total = new Decimal(sales).plus(invoiced);
        const replacement = new Decimal(cost).plus(invoicedCost);
        const profit = total.minus(replacement);
        return [
          total,
          replacement,
          profit,
          profit.div(replacement).times(100),
          profit.div(total).times(100),
        ].map((value) => value.toFixed(2));
      }),
    );
  },
);

test(
  'Run 8: relatório real da Loja 5 e conciliação com detalhes e exportações',
  needsControl,
  async () => {
    const where = { date: { gte: '2026-11-01', lte: '2026-11-30' }, storeId: 5, sectionId: 5 };
    const path = '/api/losses?start=2026-11-01&end=2026-11-30&store=5&section=5';
    for (const [code, quantity, tax, average, replacement, retail] of control!.store5Losses) {
      const param = path + '&code=' + code;
      const response = await call(param);
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.complete, true);
      const { _sum } = await db.inventoryAdjustment.aggregate({
        where: { ...where, code },
        _sum: {
          quantity: true,
          withoutTax: true,
          averageCost: true,
          replacementCost: true,
          retail: true,
        },
      });
      for (const [key, value, scale] of [
        ['quantity', quantity, 3],
        ['withoutTax', tax, 2],
        ['averageCost', average, 2],
        ['replacementCost', replacement, 2],
        ['retail', retail, 2],
      ] as const)
        assert.equal(_sum[key]?.toFixed(scale), value);
      assert.equal(
        new Decimal(code === 16 ? data.visible.amount : data.invisible.amount).toFixed(2),
        replacement.slice(1),
      );
      let detail = data;
      let productTotal = new Decimal(0);
      for (let page = 1; ; page++) {
        for (const product of detail.products) {
          assert.equal(product.code, code);
          assert.equal(product.sectionId, 5);
          productTotal = productTotal.plus(product.replacementCost);
        }
        if (!detail.hasNext) break;
        assert.ok(page < 25, 'O controle precisa terminar em até 25 páginas.');
        const next = await call(param + '&page=' + (page + 1));
        assert.equal(next.status, 200);
        detail = await next.json();
      }
      assert.equal(productTotal.toFixed(2), replacement);
      const csv = await call(param + '&format=csv');
      assert.equal(csv.status, 200);
      assert.match(await csv.text(), /Quantidade ajustada/);
      const xlsx = await call(param + '&format=xlsx');
      assert.equal(xlsx.status, 200);
      assert.equal(
        Buffer.from(await xlsx.arrayBuffer())
          .subarray(0, 2)
          .toString(),
        'PK',
      );
    }
  },
);
