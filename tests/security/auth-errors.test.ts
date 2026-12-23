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
