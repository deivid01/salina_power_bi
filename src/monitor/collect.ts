import { execFile } from 'node:child_process';
import { readFile, readlink, statfs, access } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { cpus, release as kernelRelease } from 'node:os';
import { basename } from 'node:path';
import { promisify } from 'node:util';
import type { TLSSocket } from 'node:tls';
import { Client } from 'pg';
import { isWorkerReady, syncDefaults } from '@/domain/sync-jobs';
import { databaseUrl } from '@/server/config';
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
  unitCpu,
  type CpuTimes,
  type LogError,
} from './parse';
import type {
  Certificate,
  Endpoint,
  LoggedError,
  Machine,
  Postgres,
  Reading,
  Release,
  Service,
  Solidus,
  Task,
} from './types';

const run = promisify(execFile);
// O ambiente do serviço tem segredos; os comandos recebem só o necessário para rodar.
const env = { NODE_ENV: process.env.NODE_ENV, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', TZ: 'UTC' };
const command = (file: string, args: string[]) =>
  run(file, args, { timeout: 15000, maxBuffer: 32 * 1024 * 1024, env }).then(
    ({ stdout }) => stdout,
  );
const errorCode = (error: unknown) => {
  const { code, name } = error as { code?: string; name?: string };
  return code || name || 'ERRO';
};

function machineReader() {
  let previous: {
    at: number;
    cpu: CpuTimes;
    network: { received: number; sent: number };
    storage: { read: number; written: number };
  } | null = null;
  const recent: { at: number; busy: number }[] = [];
  return async (): Promise<Machine> => {
    const [stat, meminfo, network, storage, mounts, uptime, load, system] = await Promise.all(
      [
        '/proc/stat',
        '/proc/meminfo',
        '/proc/net/dev',
        '/proc/diskstats',
        '/proc/mounts',
        '/proc/uptime',
        '/proc/loadavg',
        '/etc/os-release',
      ].map((path) => readFile(path, 'utf8')),
    );
    const now = {
      at: performance.now(),
      cpu: parseCpu(stat),
      network: parseNetwork(network),
      storage: parseStorage(storage),
    };
    const seconds = previous ? (now.at - previous.at) / 1000 : 0;
    const usage = cpuUsage(previous?.cpu ?? null, now.cpu);
    if (usage) recent.push({ at: now.at, busy: usage.busy });
    while (recent.length && recent[0].at < now.at - 5 * 60000) recent.shift();
    const speed = (before: number | undefined, after: number) =>
      before === undefined ? null : rate(before, after, seconds);
    const received = speed(previous?.network.received, now.network.received);
    const sent = speed(previous?.network.sent, now.network.sent);
    const read = speed(previous?.storage.read, now.storage.read);
    const written = speed(previous?.storage.written, now.storage.written);
    previous = now;
    const disks = await Promise.all(
      parseDisks(mounts).map(async (mount) => {
        const { bsize, blocks, bfree, bavail } = await statfs(mount);
        const used = blocks - bfree;
        // Mesma conta do df: a reserva do root não entra no espaço que se pode usar.
        return {
          mount,
          total: blocks * bsize,
          available: bavail * bsize,
          used: (used / (used + bavail)) * 100,
        };
      }),
    );
    return {
      system: /^PRETTY_NAME="?([^"\n]+)/m.exec(system)?.[1] ?? 'Linux',
      kernel: kernelRelease(),
      cores: cpus().length,
      uptime: Number(uptime.split(' ')[0]),
      cpu: usage?.busy ?? null,
      cpuWait: usage?.wait ?? null,
      // Uma média de poucos segundos seria só um pico com outro nome.
      cpuAverage:
        recent.length >= 4
          ? recent.reduce((sum, item) => sum + item.busy, 0) / recent.length
          : null,
      load: load.split(' ').slice(0, 3).map(Number),
      ...parseMeminfo(meminfo),
      disks,
      network: received === null || sent === null ? null : { received, sent },
      storage: read === null || written === null ? null : { read, written },
      rebootRequired: await access('/run/reboot-required').then(
        () => true,
        () => false,
      ),
    };
  };
}

