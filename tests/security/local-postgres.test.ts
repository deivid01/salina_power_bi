import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import {
  localPostgresPort,
  isLocalPostgresTarget,
  assertLocalPortAvailable,
} from '../../scripts/local-postgres-config.mjs';

test('PostgreSQL local: porta configurável validada, com compatibilidade do padrão anterior', () => {
  assert.equal(localPostgresPort({}), 55432);
  assert.equal(localPostgresPort({ LOCAL_POSTGRES_PORT: '15432' }), 15432);
  for (const port of ['0', '543.2', '-1', '65536', 'abc', '15432x'])
    assert.throws(() => localPostgresPort({ LOCAL_POSTGRES_PORT: port }));
});

test('PostgreSQL local: nova porta não autoriza outro host, usuário ou banco', () => {
  const env = { LOCAL_POSTGRES_PORT: '15432' };
  assert.equal(
    isLocalPostgresTarget(
      new URL('postgresql://salina_local:fixture@127.0.0.1:15432/salina_bi'),
      env,
    ),
    true,
  );
  for (const url of [
    'postgresql://salina_local:fixture@192.0.2.10:15432/salina_bi',
    'postgresql://outro:fixture@127.0.0.1:15432/salina_bi',
    'postgresql://salina_local:fixture@127.0.0.1:15432/outro',
    'postgresql://salina_local:fixture@127.0.0.1:55432/salina_bi',
    'http://salina_local:fixture@127.0.0.1:15432/salina_bi',
  ])
    assert.equal(isLocalPostgresTarget(new URL(url), env), false);
});

test('PostgreSQL local: porta ocupada tem diagnóstico explícito; porta liberada pode ser usada', async () => {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  try {
    await assert.rejects(assertLocalPortAvailable(port), /porta já está ocupada/);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await assert.doesNotReject(assertLocalPortAvailable(port));
});

test('regressão: EACCES da reserva do Windows informa porta e causa, sem undefined', async () => {
  const fake = new EventEmitter() as EventEmitter & { listen: () => void };
  fake.listen = () =>
    queueMicrotask(() =>
      fake.emit('error', Object.assign(new Error('private-detail'), { code: 'EACCES' })),
    );
  const method = mock.method(net, 'createServer', () => fake as unknown as net.Server);
  try {
    await assert.rejects(assertLocalPortAvailable(55432), (error: Error) => {
      assert.match(error.message, /127\.0\.0\.1:55432/);
      assert.match(error.message, /reservas de portas do Windows/);
      assert.doesNotMatch(error.message, /undefined|private-detail/);
      return true;
    });
  } finally {
    method.mock.restore();
  }
});
