import { bytes, elapsed, percent, shareUsed } from '../format';
import { solidusError } from '../rules';
import type { Snapshot, Task } from '../types';
import {
  count,
  date,
  Facts,
  LevelChip,
  levelOf,
  Meter,
  milliseconds,
  Missing,
  moment,
  secondsSince,
  StateChip,
} from './parts';

type Props = { snapshot: Snapshot };

export function MachinePanel({ snapshot: { machine, checks } }: Props) {
  return (
    <section className="panel" aria-labelledby="machine-title">
      <div className="panel-heading">
        <div>
          <h2 id="machine-title">Máquina virtual</h2>
          {machine && (
            <p>
              {machine.system}, {machine.cores} núcleos, ligada há {elapsed(machine.uptime)}
            </p>
          )}
        </div>
      </div>
      {!machine ? (
        <Missing />
      ) : (
        <>
          <div className="monitor-meters">
            <Meter label="Processador" value={machine.cpu} level={levelOf(checks, 'cpu')}>
              {machine.cpuAverage === null
                ? 'A média de 5 minutos aparece em instantes'
                : `Média de 5 minutos: ${percent(machine.cpuAverage)}`}
            </Meter>
            <Meter
              label="Memória"
              value={shareUsed(machine.memory.total, machine.memory.available)}
              level={levelOf(checks, 'memory')}
            >
              {bytes(machine.memory.available)} disponíveis de {bytes(machine.memory.total)}
            </Meter>
            {machine.disks.map((disk) => (
              <Meter
                key={disk.mount}
                label={`Disco ${disk.mount}`}
                value={disk.used}
                level={levelOf(checks, 'disk:' + disk.mount)}
              >
                {bytes(disk.available)} livres de {bytes(disk.total)}
              </Meter>
            ))}
            {machine.swap.total > 0 && (
              <Meter
                label="Memória em disco (swap)"
                value={shareUsed(machine.swap.total, machine.swap.free)}
                level={levelOf(checks, 'swap')}
              >
                {bytes(machine.swap.free)} livres de {bytes(machine.swap.total)}
              </Meter>
            )}
          </div>
          <Facts
            items={[
              ['Rede recebida', machine.network && `${bytes(machine.network.received)}/s`],
              ['Rede enviada', machine.network && `${bytes(machine.network.sent)}/s`],
              ['Leitura do disco', machine.storage && `${bytes(machine.storage.read)}/s`],
              ['Gravação no disco', machine.storage && `${bytes(machine.storage.written)}/s`],
              [
                'Processador esperando o disco',
                machine.cpuWait === null ? null : percent(machine.cpuWait),
              ],
              [
                'Carga em 1, 5 e 15 min',
                machine.load
                  .map((value) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2 }))
                  .join(' / '),
              ],
              ['Kernel', machine.kernel],
              [
                'Reinício da VM',
                machine.rebootRequired
                  ? 'Pedido pelo Ubuntu, para concluir atualizações'
                  : 'Não é necessário',
              ],
            ]}
          />
        </>
      )}
    </section>
  );
}

const taskState = ({ scheduled, running, succeeded }: Task) =>
  !scheduled ? (
    <LevelChip level="warning">Desligada</LevelChip>
  ) : running ? (
    <LevelChip level="ok">Em andamento</LevelChip>
  ) : succeeded ? (
    <LevelChip level="ok">Concluída</LevelChip>
  ) : (
    <LevelChip level="warning">Falhou</LevelChip>
  );

