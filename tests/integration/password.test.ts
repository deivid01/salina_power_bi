import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hash, verify, argon2id } from 'argon2';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
try {
  process.loadEnvFile();
} catch {}
assertLocalQaDatabase();
const { db } = await import('../../src/server/db');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3002';

test('HTTP: alteração da própria senha verifica origem, sessão, senha atual, confirmação e auditoria sem segredos', async () => {
  const username = 'run5-' + randomBytes(6).toString('hex');
  const currentPassword = randomBytes(24).toString('base64url');
  const newPassword = randomBytes(24).toString('base64url');
  const user = await db.user.create({
    data: {
      username,
      name: 'QA Run 5',
      role: 'gerente_loja',
      storeIds: [1],
      passwordHash: await hash(currentPassword, { type: argon2id }),
    },
  });
  async function login(password: string) {
    return fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
  }
  try {
    const session = await login(currentPassword);
    const cookie = session.headers
      .getSetCookie()
      .find((value) => value.startsWith('salina_session='))!
      .split(';')[0];
    const headers = { Origin: base, Cookie: cookie, 'Content-Type': 'application/json' };
    const data = { currentPassword, newPassword, confirmPassword: newPassword };
    async function change(body: unknown, override = {}) {
      return fetch(base + '/api/auth/password', {
        method: 'POST',
        headers: { ...headers, ...override },
        body: JSON.stringify(body),
      });
    }
    assert.equal((await change(data, { Cookie: '' })).status, 401);
    assert.equal((await change(data, { Origin: 'http://attacker.invalid' })).status, 403);
    assert.equal((await change({ ...data, currentPassword: 'incorreta' })).status, 400);
    assert.equal((await change({ ...data, confirmPassword: 'divergente' })).status, 400);
    assert.equal(
      (await change({ ...data, newPassword: 'curta', confirmPassword: 'curta' })).status,
      400,
    );
    assert.equal((await change({ ...data, userId: 'outra-conta' })).status, 400);
    assert.equal(
      await db.audit.count({ where: { entityId: user.id, action: 'password_change' } }),
      0,
    );
    assert.equal((await change(data)).status, 200);
    const updated = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.equal(await verify(updated.passwordHash, newPassword), true);
    assert.equal(await verify(updated.passwordHash, currentPassword), false);
    const audit = await db.audit.findMany({
      where: { entityId: user.id, action: 'password_change' },
    });
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actorId, user.id);
    const serialized = JSON.stringify(audit);
    for (const secret of [currentPassword, newPassword, updated.passwordHash])
      assert.ok(!serialized.includes(secret));
    assert.equal((await fetch(base + '/api/me', { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await login(newPassword)).status, 200);
    assert.equal((await login(currentPassword)).status, 401);
  } finally {
    await db.user.delete({ where: { id: user.id } });
    await db.$disconnect();
  }
});
