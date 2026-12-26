import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { History, Incidents } from '../../src/monitor/history';
import type { Check } from '../../src/monitor/types';

const minute = 60000;
const start = Date.parse('2026-12-26T12:00:00.000Z');
async function folder(run: (path: string) => Promise<void>) {
  const path = await mkdtemp(join(tmpdir(), 'monitor-'));
  try {
    await run(path);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}

test('cada minuto guarda a média das amostras, e minuto sem medição fica vazio', () =>
  folder(async (path) => {
    const history = await History.open(path, start);
    await history.add(start, { cpu: 10, memory: 40 });
    await history.add(start + 15000, { cpu: 20 });
    await history.add(start + 3 * minute, { cpu: 50 });
    const { labels, values } = history.series('1h', start + 3 * minute + 1000);
    assert.equal(labels.length, 60);
    // Horário de São Paulo; o último ponto é o minuto em andamento.
    assert.deepEqual(labels.slice(-4), ['09:00', '09:01', '09:02', '09:03']);
    assert.deepEqual(values.cpu.slice(-4), ['15', null, null, '50']);
    assert.deepEqual(values.memory.slice(-4), ['40', null, null, null]);
  }));

test('24 horas e 7 dias resumem em intervalos maiores', () =>
  folder(async (path) => {
    const history = await History.open(path, start);
    for (let i = 0; i < 30; i++) await history.add(start + i * minute, { cpu: i < 15 ? 10 : 30 });
    const day = history.series('24h', start + 29 * minute);
    assert.equal(day.labels.length, 96);
    assert.deepEqual(day.values.cpu.slice(-2), ['10', '30']);
    const week = history.series('7d', start + 29 * minute);
    assert.equal(week.labels.length, 84);
    assert.equal(week.values.cpu.at(-1), '20');
    assert.equal(week.labels.at(-1), '26/12 08h');
  }));

test('o histórico volta depois de reiniciar, ignora linha quebrada e descarta o que passou de 7 dias', () =>
  folder(async (path) => {
    const first = await History.open(path, start);
    await first.add(start - 8 * 1440 * minute, { cpu: 99 });
    await first.add(start, { cpu: 10 });
    await first.add(start + minute, { cpu: 30 });
    await first.close();
    const file = join(path, 'history.jsonl');
    await writeFile(file, (await readFile(file, 'utf8')) + '{"t":17982');
    const second = await History.open(path, start + 2 * minute);
    assert.deepEqual(second.series('1h', start + 2 * minute).values.cpu.slice(-3), [
      '10',
      '30',
      null,
    ]);
    assert.equal((await readFile(file, 'utf8')).includes('"cpu":99'), false);
  }));

test('o arquivo do histórico não cresce sem limite enquanto o serviço está no ar', () =>
  folder(async (path) => {
    const history = await History.open(path, start);
    for (let i = 0; i <= 9 * 1440; i++) await history.add(start + i * minute, { cpu: 1 });
    await history.close();
    const lines = (await readFile(join(path, 'history.jsonl'), 'utf8')).trim().split('\n');
    assert.ok(lines.length <= 8 * 1440 + 1, String(lines.length));
    assert.ok(lines.length >= 7 * 1440, String(lines.length));
  }));

const check = (level: Check['level'], id = 'web'): Check => ({
  id,
  area: 'services',
  label: 'Painel do BI',
  level,
  detail: 'Não respondeu.',
});

test('ocorrência abre na segunda confirmação e fecha quando volta, com o horário real de cada ponta', () =>
  folder(async (path) => {
    const incidents = await Incidents.open(path);
    const at = (seconds: number) => new Date(start + seconds * 1000);
    await incidents.update([check('critical')], at(0));
    assert.deepEqual(incidents.list(), []);
    await incidents.update([check('critical')], at(15));
    assert.deepEqual(
      incidents.list().map(({ start, end, level }) => [start, end, level]),
      [[at(0).toISOString(), null, 'critical']],
    );
    await incidents.update([check('ok')], at(30));
    assert.equal(incidents.list()[0].end, null);
    await incidents.update([check('ok')], at(45));
    assert.equal(incidents.list()[0].end, at(30).toISOString());
  }));

test('oscilação de uma medição só não vira ocorrência', () =>
  folder(async (path) => {
    const incidents = await Incidents.open(path);
    for (let i = 0; i < 6; i++)
      await incidents.update([check(i % 2 ? 'ok' : 'critical')], new Date(start + i * 15000));
    assert.deepEqual(incidents.list(), []);
  }));

test('ocorrência guarda o pior nível e continua aberta depois de reiniciar', () =>
  folder(async (path) => {
    const first = await Incidents.open(path);
    await first.update([check('warning')], new Date(start));
    await first.update([check('warning')], new Date(start + 15000));
    await first.update([check('critical')], new Date(start + 30000));
    await first.update([check('warning')], new Date(start + 45000));
    const second = await Incidents.open(path);
    assert.deepEqual(
      second.list().map(({ level, end }) => [level, end]),
      [['critical', null]],
    );
    await second.update([check('warning')], new Date(start + 60000));
    await second.update([check('warning')], new Date(start + 75000));
    assert.equal(second.list().length, 1);
  }));

test('medição desconhecida não abre nem fecha ocorrência', () =>
  folder(async (path) => {
    const incidents = await Incidents.open(path);
    await incidents.update([check('unknown')], new Date(start));
    await incidents.update([check('unknown')], new Date(start + 15000));
    assert.deepEqual(incidents.list(), []);
    await incidents.update([check('critical')], new Date(start + 30000));
    await incidents.update([check('critical')], new Date(start + 45000));
    await incidents.update([check('unknown')], new Date(start + 60000));
    await incidents.update([check('unknown')], new Date(start + 75000));
    assert.equal(incidents.list()[0].end, null);
  }));
