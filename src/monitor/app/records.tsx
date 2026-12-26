import { CircleCheck } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { bytes, elapsed, percent } from '../format';
import { solidusError } from '../rules';
import type { Snapshot } from '../types';
import { count, LevelChip, Missing, moment, secondsSince, StateChip } from './parts';

type Props = { snapshot: Snapshot };

export function IncidentsPanel({ snapshot }: Props) {
  const { incidents } = snapshot;
  return (
    <section className="panel" aria-labelledby="incidents-title">
      <div className="panel-heading">
        <div>
          <h2 id="incidents-title">Ocorrências</h2>
          <p>O que saiu do normal, com início e duração</p>
        </div>
      </div>
      {incidents.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Nenhuma ocorrência registrada" />
      ) : (
        <div className="table-wrap monitor-list">
          <table className="report-table">
            <thead>
              <tr>
                <th scope="col">Ocorrência</th>
                <th scope="col" className="text-cell">
                  Nível
                </th>
                <th scope="col">Início</th>
                <th scope="col">Duração</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((incident) => (
                <tr key={incident.id + incident.start}>
                  <th scope="row">
                    {incident.label}
                    <small>{incident.detail}</small>
                  </th>
                  <td className="text-cell">
                    <LevelChip level={incident.level} />
                  </td>
                  <td>{moment(incident.start)}</td>
                  <td>
                    {elapsed(
                      incident.end
                        ? (Date.parse(incident.end) - Date.parse(incident.start)) / 1000
                        : secondsSince(incident.start, snapshot),
                    )}
                    {!incident.end && <small>Em aberto</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const sources: Record<string, string> = {
  web: 'Painel do BI',
  worker: 'Leitura do Solidus',
  monitor: 'Monitor de recursos',
  deploy: 'Publicação automática',
  backup: 'Backup do PostgreSQL',
};
export function ErrorsPanel({ snapshot: { errors } }: Props) {
  return (
    <section className="panel" aria-labelledby="errors-title">
      <div className="panel-heading">
        <div>
          <h2 id="errors-title">Erros nos registros</h2>
          <p>Últimas 24 horas dos serviços do BI</p>
        </div>
      </div>
      {!errors ? (
        <Missing />
      ) : errors.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Nenhum erro nas últimas 24 horas" />
      ) : (
        <div className="table-wrap monitor-list">
          <table className="report-table">
            <thead>
              <tr>
                <th scope="col">Origem</th>
                <th scope="col" className="text-cell">
                  Código
                </th>
                <th scope="col">Registros</th>
                <th scope="col">Último</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((error) => (
                <tr key={error.source + error.code}>
                  <th scope="row">
                    {sources[error.source] ?? error.source}
                    {error.code.startsWith('ORA-') && <small>{solidusError(error.code)}</small>}
                  </th>
                  <td className="text-cell">
                    <code>{error.code}</code>
                  </td>
                  <td>{count(error.count)}</td>
                  <td>{moment(error.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function OthersPanel({ snapshot }: Props) {
  const { others } = snapshot;
  if (!others) return null;
  const failed = others.filter(({ state }) => state === 'failed').length;
  const sorted = [...others].sort(
    (a, b) =>
      Number(b.state === 'failed') - Number(a.state === 'failed') ||
      Number(b.local) - Number(a.local) ||
      (b.memory ?? 0) - (a.memory ?? 0),
  );
  return (
    <details className="panel">
      <summary>
        Outros serviços da VM ({others.length}
        {failed > 0 && `, ${failed} com falha`})
      </summary>
      <p className="muted">
        Dividem a máquina com o BI. Uma falha aqui não muda o estado geral mostrado no topo.
      </p>
      <div className="table-wrap">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">Serviço</th>
              <th scope="col" className="text-cell">
                Estado
              </th>
              <th scope="col">No ar há</th>
              <th scope="col">Memória</th>
              <th scope="col">Processador</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((service) => (
              <tr key={service.id}>
                <th scope="row">
                  {service.name}
                  <small>{service.id.replace('.service', '')}</small>
                </th>
                <td className="text-cell">
                  <StateChip state={service.state} />
                </td>
                <td>
                  {service.since && service.state === 'running'
                    ? elapsed(secondsSince(service.since, snapshot))
                    : '—'}
                </td>
                <td>{service.memory === null ? '—' : bytes(service.memory)}</td>
                <td>{service.cpu === null ? '—' : percent(service.cpu)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
