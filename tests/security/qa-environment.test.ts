import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';
test('QA recusa bancos corporativos, outras portas e usuários e aceita somente o ambiente local isolado', () => {
  const previous = process.env.DATABASE_URL;
  try {
    for (const value of [
      'postgresql://salina_local:fixture@192.0.2.10:55432/salina_bi',
      'postgresql://salina_local:fixture@127.0.0.1:5432/salina_bi',
      'postgresql://outro:fixture@127.0.0.1:55432/salina_bi',
      'postgresql://salina_local:fixture@127.0.0.1:55432/outro_banco',
      'postgresql://salina_local:fixture@127.0.0.1:15433/salina_bi',
      'postgresql://salina_local:fixture@192.0.2.10:15433/salina_bi_test',
    ]) {
      process.env.DATABASE_URL = value;
      assert.throws(assertLocalQaDatabase);
    }
    process.env.DATABASE_URL = 'postgresql://salina_local:fixture@127.0.0.1:55432/salina_bi';
    assert.doesNotThrow(assertLocalQaDatabase);
    process.env.DATABASE_URL = 'postgresql://salina_local:fixture@127.0.0.1:15433/salina_bi_test';
    assert.doesNotThrow(assertLocalQaDatabase);
  } finally {
    if (previous) process.env.DATABASE_URL = previous;
    else delete process.env.DATABASE_URL;
  }
});
