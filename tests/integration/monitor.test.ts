import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433') throw new Error('Exige QA 15433.');
const { db } = await import('../../src/server/db');
const { hashToken } = await import('../../src/server/session');
const { startMonitor } = await import('../../src/monitor/server');
const { readDatabase } = await import('../../src/monitor/collect');
const { freshReading } = await import('../monitor/sample');
const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
  password: string;
  users: { id: string; email: string; role: string }[];
};
const bi = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';
const root = '/resourcemonitor';
const tokens: string[] = [];
let folder = '';
let base = '';
let monitor: Awaited<ReturnType<typeof startMonitor>>;

const call = (path: string, options: RequestInit & { cookie?: string } = {}) =>
  fetch(base + path, {
    redirect: 'manual',
    ...options,
    headers: {
      Origin: base,
      'Content-Type': 'application/json',
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...options.headers,
    },
  });
const emailOf = (role: string) => qa.users.find((user) => user.role === role)!.email;
const login = (role: string, password = qa.password, headers = {}) =>
  call(root + '/api/login', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username: emailOf(role), password }),
  });
function cookieOf(response: Response) {
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith('salina_session='))!;
  tokens.push(cookie.split(';')[0].split('=')[1]);
  return cookie;
}
const sessionOf = (response: Response) => cookieOf(response).split(';')[0];

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'monitor-'));
  monitor = await startMonitor({
    port: 0,
    folder,
    collect: async () => freshReading(),
    every: 60000,
  });
  base = `http://127.0.0.1:${(monitor.server.address() as AddressInfo).port}`;
  process.env.APP_URL = base;
});
after(async () => {
  await monitor.stop();
  await rm(folder, { recursive: true, force: true });
  await db.session.deleteMany({ where: { id: { in: tokens.map(hashToken) } } });
  await db.$disconnect();
});

test('monitor: sem sessão, nenhum dado é entregue; a página abre só com a tela de entrada', async () => {
  for (const path of ['/api/status', '/api/history?range=24h']) {
    const response = await call(root + path);
    assert.equal(response.status, 401, path);
    assert.deepEqual(Object.keys(await response.json()).sort(), ['code', 'error']);
  }
  const page = await call(root);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<html lang="pt-BR"/);
  assert.equal(html.includes('Ubuntu'), false);
  assert.match(page.headers.get('content-security-policy')!, /default-src 'self'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('cache-control'), 'no-store');
});

test('monitor: Administrador TI entra e lê o estado e o histórico', async () => {
  const response = await login('administrador_ti');
  assert.equal(response.status, 200);
  const cookie = cookieOf(response);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  assert.match(cookie, /Path=\//);
  const status = await call(root + '/api/status', { cookie: cookie.split(';')[0] });
  assert.equal(status.status, 200);
  assert.equal(status.headers.get('cache-control'), 'no-store');
  const body = await status.json();
  assert.equal(body.snapshot.machine.system, 'Ubuntu 24.04 LTS');
  assert.equal(body.snapshot.level, 'ok');
  assert.equal(typeof body.user, 'string');
  const history = await call(root + '/api/history?range=24h', { cookie: cookie.split(';')[0] });
  assert.equal((await history.json()).labels.length, 96);
  for (const range of ['', 'ano', '__proto__'])
    assert.equal(
      (await call(root + '/api/history?range=' + range, { cookie: cookie.split(';')[0] })).status,
      400,
    );
});

test('monitor: os outros perfis são recusados, mesmo com a sessão válida do painel', async () => {
  for (const role of ['diretoria', 'gerente_loja']) {
    const refused = await login(role);
    assert.equal(refused.status, 403, role);
    assert.equal((await refused.json()).code, 'FORBIDDEN');
    assert.deepEqual(refused.headers.getSetCookie(), []);

    const response = await fetch(bi + '/api/auth/login', {
      method: 'POST',
      headers: { Origin: bi, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: emailOf(role), password: qa.password }),
    });
    assert.equal(response.status, 200);
    const cookie = sessionOf(response);
    for (const path of ['/api/status', '/api/history?range=1h'])
      assert.equal((await call(root + path, { cookie })).status, 403, role + path);
  }
});

