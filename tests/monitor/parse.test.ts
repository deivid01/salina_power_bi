import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cpuUsage,
  logErrors,
  parseCpu,
  parseDisks,
  parseMeminfo,
  parseNetwork,
  parseStorage,
  parseUnits,
  rate,
  serviceOf,
  taskOf,
} from '../../src/monitor/parse';

test('uso do processador é a parte não ociosa entre duas leituras', () => {
  const before = parseCpu('cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 1 1 1');
  const after = parseCpu('cpu  160 0 70 880 80 0 10 0 0 0\ncpu0 1 1 1 1');
  // 200 instantes no intervalo: 80 ociosos e 30 esperando disco.
  assert.deepEqual(cpuUsage(before, after), { busy: 45, wait: 15 });
  assert.equal(cpuUsage(null, after), null);
  assert.equal(cpuUsage(after, after), null);
});

test('memória disponível vem do kernel, que já desconta o cache liberável', () => {
  assert.deepEqual(
    parseMeminfo(
      'MemTotal:        3960840 kB\nMemFree:          218012 kB\nMemAvailable:    2238136 kB\nSwapTotal:       1945596 kB\nSwapFree:        1932028 kB\n',
    ),
    {
      memory: { total: 3960840 * 1024, available: 2238136 * 1024 },
      swap: { total: 1945596 * 1024, free: 1932028 * 1024 },
    },
  );
});

