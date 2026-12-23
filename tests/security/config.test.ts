import { test } from 'node:test';
import assert from 'node:assert/strict';
import { databaseUrl } from '../../src/server/config';
test('operações PostgreSQL recusam bancos que não pertençam ao projeto', () => {
  const previous = process.env.DATABASE_URL;
  try {
    process.env.DATABASE_URL = 'postgresql://user:secret@127.0.0.1:5432/outro_servico';
    assert.throws(() => databaseUrl(true), /Operação recusada/);
    process.env.DATABASE_URL = 'postgresql://user:secret@127.0.0.1:5432/salina_bi';
    assert.ok(databaseUrl(true).endsWith('/salina_bi'));
    delete process.env.DATABASE_URL;
    assert.throws(() => databaseUrl(true), /ausente/);
    assert.ok(databaseUrl().includes('127.0.0.1:1/salina_bi'));
  } finally {
    if (previous) process.env.DATABASE_URL = previous;
    else delete process.env.DATABASE_URL;
  }
});
