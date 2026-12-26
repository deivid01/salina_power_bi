import type { Check, Snapshot } from '../types';
import { elapsed } from '../format';
import { HistoryPanel } from './history-panel';
import { IncidentsPanel, ErrorsPanel, OthersPanel } from './records';
import { MachinePanel, PostgresPanel, ServicesPanel, SolidusPanel } from './panels';
import { clock, LevelChip, levels } from './parts';
import type { Status } from './use-status';

const headlines = {
  ok: 'Tudo em ordem',
  warning: 'Há pontos de atenção',
  critical: 'Há um problema crítico',
  unknown: 'Sem medição',
};
const order = { critical: 0, warning: 1, unknown: 2, ok: 3 };

function Summary({ snapshot: { at, level, checks } }: { snapshot: Snapshot }) {
  const Icon = levels[level].icon;
  const attention = checks
    .filter((check) => check.level !== 'ok')
    .sort((a, b) => order[a.level] - order[b.level]);
  return (
    <section className="panel monitor-summary" data-level={level} aria-labelledby="summary-title">
      <div className="monitor-headline">
        <Icon size={30} aria-hidden />
        <div>
          <h2 id="summary-title" role="status">
            {headlines[level]}
          </h2>
          <p>
            {checks.length} verificações feitas às {clock(at)}
          </p>
        </div>
      </div>
      {attention.length > 0 && (
        <ul>
          {attention.map((check: Check) => (
            <li key={check.id}>
              <LevelChip level={check.level} />
              <span>
                <strong>{check.label}:</strong> {check.detail}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Dashboard({ status, offline }: { status: Status; offline: string | null }) {
  const { snapshot, age } = status;
  // Uma medição leva poucos segundos; um minuto de atraso indica que o monitor travou.
  const stuck = age > 60;
  return (
    <div className="module-content">
      {(offline || stuck) && (
        <p className="error-message" role="alert">
          {offline ?? `O monitor está sem medir há ${elapsed(age)}.`} Os dados abaixo são de{' '}
          {clock(snapshot.at)}.
        </p>
      )}
      <Summary snapshot={snapshot} />
      <MachinePanel snapshot={snapshot} />
      <ServicesPanel snapshot={snapshot} />
      <div className="monitor-pair">
        <PostgresPanel snapshot={snapshot} />
        <SolidusPanel snapshot={snapshot} />
      </div>
      <HistoryPanel />
      <div className="monitor-pair">
        <IncidentsPanel snapshot={snapshot} />
        <ErrorsPanel snapshot={snapshot} />
      </div>
      <OthersPanel snapshot={snapshot} />
    </div>
  );
}
