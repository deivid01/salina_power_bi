export type Level = 'ok' | 'warning' | 'critical' | 'unknown';
export type Area = 'services' | 'postgres' | 'solidus' | 'machine';
// `since` e `detail` explicam o estado; só entram na lista de atenção os que não estão em ordem.
export type Check = { id: string; area: Area; label: string; level: Level; detail: string };

export type Machine = {
  system: string;
  kernel: string;
  cores: number;
  uptime: number;
  // Percentuais do processador inteiro; nulos até haver duas amostras.
  cpu: number | null;
  cpuAverage: number | null;
  cpuWait: number | null;
  load: number[];
  memory: { total: number; available: number };
  swap: { total: number; free: number };
  disks: { mount: string; total: number; available: number; used: number }[];
  // Bytes por segundo.
  network: { received: number; sent: number } | null;
  storage: { read: number; written: number } | null;
  rebootRequired: boolean;
};

export type ServiceState = 'running' | 'starting' | 'stopped' | 'failed';
export type Service = {
  id: string;
  name: string;
  state: ServiceState;
  since: string | null;
  memory: number | null;
  cpu: number | null;
  restarts: number | null;
  // Instalado neste servidor, e não pelo sistema operacional.
  local: boolean;
};
// Tarefa agendada: fica parada entre uma execução e outra.
export type Task = {
  id: string;
  name: string;
  scheduled: boolean;
  running: boolean;
  succeeded: boolean;
  last: string | null;
  next: string | null;
};
export type Release = {
  current: string | null;
  failed: { commit: string; attempts: number } | null;
};

export type Endpoint = { ok: boolean; latency: number | null; error: string | null };
export type Certificate = { expires: string; days: number };

export type Postgres = {
  ok: boolean;
  latency: number | null;
  error: string | null;
  details: {
    version: string;
    started: string;
    limit: number;
    used: number;
    byService: { name: string; active: number; idle: number }[];
    size: number;
    cacheHit: number | null;
    deadlocks: number;
    waiting: number;
    longest: number | null;
    tables: { name: string; size: number; rows: number }[];
  } | null;
};

export type Solidus = {
  workerReady: boolean;
  connection: 'connected' | 'failed' | 'unknown';
  automatic: boolean;
  intervalMinutes: number;
  last: string | null;
  duration: number | null;
  averageDuration: number | null;
  readings: number;
  failures: number;
  lastFailure: { code: string; at: string } | null;
  pending: number;
  running: number;
  sessions: number;
};

export type LoggedError = { source: string; code: string; count: number; last: string };
export type Incident = {
  id: string;
  label: string;
  level: Level;
  detail: string;
  start: string;
  end: string | null;
};

// Uma medição que falha fica nula: a tela mostra "Indisponível", nunca zero.
export type Reading = {
  machine: Machine | null;
  services: Service[] | null;
  others: Service[] | null;
  tasks: Task[] | null;
  release: Release | null;
  web: Endpoint | null;
  https: Endpoint | null;
  certificate: Certificate | null;
  postgres: Postgres | null;
  solidus: Solidus | null;
  errors: LoggedError[] | null;
};
export type Snapshot = Reading & {
  at: string;
  level: Level;
  checks: Check[];
  incidents: Incident[];
};

export const metricNames = [
  'cpu',
  'memory',
  'disk',
  'received',
  'sent',
  'web',
  'postgres',
  'connections',
  'solidus',
] as const;
export type MetricName = (typeof metricNames)[number];
export type Point = { t: number } & Partial<Record<MetricName, number>>;
export type Range = '1h' | '24h' | '7d';
export type Series = { labels: string[]; values: Record<MetricName, (string | null)[]> };
