import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, overall, solidusError } from '../../src/monitor/rules';
import { sampleReading } from './sample';
import type { Reading } from '../../src/monitor/types';

const now = Date.parse('2026-12-26T12:42:00.000Z');
const minutesAgo = (minutes: number) => new Date(now - minutes * 60000).toISOString();
const levels = (change: (reading: Reading) => void = () => {}) => {
  const reading = structuredClone(sampleReading);
  change(reading);
  const checks = evaluate(reading, now);
  return {
    overall: overall(checks),
    problems: Object.fromEntries(
      checks.filter((c) => c.level !== 'ok').map((c) => [c.id, c.level]),
    ),
    detail: (id: string) => checks.find((c) => c.id === id)?.detail,
  };
};

test('ambiente em ordem não gera nenhum ponto de atenção', () => {
  assert.deepEqual(levels().problems, {});
  assert.equal(levels().overall, 'ok');
});

test('serviço do BI fora do ar é falha; reiniciando é atenção', () => {
  const down = levels((r) => (r.services![0].state = 'failed'));
  assert.deepEqual(down.problems, { 'salina-bi-web.service': 'critical' });
  assert.equal(down.overall, 'critical');
  assert.deepEqual(levels((r) => (r.services![1].state = 'starting')).problems, {
    'salina-bi-worker.service': 'warning',
  });
});

test('falha em outro sistema da VM não muda o estado do BI', () => {
  const result = levels((r) => (r.others![0].state = 'failed'));
  assert.equal(result.overall, 'ok');
  assert.deepEqual(result.problems, {});
});

test('painel e endereço HTTPS são conferidos respondendo, não só pelo serviço ativo', () => {
  assert.deepEqual(
    levels((r) => {
      r.web = { ok: false, latency: null, error: 'ECONNREFUSED' };
      r.https = { ok: false, latency: null, error: 'HTTP 502' };
    }).problems,
    { web: 'critical', https: 'critical' },
  );
  assert.deepEqual(levels((r) => (r.web!.latency = 3000)).problems, { web: 'warning' });
});

test('certificado avisa a partir de 20 dias e vira falha a partir de 7', () => {
  const days = (value: number) => levels((r) => (r.certificate!.days = value)).problems;
  assert.deepEqual(days(21), {});
  assert.deepEqual(days(20), { certificate: 'warning' });
  assert.deepEqual(days(7), { certificate: 'critical' });
});

test('disco avisa em 80% e vira falha em 90%', () => {
  const used = (value: number) => levels((r) => (r.machine!.disks[0].used = value)).problems;
  assert.deepEqual(used(79.9), {});
  assert.deepEqual(used(80), { 'disk:/': 'warning' });
  assert.deepEqual(used(90), { 'disk:/': 'critical' });
});

test('processador é avaliado pela média de 5 minutos, não por um pico', () => {
  assert.deepEqual(levels((r) => (r.machine!.cpu = 100)).problems, {});
  assert.deepEqual(levels((r) => (r.machine!.cpuAverage = 85)).problems, { cpu: 'warning' });
  assert.deepEqual(levels((r) => (r.machine!.cpuAverage = 95)).problems, { cpu: 'critical' });
  const publishing = levels((r) => {
    r.machine!.cpuAverage = 96;
    r.tasks![0].running = true;
  });
  assert.deepEqual(publishing.problems, { cpu: 'warning' });
  assert.match(publishing.detail('cpu')!, /publicação em andamento/);
});

test('memória é avaliada pelo que ainda está disponível', () => {
  const available = (share: number) =>
    levels((r) => (r.machine!.memory.available = r.machine!.memory.total * share)).problems;
  assert.deepEqual(available(0.16), {});
  assert.deepEqual(available(0.15), { memory: 'warning' });
  assert.deepEqual(available(0.069), { memory: 'critical' });
});

test('PostgreSQL fora do ar é uma falha só, sem repetir o Solidus como desconhecido', () => {
  const down = levels((r) => {
    r.postgres = { ok: false, latency: null, error: 'ECONNREFUSED', details: null };
    r.solidus = null;
  });
  assert.equal(down.overall, 'critical');
  assert.deepEqual(down.problems, { postgres: 'critical', solidus: 'unknown' });
});

