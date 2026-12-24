import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { sameOrigin } from '../../src/server/http';

const saved = { url: process.env.APP_URL, others: process.env.APP_ALLOWED_ORIGINS };
function configure(url?: string, others?: string) {
  for (const [key, value] of [
    ['APP_URL', url],
    ['APP_ALLOWED_ORIGINS', others],
  ] as const)
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
}
afterEach(() => configure(saved.url, saved.others));
const from = (origin?: string) =>
  new Request('http://127.0.0.1:3010/api/auth/login', {
    method: 'POST',
    headers: origin === undefined ? {} : { origin },
  });
const refused = { status: 403, code: 'ORIGIN' };

test('gravação aceita o endereço principal e os adicionais, e recusa os demais', () => {
  configure('http://192.168.0.10:3010', 'http://bi.salina.com.br, https://bi.salina.com.br/');
  for (const origin of [
    'http://192.168.0.10:3010',
    'http://bi.salina.com.br',
    'https://bi.salina.com.br',
  ])
    assert.doesNotThrow(() => sameOrigin(from(origin)), origin);
  for (const origin of [
    'http://192.168.0.10',
    'http://bi.salina.com.br:3010',
    'http://bi.salina.com.br.exemplo.com',
    'http://exemplo.com',
    'null',
    '',
    undefined,
  ])
    assert.throws(() => sameOrigin(from(origin)), refused, String(origin));
});

test('sem endereços adicionais, só o principal é aceito', () => {
  for (const others of [undefined, '', ' , ']) {
    configure('http://192.168.0.10:3010', others);
    assert.doesNotThrow(() => sameOrigin(from('http://192.168.0.10:3010')));
    assert.throws(() => sameOrigin(from('http://bi.salina.com.br')), refused);
  }
});

test('curinga e endereço que não seja HTTP são recusados como configuração inválida', () => {
  for (const others of ['*', 'bi.salina.com.br', 'file:///tmp']) {
    configure('http://192.168.0.10:3010', others);
    assert.throws(() => sameOrigin(from('http://exemplo.com')), /APP_ALLOWED_ORIGINS/, others);
    assert.throws(() => sameOrigin(from('null')), /APP_ALLOWED_ORIGINS/, others);
  }
});
