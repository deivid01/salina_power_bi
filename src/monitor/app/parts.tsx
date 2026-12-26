import { CircleCheck, CircleHelp, OctagonX, TriangleAlert } from 'lucide-react';
import type { Check, Level, ServiceState, Snapshot } from '../types';

export const levels = {
  ok: { icon: CircleCheck, chip: 'positive', name: 'Em ordem' },
  warning: { icon: TriangleAlert, chip: 'pending', name: 'Atenção' },
  critical: { icon: OctagonX, chip: 'negative', name: 'Crítico' },
  unknown: { icon: CircleHelp, chip: 'neutral', name: 'Sem medição' },
} as const;

export function LevelChip({ level, children }: { level: Level; children?: string }) {
  const { icon: Icon, chip, name } = levels[level];
  return (
    <span className={`chip ${chip}`}>
      <Icon size={14} aria-hidden />
      {children ?? name}
    </span>
  );
}

const states: Record<ServiceState, [Level, string]> = {
  running: ['ok', 'Em execução'],
  starting: ['warning', 'Iniciando'],
  stopped: ['critical', 'Parado'],
  failed: ['critical', 'Falhou'],
};
export function StateChip({ state }: { state: ServiceState }) {
  const [level, name] = states[state];
  return <LevelChip level={level}>{name}</LevelChip>;
}

const zone = { timeZone: 'America/Sao_Paulo' } as const;
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', zone);
export const moment = (iso: string) =>
  new Date(iso)
    .toLocaleString('pt-BR', {
      ...zone,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    .replace(', ', ' ');
export const date = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', zone);
// Os tempos usam o relógio da VM: o do computador de quem olha pode estar errado.
export const secondsSince = (iso: string, snapshot: Snapshot) =>
  (Date.parse(snapshot.at) - Date.parse(iso)) / 1000;
export const levelOf = (checks: Check[], id: string): Level =>
  checks.find((check) => check.id === id)?.level ?? 'unknown';

export const count = (value: number) => value.toLocaleString('pt-BR');
export const milliseconds = (value: number) => `${count(Math.max(1, Math.round(value)))} ms`;

export const Missing = () => <p className="no-value">O monitor não conseguiu medir agora.</p>;

export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="monitor-facts">
      {items.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value ?? <span className="no-value">Indisponível</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Meter({
  label,
  value,
  level,
  children,
}: {
  label: string;
  value: number | null;
  level: Level;
  children: React.ReactNode;
}) {
  const text = value === null ? null : `${Math.round(value)}%`;
  return (
    <div className="monitor-meter" data-level={level}>
      <div>
        <span>{label}</span>
        {level !== 'ok' && level !== 'unknown' && <LevelChip level={level} />}
      </div>
      <strong>{text ?? <span className="no-value">Medindo</span>}</strong>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value ?? 0)}
        aria-valuetext={text ?? 'Sem medição'}
      >
        <span style={{ width: `${Math.min(100, value ?? 0)}%` }} />
      </div>
      <small>{children}</small>
    </div>
  );
}