test('monitor: a sessão do painel vale no monitor, e sair encerra as duas', async () => {
  const response = await fetch(bi + '/api/auth/login', {
    method: 'POST',
    headers: { Origin: bi, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: emailOf('administrador_ti'), password: qa.password }),
  });
  const cookie = sessionOf(response);
  assert.equal((await call(root + '/api/status', { cookie })).status, 200);
  assert.equal((await call(root + '/api/logout', { method: 'POST', cookie })).status, 200);
  assert.equal((await call(root + '/api/status', { cookie })).status, 401);
  assert.equal((await fetch(bi + '/api/me', { headers: { Cookie: cookie } })).status, 401);
});

test('monitor: rebaixar, desativar ou exigir troca de senha corta o acesso na consulta seguinte', async () => {
  const cookie = sessionOf(await login('administrador_ti'));
  const where = { id: qa.users.find((user) => user.role === 'administrador_ti')!.id };
  const before = await db.user.findUniqueOrThrow({ where });
  try {
    for (const [data, status, code] of [
      [{ role: 'gerente_loja' }, 403, 'FORBIDDEN'],
      [{ active: false }, 401, 'UNAUTHENTICATED'],
      [{ mustChangePassword: true }, 403, 'PASSWORD_CHANGE_REQUIRED'],
    ] as const) {
      await db.user.update({ where, data });
      const response = await call(root + '/api/status', { cookie });
      assert.equal(response.status, status, code);
      assert.equal((await response.json()).code, code);
      const { role, active, mustChangePassword } = before;
      await db.user.update({ where, data: { role, active, mustChangePassword } });
    }
    assert.equal((await call(root + '/api/status', { cookie })).status, 200);
  } finally {
    const { role, active, mustChangePassword } = before;
    await db.user.update({ where, data: { role, active, mustChangePassword } });
  }
});

test('monitor: origem estranha, senha errada, corpo inválido e rota desconhecida são recusados', async () => {
  const foreign = await login('administrador_ti', qa.password, { Origin: 'https://example.com' });
  assert.equal(foreign.status, 403);
  assert.equal((await login('administrador_ti', 'senha errada')).status, 401);
  for (const [body, status] of [
    ['{', 400],
    ['{}', 400],
    [JSON.stringify({ username: 'x'.repeat(70000) }), 413],
  ] as const)
    assert.equal(
      (await call(root + '/api/login', { method: 'POST', body })).status,
      status,
      body.slice(0, 20),
    );
  for (const path of ['/', '/resourcemonitorx', root + '/api/outra', root + '/assets/../server.js'])
    assert.equal((await call(path)).status, 404, path);
  assert.equal((await call(root + '/api/status', { method: 'POST' })).status, 405);
  assert.equal((await call(root + '/api/login')).status, 405);
});

test('monitor: a consulta à tela fica registrada uma vez na auditoria, não a cada atualização', async () => {
  const cookie = sessionOf(await login('administrador_ti'));
  const actorId = qa.users.find((user) => user.role === 'administrador_ti')!.id;
  const where = { actorId, action: 'access', entityId: 'monitor:read' };
  const before = await db.audit.count({ where });
  for (let i = 0; i < 4; i++) await call(root + '/api/status', { cookie });
  assert.equal((await db.audit.count({ where })) - before, 1);
});

test('monitor: os horários do Solidus saem do banco sem deslocamento de fuso', async () => {
  // Uma leitura encerrada agora não pode parecer futura: isso esconderia horas de atraso.
  const finishedAt = new Date();
  const startedAt = new Date(finishedAt.getTime() - 4000);
  const failedAt = new Date(finishedAt.getTime() - 1000);
  const period = { startDate: '2026-11-01', endDate: '2026-11-01', storeIds: [1] };
  const nextDay = { ...period, startDate: '2026-11-02', endDate: '2026-11-02' };
  const job = await db.syncJob.create({
    data: {
      type: 'automatic',
      dataset: 'sales',
      status: 'success',
      createdBy: 'teste-monitor',
      ...period,
      createdAt: new Date(finishedAt.getTime() + 60000),
      batches: {
        create: [
          { ...period, status: 'success', startedAt, finishedAt },
          { ...nextDay, status: 'failed', startedAt: failedAt, errorCode: 'ORA-99999' },
        ],
      },
    },
  });
  try {
    const { solidus } = await readDatabase();
    assert.equal(solidus!.last, finishedAt.toISOString());
    assert.equal(solidus!.duration, 4);
    assert.deepEqual(solidus!.lastFailure, { code: 'ORA-99999', at: failedAt.toISOString() });
  } finally {
    await db.syncBatch.deleteMany({ where: { jobId: job.id } });
    await db.syncJob.delete({ where: { id: job.id } });
  }
});
