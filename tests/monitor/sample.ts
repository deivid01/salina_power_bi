import type { Reading, Service } from '../../src/monitor/types';

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const service = (id: string, name: string, changes: Partial<Service> = {}): Service => ({
  id,
  name,
  state: 'running',
  since: '2026-12-24T13:05:03.000Z',
  memory: 134 * MB,
  cpu: 0.4,
  restarts: 0,
  local: true,
  ...changes,
});

// Leitura de um dia normal, com a ordem de grandeza da VM e sem dados reais do negócio.
export const sampleReading: Reading = {
  machine: {
    system: 'Ubuntu 24.04 LTS',
    kernel: '6.8.0-1-generic',
    cores: 4,
    uptime: 600000,
    cpu: 6.2,
    cpuAverage: 4.1,
    cpuWait: 0.1,
    load: [0.28, 0.17, 0.12],
    memory: { total: 3.78 * GB, available: 2.13 * GB },
    swap: { total: 1.86 * GB, free: 1.84 * GB },
    disks: [
      { mount: '/', total: 18 * GB, available: 5 * GB, used: 72 },
      { mount: '/boot', total: 1.8 * GB, available: 1.5 * GB, used: 13 },
    ],
    network: { received: 5400, sent: 2100 },
    storage: { read: 0, written: 41000 },
    rebootRequired: true,
  },
  services: [
    service('salina-bi-web.service', 'Painel do BI'),
    service('salina-bi-worker.service', 'Leitura do Solidus', { memory: 511 * MB, cpu: 1.1 }),
    service('salina-bi-monitor.service', 'Monitor de recursos', { memory: 92 * MB }),
    service('nginx.service', 'nginx (endereço e HTTPS)', { memory: 78 * MB, cpu: 0 }),
    service('postgresql@16-main.service', 'PostgreSQL', { memory: 407 * MB, cpu: 0.8 }),
  ],
  others: [
    service('exemplo-api.service', 'Outro sistema da VM', { memory: 60 * MB, cpu: 0 }),
    service('ssh.service', 'OpenBSD Secure Shell server', { local: false, memory: 9 * MB }),
  ],
  tasks: [
    {
      id: 'salina-bi-deploy',
      name: 'Publicação automática',
      scheduled: true,
      running: false,
      succeeded: true,
      last: '2026-12-26T12:41:10.000Z',
      next: null,
    },
    {
      id: 'salina-bi-backup',
      name: 'Backup do PostgreSQL',
      scheduled: true,
      running: false,
      succeeded: true,
      last: '2026-12-26T04:00:16.000Z',
      next: '2026-12-27T04:00:00.000Z',
    },
    {
      id: 'certbot',
      name: 'Renovação do certificado',
      scheduled: true,
      running: false,
      succeeded: true,
      last: '2026-12-26T07:58:42.000Z',
      next: '2026-12-26T18:01:19.000Z',
    },
  ],
  release: { current: '3b7e714', failed: null },
  web: { ok: true, latency: 12, error: null },
  https: { ok: true, latency: 31, error: null },
  certificate: { expires: '2027-03-24T13:16:00.000Z', days: 88 },
  postgres: {
    ok: true,
    latency: 4,
    error: null,
    details: {
      version: '16.1',
      started: '2026-12-25T06:15:49.000Z',
      limit: 100,
      used: 9,
      byService: [
        { name: 'Painel do BI', active: 0, idle: 3 },
        { name: 'Leitura do Solidus', active: 1, idle: 2 },
        { name: 'Monitor de recursos', active: 1, idle: 2 },
      ],
      size: 900 * MB,
      cacheHit: 98.5,
      deadlocks: 0,
      waiting: 0,
      longest: 0,
      tables: [
        { name: 'ProductDaily', size: 600 * MB, rows: 3500000 },
        { name: 'ProductMonth', size: 200 * MB, rows: 680000 },
      ],
    },
  },
  solidus: {
    workerReady: true,
    connection: 'connected',
    automatic: true,
    intervalMinutes: 2,
    last: '2026-12-26T12:40:42.000Z',
    duration: 0.41,
    averageDuration: 0.53,
    readings: 1500,
    failures: 12,
    lastFailure: { code: 'ORA-12541', at: '2026-12-26T05:37:17.000Z' },
    pending: 0,
    running: 0,
    sessions: 1,
  },
  errors: [{ source: 'worker', code: 'ORA-12541', count: 6, last: '2026-12-26T05:37:17.000Z' }],
};

// A mesma leitura, com a última consulta ao ERP há instantes.
export function freshReading(): Reading {
  const reading = structuredClone(sampleReading);
  reading.solidus!.last = new Date().toISOString();
  return reading;
}
