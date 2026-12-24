import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import {
  addRecord,
  cacheWait,
  parseConfig,
  readZone,
  removeRecord,
  waitForRecord,
} from '../../infra/ubuntu/salina-bi-dns.mjs';

const user = 'conta';
const token = 'TOKENDETESTE';
const challenge = '_acme-challenge.bi.salina.com.br.';
type Row = { name: string; type: string; values: string[] };

let rows: Row[];
let serial: number;
let edits: URLSearchParams[];
let changeBeforeEdit: number;

const b64 = (value: string) => Buffer.from(value).toString('base64');
const initial = (): Row[] => [
  { name: 'salina.com.br.', type: 'SOA', values: ['ns1.exemplo.', 'noc.exemplo.', '', '3600'] },
  { name: 'www', type: 'CNAME', values: ['salina.com.br.'] },
  { name: 'bi', type: 'A', values: ['192.0.2.10'] },
  { name: '_acme-challenge', type: 'TXT', values: ['do-dominio-principal'] },
];

const server = createServer((request, response) => {
  const url = new URL(request.url!, 'http://127.0.0.1');
  const reply = (status: number, body: unknown) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };
  const fail = (message: string) => reply(200, { status: 0, errors: [message], data: null });
  if (request.headers.authorization !== `cpanel ${user}:${token}`)
    return reply(403, { status: 0, errors: ['Access denied'] });
  if (url.searchParams.get('zone') !== 'salina.com.br') return fail('zona desconhecida');
  if (url.pathname === '/execute/DNS/parse_zone')
    return reply(200, {
      status: 1,
      errors: null,
      data: [
        { type: 'control', line_index: 0, text_b64: b64('$TTL 14400') },
        ...rows.map((row, index) => ({
          type: 'record',
          line_index: index + 1,
          ttl: 14400,
          record_type: row.type,
          dname_b64: b64(row.name),
          data_b64: (row.type === 'SOA' ? row.values.with(2, String(serial)) : row.values).map(b64),
        })),
      ],
    });
  assert.equal(url.pathname, '/execute/DNS/mass_edit_zone');
  if (changeBeforeEdit > 0) {
    changeBeforeEdit--;
    serial++;
    rows.splice(1, 0, { name: 'novo', type: 'A', values: ['192.0.2.20'] });
  }
  if (url.searchParams.get('serial') !== String(serial)) return fail('serial desatualizado');
  edits.push(url.searchParams);
  const add = url.searchParams.get('add');
  if (add) {
    const record = JSON.parse(add);
    rows.push({ name: record.dname, type: record.record_type, values: record.data });
  }
  const remove = url.searchParams.get('remove');
  if (remove) rows.splice(Number(remove) - 1, 1);
  serial++;
  reply(200, { status: 1, errors: null, data: { new_serial: serial } });
});

let config: ReturnType<typeof parseConfig>;
before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  config = parseConfig(
    `CPANEL_URL=http://127.0.0.1:${port}\nCPANEL_USER=${user}\nCPANEL_TOKEN=${token}\n`,
  );
});
after(() => server.close());
beforeEach(() => {
  rows = initial();
  serial = 2026122400;
  edits = [];
  changeBeforeEdit = 0;
});

test('credencial incompleta ou endereço sem HTTPS é recusada', () => {
  assert.throws(() => parseConfig('CPANEL_USER=conta'), /Token/);
  assert.throws(() => parseConfig('CPANEL_TOKEN=abc'), /Usuário/);
  assert.throws(
    () => parseConfig('CPANEL_URL=http://cpanel.exemplo\nCPANEL_USER=a\nCPANEL_TOKEN=b'),
    /HTTPS/,
  );
  assert.equal(parseConfig('CPANEL_USER=a\nCPANEL_TOKEN=b').url, 'https://cpanel.salina.com.br');
});

test('leitura da zona completa os nomes relativos e encontra o serial', async () => {
  const zone = await readZone(config);
  assert.equal(zone.serial, '2026122400');
  assert.deepEqual(
    zone.records.map((record) => record.name),
    ['salina.com.br.', 'www.salina.com.br.', 'bi.salina.com.br.', '_acme-challenge.salina.com.br.'],
  );
});

test('token recusado gera mensagem sem expor o token', async () => {
  await assert.rejects(readZone({ ...config, token: 'OUTROTOKEN' }), (error: Error) => {
    assert.match(error.message, /recusou o usuário ou o token/);
    assert.doesNotMatch(error.message, /OUTROTOKEN/);
    return true;
  });
});

test('cria somente o TXT do painel e não repete se ele já existir', async () => {
  await addRecord(config, 'valor-1');
  assert.deepEqual(rows.slice(0, 4), initial());
  assert.deepEqual(rows[4], { name: challenge, type: 'TXT', values: ['valor-1'] });
  await addRecord(config, 'valor-1');
  assert.equal(edits.length, 1);
});

test('remove somente o TXT com o valor informado', async () => {
  await addRecord(config, 'valor-1');
  await addRecord(config, 'valor-2');
  await removeRecord(config, 'valor-1');
  assert.deepEqual(rows.slice(0, 4), initial());
  assert.deepEqual(
    rows.slice(4).map((row) => row.values),
    [['valor-2']],
  );
  await removeRecord(config, 'do-dominio-principal');
  assert.equal(rows.length, 5);
});

test('zona alterada por outra pessoa é relida antes de gravar', async () => {
  await addRecord(config, 'valor-1');
  changeBeforeEdit = 1;
  await removeRecord(config, 'valor-1');
  assert.deepEqual(
    rows.map((row) => row.name),
    ['salina.com.br.', 'novo', 'www', 'bi', '_acme-challenge'],
  );
  changeBeforeEdit = 5;
  await assert.rejects(addRecord(config, 'valor-2'), /serial desatualizado/);
});

test('só termina de esperar quando todos os servidores de DNS respondem o valor', async () => {
  let calls = 0;
  const server = (address: string, ready: () => boolean) => ({
    address,
    resolver: {
      resolveTxt: async (name: string) => {
        assert.equal(name, challenge);
        if (!ready()) throw new Error('ENOTFOUND');
        return [['antigo'], ['val', 'or-1']];
      },
    },
  });
  const servers = [server('192.0.2.1', () => true), server('192.0.2.2', () => ++calls === 3)];
  await waitForRecord('valor-1', { servers, attempts: 5, interval: 1 });
  assert.equal(calls, 3);
  await assert.rejects(
    waitForRecord('valor-1', {
      servers: [server('192.0.2.1', () => true), server('192.0.2.2', () => false)],
      attempts: 2,
      interval: 1,
    }),
    /não apareceu em 192\.0\.2\.2\./,
  );
});

// Em 24/12/2026, uma validação 48 s depois de outra recebeu do cache o valor anterior e falhou.
test('nova validação espera o cache da anterior vencer', async () => {
  const removed = Date.UTC(2026, 11, 24, 11, 16, 2);
  assert.equal(cacheWait(null, removed), 0);
  assert.equal(cacheWait(removed, removed + 32_000), 88_000);
  assert.equal(cacheWait(removed, removed + 120_000), 0);
  assert.equal(cacheWait(removed + 3_600_000, removed), 120_000);
  await addRecord(config, 'valor-1');
  assert.equal(JSON.parse(edits[0].get('add')!).ttl, 60);
});