const biServices: [string | RegExp, string][] = [
  ['salina-bi-web.service', 'Painel do BI'],
  ['salina-bi-worker.service', 'Leitura do Solidus'],
  ['salina-bi-monitor.service', 'Monitor de recursos'],
  ['nginx.service', 'nginx (endereço e HTTPS)'],
  [/^postgresql@.+\.service$/, 'PostgreSQL'],
];
const matches = (pattern: string | RegExp, id: string) =>
  typeof pattern === 'string' ? pattern === id : pattern.test(id);
const properties = [
  'Id',
  'Description',
  'Type',
  'LoadState',
  'UnitFileState',
  'ActiveState',
  'SubState',
  'Result',
  'ConditionResult',
  'MemoryCurrent',
  'CPUUsageNSec',
  'NRestarts',
  'ActiveEnterTimestamp',
  'ExecMainExitTimestamp',
  'NextElapseUSecRealtime',
  'LastTriggerUSec',
  'FragmentPath',
];

function serviceReader() {
  let previous: { at: number; cpu: Map<string, number> } | null = null;
  const cores = cpus().length;
  return async (): Promise<{ services: Service[]; others: Service[]; tasks: Task[] }> => {
    const text = await command('systemctl', [
      'show',
      '*.service',
      'salina-bi-deploy.service',
      'salina-bi-backup.service',
      'certbot.service',
      'salina-bi-deploy.timer',
      'salina-bi-backup.timer',
      'certbot.timer',
      '--timestamp=unix',
      '--property=' + properties.join(','),
    ]);
    const units = [...new Map(parseUnits(text).map((unit) => [unit.Id, unit])).values()];
    const at = performance.now();
    const cpu = new Map(
      units.flatMap((unit) => {
        const value = unitCpu(unit);
        return value === null ? [] : [[unit.Id, value] as const];
      }),
    );
    const found = units.flatMap((unit) => {
      const before = previous?.cpu.get(unit.Id);
      const service = serviceOf(
        unit,
        before === undefined ? null : { cpu: before, seconds: (at - previous!.at) / 1000, cores },
      );
      return service && !/^salina-bi-(deploy|backup)\./.test(unit.Id) ? [service] : [];
    });
    previous = { at, cpu };
    const services = biServices.flatMap(([pattern, name]): Service[] => {
      const service = found.find(({ id }) => matches(pattern, id));
      if (service) return [{ ...service, name }];
      // Um serviço do BI que sumiu da lista está parado ou foi desinstalado.
      const id = typeof pattern === 'string' ? pattern : name;
      return [
        {
          id,
          name,
          state: 'stopped',
          since: null,
          memory: null,
          cpu: null,
          restarts: null,
          local: true,
        },
      ];
    });
    return {
      services,
      others: found.filter(({ id }) => !biServices.some(([pattern]) => matches(pattern, id))),
      tasks: [
        taskOf(units, 'salina-bi-deploy', 'Publicação automática'),
        taskOf(units, 'salina-bi-backup', 'Backup do PostgreSQL'),
        taskOf(units, 'certbot', 'Renovação do certificado'),
      ].filter((task) => task !== null),
    };
  };
}

async function readRelease(): Promise<Release> {
  const [current, failed] = await Promise.all([
    readlink('/opt/salina-bi/current').catch(() => null),
    readFile('/var/lib/salina-bi/failed', 'utf8').catch(() => ''),
  ]);
  const match = /^([0-9a-f]{40}) (\d+)/.exec(failed);
  return {
    current: current && basename(current).slice(0, 7),
    failed: match && { commit: match[1].slice(0, 7), attempts: Number(match[2]) },
  };
}

