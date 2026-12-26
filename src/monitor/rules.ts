import { elapsed, shareUsed } from './format';
import type { Area, Check, Level, Reading, ServiceState } from './types';

/* Limites que definem quando algo pede atenção. Mudou o critério, muda só aqui. */
export const limits = {
  cpu: [85, 95],
  memoryAvailable: [15, 7],
  swap: [50, 90],
  disk: [80, 90],
  responseMs: 2000,
  databaseMs: 500,
  connections: [70, 90],
  querySeconds: 60,
  certificateDays: [20, 7],
  // Minutos sem leitura, ou esse número de intervalos, o que for maior.
  readingMinutes: [15, 30],
  readingIntervals: [3, 6],
} as const;

const above = (value: number, [warning, critical]: readonly number[]): Level =>
  value >= critical ? 'critical' : value >= warning ? 'warning' : 'ok';
const below = (value: number, [warning, critical]: readonly number[]): Level =>
  value <= critical ? 'critical' : value <= warning ? 'warning' : 'ok';
const number = (value: number, digits = 0) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const serviceDetail: Record<ServiceState, string> = {
  running: 'Em execução.',
  starting: 'Está iniciando ou reiniciando.',
  stopped: 'Está parado.',
  failed: 'Parou por falha.',
};
const errorNames: Record<string, string> = {
  ECONNREFUSED: 'recusou a conexão',
  ETIMEDOUT: 'não respondeu a tempo',
  TIMEOUT: 'não respondeu a tempo',
  CERT_HAS_EXPIRED: 'está com o certificado vencido',
};
const failure = (error: string | null) =>
  error ? (errorNames[error] ? `${errorNames[error]} (${error})` : `devolveu ${error}`) : '';

const solidusErrors: [RegExp, string][] = [
  [/^ORA-1254[13]$/, 'O servidor do Solidus respondeu, mas o banco não aceitava conexões'],
  [/^(ORA-(12170|12535|12609)|.*TIMEDOUT)$/, 'O servidor do Solidus não respondeu a tempo'],
  [/^ORA-125(05|14|18|28)$/, 'O banco do Solidus estava iniciando ou fora do ar'],
  [/^ORA-(01017|28000|28001)$/, 'O Solidus recusou o usuário ou a senha do BI'],
  [/^ORA-(03113|03114|03135)$/, 'A conexão com o Solidus caiu durante a leitura'],
];
export function solidusError(code: string) {
  const known = solidusErrors.find(([pattern]) => pattern.test(code));
  return known ? `${known[1]} (${code}).` : `O Solidus devolveu o erro ${code}.`;
}

export function readingLimits(intervalMinutes: number) {
  return limits.readingMinutes.map((value, i) =>
    Math.max(value, limits.readingIntervals[i] * intervalMinutes),
  );
}

