'use client';

import { useEffect, useRef, useState } from 'react';
import { canRefreshSales, readingNote, salesRefreshDays } from '@/domain/sales-refresh';
import { localDay } from '@/domain/sync-jobs';
import type { requestSalesRefresh, salesRefreshState } from '@/server/sales-refresh';
import { api } from './api';
import { CoverageNote } from './coverage-note';
import { Button } from './ui/button';

type State = Awaited<ReturnType<typeof salesRefreshState>>;
type Requested = { job: Awaited<ReturnType<typeof requestSalesRefresh>> };

export function SalesRefresh({
  start,
  end,
  storeIds,
  missing,
  update,
  error,
  stale,
  onRead,
}: {
  start: string;
  end: string;
  storeIds: number[];
  missing: number;
  update: string | null;
  error: string;
  // A leitura terminou e a tela ainda mostra os valores anteriores.
  stale: boolean;
  onRead: () => void;
}) {
  const [state, setState] = useState<State | null>(null);
  const [checked, setChecked] = useState(false);
  const [jobId, setJobId] = useState('');
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<{ message: string; update: string | null } | null>(null);
  // O estado só desabilita o botão no próximo desenho; a trava vale já no segundo clique.
  const locked = useRef(false);
  const latest = useRef({ update, onRead });
  useEffect(() => {
    latest.current = { update, onRead };
  });
  const singleDay = start === end;
  const query = new URLSearchParams({ start, end, store: storeIds.join(',') }).toString();

  // Quem libera o botão é o servidor. Por isso o bloqueio resiste a recarregar a página.
  useEffect(() => {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const follow = async () => {
      let finished = !jobId;
      try {
        if (jobId && document.hidden) return;
        const next = await api<State>(
          `/api/sales/refresh?${query}${jobId ? '&job=' + jobId : ''}`,
          { signal: stop.signal },
        );
        if (stop.signal.aborted) return;
        setState(next);
        if (!jobId) {
          setJobId(next.job?.id ?? '');
          return;
        }
        if (next.job && ['queued', 'running'].includes(next.job.status)) return;
        finished = true;
        setJobId('');
        if (next.job?.status === 'failed')
          setFailure({
            message: singleDay
              ? 'Não foi possível ler o Solidus agora. Os valores da tela são da leitura anterior.'
              : 'Não foi possível reler todo o período no Solidus. Tente novamente.',
            update: latest.current.update,
          });
        else latest.current.onRead();
      } catch {
        // Uma consulta perdida não encerra a espera: a próxima confere de novo.
      } finally {
        if (!stop.signal.aborted) {
          setChecked(true);
          if (!finished) timer = setTimeout(() => void follow(), 1500);
        }
      }
    };
    void follow();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [query, jobId, singleDay]);

  async function refresh() {
    if (locked.current) return;
    locked.current = true;
    setSending(true);
    setFailure(null);
    try {
      const { job } = await api<Requested>('/api/sales/refresh', {
        method: 'POST',
        body: JSON.stringify({ start, end, storeIds }),
      });
      setJobId(job.id);
    } catch (reason) {
      setFailure({ message: (reason as Error).message, update });
    } finally {
      locked.current = false;
      setSending(false);
    }
  }

  const allowed = canRefreshSales(start, end);
  // Em um único dia, uma leitura mais nova, mesmo automática, torna o aviso antigo.
  const outdated = singleDay && failure?.update !== update;
  const busy = sending || !!jobId || stale;
  const waiting = !jobId
    ? undefined
    : state?.worker === false
      ? 'A leitura do Solidus está parada. Ela continua quando o processamento voltar.'
      : state?.job?.retrying
        ? 'O Solidus não respondeu. Nova tentativa em instantes.'
        : undefined;
  return (
    <div className="sales-refresh">
      <CoverageNote
        missing={missing}
        error={error || (outdated ? '' : failure?.message)}
        message={
          allowed || missing
            ? waiting
            : `A atualização manual atende períodos de até ${salesRefreshDays} dias.`
        }
        note={readingNote({
          update,
          start,
          end,
          today: localDay(),
          automatic: state?.automatic,
          intervalMinutes: state?.intervalMinutes,
        })}
      />
      <Button
        type="button"
        variant="outline"
        loading={busy}
        disabled={!checked || !allowed}
        onClick={() => void refresh()}
      >
        {busy ? 'Atualizando vendas…' : 'Atualizar vendas'}
      </Button>
    </div>
  );
}