function request(options: https.RequestOptions & { secure: boolean }) {
  return new Promise<{ endpoint: Endpoint; expires: string | null }>((resolve) => {
    const started = performance.now();
    let expires: string | null = null;
    const finish = (error: string | null) =>
      resolve({
        endpoint: { ok: !error, latency: error ? null : performance.now() - started, error },
        expires,
      });
    const call = (options.secure ? https : http).get(
      { ...options, timeout: 5000, agent: false },
      (response) => {
        response.resume();
        const status = response.statusCode ?? 0;
        response.on('end', () => finish(status < 400 ? null : `HTTP ${status}`));
        response.on('error', (error) => finish(errorCode(error)));
      },
    );
    call.on('socket', (socket) =>
      socket.once('secureConnect', () => {
        expires = (socket as TLSSocket).getPeerCertificate().valid_to ?? null;
      }),
    );
    call.on('timeout', () => call.destroy(Object.assign(new Error(), { code: 'TIMEOUT' })));
    call.on('error', (error) => finish(errorCode(error)));
  });
}

const readWeb = async () =>
  (
    await request({
      secure: false,
      host: '127.0.0.1',
      port: process.env.PORT || 3010,
      path: '/api/ready',
    })
  ).endpoint;

// Passa pelo nginx local com o nome público: confere o repasse e o certificado que as pessoas recebem.
async function readHttps(): Promise<{ https: Endpoint | null; certificate: Certificate | null }> {
  const address = URL.parse(process.env.APP_URL ?? '');
  if (address?.protocol !== 'https:') return { https: null, certificate: null };
  const { endpoint, expires } = await request({
    secure: true,
    host: '127.0.0.1',
    port: address.port || 443,
    path: '/api/health',
    servername: address.hostname,
    headers: { Host: address.host },
  });
  return {
    https: endpoint,
    certificate: expires
      ? {
          expires: new Date(expires).toISOString(),
          days: Math.floor((Date.parse(expires) - Date.now()) / 86400000),
        }
      : null,
  };
}

const connectionNames: Record<string, string> = {
  'salina-bi-web': 'Painel do BI',
  'salina-bi-worker': 'Leitura do Solidus',
  'salina-bi-monitor': 'Monitor de recursos',
};
const iso = (value: Date | null) => value?.toISOString() ?? null;
const real = (value: string | number | null) => (value === null ? null : Number(value));

export async function readDatabase(): Promise<{ postgres: Postgres; solidus: Solidus | null }> {
  // Uma conexão nova a cada medição também testa se o banco ainda aceita conexões.
  const client = new Client({
    connectionString: databaseUrl(true),
    // O Prisma grava UTC em colunas sem fuso; nesta sessão, ::timestamptz as lê como UTC.
    options: '-c TimeZone=UTC',
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
    query_timeout: 6000,
  });
  client.on('error', () => {});
  const started = performance.now();
  try {
    await client.connect();
    await client.query('SELECT 1');
  } catch (error) {
    await client.end().catch(() => {});
    return {
      postgres: { ok: false, latency: null, error: errorCode(error), details: null },
      solidus: null,
    };
  }
  const latency = performance.now() - started;
  try {
    return {
      postgres: { ok: true, latency, error: null, details: await postgresDetails(client) },
      solidus: await readSolidus(client),
    };
  } catch (error) {
    logFailure('database', error);
    return { postgres: { ok: true, latency, error: null, details: null }, solidus: null };
  } finally {
    await client.end().catch(() => {});
  }
}

