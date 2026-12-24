import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
try {
  process.loadEnvFile();
} catch {}
assertLocalQaDatabase();
const { db } = await import('../../src/server/db');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';
if (new URL(base).hostname !== '127.0.0.1')
  throw new Error('QA HTTP permitido somente em loopback.');
const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
  password: string;
  users: { id: string; email: string; role: string }[];
};
const cookies = new Map<string, string>();
const expenseIds: string[] = [];
const targetIds: string[] = [];
const budgetIds: string[] = [];
const createdUserIds: string[] = [];
async function login(role: string) {
  if (cookies.has(role)) return cookies.get(role)!;
  const user = qa.users.find((u) => u.role === role)!;
  const r = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user.email, password: qa.password }),
  });
  assert.equal(r.status, 200);
  const cookie = r.headers
    .getSetCookie()
    .find((c) => c.startsWith('salina_session='))!
    .split(';')[0];
  cookies.set(role, cookie);
  return cookie;
}
async function request(path: string, role: string, method = 'GET', body?: unknown) {
  return fetch(base + path, {
    method,
    headers: { Origin: base, Cookie: await login(role), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

test('ícones da aba e do celular são informados na página e abrem sem login', async () => {
  const html = await (await fetch(base + '/login')).text();
  for (const [rel, type] of [
    ['icon', 'image/x-icon'],
    ['apple-touch-icon', 'image/png'],
  ]) {
    const href = html.match(new RegExp(`<link rel="${rel}" href="([^"]+)"`))?.[1];
    assert.ok(href, rel);
    const icon = await fetch(base + href);
    assert.equal(icon.status, 200, rel);
    assert.equal(icon.headers.get('content-type'), type);
  }
});
after(async () => {
  await db.expense.deleteMany({ where: { id: { in: expenseIds } } });
  await db.target.deleteMany({ where: { id: { in: targetIds } } });
  await db.purchasePlan.deleteMany({ where: { id: { in: budgetIds } } });
  await db.user.deleteMany({
    where: { id: { in: createdUserIds }, email: { endsWith: '@qa.salina.invalid' } },
  });
  await db.$disconnect();
});
test('HTTP: mover e excluir meta usa identidade, rejeita mês ocupado e verifica a versão', async () => {
  const endpoint = '/api/targets';
  const input = { storeId: 5, sectionId: 0, month: '2097-06', kind: 'loss_visible', value: '3' };
  const duplicate = { ...input, month: '2097-05' };
  const first = await request(endpoint, 'financeiro', 'POST', input);
  assert.equal(first.status, 201);
  const target = await first.json();
  targetIds.push(target.id);
  const second = await request(endpoint, 'financeiro', 'POST', duplicate);
  assert.equal(second.status, 201);
  const occupied = await second.json();
  targetIds.push(occupied.id);
  const move = { ...duplicate, id: target.id, version: target.version };
  const collision = await request(endpoint, 'financeiro', 'POST', move);
  assert.equal(collision.status, 409);
  assert.match((await collision.json()).error, /Já existe uma meta/);
  assert.equal(
    (await db.target.findUniqueOrThrow({ where: { id: target.id } })).month,
    input.month,
  );
  assert.equal(
    (
      await request(endpoint, 'financeiro', 'DELETE', {
        id: occupied.id,
        version: occupied.version,
      })
    ).status,
    200,
  );
  assert.equal((await request(endpoint, 'financeiro', 'POST', move)).status, 201);
  const stale = { id: target.id, version: target.version };
  assert.equal((await request(endpoint, 'financeiro', 'DELETE', stale)).status, 409);
  const current = { ...stale, version: target.version + 1 };
  const badOrigin = await fetch(base + endpoint, {
    method: 'DELETE',
    headers: {
      Origin: 'http://localhost:8181',
      Cookie: await login('financeiro'),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(current),
  });
  assert.equal(badOrigin.status, 403);
  assert.equal((await request(endpoint, 'financeiro', 'DELETE', current)).status, 200);
  assert.equal(await db.target.findUnique({ where: { id: target.id } }), null);
});
test('HTTP: endpoints privados exigem autenticação', async () => {
  for (const path of [
    '/api/me',
    '/api/analytics?start=2026-11-01&end=2026-11-04',
    '/api/users',
    '/api/audit',
    '/api/export?start=2026-11-01&end=2026-11-04',
  ])
    assert.equal((await fetch(base + path)).status, 401);
});
test('HTTP: login emite cookie httpOnly e SameSite=Strict; CSRF rejeitado', async () => {
  const user = qa.users[0];
  const response = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user.email, password: qa.password }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.getSetCookie().join(';');
  assert.match(cookie, /httponly/i);
  assert.match(cookie, /samesite=strict/i);
  const rejected = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { Origin: 'http://attacker.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user.email, password: qa.password }),
  });
  assert.equal(rejected.status, 403);
});
test('HTTP: qualquer perfil legado acessa dados financeiros, administrativos e lojas da rede', async () => {
  assert.equal((await request('/api/expenses?month=2026-11', 'administrador_ti')).status, 200);
  assert.equal(
    (await request('/api/export?start=2026-11-01&end=2026-11-04', 'administrador_ti')).status,
    200,
  );
  const users = await (await request('/api/users', 'gerente_loja')).text();
  assert.ok(!users.includes('passwordHash'));
});
test('HTTP: filtros das quatro lojas funcionam e código fora da rede é rejeitado', async () => {
  for (const path of [
    '/api/analytics?start=2026-11-01&end=2026-11-04&store=3',
    '/api/export?start=2026-11-01&end=2026-11-04&store=3',
  ])
    assert.equal((await request(path, 'gerente_loja')).status, 200);
  assert.equal(
    (await request('/api/analytics?start=2026-11-01&end=2026-11-04&store=999', 'gerente_loja'))
      .status,
    400,
  );
});
test('HTTP: dados reais sincronizados têm cobertura e fonte provisória; lacunas não viram zero', async () => {
  const data = await (
    await request('/api/analytics?start=2026-11-01&end=2026-11-04', 'diretoria')
  ).json();
  assert.equal(data.complete, true);
  assert.equal(data.quality, 'provisional');
  assert.equal(data.missingCount, 0);
  assert.ok(Number(data.sales) > 0);
  assert.ok(data.source.includes('INTERSOLID'));
  const missing = await (
    await request('/api/analytics?start=2097-01-01&end=2097-01-02', 'diretoria')
  ).json();
  assert.equal(missing.complete, false);
  assert.equal(missing.sales, null);
});
test('HTTP: despesas persistem, busca substring funciona, edição concorrente e exclusão auditadas', async () => {
  const input = {
    description: 'QA EQUIPAMENTO TESTE com espaço e acentuação',
    category: 'Outras despesas',
    costCenter: 'QA',
    storeId: 1,
    competence: '2099-01',
    dueDate: '2099-01-10',
    paymentDate: null,
    amount: '500.00',
    status: 'pending',
    sensitive: false,
  };
  const created = await request('/api/expenses', 'financeiro', 'POST', input);
  assert.equal(created.status, 201);
  const row = await created.json();
  expenseIds.push(row.id);
  const list = await (await request('/api/expenses?month=2099-01&q=teste', 'financeiro')).json();
  assert.ok(list.rows.some((r: { id: string }) => r.id === row.id));
  const updated = await request('/api/expenses/' + row.id, 'financeiro', 'PATCH', {
    ...input,
    amount: '600.00',
    version: row.version,
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).amount, '600');
  assert.equal(
    (
      await request('/api/expenses/' + row.id, 'financeiro', 'PATCH', {
        ...input,
        version: row.version,
      })
    ).status,
    409,
  );
  const current = await db.expense.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(
    (await request('/api/expenses/' + row.id, 'financeiro', 'DELETE', { version: current.version }))
      .status,
    200,
  );
  assert.ok((await db.expense.findUniqueOrThrow({ where: { id: row.id } })).deletedAt);
  assert.equal(await db.audit.count({ where: { entityId: row.id } }), 3);
});
test('HTTP: dados sensíveis e gravações em outras lojas são permitidos às contas ativas e auditados', async () => {
  const input = {
    description: 'QA sensível',
    category: 'Folha de pagamento',
    costCenter: 'QA',
    storeId: 3,
    competence: '2099-01',
    dueDate: '2099-01-01',
    paymentDate: null,
    amount: '100.00',
    status: 'pending',
    sensitive: true,
  };
  for (const role of ['financeiro', 'gerente_loja']) {
    const response = await request('/api/expenses', role, 'POST', input);
    assert.equal(response.status, 201);
    const row = await response.json();
    expenseIds.push(row.id);
    assert.equal(await db.audit.count({ where: { entityId: row.id, action: 'create' } }), 1);
  }
});
test('HTTP: metas editáveis mantêm versão e histórico', async () => {
  const input = { storeId: 1, sectionId: 0, month: '2099-01', kind: 'margin', value: '28.5' };
  const response = await request('/api/targets', 'financeiro', 'POST', input);
  assert.equal(response.status, 201);
  const row = await response.json();
  targetIds.push(row.id);
  assert.equal(
    (
      await request('/api/targets', 'financeiro', 'POST', {
        ...input,
        value: '29',
        version: row.version,
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await request('/api/targets', 'financeiro', 'POST', {
        ...input,
        value: '30',
        version: row.version,
      })
    ).status,
    409,
  );
  assert.equal(await db.audit.count({ where: { entityId: row.id } }), 2);
});
test('HTTP: orçamento usa fórmula centralizada e persiste entradas de valoração', async () => {
  const input = {
    storeId: 1,
    sectionId: 0,
    month: '2099-01',
    forecastCogs: '700',
    desiredStock: '300',
    openingStock: '200',
    pendingReceipts: '100',
    approved: '800',
    used: '250',
    valuation: 'QA custo de reposição sem duplicidade de entradas',
  };
  const response = await request('/api/budgets', 'financeiro', 'POST', input);
  assert.equal(response.status, 201);
  const row = await response.json();
  budgetIds.push(row.id);
  const list = await (await request('/api/budgets?month=2099-01', 'financeiro')).json();
  assert.equal(list[0].planned, '700.00');
  assert.equal(list[0].balance, '550.00');
});
test('HTTP: CSV e Excel respeitam escopo e geram arquivos reais', async () => {
  const params = 'start=2026-11-01&end=2026-11-04&store=1';
  const csv = await request('/api/export?' + params + '&format=csv', 'gerente_loja');
  assert.equal(csv.status, 200);
  const text = await csv.text();
  assert.match(text, /Provisório/);
  assert.ok(!text.includes('"3";'));
  const xlsx = await request('/api/export?' + params + '&format=xlsx', 'gerente_loja');
  assert.equal(xlsx.status, 200);
  const bytes = Buffer.from(await xlsx.arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  await writeFile('data/private/qa-export.xlsx', bytes);
});
test('HTTP: quantidade em estoque consultada no Oracle real por chave exata', async () => {
  const r = await request('/api/stock?store=1&product=00010528', 'gerente_loja');
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.ok(body.rows.length <= 1);
  assert.ok(body.source.includes('TAB_PRODUTO_LOJA'));
  if (body.rows.length) assert.equal(body.rows[0].COD_PRODUTO, '00010528');
});
test('HTTP: logout invalida a sessão no servidor', async () => {
  const cookie = await login('gerente_loja');
  assert.equal((await request('/api/auth/logout', 'gerente_loja', 'POST')).status, 200);
  const r = await fetch(base + '/api/me', { headers: { Cookie: cookie } });
  assert.equal(r.status, 401);
  cookies.delete('gerente_loja');
});
test('HTTP: solicitação é enfileirada sem acessar a origem na requisição', async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const lock = await pool.connect();
  try {
    await lock.query('SELECT pg_advisory_lock(85190431)');
    const count = await db.syncRun.count();
    const r = await request('/api/integration', 'administrador_ti', 'POST', {
      start: '2026-11-01',
      end: '2026-11-01',
      storeIds: [1],
    });
    assert.equal(r.status, 202);
    assert.equal(await db.syncRun.count(), count);
    const job = await r.json();
    assert.equal(job.status, 'queued');
    await db.syncBatch.deleteMany({ where: { jobId: job.id } });
    await db.syncJob.delete({ where: { id: job.id } });
  } finally {
    await lock.query('SELECT pg_advisory_unlock(85190431)');
    lock.release();
    await pool.end();
  }
});
test('HTTP: usuário criado sem expor hash, desativação revoga sessão e autoexclusão é recusada', async () => {
  const input = {
    name: 'QA temporário de sessão',
    username: 'qa-usuario-local',
    email: 'temporary@qa.salina.invalid',
    password: qa.password,
    role: 'gerente_loja',
    storeIds: [1],
  };
  const response = await request('/api/users', 'administrador_ti', 'POST', input);
  assert.equal(response.status, 201);
  const user = await response.json();
  createdUserIds.push(user.id);
  assert.ok(!('passwordHash' in user));
  const loginResponse = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: input.username, password: qa.password }),
  });
  assert.equal(loginResponse.status, 200);
  const cookie = loginResponse.headers.getSetCookie()[0].split(';')[0];
  assert.equal(
    (await request('/api/users/' + user.id, 'administrador_ti', 'PATCH', { active: false })).status,
    200,
  );
  assert.equal((await fetch(base + '/api/me', { headers: { Cookie: cookie } })).status, 401);
  const tech = qa.users.find((u) => u.role === 'administrador_ti')!;
  assert.equal(
    (await request('/api/users/' + tech.id, 'administrador_ti', 'PATCH', { active: false })).status,
    400,
  );
});
test('HTTP: corpo excessivo, seção inexistente e período de sync extenso são rejeitados', async () => {
  const cookie = await login('financeiro');
  const r = await fetch(base + '/api/expenses', {
    method: 'POST',
    headers: { Origin: base, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ description: 'x'.repeat(66000) }),
  });
  assert.equal(r.status, 413);
  assert.equal(
    (
      await request('/api/targets', 'financeiro', 'POST', {
        storeId: 1,
        sectionId: 987654,
        month: '2099-01',
        kind: 'margin',
        value: '20',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request('/api/integration', 'administrador_ti', 'POST', {
        start: '2025-01-01',
        end: '2026-11-10',
        storeIds: [1],
      })
    ).status,
    400,
  );
});
