'use client';
import { useEffect, useState } from 'react';
import { api, timestamp } from './api';
import { Notice } from './ui/feedback';
import { Button } from './ui/button';
import { DataTable } from './data-table';
import type { Me } from './types';
import Link from 'next/link';
import { brazilianDay, dateRange } from './report-filters';
const situations: Record<string, [string, string]> = {
  success: ['Concluída', 'positive'],
  running: ['Em andamento', 'pending'],
  queued: ['Na fila', 'neutral'],
  failed: ['Falhou', 'negative'],
  interrupted: ['Interrompida', 'negative'],
  cancelled: ['Cancelada', 'neutral'],
};
function Situation({ value }: { value: string }) {
  const [label, tone] = situations[value] ?? [value, 'neutral'];
  return <span className={`chip ${tone}`}>{label}</span>;
}
type Interval = 'inventoryMinutes' | 'financeMinutes' | 'accountingMinutes';
const datasetNames: Record<string, string> = {
  sales: 'Vendas',
  losses: 'Quebras',
  inventory: 'Estoque e CMV',
  finance: 'Títulos a pagar e a receber',
  accounting: 'Saldos contábeis',
};
const intervals: { key: Interval; label: string; min: number; max: number }[] = [
  { key: 'inventoryMinutes', label: 'Estoque e CMV (minutos)', min: 60, max: 1440 },
  { key: 'financeMinutes', label: 'Títulos (minutos)', min: 15, max: 1440 },
  { key: 'accountingMinutes', label: 'Contabilidade (minutos)', min: 60, max: 10080 },
];
type Batch = {
  id: string;
  startDate: string;
  endDate: string;
  storeIds: number[];
  status: string;
  attempts: number;
  completedUnits: number;
  errorCode: string | null;
};
type Job = {
  id: string;
  type: string;
  dataset: string;
  startDate: string;
  endDate: string;
  storeIds: number[];
  status: string;
  createdAt: string;
  batches: Batch[];
};
type State = {
  coverage: {
    complete: boolean;
    missingCount: number;
    missing: { date: string; storeId: number }[];
    oldestUpdate: string | null;
    lastCompleteExtraction: string | null;
    stale: boolean;
  };
  hotCurrent: boolean;
  history: {
    start: string;
    end: string;
    salesDays: number;
    commercialDays: number;
    lossDays: number;
    expected: number;
  };
  jobs: Job[];
  lastSuccess: string | null;
  worker: { ready: boolean; connection?: string; connectionAt?: string; at?: string };
  settings: Record<Interval, number> & { enabled: boolean; intervalMinutes: number };
  monthly: {
    dataset: 'inventory' | 'finance' | 'accounting';
    expected: number;
    covered: number;
    through: string | null;
    completedAt: string | null;
  }[];
  runs: {
    id: string;
    status: string;
    rowCount: number;
    errorCode: string | null;
    startedAt: string;
  }[];
};
export function IntegrationPanel({
  me,
  start,
  end,
  store,
  section,
}: {
  me: Me;
  start: string;
  end: string;
  store: string;
  section: string;
}) {
  const [state, setState] = useState<State | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [from, setFrom] = useState(start),
    [to, setTo] = useState(end),
    [enabled, setEnabled] = useState(false),
    [minutes, setMinutes] = useState(2),
    [schedules, setSchedules] = useState<Partial<Record<Interval, number>>>({});
  const params = new URLSearchParams({
    start,
    end,
    ...(store ? { store } : {}),
    ...(section ? { section } : {}),
  }).toString();
  const selectedStores = store ? store.split(',').map(Number) : me.stores.map((s) => s.id);
  const load = async () => {
    const data = await api<State>('/api/integration?' + params);
    setState(data);
    return data;
  };
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const data = await api<State>('/api/integration?' + params);
        if (active) setState(data);
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    };
    void api<State>('/api/integration?' + params)
      .then((data) => {
        if (active) {
          setState(data);
          setEnabled(data.settings.enabled);
          setMinutes(data.settings.intervalMinutes);
          setSchedules(Object.fromEntries(intervals.map(({ key }) => [key, data.settings[key]])));
        }
      })
      .catch((e) => setError(e.message));
    const timer = setInterval(() => void refresh(), 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [params]);
  async function enqueue(body: unknown) {
    try {
      setBusy(true);
      setError('');
      setNotice('');
      const job = await api<Job>('/api/integration', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setNotice(
        job.status === 'success'
          ? 'O período já possui cobertura.'
          : 'Atualização adicionada à fila.',
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const current =
    state?.jobs.find((j) => j.type !== 'automatic' && j.status === 'running') ??
    state?.jobs.find((j) => j.type !== 'automatic' && j.status === 'queued');
  const label = state?.coverage.complete ? 'Cobertura completa' : 'Cobertura incompleta';
  return (
    <>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {notice && <Notice onClose={() => setNotice('')}>{notice}</Notice>}
      <section className="panel sync-overview">
        <div className="span-all">
          <h2>Sincronização com Solidus</h2>
          <dl className="report-facts sync-cards">
            <div>
              <dt>Conexão com o ERP</dt>
              <dd>
                <span
                  className={`status-dot ${{ connected: 'ok', failed: 'bad' }[state?.worker.connection ?? ''] ?? ''}`}
                  aria-hidden
                />
                {state?.worker.connection === 'connected'
                  ? 'Confirmada'
                  : state?.worker.connection === 'failed'
                    ? 'Falhou'
                    : 'Aguardando'}
              </dd>
            </div>
            <div>
              <dt>Atualização automática</dt>
              <dd>
                <span
                  className={`status-dot ${state?.settings.enabled ? (state.worker.ready ? 'ok' : 'bad') : 'stale'}`}
                  aria-hidden
                />
                {state?.settings.enabled
                  ? state.worker.ready
                    ? 'Ativa'
                    : 'Processamento parado'
                  : 'Pausada'}
              </dd>
            </div>
            <div>
              <dt>Última atualização concluída</dt>
              <dd>{timestamp(state?.lastSuccess)}</dd>
            </div>
          </dl>
          {state?.history && (
            <details>
              <summary>Cobertura histórica</summary>
              <p>{dateRange(state.history.start, state.history.end)} · dias lidos por loja</p>
              <ul>
                <li>
                  Vendas {state.history.salesDays}/{state.history.expected}
                </li>
                <li>
                  Dados comerciais {state.history.commercialDays}/{state.history.expected}
                </li>
                <li>
                  Quebras {state.history.lossDays}/{state.history.expected}
                </li>
              </ul>
              <p>Meses por conjunto</p>
              <ul>
                {state.monthly.map((row) => (
                  <li key={row.dataset}>
                    {datasetNames[row.dataset]} {row.covered}/{row.expected} ·{' '}
                    {row.through
                      ? `mês atual até ${row.through.split('-').reverse().join('/')}`
                      : 'mês atual pendente'}{' '}
                    · {timestamp(row.completedAt)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        {current && (
          <div className="sync-progress">
            <progress
              aria-label="Lotes de histórico concluídos"
              max={Math.max(current.batches.length, 1)}
              value={current.batches.filter((b) => b.status === 'success').length}
            />
            <span>
              {datasetNames[current.dataset] ?? current.dataset} ·{' '}
              {current.batches.filter((b) => b.status === 'success').length} de{' '}
              {current.batches.length} partes concluídas
            </span>
          </div>
        )}
      </section>
      <details className="panel">
        <summary>Configurações avançadas</summary>
        <section className="panel sync-overview">
          <div>
            <h2>{label}</h2>
            <p>
              {dateRange(start, end)} · Lojas {selectedStores.join(', ')}
            </p>
            <p>
              {state?.coverage.missingCount ?? '…'} leituras de dia e loja ainda não concluídas.
            </p>
            <p>
              Última extração completa do recorte:{' '}
              {state?.coverage.lastCompleteExtraction
                ? timestamp(state.coverage.lastCompleteExtraction)
                : 'Ainda não concluída'}
            </p>
            <small>
              Leitura mais antiga do recorte: {timestamp(state?.coverage.oldestUpdate)} ·{' '}
              {state?.coverage.stale ? 'Leitura antiga ou não verificada' : 'Leitura recente'}
            </small>
            <p>Última execução concluída (qualquer período): {timestamp(state?.lastSuccess)}</p>
            <p>
              Resultado da última execução:{' '}
              {state?.runs[0]
                ? (situations[state.runs[0].status]?.[0] ?? state.runs[0].status)
                : 'Nenhuma execução'}
            </p>
            <small>
              Última verificação do ERP:{' '}
              {state?.worker.connection === 'connected'
                ? 'conexão confirmada na última tentativa'
                : state?.worker.connection === 'failed'
                  ? 'falha de conexão'
                  : 'aguardando verificação'}{' '}
              em{' '}
              {state?.worker.connectionAt
                ? timestamp(state.worker.connectionAt)
                : 'horário não registrado'}{' '}
              · Processamento: {state?.worker.ready ? 'disponível' : 'indisponível'}
            </small>
          </div>
          <Button
            disabled={busy || !!current || !state?.coverage.missingCount}
            onClick={() =>
              void enqueue({
                start,
                end,
                storeIds: selectedStores,
                type: 'historical',
                reprocess: false,
              })
            }
          >
            Completar período
          </Button>
          <Button
            variant="outline"
            disabled={busy || !!current}
            onClick={() => void enqueue({ storeIds: selectedStores })}
          >
            Atualizar hoje e ontem
          </Button>
          <Link href={'/dashboard?' + params}>Voltar ao painel com estes filtros</Link>
          {!!state?.coverage.missingCount && (
            <details className="span-all">
              <summary>Ver datas e lojas pendentes ({state.coverage.missingCount})</summary>
              <DataTable
                rows={state.coverage.missing}
                columns={[
                  {
                    accessorKey: 'date',
                    header: 'Data',
                    cell: ({ getValue }) => brazilianDay(getValue() as string),
                  },
                  { accessorKey: 'storeId', header: 'Loja' },
                ]}
              />
            </details>
          )}
          {!state?.worker.ready && (
            <p className="source-note">
              O processamento está parado. As solicitações ficam na fila até ele ser iniciado.
            </p>
          )}
        </section>
        <section className="advanced-section">
          <h3>Atualização automática</h3>
          <form
            className="inline-controls"
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              setNotice('');
              try {
                await api('/api/settings', {
                  method: 'POST',
                  body: JSON.stringify({ enabled, intervalMinutes: minutes, ...schedules }),
                });
                setNotice('Agendamento salvo.');
                await load();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Atualizar hoje e ontem automaticamente
            </label>
            <label>
              Intervalo em minutos
              <input
                type="number"
                min="1"
                max="1440"
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value))}
              />
            </label>
            {intervals.map(({ key, label, min, max }) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min={min}
                  max={max}
                  value={schedules[key] ?? ''}
                  onChange={(e) =>
                    setSchedules((values) => ({ ...values, [key]: Number(e.target.value) }))
                  }
                />
              </label>
            ))}
            <Button variant="outline">Salvar agendamento</Button>
          </form>
        </section>
        <section className="advanced-section">
          <h3>Histórico e reprocessamento</h3>
          <form
            className="inline-controls"
            onSubmit={(e) => {
              e.preventDefault();
              void enqueue({
                start: from,
                end: to,
                storeIds: selectedStores,
                type: 'historical',
                reprocess: false,
              });
            }}
          >
            <label>
              Data inicial do histórico
              <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              Data final do histórico
              <input type="date" required value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <Button disabled={busy} variant="outline">
              Sincronizar histórico
            </Button>
            <Button
              type="button"
              disabled={busy}
              variant="ghost"
              onClick={() =>
                void enqueue({
                  start: from,
                  end: to,
                  storeIds: selectedStores,
                  type: 'historical',
                  reprocess: true,
                })
              }
            >
              Reprocessar período
            </Button>
          </form>
          <DataTable
            rows={state?.jobs ?? []}
            columns={[
              {
                accessorKey: 'dataset',
                header: 'Conjunto',
                cell: ({ getValue }) => datasetNames[String(getValue())] ?? String(getValue()),
              },
              {
                accessorKey: 'startDate',
                header: 'De',
                cell: ({ getValue }) => brazilianDay(getValue() as string),
              },
              {
                accessorKey: 'endDate',
                header: 'Até',
                cell: ({ getValue }) => brazilianDay(getValue() as string),
              },
              {
                accessorKey: 'status',
                header: 'Situação',
                cell: ({ getValue }) => <Situation value={getValue() as string} />,
              },
              {
                id: 'progress',
                header: 'Partes concluídas',
                meta: { numeric: true },
                cell: ({ row }) =>
                  `${row.original.batches.filter((b) => b.status === 'success').length}/${row.original.batches.length}`,
              },
              {
                id: 'retry',
                header: '',
                cell: ({ row }) =>
                  row.original.status === 'failed' ? (
                    <Button
                      variant="ghost"
                      onClick={async () => {
                        try {
                          await api('/api/integration', {
                            method: 'POST',
                            body: JSON.stringify({ action: 'retry', jobId: row.original.id }),
                          });
                          await load();
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      Tentar novamente
                    </Button>
                  ) : null,
              },
            ]}
          />
        </section>
        <section className="advanced-section">
          <h3>Diagnóstico e execuções</h3>
          <p>
            Processamento: {state?.worker.ready ? 'ativo' : 'sem sinal recente'} · último sinal em{' '}
            {timestamp(state?.worker.at)}
          </p>
          <DataTable
            rows={state?.runs ?? []}
            columns={[
              {
                accessorKey: 'startedAt',
                header: 'Início',
                cell: ({ getValue }) => timestamp(getValue() as string),
              },
              {
                accessorKey: 'status',
                header: 'Situação',
                cell: ({ getValue }) => <Situation value={getValue() as string} />,
              },
              { accessorKey: 'rowCount', header: 'Registros lidos', meta: { numeric: true } },
              { accessorKey: 'errorCode', header: 'Código técnico' },
            ]}
          />
          {state?.jobs.flatMap((j) =>
            j.batches
              .filter((b) => b.errorCode)
              .map((b) => (
                <p className="source-note" key={b.id}>
                  {dateRange(b.startDate, b.endDate)}: {b.errorCode} · tentativas {b.attempts}
                </p>
              )),
          )}
        </section>
      </details>
    </>
  );
}