async function postgresDetails(client: Client): Promise<Postgres['details']> {
  const {
    rows: [row],
  } = await client.query(`
    SELECT current_setting('server_version') AS version, pg_postmaster_start_time() AS started,
      current_setting('max_connections')::int AS "limit",
      (SELECT count(*)::int FROM pg_stat_activity WHERE backend_type = 'client backend' OR backend_type IS NULL AND datname IS NOT NULL) AS used,
      pg_database_size(current_database())::float8 AS size,
      (SELECT blks_hit * 100.0 / nullif(blks_hit + blks_read, 0) FROM pg_stat_database WHERE datname = current_database())::float8 AS cache_hit,
      (SELECT deadlocks::int FROM pg_stat_database WHERE datname = current_database()) AS deadlocks,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock') AS waiting,
      (SELECT extract(epoch FROM max(now() - query_start))::float8 FROM pg_stat_activity
        WHERE datname = current_database() AND state <> 'idle' AND pid <> pg_backend_pid()) AS longest`);
  const connections = await client.query(`
    SELECT application_name AS name, count(*) FILTER (WHERE state <> 'idle')::int AS active,
      count(*) FILTER (WHERE state = 'idle')::int AS idle
    FROM pg_stat_activity WHERE datname = current_database() GROUP BY 1 ORDER BY count(*) DESC`);
  const tables = await client.query(`
    SELECT relname AS name, pg_total_relation_size(relid)::float8 AS size, n_live_tup::float8 AS rows
    FROM pg_stat_user_tables ORDER BY 2 DESC LIMIT 5`);
  const byService = new Map<string, { name: string; active: number; idle: number }>();
  for (const { name, active, idle } of connections.rows) {
    const label = connectionNames[name] ?? 'Outros';
    const total = byService.get(label) ?? { name: label, active: 0, idle: 0 };
    byService.set(label, { name: label, active: total.active + active, idle: total.idle + idle });
  }
  return {
    version: row.version.split(' ')[0],
    started: row.started.toISOString(),
    limit: row.limit,
    used: row.used,
    byService: [...byService.values()],
    size: row.size,
    cacheHit: real(row.cache_hit),
    deadlocks: row.deadlocks,
    waiting: row.waiting,
    longest: real(row.longest),
    tables: tables.rows,
  };
}

/* O Solidus é avaliado pelas leituras que o BI já faz. O monitor não abre conexão com o ERP. */
async function readSolidus(client: Client): Promise<Solidus> {
  const settings = await client.query(
    `SELECT key, value FROM "Setting" WHERE key IN ('sync', 'worker-heartbeat')`,
  );
  const valueOf = (key: string) => settings.rows.find((row) => row.key === key)?.value;
  const heartbeat = valueOf('worker-heartbeat') as
    { at?: string; connection?: Solidus['connection'] } | undefined;
  const sync = { ...syncDefaults, ...valueOf('sync') };
  const {
    rows: [row],
  } = await client.query(`
    WITH last AS (
      SELECT b."startedAt", b."finishedAt" FROM "SyncJob" j JOIN "SyncBatch" b ON b."jobId" = j.id
      WHERE j.dataset = 'sales' AND j.type = 'automatic' AND j.status = 'success'
        AND j."createdAt" > now() - interval '30 days'
      ORDER BY j."createdAt" DESC, b."finishedAt" DESC NULLS LAST LIMIT 1
    ), runs AS (
      SELECT count(*) FILTER (WHERE status = 'success')::int AS readings,
        count(*) FILTER (WHERE status = 'failed')::int AS failures,
        avg(extract(epoch FROM "finishedAt" - "startedAt")) FILTER (WHERE status = 'success')::float8 AS average
      FROM "SyncRun" WHERE "startedAt" > now() - interval '24 hours'
    ), failed AS (
      SELECT "errorCode" AS code, "startedAt" AS at FROM "SyncBatch"
      WHERE "errorCode" IS NOT NULL AND "startedAt" > now() - interval '24 hours'
      ORDER BY "startedAt" DESC LIMIT 1
    ), queue AS (
      SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
        count(*) FILTER (WHERE status = 'running')::int AS running
      FROM "SyncBatch" WHERE status IN ('pending', 'running')
    )
    SELECT (SELECT "finishedAt"::timestamptz FROM last) AS last,
      (SELECT extract(epoch FROM "finishedAt" - "startedAt") FROM last)::float8 AS duration,
      runs.*, queue.*, (SELECT code FROM failed) AS failed_code, (SELECT at::timestamptz FROM failed) AS failed_at,
      (SELECT count(*)::int FROM "Session" WHERE "expiresAt" > now()) AS sessions
    FROM runs, queue`);
  return {
    workerReady: isWorkerReady(heartbeat),
    connection: heartbeat?.connection ?? 'unknown',
    automatic: sync.enabled,
    intervalMinutes: sync.intervalMinutes,
    last: iso(row.last),
    duration: real(row.duration),
    averageDuration: real(row.average),
    readings: row.readings,
    failures: row.failures,
    lastFailure: row.failed_code ? { code: row.failed_code, at: iso(row.failed_at)! } : null,
    pending: row.pending,
    running: row.running,
    sessions: row.sessions,
  };
}