export function evaluate(reading: Reading, now: number): Check[] {
  const checks: Check[] = [];
  const add = (area: Area, id: string, label: string, level: Level, detail: string) =>
    checks.push({ id, area, label, level, detail });
  const blind = (area: Area, id: string, label: string) =>
    add(area, id, label, 'unknown', 'O monitor não conseguiu medir agora.');

  const { machine, services, tasks, release, web, https, certificate, postgres, solidus } = reading;
  const publishing = !!tasks?.find((task) => task.id === 'salina-bi-deploy')?.running;
  const during = publishing
    ? ' Há uma publicação em andamento, que usa a VM por alguns minutos.'
    : '';

  if (services)
    for (const service of services)
      add(
        'services',
        service.id,
        service.name,
        service.state === 'running' ? 'ok' : service.state === 'starting' ? 'warning' : 'critical',
        serviceDetail[service.state],
      );
  else blind('services', 'services', 'Serviços do BI');

  for (const [id, label, endpoint] of [
    ['web', 'Resposta do painel', web],
    ['https', 'Endereço bi.salina.com.br', https],
  ] as const)
    if (!endpoint) blind('services', id, label);
    else if (!endpoint.ok)
      add('services', id, label, 'critical', `O endereço ${failure(endpoint.error)}.`);
    else {
      const slow = endpoint.latency! >= limits.responseMs;
      const time = `Respondeu em ${number(endpoint.latency!)} ms.`;
      add('services', id, label, slow ? 'warning' : 'ok', time);
    }

  if (certificate)
    add(
      'services',
      'certificate',
      'Certificado HTTPS',
      below(certificate.days, limits.certificateDays),
      certificate.days < 0
        ? 'Está vencido.'
        : `Vence em ${number(certificate.days)} ${certificate.days === 1 ? 'dia' : 'dias'}.`,
    );
  else if (https?.ok) blind('services', 'certificate', 'Certificado HTTPS');

  if (tasks)
    for (const task of tasks) {
      const failed = task.id === 'salina-bi-deploy' ? release?.failed : null;
      const detail = !task.scheduled
        ? 'O agendamento está desligado.'
        : failed
          ? `A publicação do commit ${failed.commit} falhou ${failed.attempts} ${failed.attempts === 1 ? 'vez' : 'vezes'}. A versão anterior continua no ar.`
          : task.running
            ? 'Em andamento.'
            : task.succeeded
              ? 'A última execução terminou sem erro.'
              : 'A última execução terminou com erro.';
      const fine = task.scheduled && !failed && (task.running || task.succeeded);
      add('services', task.id, task.name, fine ? 'ok' : 'warning', detail);
    }
  else blind('services', 'tasks', 'Tarefas agendadas');

  const databaseLabel = 'Conexão com o PostgreSQL';
  if (!postgres) blind('postgres', 'postgres', databaseLabel);
  else if (!postgres.ok)
    add('postgres', 'postgres', databaseLabel, 'critical', `O banco ${failure(postgres.error)}.`);
  else {
    const slow = postgres.latency! >= limits.databaseMs;
    const time = `Respondeu em ${number(postgres.latency!)} ms.`;
    add('postgres', 'postgres', databaseLabel, slow ? 'warning' : 'ok', time);
    const details = postgres.details;
    if (details) {
      const { used, limit, waiting, longest } = details;
      add(
        'postgres',
        'connections',
        'Conexões do PostgreSQL',
        above((used / limit) * 100, limits.connections),
        `${number(used)} de ${number(limit)} em uso.`,
      );
      const long = (longest ?? 0) >= limits.querySeconds;
      add(
        'postgres',
        'queries',
        'Consultas do BI',
        long || waiting ? 'warning' : 'ok',
        waiting
          ? `${number(waiting)} esperando a liberação de outra consulta.`
          : long
            ? `Há uma consulta em execução há ${number(longest!)} s.`
            : 'Nenhuma consulta presa ou demorada.',
      );
    } else blind('postgres', 'connections', 'Conexões do PostgreSQL');
  }

  if (!solidus) blind('solidus', 'solidus', 'Leitura do Solidus');
  else {
    const { automatic, connection, intervalMinutes, last, lastFailure, workerReady } = solidus;
    const minutes = last ? (now - Date.parse(last)) / 60000 : null;
    const age = minutes === null ? 'warning' : above(minutes, readingLimits(intervalMinutes));
    const late =
      minutes === null
        ? 'Nenhuma leitura automática registrada.'
        : `A última leitura terminou há ${elapsed(minutes * 60)}.`;
    const refused = connection === 'failed';
    const reason = refused && lastFailure ? solidusError(lastFailure.code) + ' ' : '';
    if (!workerReady)
      add(
        'solidus',
        'solidus',
        'Leitura do Solidus',
        'critical',
        `O processo de leitura não dá sinal. ${late}`,
      );
    else if (!automatic)
      add(
        'solidus',
        'solidus',
        'Leitura do Solidus',
        'warning',
        'A atualização automática está desligada na tela Integração.',
      );
    else
      add(
        'solidus',
        'solidus',
        'Leitura do Solidus',
        refused && age === 'ok' ? 'warning' : age,
        reason + late,
      );
  }

  if (!machine) blind('machine', 'machine', 'Recursos da VM');
  else {
    const { cpuAverage, memory, swap, disks } = machine;
    if (cpuAverage !== null) {
      const level = above(cpuAverage, limits.cpu);
      add(
        'machine',
        'cpu',
        'Processador da VM',
        // Compilar uma versão nova ocupa o processador por alguns minutos, e isso é esperado.
        publishing && level === 'critical' ? 'warning' : level,
        `${number(cpuAverage)}% de uso na média de 5 minutos.${level === 'ok' ? '' : during}`,
      );
    }
    const available = (memory.available / memory.total) * 100;
    const level = below(available, limits.memoryAvailable);
    add(
      'machine',
      'memory',
      'Memória da VM',
      level,
      `${number(available)}% disponível.${level === 'ok' ? '' : during}`,
    );
    if (swap.total) {
      const used = shareUsed(swap.total, swap.free);
      add(
        'machine',
        'swap',
        'Memória em disco (swap)',
        above(used, limits.swap),
        `${number(used)}% em uso.`,
      );
    }
    for (const disk of disks)
      add(
        'machine',
        'disk:' + disk.mount,
        `Disco ${disk.mount}`,
        above(disk.used, limits.disk),
        `${number(disk.used)}% em uso, com ${number(disk.available / 1024 ** 3, 1)} GB livres.`,
      );
  }
  return checks;
}

export function overall(checks: Check[]): Level {
  if (checks.some((check) => check.level === 'critical')) return 'critical';
  return checks.some((check) => check.level !== 'ok') ? 'warning' : 'ok';
}
