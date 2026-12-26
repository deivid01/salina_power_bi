import type { Service, Task } from './types';

/* Interpreta o texto de /proc, systemctl e journalctl. Não lê nada: quem coleta é collect.ts. */

export type CpuTimes = { total: number; idle: number; wait: number };
export function parseCpu(stat: string): CpuTimes {
  // Os campos guest já estão somados em user e nice.
  const values = stat.split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number);
  return { total: values.reduce((a, b) => a + b, 0), idle: values[3], wait: values[4] };
}
export function cpuUsage(before: CpuTimes | null, after: CpuTimes) {
  const total = before ? after.total - before.total : 0;
  if (!before || total <= 0) return null;
  const share = (value: number) => Math.min(100, Math.max(0, (value / total) * 100));
  const wait = after.wait - before.wait;
  return { busy: share(total - (after.idle - before.idle) - wait), wait: share(wait) };
}

export function parseMeminfo(text: string) {
  const bytes = (name: string) =>
    Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(text)?.[1] ?? NaN) * 1024;
  return {
    memory: { total: bytes('MemTotal'), available: bytes('MemAvailable') },
    swap: { total: bytes('SwapTotal'), free: bytes('SwapFree') },
  };
}

export function parseNetwork(text: string) {
  let received = 0;
  let sent = 0;
  for (const line of text.split('\n')) {
    const match = /^\s*(\S+):\s*(.+)$/.exec(line);
    if (!match || match[1] === 'lo') continue;
    const values = match[2].trim().split(/\s+/).map(Number);
    received += values[0];
    sent += values[8];
  }
  return { received, sent };
}

const physicalDisk = /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+)$/;
export function parseStorage(text: string) {
  let read = 0;
  let written = 0;
  for (const line of text.split('\n')) {
    const values = line.trim().split(/\s+/);
    if (!physicalDisk.test(values[2])) continue;
    // O kernel conta setores de 512 bytes, qualquer que seja o disco.
    read += Number(values[5]) * 512;
    written += Number(values[9]) * 512;
  }
  return { read, written };
}

export const rate = (before: number, after: number, seconds: number) =>
  seconds > 0 && after >= before ? (after - before) / seconds : null;

export function parseDisks(mounts: string) {
  const seen = new Set<string>();
  return mounts.split('\n').flatMap((line) => {
    const [device, mount, type] = line.split(' ');
    if (!device?.startsWith('/dev/') || type === 'squashfs' || seen.has(device)) return [];
    seen.add(device);
    return [mount];
  });
}

export type Unit = Record<string, string>;
export const parseUnits = (text: string): Unit[] =>
  text
    .split(/\n\s*\n/)
    .map((block) =>
      Object.fromEntries(
        block
          .split('\n')
          .filter((line) => line.includes('='))
          .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
      ),
    )
    .filter((unit) => unit.Id);

// `systemctl --timestamp=unix` escreve @segundos; vazio ou @0 significa que nunca aconteceu.
const instant = (value: string | undefined) => {
  const seconds = Number(/^@(\d+)$/.exec(value ?? '')?.[1] ?? 0);
  return seconds ? new Date(seconds * 1000).toISOString() : null;
};
// Nos agendadores, o systemd ignora --timestamp=unix e escreve "Sun 2026-12-27 04:00:00 UTC".
const written = (value: string | undefined) => {
  const match = /^\w{3} (\S+) (\S+) UTC$/.exec(value ?? '');
  return match && new Date(`${match[1]}T${match[2]}Z`).toISOString();
};
// Sem contabilidade, o systemd devolve "[not set]" ou o maior inteiro de 64 bits.
const counter = (value: string | undefined) =>
  /^\d+$/.test(value ?? '') && Number(value) < 2 ** 63 ? Number(value) : null;

export const unitCpu = (unit: Unit) => counter(unit.CPUUsageNSec);
export function serviceOf(
  unit: Unit,
  previous: { cpu: number; seconds: number; cores: number } | null,
): Service | null {
  if (unit.LoadState !== 'loaded') return null;
  const { ActiveState: active, SubState: sub } = unit;
  // Um serviço habilitado e parado é problema, a menos que rode uma vez só ou não se aplique aqui.
  const expected =
    /^enabled/.test(unit.UnitFileState) && unit.Type !== 'oneshot' && unit.ConditionResult !== 'no';
  const state =
    active === 'failed'
      ? 'failed'
      : active === 'activating' && unit.Type !== 'oneshot'
        ? 'starting'
        : active === 'active' && ['running', 'reloading'].includes(sub)
          ? 'running'
          : ['inactive', 'deactivating'].includes(active) && expected
            ? 'stopped'
            : null;
  if (!state) return null;
  const cpu = unitCpu(unit);
  const used = previous && cpu !== null ? rate(previous.cpu, cpu, previous.seconds) : null;
  return {
    id: unit.Id,
    name: unit.Description || unit.Id,
    state,
    since: instant(unit.ActiveEnterTimestamp),
    memory: counter(unit.MemoryCurrent),
    cpu: used === null ? null : (used / 1e9 / previous!.cores) * 100,
    restarts: counter(unit.NRestarts),
    local: unit.FragmentPath?.startsWith('/etc/systemd/') ?? false,
  };
}

export function taskOf(units: Unit[], id: string, name: string): Task | null {
  const timer = units.find((unit) => unit.Id === id + '.timer');
  const service = units.find((unit) => unit.Id === id + '.service');
  if (!timer || !service) return null;
  return {
    id,
    name,
    scheduled: timer.ActiveState === 'active',
    running: ['activating', 'active'].includes(service.ActiveState),
    succeeded: service.Result === 'success',
    // O serviço perde a data quando a VM reinicia; o agendador a guarda em disco.
    last: instant(service.ExecMainExitTimestamp) ?? written(timer.LastTriggerUSec),
    next: written(timer.NextElapseUSecRealtime),
  };
}

export type LogError = { id: string; source: string; code: string; at: string };
/* Só a origem e o código seguem adiante: o texto da mensagem pode trazer dados do negócio. */
export function logErrors(text: string) {
  const errors: LogError[] = [];
  for (const line of text.split('\n')) {
    let entry: Record<string, string>;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof entry.MESSAGE !== 'string') continue;
    const code = errorCode(entry.MESSAGE);
    if (!code) continue;
    const unit = entry.UNIT ?? entry._SYSTEMD_UNIT ?? '';
    errors.push({
      id: entry.__CURSOR,
      source: unit.replace(/^salina-bi-/, '').replace(/\.service$/, ''),
      code,
      at: new Date(Number(entry.__REALTIME_TIMESTAMP) / 1000).toISOString(),
    });
  }
  return errors;
}
function errorCode(message: string) {
  if (message.startsWith('{')) {
    try {
      const { code } = JSON.parse(message);
      return typeof code === 'string' ? code.slice(0, 60) : null;
    } catch {
      return null;
    }
  }
  if (message.startsWith('ERRO ')) return 'PUBLICACAO';
  const result = /Failed with result '([\w-]+)'/.exec(message)?.[1];
  if (result) return result;
  return /\b([A-Z]\w*Error)\b/.exec(message)?.[1] ?? (message.startsWith('⨯') ? 'ERRO' : null);
}