const loggedUnits = ['web', 'worker', 'monitor', 'deploy', 'backup'].flatMap((name) => [
  '-u',
  `salina-bi-${name}`,
]);
function errorReader() {
  let read = Date.now() - 86400000;
  let seen: LogError[] = [];
  return async (): Promise<LoggedError[]> => {
    const now = Date.now();
    const text = await command('journalctl', [
      ...loggedUnits,
      '--no-pager',
      '--output=json',
      '--output-fields=MESSAGE,_SYSTEMD_UNIT,UNIT',
      // Sem o filtro, as linhas de rotina da publicação seriam lidas inteiras a cada minuto.
      '--grep="code":|^ERRO |⨯|\\b[A-Z]\\w*Error\\b|Failed with result',
      '--case-sensitive=true',
      `--since=@${Math.floor(read / 1000)}`,
    ]).catch((error) => {
      // O journalctl termina com 1 quando nenhuma linha casa com o filtro.
      if ((error as { code?: number }).code === 1) return '';
      throw error;
    });
    // As consultas se sobrepõem em alguns segundos para não perder linhas gravadas com atraso.
    read = now - 5000;
    const oldest = new Date(now - 86400000).toISOString();
    seen = [
      ...new Map([...seen, ...logErrors(text)].map((entry) => [entry.id, entry])).values(),
    ].filter(({ at }) => at >= oldest);
    const groups = new Map<string, LoggedError>();
    for (const { source, code, at } of seen) {
      const group = groups.get(source + code) ?? { source, code, count: 0, last: at };
      groups.set(source + code, {
        ...group,
        count: group.count + 1,
        last: at > group.last ? at : group.last,
      });
    }
    return [...groups.values()].sort((a, b) => b.last.localeCompare(a.last)).slice(0, 20);
  };
}

export function logFailure(operation: string, error: unknown) {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      module: 'monitor',
      operation,
      code: errorCode(error),
    }),
  );
}

const nothing: Reading = {
  machine: null,
  services: null,
  others: null,
  tasks: null,
  release: null,
  web: null,
  https: null,
  certificate: null,
  postgres: null,
  solidus: null,
  errors: null,
};
/* Cada parte tem seu ritmo e sua falha: se uma medição não funciona, as outras continuam. */
export function createCollector() {
  const readMachine = machineReader();
  const readServices = serviceReader();
  const readErrors = errorReader();
  const parts: {
    every: number;
    read: () => Promise<Partial<Reading>>;
    empty: (keyof Reading)[];
  }[] = [
    { every: 1, read: async () => ({ machine: await readMachine() }), empty: ['machine'] },
    { every: 1, read: async () => ({ web: await readWeb() }), empty: ['web'] },
    { every: 1, read: readDatabase, empty: ['postgres', 'solidus'] },
    { every: 1, read: readServices, empty: ['services', 'others', 'tasks'] },
    { every: 1, read: async () => ({ release: await readRelease() }), empty: ['release'] },
    { every: 4, read: readHttps, empty: ['https', 'certificate'] },
    { every: 4, read: async () => ({ errors: await readErrors() }), empty: ['errors'] },
  ];
  let round = 0;
  let latest = nothing;
  return async (): Promise<Reading> => {
    const due = parts.filter(({ every }) => round % every === 0);
    round++;
    const results = await Promise.all(
      due.map(({ read, empty }) =>
        read().catch((error) => {
          logFailure('collect:' + empty[0], error);
          return Object.fromEntries(empty.map((name) => [name, null]));
        }),
      ),
    );
    latest = Object.assign({}, latest, ...results);
    return latest;
  };
}
