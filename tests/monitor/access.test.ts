import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccess } from '../../src/monitor/access';
import { ApiError } from '../../src/server/errors';
import { can, roles, type Actor } from '../../src/domain/access';

const user: Actor = {
  id: 'u1',
  name: 'Pessoa da TI',
  username: 'ti',
  email: null,
  role: 'administrador_ti',
  storeIds: [1, 3, 4, 5],
  sensitive: true,
};
const now = Date.parse('2026-12-26T12:00:00.000Z');
const session = (changes: Partial<Actor> = {}, mustChangePassword = false) => ({
  id: 's1',
  user: { ...user, ...changes },
  mustChangePassword,
  expiresAt: new Date(now + 3600000),
});
const down = Object.assign(new Error('fora do ar'), { code: 'ECONNREFUSED' });

function setup() {
  let answer: () => ReturnType<typeof session> = () => session();
  const opened: string[] = [];
  const check = createAccess(
    async () => answer(),
    async (id) => void opened.push(id),
  );
  return { check, opened, answer: (next: typeof answer) => (answer = next) };
}
const code = (expected: string) => (error: unknown) =>
  (error as { code: string }).code === expected;

test('com o banco fora do ar, quem já estava no monitor continua até a sessão vencer', async () => {
  const { check, answer } = setup();
  assert.equal((await check('token', now)).name, 'Pessoa da TI');
  answer(() => {
    throw down;
  });
  assert.equal((await check('token', now + 1000)).name, 'Pessoa da TI');
  await assert.rejects(check('token', now + 3600000), code('UNAVAILABLE'));
});

test('com o banco fora do ar, sessão que o monitor nunca conferiu não entra', async () => {
  const { check, answer } = setup();
  await check('token', now);
  answer(() => {
    throw down;
  });
  await assert.rejects(check('outro', now), code('UNAVAILABLE'));
  await assert.rejects(check(undefined, now), code('UNAVAILABLE'));
});

test('sessão encerrada ou conta rebaixada deixa de valer também durante uma queda do banco', async () => {
  for (const refuse of [
    () => {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sua sessão expirou.');
    },
    () => session({ role: 'diretoria' }),
    () => session({}, true),
  ]) {
    const { check, answer } = setup();
    await check('token', now);
    answer(refuse);
    await assert.rejects(check('token', now));
    answer(() => {
      throw down;
    });
    await assert.rejects(check('token', now), code('UNAVAILABLE'));
  }
});

test('cada sessão é registrada na auditoria uma única vez', async () => {
  const { check, opened } = setup();
  for (let i = 0; i < 3; i++) await check('token', now);
  await check('outro', now);
  assert.deepEqual(opened, ['u1', 'u1']);
});

test('só o perfil Administrador (TI) tem permissão para o monitor', () => {
  const allowed = roles.filter((role) => can({ ...user, role }, 'monitor:read'));
  assert.deepEqual(allowed, ['administrador_ti']);
});