test('conexões do PostgreSQL avisam em 70% e viram falha em 90% do limite', () => {
  const used = (value: number) => levels((r) => (r.postgres!.details!.used = value)).problems;
  assert.deepEqual(used(69), {});
  assert.deepEqual(used(70), { connections: 'warning' });
  assert.deepEqual(used(90), { connections: 'critical' });
});

test('consulta longa e espera por bloqueio aparecem', () => {
  assert.deepEqual(levels((r) => (r.postgres!.details!.longest = 60)).problems, {
    queries: 'warning',
  });
  assert.deepEqual(levels((r) => (r.postgres!.details!.waiting = 1)).problems, {
    queries: 'warning',
  });
});

test('leitura do Solidus atrasada avisa em 15 minutos e vira falha em 30', () => {
  const last = (minutes: number) => levels((r) => (r.solidus!.last = minutesAgo(minutes))).problems;
  assert.deepEqual(last(14), {});
  assert.deepEqual(last(15), { solidus: 'warning' });
  assert.deepEqual(last(30), { solidus: 'critical' });
  // Com intervalo de 10 minutos, 15 minutos sem leitura ainda é esperado.
  const slow = (minutes: number) =>
    levels((r) => {
      r.solidus!.intervalMinutes = 10;
      r.solidus!.last = minutesAgo(minutes);
    }).problems;
  assert.deepEqual(slow(25), {});
  assert.deepEqual(slow(30), { solidus: 'warning' });
  assert.deepEqual(slow(60), { solidus: 'critical' });
});

test('conexão recusada pelo Solidus avisa na hora e explica o código', () => {
  const refused = levels((r) => {
    r.solidus!.connection = 'failed';
    r.solidus!.lastFailure = { code: 'ORA-12541', at: minutesAgo(1) };
  });
  assert.deepEqual(refused.problems, { solidus: 'warning' });
  assert.match(refused.detail('solidus')!, /ORA-12541/);
  assert.match(solidusError('ORA-12170'), /não respondeu a tempo/);
  assert.match(solidusError('ORA-01017'), /usuário ou a senha/);
  assert.equal(solidusError('ORA-99999'), 'O Solidus devolveu o erro ORA-99999.');
});

test('com a atualização automática desligada, a idade da leitura não é falha', () => {
  const off = levels((r) => {
    r.solidus!.automatic = false;
    r.solidus!.last = minutesAgo(600);
  });
  assert.deepEqual(off.problems, { solidus: 'warning' });
  assert.match(off.detail('solidus')!, /desligada/);
});

test('publicação que falhou e tarefa desligada pedem atenção', () => {
  const failed = levels((r) => (r.release!.failed = { commit: 'abc1234', attempts: 3 }));
  assert.deepEqual(failed.problems, { 'salina-bi-deploy': 'warning' });
  assert.match(failed.detail('salina-bi-deploy')!, /abc1234.*3 vezes/);
  assert.deepEqual(
    levels((r) => (r.tasks!.find(({ id }) => id === 'certbot')!.scheduled = false)).problems,
    {
      certbot: 'warning',
    },
  );
});

test('medição que falhou vira desconhecida e impede dizer que está tudo em ordem', () => {
  const blind = levels((r) => (r.machine = null));
  assert.deepEqual(blind.problems, { machine: 'unknown' });
  assert.equal(blind.overall, 'warning');
});

test('backup que falha ou deixa de ser agendado pede atenção', () => {
  const backup = sampleReading.tasks!.find(({ id }) => id === 'salina-bi-backup')!;
  for (const [changes, detail] of [
    [{ succeeded: false }, 'A última execução terminou com erro.'],
    [{ scheduled: false }, 'O agendamento está desligado.'],
  ] as const) {
    const reading = { ...sampleReading, tasks: [{ ...backup, ...changes }] };
    const check = evaluate(reading, now).find(({ id }) => id === 'salina-bi-backup')!;
    assert.deepEqual([check.level, check.detail], ['warning', detail]);
  }
});
