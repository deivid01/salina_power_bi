import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { argon2id, hash, verify } from 'argon2';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
try {
  process.loadEnvFile();
} catch {}
assertLocalQaDatabase();
const { db } = await import('../../src/server/db');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';
const secret = () => randomBytes(24).toString('base64url');
const ids: string[] = [];

async function account(role: string) {
  const username = 'qa-reset-' + randomBytes(6).toString('hex');
  const password = secret();
  const user = await db.user.create({
    data: {
      username,
      name: 'QA redefinição',
      role,
      storeIds: [1],
      passwordHash: await hash(password, { type: argon2id }),
    },
  });
  ids.push(user.id);
  return { id: user.id, username, password };
}
const login = (username: string, password: string) =>
  fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
async function session(user: { username: string; password: string }) {
  const response = await login(user.username, user.password);
  assert.equal(response.status, 200);
  return response.headers.getSetCookie()[0].split(';')[0];
}
const post = (path: string, cookie: string, body: unknown, origin = base) =>
  fetch(base + path, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

after(async () => {
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});

test('HTTP: administrador redefine senha, encerra sessões, libera o bloqueio e audita sem segredos', async () => {
  const [admin, common, target] = await Promise.all([
    account('administrador_ti'),
    account('diretoria'),
    account('gerente_loja'),
  ]);
  const [adminCookie, commonCookie, targetCookie] = await Promise.all(
    [admin, common, target].map(session),
  );
  const path = `/api/users/${target.id}/password`;
  const newPassword = 'qwerty';
  const data = { newPassword, confirmPassword: newPassword };

  assert.equal((await post(path, '', data)).status, 401);
  assert.equal((await post(path, commonCookie, data)).status, 403);
  assert.equal((await post(path, adminCookie, data, 'http://attacker.invalid')).status, 403);
  assert.equal(
    (await post(path, adminCookie, { newPassword: 'curta', confirmPassword: 'curta' })).status,
    400,
  );
  assert.equal((await post(path, adminCookie, { ...data, confirmPassword: secret() })).status, 400);
  assert.equal((await post(path, adminCookie, { ...data, role: 'x' })).status, 400);
  assert.equal((await post(`/api/users/${admin.id}/password`, adminCookie, data)).status, 400);
  assert.equal((await post('/api/users/inexistente/password', adminCookie, data)).status, 404);
  const untouched = await db.user.findUniqueOrThrow({ where: { id: target.id } });
  assert.equal(await verify(untouched.passwordHash, target.password), true);
  assert.equal(await db.session.count({ where: { userId: target.id } }), 1);

  let blocked = 0;
  for (let i = 0; i < 12 && blocked !== 429; i++)
    blocked = (await login(target.username, 'errada')).status;
  assert.equal(blocked, 429);

  const response = await post(path, adminCookie, data);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal((await fetch(base + '/api/me', { headers: { Cookie: targetCookie } })).status, 401);
  assert.equal((await login(target.username, newPassword)).status, 200);
  assert.equal((await login(target.username, target.password)).status, 401);
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: target.id } })).mustChangePassword,
    true,
  );
  for (const cookie of [adminCookie, commonCookie])
    assert.equal((await fetch(base + '/api/me', { headers: { Cookie: cookie } })).status, 200);

  const audit = await db.audit.findMany({
    where: { entityId: target.id, action: 'password_reset' },
  });
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actorId, admin.id);
  const updated = await db.user.findUniqueOrThrow({ where: { id: target.id } });
  for (const value of [newPassword, target.password, updated.passwordHash])
    assert.ok(!JSON.stringify(audit).includes(value));
});

test('HTTP: conta comum não cadastra administrador para contornar a redefinição', async () => {
  const common = await account('diretoria');
  const cookie = await session(common);
  const username = 'qa-reset-' + randomBytes(6).toString('hex');
  const response = await post('/api/users', cookie, {
    name: 'QA contorno',
    username,
    password: secret(),
    role: 'administrador_ti',
  });
  assert.equal(response.status, 403);
  assert.equal(await db.user.count({ where: { username } }), 0);
});