test('rede soma as placas e ignora o tráfego interno da máquina', () => {
  const text = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 10010052436 12597281    0    0    0     0          0         0 10010052436 12597281    0    0    0     0       0          0
ens160: 3421697282 26615082    0 216461    0     0          0     82033 448756144 4689287    0    0    0     0       0          0
`;
  assert.deepEqual(parseNetwork(text), { received: 3421697282, sent: 448756144 });
});

test('disco soma os discos físicos, sem repetir partições e volumes', () => {
  const text = `   8       0 sda 587730 52858 27055652 81357 3252736 2839796 129151208 614632 0 122126 695989 0 0 0 0 0 0
   8       2 sda2 100 0 500 10 100 0 700 10 0 10 10 0 0 0 0 0 0
 252       0 dm-0 632031 0 26960386 96238 6074451 0 129150448 1277568 0 7107999 1373806 0 0 0 0 0 0
   7       0 loop0 10 0 90 1 0 0 0 0 0 1 1 0 0 0 0 0 0
`;
  assert.deepEqual(parseStorage(text), { read: 27055652 * 512, written: 129151208 * 512 });
});

test('taxa por segundo não fica negativa quando o contador recomeça', () => {
  assert.equal(rate(1000, 4000, 2), 1500);
  assert.equal(rate(4000, 100, 2), null);
  assert.equal(rate(1000, 4000, 0), null);
});

test('somente discos reais entram na lista', () => {
  assert.deepEqual(
    parseDisks(
      '/dev/mapper/ubuntu--vg-ubuntu--lv / ext4 rw,relatime 0 0\ntmpfs /run tmpfs rw 0 0\n/dev/sda2 /boot ext4 rw 0 0\n/dev/loop1 /snap/core squashfs ro 0 0\n/dev/mapper/ubuntu--vg-ubuntu--lv /tmp ext4 rw,relatime 0 0\n',
    ),
    ['/', '/boot'],
  );
});

const unit = (changes: Record<string, string> = {}) =>
  Object.entries({
    Id: 'exemplo.service',
    Description: 'Serviço de exemplo',
    Type: 'simple',
    LoadState: 'loaded',
    UnitFileState: 'enabled',
    ActiveState: 'active',
    SubState: 'running',
    ConditionResult: 'yes',
    MemoryCurrent: '536289280',
    CPUUsageNSec: '4000000000',
    NRestarts: '2',
    ActiveEnterTimestamp: '@1798288857',
    FragmentPath: '/etc/systemd/system/exemplo.service',
    ...changes,
  })
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
const service = (changes = {}, before?: number) =>
  serviceOf(
    parseUnits(unit(changes))[0],
    before === undefined ? null : { cpu: before, seconds: 10, cores: 4 },
  );

test('serviço ativo informa memória, reinícios e a parte do processador inteiro', () => {
  assert.deepEqual(service({}, 2_000_000_000), {
    id: 'exemplo.service',
    name: 'Serviço de exemplo',
    state: 'running',
    since: '2026-12-26T12:40:57.000Z',
    memory: 536289280,
    // 2 s de uso em 10 s, sobre 4 núcleos.
    cpu: 5,
    restarts: 2,
    local: true,
  });
  assert.equal(service()!.cpu, null);
  assert.equal(service({ FragmentPath: '/usr/lib/systemd/system/x.service' })!.local, false);
  assert.equal(service({ MemoryCurrent: '[not set]' })!.memory, null);
  assert.equal(service({ MemoryCurrent: '18446744073709551615' })!.memory, null);
});

test('serviço parado só aparece quando deveria estar rodando', () => {
  const dead = { ActiveState: 'inactive', SubState: 'dead' };
  assert.equal(service(dead)!.state, 'stopped');
  assert.equal(service({ ...dead, ActiveEnterTimestamp: '' })!.since, null);
  assert.equal(service({ ...dead, Type: 'oneshot' }), null);
  assert.equal(service({ ...dead, UnitFileState: 'disabled' }), null);
  assert.equal(service({ ...dead, ConditionResult: 'no' }), null);
  assert.equal(service({ LoadState: 'not-found' }), null);
  assert.equal(service({ SubState: 'exited', Type: 'oneshot' }), null);
});

test('falha aparece sempre, e reinício em andamento não conta como no ar', () => {
  assert.equal(
    service({ ActiveState: 'failed', SubState: 'failed', UnitFileState: 'generated' })!.state,
    'failed',
  );
  assert.equal(service({ ActiveState: 'activating', SubState: 'auto-restart' })!.state, 'starting');
  assert.equal(service({ ActiveState: 'activating', SubState: 'start' })!.state, 'starting');
});

test('tarefa agendada junta o agendamento e o resultado da última execução', () => {
  const units = parseUnits(
    'Id=tarefa.service\nActiveState=inactive\nResult=success\nExecMainExitTimestamp=@1798288857\n\nId=tarefa.timer\nActiveState=active\nNextElapseUSecRealtime=Sat 2026-12-26 18:01:19 UTC\nLastTriggerUSec=Sat 2026-12-26 12:40:50 UTC\n',
  );
  assert.deepEqual(taskOf(units, 'tarefa', 'Tarefa'), {
    id: 'tarefa',
    name: 'Tarefa',
    scheduled: true,
    running: false,
    succeeded: true,
    last: '2026-12-26T12:40:57.000Z',
    next: '2026-12-26T18:01:19.000Z',
  });
  const failed = parseUnits(
    'Id=tarefa.service\nActiveState=activating\nResult=exit-code\nExecMainExitTimestamp=\n\nId=tarefa.timer\nActiveState=inactive\nNextElapseUSecRealtime=\n',
  );
  const task = taskOf(failed, 'tarefa', 'Tarefa')!;
  assert.deepEqual(
    [task.scheduled, task.running, task.succeeded, task.last, task.next],
    [false, true, false, null, null],
  );
  assert.equal(taskOf([], 'tarefa', 'Tarefa'), null);
});

const line = (unitName: string, message: unknown, seconds: number) =>
  JSON.stringify({
    _SYSTEMD_UNIT: unitName,
    __REALTIME_TIMESTAMP: String((1798288857 + seconds) * 1e6),
    __CURSOR: `c${seconds}`,
    MESSAGE: typeof message === 'string' ? message : JSON.stringify(message),
  });

test('erros registrados são agrupados por origem e código, sem o texto da mensagem', () => {
  const batch = { module: 'worker', operation: 'batch', code: 'ORA-12541' };
  const errors = logErrors(
    [
      line('salina-bi-worker.service', batch, 0),
      line('salina-bi-worker.service', { module: 'worker', status: 'success' }, 1),
      line('salina-bi-worker.service', batch, 60),
      line('salina-bi-web.service', { module: 'api', category: 'unexpected', code: 'P2025' }, 5),
      line('salina-bi-web.service', '⨯ TypeError: valor secreto do cliente', 6),
      line('salina-bi-deploy.service', 'ERRO nas linhas 90 ao publicar abc1234 (tentativa 1).', 7),
      line('salina-bi-deploy.service', 'Versão abc1234 no ar.', 8),
      JSON.stringify({
        _SYSTEMD_UNIT: 'init.scope',
        UNIT: 'salina-bi-web.service',
        __REALTIME_TIMESTAMP: '1798288866000000',
        __CURSOR: 'c9',
        MESSAGE: "salina-bi-web.service: Failed with result 'oom-kill'.",
      }),
      'linha quebrada',
    ].join('\n'),
  );
  assert.deepEqual(
    errors.map(({ id }) => id),
    ['c0', 'c60', 'c5', 'c6', 'c7', 'c9'],
  );
  assert.deepEqual(
    errors.map(({ source, code, at }) => [source, code, at.slice(11, 19)]),
    [
      ['worker', 'ORA-12541', '12:40:57'],
      ['worker', 'ORA-12541', '12:41:57'],
      ['web', 'P2025', '12:41:02'],
      ['web', 'TypeError', '12:41:03'],
      ['deploy', 'PUBLICACAO', '12:41:04'],
      ['web', 'oom-kill', '12:41:06'],
    ],
  );
  assert.equal(JSON.stringify(errors).includes('secreto'), false);
});

test('depois de um reinício da VM, a última execução vem do agendador', () => {
  const units = parseUnits(
    'Id=tarefa.service\nActiveState=inactive\nResult=success\nExecMainExitTimestamp=\n\nId=tarefa.timer\nActiveState=active\nNextElapseUSecRealtime=\nLastTriggerUSec=Sat 2026-12-26 04:00:00 UTC\n',
  );
  const { last, next } = taskOf(units, 'tarefa', 'Tarefa')!;
  assert.deepEqual([last, next], ['2026-12-26T04:00:00.000Z', null]);
});