export function ServicesPanel({ snapshot }: Props) {
  const { services, tasks, release, web, https, certificate, solidus } = snapshot;
  return (
    <section className="panel" aria-labelledby="services-title">
      <h2 id="services-title">Serviços do BI</h2>
      {services ? (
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
                <th scope="col">Reinícios por falha</th>
              </tr>
            </thead>
            <tbody>
              {services.map((service) => (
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
                  <td>{service.restarts ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Missing />
      )}
      <Facts
        items={[
          ['Resposta do painel', web && (web.ok ? milliseconds(web.latency!) : web.error)],
          [
            'Resposta de bi.salina.com.br',
            https && (https.ok ? milliseconds(https.latency!) : https.error),
          ],
          [
            'Certificado HTTPS',
            certificate &&
              `Vence em ${date(certificate.expires)} (${count(certificate.days)} dias)`,
          ],
          ['Versão publicada', release?.current],
          ['Sessões abertas no BI', solidus && count(solidus.sessions)],
        ]}
      />
      <h3>Tarefas agendadas</h3>
      {tasks ? (
        <div className="table-wrap">
          <table className="report-table">
            <thead>
              <tr>
                <th scope="col">Tarefa</th>
                <th scope="col" className="text-cell">
                  Estado
                </th>
                <th scope="col">Última execução</th>
                <th scope="col">Próxima execução</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id}>
                  <th scope="row">{task.name}</th>
                  <td className="text-cell">{taskState(task)}</td>
                  <td>{task.last ? moment(task.last) : '—'}</td>
                  <td>{task.next ? moment(task.next) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Missing />
      )}
    </section>
  );
}

export function PostgresPanel({ snapshot }: Props) {
  const { postgres, checks } = snapshot;
  const details = postgres?.details;
  return (
    <section className="panel" aria-labelledby="postgres-title">
      <div className="panel-heading">
        <div>
          <h2 id="postgres-title">PostgreSQL</h2>
          <p>Banco do BI, lido pelas telas</p>
        </div>
        <LevelChip level={levelOf(checks, 'postgres')}>
          {postgres ? (postgres.ok ? 'Conectado' : 'Sem conexão') : 'Sem medição'}
        </LevelChip>
      </div>
      {!details ? (
        postgres && !postgres.ok ? (
          <p>{checks.find((check) => check.id === 'postgres')?.detail}</p>
        ) : (
          <Missing />
        )
      ) : (
        <>
          <Meter
            label="Conexões em uso"
            value={(details.used / details.limit) * 100}
            level={levelOf(checks, 'connections')}
          >
            {count(details.used)} de {count(details.limit)}, somando todos os sistemas da VM
          </Meter>
          <Facts
            items={[
              ['Tempo de resposta', milliseconds(postgres.latency!)],
              ['No ar há', elapsed(secondsSince(details.started, snapshot))],
              ['Tamanho do banco', bytes(details.size)],
              ['Lido da memória', details.cacheHit === null ? null : percent(details.cacheHit)],
              ['Consultas esperando', count(details.waiting)],
              [
                'Consulta mais longa agora',
                details.longest === null ? 'Nenhuma em execução' : elapsed(details.longest),
              ],
              ['Bloqueios mútuos (deadlocks)', count(details.deadlocks)],
              ['Versão', details.version],
            ]}
          />
          <h3>Conexões do BI por serviço</h3>
          <div className="table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th scope="col">Serviço</th>
                  <th scope="col">Ativas</th>
                  <th scope="col">Ociosas</th>
                </tr>
              </thead>
              <tbody>
                {details.byService.map((service) => (
                  <tr key={service.name}>
                    <th scope="row">{service.name}</th>
                    <td>{count(service.active)}</td>
                    <td>{count(service.idle)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary>Maiores tabelas</summary>
            <div className="table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th scope="col">Tabela</th>
                    <th scope="col">Tamanho</th>
                    <th scope="col">Linhas (estimativa)</th>
                  </tr>
                </thead>
                <tbody>
                  {details.tables.map((table) => (
                    <tr key={table.name}>
                      <th scope="row">{table.name}</th>
                      <td>{bytes(table.size)}</td>
                      <td>{count(table.rows)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

const duration = (seconds: number) =>
  `${seconds.toLocaleString('pt-BR', { maximumFractionDigits: seconds < 10 ? 1 : 0 })} s`;
export function SolidusPanel({ snapshot }: Props) {
  const { solidus, checks } = snapshot;
  const check = checks.find((item) => item.id === 'solidus');
  return (
    <section className="panel" aria-labelledby="solidus-title">
      <div className="panel-heading">
        <div>
          <h2 id="solidus-title">Solidus (Oracle)</h2>
          <p>Avaliado pelas leituras do BI, sem abrir conexão nova no ERP</p>
        </div>
        <LevelChip level={check?.level ?? 'unknown'}>
          {!solidus || solidus.connection === 'unknown'
            ? 'Sem medição'
            : solidus.connection === 'connected'
              ? 'Conectado'
              : 'Sem conexão'}
        </LevelChip>
      </div>
      {!solidus ? (
        <Missing />
      ) : (
        <>
          {check && <p>{check.detail}</p>}
          <Facts
            items={[
              ['Última leitura de vendas', solidus.last && moment(solidus.last)],
              [
                'Atualização automática',
                solidus.automatic ? `A cada ${solidus.intervalMinutes} min` : 'Desligada',
              ],
              ['Duração da última', solidus.duration === null ? null : duration(solidus.duration)],
              [
                'Duração média em 24 h',
                solidus.averageDuration === null ? null : duration(solidus.averageDuration),
              ],
              ['Leituras em 24 h', count(solidus.readings)],
              ['Falhas em 24 h', count(solidus.failures)],
              ['Lotes na fila', count(solidus.pending)],
              ['Lotes em leitura', count(solidus.running)],
            ]}
          />
          {solidus.lastFailure && (
            <p className="source-note">
              Falha mais recente em {moment(solidus.lastFailure.at)}:{' '}
              {solidusError(solidus.lastFailure.code)}
            </p>
          )}
        </>
      )}
    </section>
  );
}