const patch = (id: string, cookie: string, body: unknown) =>
  fetch(`${base}/api/users/${id}`, {
    method: 'PATCH',
    headers: { Origin: base, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const get = (path: string, cookie: string) =>
  fetch(base + path, { headers: { Cookie: cookie }, redirect: 'manual' });

test('HTTP: senha padrão bloqueia APIs e páginas até a troca por outra senha', async () => {
  const admin = await account('administrador_ti');
  const adminCookie = await session(admin);
  const username = 'qa-reset-' + randomBytes(6).toString('hex');
  const password = secret();
  const created = await post('/api/users', adminCookie, {
    name: 'QA primeiro acesso',
    username,
    email: `${username}@qa.invalid`,
    role: 'gerente_loja',
    password,
  });
  assert.equal(created.status, 201);
  const user = await created.json();
  ids.push(user.id);
  assert.equal(user.mustChangePassword, true);
  assert.ok(!JSON.stringify(user).includes('argon2'));
  const stored = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.match(stored.passwordHash, /^\$argon2id\$/);

  const cookie = await session({ username, password });
  const otherCookie = await session({ username, password });
  for (const path of ['/api/me', '/api/users', '/api/sales?start=2026-11-01&end=2026-11-02']) {
    const response = await get(path, cookie);
    assert.equal(response.status, 403, path);
    assert.equal((await response.json()).code, 'PASSWORD_CHANGE_REQUIRED', path);
  }
  // Nem a edição da própria conta retira a exigência.
  assert.equal((await patch(user.id, cookie, { name: 'Contorno' })).status, 403);
  assert.equal((await patch(user.id, adminCookie, { mustChangePassword: false })).status, 400);
  const page = await get('/dashboard', cookie);
  assert.ok(
    page.headers.get('location')?.endsWith('/trocar-senha') ||
      (await page.text()).includes('/trocar-senha'),
  );

  const change = (body: object) => post('/api/auth/password', cookie, body);
  const same = { currentPassword: password, newPassword: password, confirmPassword: password };
  assert.equal((await change(same)).status, 400);
  const short = { currentPassword: password, newPassword: 'curta', confirmPassword: 'curta' };
  assert.equal((await change(short)).status, 400);
  const newPassword = secret();
  const next = { newPassword, confirmPassword: newPassword };
  assert.equal((await change({ ...next, currentPassword: 'errada' })).status, 400);
  assert.equal((await get('/api/me', cookie)).status, 403);
  assert.equal((await change({ ...next, currentPassword: password })).status, 200);

  assert.equal((await get('/api/me', cookie)).status, 200);
  assert.equal((await get('/api/me', otherCookie)).status, 401);
  assert.equal((await login(username, password)).status, 401);
  const audit = JSON.stringify(await db.audit.findMany({ where: { entityId: user.id } }));
  for (const value of [password, newPassword, stored.passwordHash])
    assert.ok(!audit.includes(value));
});

test('HTTP: edição valida duplicidade, protege administradores e audita só o que mudou', async () => {
  const [admin, common, target] = await Promise.all([
    account('administrador_ti'),
    account('diretoria'),
    account('gerente_loja'),
  ]);
  const [adminCookie, commonCookie] = await Promise.all([admin, common].map(session));
  const taken = await patch(target.id, adminCookie, { username: common.username });
  assert.equal(taken.status, 409);
  assert.equal((await taken.json()).code, 'USERNAME_TAKEN');
  assert.equal((await patch(target.id, adminCookie, {})).status, 400);
  assert.equal((await patch(target.id, adminCookie, { passwordHash: 'x' })).status, 400);
  assert.equal((await patch('inexistente', adminCookie, { name: 'Alguém' })).status, 404);
  assert.equal((await patch(admin.id, commonCookie, { name: 'Outro nome' })).status, 403);
  assert.equal((await patch(common.id, commonCookie, { role: 'administrador_ti' })).status, 403);
  const response = await patch(target.id, commonCookie, {
    name: 'QA redefinição',
    username: target.username.toUpperCase(),
    email: '',
    role: 'diretoria',
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).role, 'diretoria');
  const audit = await db.audit.findMany({ where: { entityId: target.id, action: 'update' } });
  assert.equal(audit.length, 1);
  assert.deepEqual(audit[0].before, { role: 'gerente_loja' });
  assert.deepEqual(audit[0].after, { role: 'diretoria' });
  for (const role of ['comprador', 'financeiro', 'visualizador'])
    assert.equal((await patch(target.id, adminCookie, { role })).status, 400, role);
});

test('HTTP: só o administrador ativa e desativa contas, inclusive a de outro administrador', async () => {
  const [admin, otherAdmin, director, manager, target] = await Promise.all([
    account('administrador_ti'),
    account('administrador_ti'),
    account('diretoria'),
    account('gerente_loja'),
    account('gerente_loja'),
  ]);
  const [adminCookie, directorCookie, managerCookie, targetCookie] = await Promise.all(
    [admin, director, manager, target].map(session),
  );
  const isActive = async (id: string) =>
    (await db.user.findUniqueOrThrow({ where: { id } })).active;

  for (const cookie of [directorCookie, managerCookie])
    for (const id of [target.id, otherAdmin.id]) {
      const response = await patch(id, cookie, { active: false });
      assert.equal(response.status, 403);
      assert.equal(
        (await response.json()).error,
        'Somente o administrador ativa ou desativa contas.',
      );
      assert.equal(await isActive(id), true);
    }
  // Junto com outro campo, a situação também não muda, e nada é gravado.
  const mixed = await patch(target.id, directorCookie, { name: 'Outro nome', active: false });
  assert.equal(mixed.status, 403);
  assert.equal((await get('/api/me', targetCookie)).status, 200);
  assert.equal(
    await db.audit.count({ where: { entityId: target.id, action: { not: 'login' } } }),
    0,
  );

  assert.equal((await patch(target.id, adminCookie, { active: false })).status, 200);
  assert.equal(await isActive(target.id), false);
  assert.equal((await get('/api/me', targetCookie)).status, 401);
  assert.equal((await patch(target.id, directorCookie, { active: true })).status, 403);
  assert.equal(await isActive(target.id), false);
  assert.equal((await patch(target.id, adminCookie, { active: true })).status, 200);
  assert.equal(await isActive(target.id), true);
  // A edição dos dados continua liberada para os demais perfis.
  assert.equal((await patch(target.id, directorCookie, { name: 'QA editado' })).status, 200);
});

test('HTTP: contas diferentes alteradas no mesmo instante são todas gravadas', async () => {
  const [admin, otherAdmin, first, second] = await Promise.all([
    account('administrador_ti'),
    account('administrador_ti'),
    account('gerente_loja'),
    account('diretoria'),
  ]);
  const [adminCookie, otherCookie] = await Promise.all([admin, otherAdmin].map(session));
  for (let round = 0; round < 10; round++) {
    const active = round % 2 === 1;
    const responses = await Promise.all([
      patch(first.id, adminCookie, { active }),
      patch(second.id, otherCookie, { active }),
    ]);
    assert.deepEqual(
      responses.map((response) => response.status),
      [200, 200],
      `rodada ${round}`,
    );
  }
  for (const { id } of [first, second]) {
    assert.equal((await db.user.findUniqueOrThrow({ where: { id } })).active, true);
    // A tentativa desfeita não deixa registro repetido.
    for (const action of ['activate', 'deactivate'])
      assert.equal(await db.audit.count({ where: { entityId: id, action } }), 5);
  }
});
