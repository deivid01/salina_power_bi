import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginErrors } from '../../src/domain/credentials';
import { fail } from '../../src/server/http';

test('indisponibilidade no login tem categoria, identificador e resposta sem detalhes internos', async () => {
  const lines: string[] = [];
  const original = console.error;
  console.error = (message) => lines.push(message);
  try {
    const response = fail(
      Object.assign(new Error('private-connection-string'), { code: 'P1001' }),
      { module: 'auth', operation: 'login' },
    );
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, 'SERVICE_UNAVAILABLE');
    assert.equal(body.error, loginErrors.UNAVAILABLE);
    assert.ok(body.requestId);
    const log = JSON.parse(lines[0]);
    assert.equal(log.category, 'database_unavailable');
    assert.equal(log.operation, 'login');
    assert.equal(log.requestId, body.requestId);
    assert.ok(!JSON.stringify(body).includes('private-connection-string'));
    assert.ok(!lines[0].includes('private-connection-string'));
  } finally {
    console.error = original;
  }
});

// Formatos obtidos do Prisma: o conflito aparece durante a transação ou só na confirmação.
test('conflito entre transações vira aviso de conflito; outra falha do banco continua inesperada', async () => {
  const driverError = (kind: string) =>
    Object.assign(new Error(kind), { name: 'DriverAdapterError', cause: { kind } });
  const lines: string[] = [];
  const original = console.error;
  console.error = (message) => lines.push(message);
  try {
    for (const error of [
      Object.assign(new Error('conflito'), { code: 'P2034' }),
      driverError('TransactionWriteConflict'),
    ]) {
      const response = fail(error);
      assert.equal(response.status, 409);
      assert.equal((await response.json()).code, 'CONFLICT');
    }
    assert.equal(lines.length, 0);
    const response = fail(driverError('GenericJs'));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, 'INTERNAL_ERROR');
    assert.equal(JSON.parse(lines[0]).category, 'unexpected');
  } finally {
    console.error = original;
  }
});
