import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
process.loadEnvFile();
assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433')
  throw new Error('Run 4 exige banco de QA 15433.');
const { db } = await import('../../src/server/db');
const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
  password: string;
  users: { id: string; email: string; role: string }[];
};
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002',
  cookies = new Map<string, string>();
const expenseIds: string[] = [],
  recurrenceIds: string[] = [];
async function request(path: string, method = 'GET', body?: unknown, role = 'financeiro') {
  if (!cookies.has(role)) {
    const user = qa.users.find((u) => u.role === role)!;
    const r = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: user.email, password: qa.password }),
    });
    assert.equal(r.status, 200);
    cookies.set(role, r.headers.getSetCookie()[0].split(';')[0]);
  }
  return fetch(base + path, {
    method,
    headers: { Origin: base, Cookie: cookies.get(role)!, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const fields = {
  description: 'QA RUN4 rateio',
  category: 'Internet',
  costCenter: 'QA RUN4',
  storeId: null,
  amount: '100.01',
  sensitive: false,
  corporate: false,
  allocation: {
    mode: 'equal',
    parts: [1, 3, 4, 5].map((storeId) => ({ storeId, costCenter: 'QA RUN4', value: '0' })),
  },
};
const input = {
  ...fields,
  competence: '2097-01',
  dueDate: '2097-01-31',
  status: 'pending',
  paymentDate: null,
};
async function create(body: unknown = input) {
  const r = await request('/api/expenses', 'POST', body);
  assert.equal(r.status, 201, await r.clone().text());
  const row = await r.json();
  expenseIds.push(row.id);
  return row;
}
async function model() {
  const r = await request('/api/recurrences', 'POST', {
    ...fields,
    description: 'QA RUN4 mensal',
    dueDay: 31,
    startMonth: '2097-02',
    endMonth: '2097-12',
  });
  assert.equal(r.status, 201, await r.clone().text());
  const row = await r.json();
  recurrenceIds.push(row.id);
  return row;
}
after(async () => {
  await db.$transaction(async (tx) => {
    const rows = await tx.expense.findMany({
      where: { OR: [{ id: { in: expenseIds } }, { recurrenceId: { in: recurrenceIds } }] },
      select: { id: true },
    });
    await tx.expenseAllocation.deleteMany({ where: { expenseId: { in: rows.map((e) => e.id) } } });
    await tx.expense.deleteMany({ where: { id: { in: rows.map((e) => e.id) } } });
    await tx.recurringExpenseRevision.deleteMany({
      where: { recurrenceId: { in: recurrenceIds } },
    });
    await tx.recurringExpense.deleteMany({ where: { id: { in: recurrenceIds } } });
  });
  await db.$disconnect();
});
test('run4: não autenticado não consulta, grava ou gera despesas', async () => {
  for (const path of ['/api/expenses?month=2097-01', '/api/recurrences'])
    assert.equal((await fetch(base + path)).status, 401);
  assert.equal(
    (
      await fetch(base + '/api/expenses', {
        method: 'POST',
        headers: { Origin: base, 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
    ).status,
    401,
  );
});
test('run4: toda conta ativa acessa as quatro lojas e funções financeiras e administrativas', async () => {
  for (const { role } of qa.users) {
    const me = await (await request('/api/me', 'GET', undefined, role)).json();
    assert.deepEqual(me.user.storeIds, [1, 3, 4, 5]);
    assert.equal(me.user.sensitive, true);
    assert.ok(me.permissions.includes('expenses:write') && me.permissions.includes('users:write'));
    assert.equal(
      (await request('/api/expenses?month=2097-01&store=3', 'GET', undefined, role)).status,
      200,
    );
  }
  assert.equal((await request('/api/expenses?month=2097-01&store=999')).status, 400);
});
test('run4: rateio igualitário persiste centavos, soma uma vez no consolidado e só a parcela por loja', async () => {
  const row = await create();
  assert.deepEqual(
    row.allocations.map((p: { amount: string }) => p.amount),
    ['25.01', '25', '25', '25'],
  );
  for (const [store, amount] of [
    [1, '25.01'],
    [3, '25.00'],
    [4, '25.00'],
    [5, '25.00'],
  ]) {
    const r = await (
      await request(`/api/expenses?month=2097-01&q=QA%20RUN4%20rateio&store=${store}`)
    ).json();
    assert.equal(r.rows.find((e: { id: string }) => e.id === row.id).amount, amount);
  }
  const r = await (await request('/api/expenses?month=2097-01&q=QA%20RUN4%20rateio')).json();
  assert.equal(r.amount, '100.01');
  assert.equal(r.total, 1);
});
test('run4: percentual e valores manuais editam com auditoria; soma inválida e conflito não gravam', async () => {
  const row = await create({
    ...input,
    description: 'QA RUN4 edição',
    amount: '100.00',
    allocation: {
      mode: 'percentage',
      parts: [
        { storeId: 1, costCenter: 'A', value: '70' },
        { storeId: 3, costCenter: 'B', value: '30' },
      ],
    },
  });
  const manual = {
    ...input,
    description: 'QA RUN4 edição',
    amount: '100.00',
    allocation: {
      mode: 'manual',
      parts: [
        { storeId: 1, costCenter: 'A', value: '33.33' },
        { storeId: 3, costCenter: 'B', value: '66.67' },
      ],
    },
    version: row.version,
  };
  assert.equal((await request(`/api/expenses/${row.id}`, 'PATCH', manual)).status, 200);
  assert.equal((await request(`/api/expenses/${row.id}`, 'PATCH', manual)).status, 409);
  assert.equal(
    (await request('/api/expenses', 'POST', { ...manual, version: undefined, amount: '99.99' }))
      .status,
    400,
  );
  assert.equal(
    (
      await request('/api/expenses', 'POST', {
        ...input,
        allocation: {
          mode: 'percentage',
          parts: [{ storeId: 1, costCenter: 'A', value: '99.999999' }],
        },
      })
    ).status,
    400,
  );
  const logs = await db.audit.findMany({
    where: { entityId: row.id },
    orderBy: { createdAt: 'asc' },
  });
  assert.equal(logs.length, 2);
  assert.equal(
    (logs[1].before as { allocations: { amount: string }[] }).allocations[0].amount,
    '70',
  );
  assert.equal(
    (logs[1].after as { allocations: { amount: string }[] }).allocations[0].amount,
    '33.33',
  );
});
test('run4: constraint adiada rejeita alteração parcial e reverte valor e parcelas', async () => {
  const row = await create({ ...input, description: 'QA RUN4 atomicidade' });
  await assert.rejects(
    db.$transaction(async (tx) => {
      await tx.expense.update({ where: { id: row.id }, data: { amount: '999.00' } });
    }),
  );
  assert.equal(
    (await db.expense.findUniqueOrThrow({ where: { id: row.id } })).amount.toFixed(2),
    '100.01',
  );
  assert.equal(await db.expenseAllocation.count({ where: { expenseId: row.id } }), 4);
});
test('run4: corporativa e sensível são acessíveis a toda conta e não viram parcelas de loja', async () => {
  const r = await request(
    '/api/expenses',
    'POST',
    {
      ...input,
      description: 'QA RUN4 corporativa',
      storeId: null,
      allocation: null,
      corporate: true,
      sensitive: true,
      amount: '50.00',
    },
    'visualizador',
  );
  assert.equal(r.status, 201);
  const row = await r.json();
  expenseIds.push(row.id);
  const all = await (
    await request('/api/expenses?month=2097-01&q=corporativa', 'GET', undefined, 'gerente_loja')
  ).json();
  assert.equal(all.amount, '50.00');
  assert.equal(all.corporateAmount, '50.00');
  const filtered = await (
    await request('/api/expenses?month=2097-01&q=corporativa&store=1')
  ).json();
  assert.equal(filtered.total, 0);
  assert.equal(filtered.amount, null);
});
test('run4: recorrência gera três meses, último dia correto e reexecução idempotente', async () => {
  const m = await model();
  const preview = await (
    await request(`/api/recurrences/${m.id}/generate`, 'POST', {
      start: '2097-02',
      end: '2097-04',
      preview: true,
    })
  ).json();
  assert.deepEqual(
    preview.rows.map((r: { dueDate: string }) => r.dueDate),
    ['2097-02-28', '2097-03-31', '2097-04-30'],
  );
  assert.equal(await db.expense.count({ where: { recurrenceId: m.id } }), 0);
  const first = await (
    await request(`/api/recurrences/${m.id}/generate`, 'POST', { start: '2097-02', end: '2097-04' })
  ).json();
  assert.equal(first.created, 3);
  const again = await (
    await request(`/api/recurrences/${m.id}/generate`, 'POST', { start: '2097-02', end: '2097-04' })
  ).json();
  assert.equal(again.created, 0);
  const rows = await db.expense.findMany({
    where: { recurrenceId: m.id },
    include: { allocations: true },
  });
  assert.ok(
    rows.every(
      (e) =>
        e.status === 'pending' &&
        e.paymentDate === null &&
        e.allocations.length === 4 &&
        e.recurrenceRevisionId,
    ),
  );
});
test('run4: revisão futura e edição de uma competência preservam meses e despesas futuras já geradas', async () => {
  const m = await model();
  await request(`/api/recurrences/${m.id}/generate`, 'POST', { start: '2097-02', end: '2097-04' });
  const edit = await request(`/api/recurrences/${m.id}`, 'PATCH', {
    ...fields,
    amount: '200.01',
    dueDay: 31,
    endMonth: '2097-12',
    effectiveMonth: '2097-04',
    version: 1,
  });
  assert.equal(edit.status, 200, await edit.clone().text());
  await request(`/api/recurrences/${m.id}/generate`, 'POST', { start: '2097-04', end: '2097-05' });
  const april = await db.expense.findUniqueOrThrow({
    where: { recurrenceId_competence: { recurrenceId: m.id, competence: '2097-04' } },
  });
  assert.equal(april.amount.toFixed(2), '100.01');
  const may = await db.expense.findUniqueOrThrow({
    where: { recurrenceId_competence: { recurrenceId: m.id, competence: '2097-05' } },
  });
  assert.equal(may.amount.toFixed(2), '200.01');
  const feb = await db.expense.findUniqueOrThrow({
    where: { recurrenceId_competence: { recurrenceId: m.id, competence: '2097-02' } },
  });
  assert.equal(
    (
      await request(`/api/expenses/${feb.id}`, 'PATCH', {
        ...input,
        competence: '2097-02',
        dueDate: feb.dueDate,
        amount: '110.01',
        version: feb.version,
      })
    ).status,
    200,
  );
  assert.equal(
    (await db.expense.findUniqueOrThrow({ where: { id: april.id } })).amount.toFixed(2),
    '100.01',
  );
  assert.equal(
    (
      await request(`/api/expenses/${feb.id}`, 'PATCH', {
        ...input,
        competence: '2097-03',
        version: 2,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(`/api/recurrences/${m.id}`, 'PATCH', {
        ...fields,
        dueDay: 31,
        effectiveMonth: '2026-01',
        version: 2,
      })
    ).status,
    400,
  );
});
test('run4: pausa, reativação, encerramento e tombstone preservam a série e sua auditoria', async () => {
  const m = await model();
  await request(`/api/recurrences/${m.id}`, 'PATCH', { version: 1, status: 'paused' });
  assert.equal(
    (
      await request(`/api/recurrences/${m.id}/generate`, 'POST', {
        start: '2097-02',
        end: '2097-02',
      })
    ).status,
    409,
  );
  assert.equal(
    (await request(`/api/recurrences/${m.id}`, 'PATCH', { version: 2, status: 'active' })).status,
    200,
  );
  await request(`/api/recurrences/${m.id}/generate`, 'POST', { start: '2097-02', end: '2097-02' });
  const row = await db.expense.findUniqueOrThrow({
    where: { recurrenceId_competence: { recurrenceId: m.id, competence: '2097-02' } },
  });
  assert.equal(
    (await request(`/api/expenses/${row.id}`, 'DELETE', { version: row.version })).status,
    200,
  );
  const repeated = await (
    await request(`/api/recurrences/${m.id}/generate`, 'POST', { start: '2097-02', end: '2097-02' })
  ).json();
  assert.equal(repeated.created, 0);
  assert.equal(repeated.rows[0].status, 'deleted');
  await request(`/api/recurrences/${m.id}`, 'PATCH', { version: 3, status: 'ended' });
  assert.equal(
    (await request(`/api/recurrences/${m.id}`, 'PATCH', { version: 4, status: 'active' })).status,
    409,
  );
  assert.ok(
    (await db.audit.findMany({ where: { entityId: m.id } })).every((r) => Boolean(r.actorId)),
  );
});
test('run4: gerações concorrentes da mesma recorrência não duplicam despesas', async () => {
  const m = await model();
  const responses = await Promise.all(
    [1, 2].map(() =>
      request(`/api/recurrences/${m.id}/generate`, 'POST', { start: '2097-02', end: '2097-04' }),
    ),
  );
  for (const r of responses) assert.equal(r.status, 200, await r.clone().text());
  const bodies = await Promise.all(responses.map((r) => r.json()));
  assert.deepEqual(bodies.map((b) => b.created).sort(), [0, 3]);
  assert.equal(await db.expense.count({ where: { recurrenceId: m.id } }), 3);
});
test('run4: edição alterna loja única, rateio e corporativa atomicamente', async () => {
  const row = await create({
    ...input,
    description: 'QA RUN4 alternância',
    storeId: 1,
    allocation: null,
  });
  for (const [index, fields] of [
    { storeId: null, allocation: input.allocation, corporate: false },
    { storeId: null, allocation: null, corporate: true },
    { storeId: 5, allocation: null, corporate: false },
  ].entries()) {
    const r = await request(`/api/expenses/${row.id}`, 'PATCH', {
      ...input,
      ...fields,
      description: 'QA RUN4 alternância',
      version: index + 1,
    });
    assert.equal(r.status, 200, await r.clone().text());
    const saved = await db.expense.findUniqueOrThrow({
      where: { id: row.id },
      include: { allocations: true },
    });
    assert.equal(saved.allocations.length, fields.allocation ? 4 : 0);
    assert.equal(saved.storeId, fields.storeId);
  }
  assert.equal(await db.audit.count({ where: { entityId: row.id } }), 4);
});
