'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Download, RefreshCw, ArrowUpRight } from 'lucide-react';
import type { executive } from '@/server/executive';
import { ratio } from '@/domain/financial';
import { api, brl, timestamp } from './api';
import { Button } from './ui/button';
import { DataTable } from './data-table';
import { SalesChart } from './chart';
type Data = Awaited<ReturnType<typeof executive>>;
const percent = (value: string | null) =>
  value === null
    ? 'Sem base comparável'
    : `${Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const labels = { 1: 'Período selecionado', 2: 'Período anterior' };
const seriesStores = [
  { id: 1, name: 'Período selecionado' },
  { id: 2, name: 'Período anterior' },
];
export function ExecutiveDashboard({
  start,
  end,
  store,
  section,
  dark,
  comparison,
}: {
  start: string;
  end: string;
  store: string;
  section: string;
  dark: boolean;
  comparison: string;
}) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [revision, setRevision] = useState(0),
    [query, setQuery] = useState(''),
    [chart, setChart] = useState('daily'),
    [job, setJob] = useState<string | null>(null);
  const params = new URLSearchParams({
    start,
    end,
    ...(store ? { store } : {}),
    ...(section ? { section } : {}),
  }).toString();
  useEffect(() => {
    let active = true;
    api<Data>('/api/executive?' + params)
      .then((value) => {
        if (active) {
          setData(value);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [params, revision]);
  useEffect(() => {
    if (!job) return;
    let active = true;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const status = await api<{
          jobs: { id: string; status: string }[];
          worker: { ready: boolean };
        }>('/api/integration?' + params + '&job=' + job);
        if (!active) return;
        const current = status.jobs.find((j) => j.id === job);
        if (current?.status === 'success') {
          setJob(null);
          setRevision((v) => v + 1);
          setNotice('Atualização concluída.');
        } else if (current?.status === 'failed') {
          setJob(null);
          setNotice('Falha na atualização. Consulte a integração.');
        } else if (!status.worker.ready) {
          setJob(null);
          setNotice('Solicitação na fila; processamento indisponível.');
        }
      } catch (e) {
        if (active) {
          setJob(null);
          setNotice((e as Error).message);
        }
      }
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [job, params]);
  if (!data)
    return error ? (
      <section className="panel">
        <p className="error-message" role="alert">
          {error}
        </p>
        <Button onClick={() => setRevision((v) => v + 1)}>Tentar novamente</Button>
      </section>
    ) : (
      <div className="loading" role="status">
        Consultando resultados...
      </div>
    );
  const achievement = ratio(data.sales, data.target);
  const daily = data.dailyComparison.flatMap((d) => [
    { date: d.date, storeId: 1, sales: chart === 'daily' ? d.current : d.accumulated },
    { date: d.date, storeId: 2, sales: chart === 'daily' ? d.previous : d.previousAccumulated },
  ]);
  const filtered = data.breakdown.filter((r) =>
    r.sectionName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('pt-BR')
      .includes(
        query
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLocaleLowerCase('pt-BR'),
      ),
  );
  const drillParams = (id: number) => {
    const p = new URLSearchParams(params);
    if (store === String(id)) {
      if (comparison && comparison !== 'all') p.set('store', comparison);
      else p.delete('store');
      p.delete('compare');
    } else {
      p.set('compare', store || 'all');
      p.set('store', String(id));
    }
    return p;
  };
  return (
    <div className="executive-dashboard">
      <div className="executive-toolbar">
        <span className="chip">Operacional provisório</span>
        <span className="data-status">
          <span className={`status-dot ${data.stale || !data.complete ? 'stale' : ''}`} />
          {!data.complete
            ? 'Cobertura incompleta'
            : data.stale
              ? 'Atualização pendente'
              : 'Leitura concluída'}{' '}
          · {timestamp(data.oldestUpdate ? String(data.oldestUpdate) : null)}
        </span>
        <div className="export-actions">
          <Button
            variant="ghost"
            aria-label="Recarregar painel"
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={16} />
          </Button>
          <Button variant="outline" asChild>
            <a href={'/api/export?' + params + '&format=xlsx'}>
              <Download size={15} />
              Excel
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href={'/api/export?' + params + '&format=csv'}>CSV</a>
          </Button>
          <Button
            disabled={!!job}
            onClick={async () => {
              try {
                const response = await api<{ id: string; status: string }>('/api/integration', {
                  method: 'POST',
                  body: JSON.stringify({
                    start,
                    end,
                    storeIds: data.stores.map((s) => s.id),
                    reprocess: true,
                  }),
                });
                setJob(response.id);
                setNotice('Atualização solicitada.');
              } catch (e) {
                setNotice((e as Error).message);
              }
            }}
          >
            Atualizar agora
          </Button>
        </div>
      </div>
      {notice && (
        <p className="notice" role="status">
          {notice} <Link href={'/integracao?' + params}>Ver atualização</Link>
        </p>
      )}
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {!data.complete && (
        <div className="callout">
          <p>
            {data.missingCount} combinações de data e loja sem leitura concluída. O detalhamento
            disponível é parcial. <Link href={`/integracao?${params}`}>Completar período</Link>
          </p>
        </div>
      )}
      <div className="metric-row main-metrics executive-metrics">
        <article className="metric featured">
          <span>Vendas PDV · período selecionado</span>
          <strong>{data.sales === null ? 'Cobertura incompleta' : brl(data.sales)}</strong>
          <small>
            {percent(data.growth)}{' '}
            {data.growth === null ? '' : 'versus período anterior de igual duração'}
          </small>
        </article>
        <article className="metric">
          <span>Vendas de hoje</span>
          <strong>{data.todaySales === null ? 'Aguardando leitura' : brl(data.todaySales)}</strong>
          <small>Operacional · não representa caixa recebido</small>
        </article>
        <article className="metric">
          <span>Vendas no mês atual</span>
          <strong>
            {data.monthSales === null ? 'Cobertura incompleta' : brl(data.monthSales)}
          </strong>
          <small>Acumulado até hoje</small>
        </article>
        <article className="metric">
          <span>Atingimento da meta mensal</span>
          <strong>{achievement === null ? 'Definir meta' : percent(achievement)}</strong>
          <small>Meta: {data.target === null ? 'não cadastrada' : brl(data.target)}</small>
          {achievement !== null && (
            <progress max={100} value={Math.max(0, Math.min(100, Number(achievement)))} />
          )}
        </article>
      </div>
      <div className="dashboard-grid executive-grid">
        <section className="panel chart-panel">
          <div className="panel-heading">
            <div>
              <h2>Ritmo de vendas</h2>
              <p>
                Anterior: {data.previous.start} a {data.previous.end}
              </p>
            </div>
            <div className="segmented" aria-label="Tipo de evolução">
              <button aria-pressed={chart === 'daily'} onClick={() => setChart('daily')}>
                Diário
              </button>
              <button
                aria-pressed={chart === 'accumulated'}
                onClick={() => setChart('accumulated')}
              >
                Acumulado
              </button>
            </div>
          </div>
          {daily.some((d) => d.sales !== null) ? (
            <SalesChart daily={daily} stores={seriesStores} labels={labels} dark={dark} />
          ) : (
            <div className="chart-empty">
              Complete a sincronização do período para acompanhar a evolução.
            </div>
          )}
        </section>
        <section className="panel stores-panel">
          <div className="panel-heading">
            <h2>Desempenho por loja</h2>
            <small>
              {data.complete
                ? 'Comparação por valores totais'
                : 'Dados parciais · sem classificação'}
            </small>
          </div>
          <div className="store-ranking">
            {data.stores.map((s) => (
              <Link
                key={s.id}
                className="store-item"
                href={`/dashboard?${drillParams(s.id)}`}
                aria-label={
                  store === String(s.id)
                    ? `Voltar à comparação de lojas pela Loja ${s.id}`
                    : `Filtrar Loja ${s.id}`
                }
              >
                <span className="store-icon">{s.id}</span>
                <div>
                  <strong>Loja {s.id}</strong>
                  <span>{s.name.replace(/^SM SALINA /, '')}</span>
                </div>
                <div>
                  <strong>{s.complete ? brl(s.sales) : 'Leitura parcial'}</strong>
                  <small>
                    {percent(s.growth)}
                    {s.achievement !== null ? ` · meta ${percent(s.achievement)}` : ''}
                  </small>
                </div>
                <ArrowUpRight size={14} />
              </Link>
            ))}
          </div>
          {store && (
            <Link
              className="clear-store-filter"
              href={`/dashboard?${(() => {
                const p = new URLSearchParams(params);
                p.delete('store');
                return p;
              })()}`}
            >
              Todas as lojas
            </Link>
          )}
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Desempenho por seção</h2>
            <small>Participação no total selecionado; comparação com igual duração anterior</small>
          </div>
          <label className="search-label">
            Pesquisar seção
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nome ou parte do nome"
            />
          </label>
        </div>
        <DataTable
          rows={filtered}
          columns={[
            { accessorKey: 'sectionName', header: 'Seção' },
            { accessorKey: 'storeId', header: 'Loja' },
            {
              accessorKey: 'achievement',
              header: 'Meta mensal atingida',
              cell: ({ getValue }) => percent(getValue() as string | null),
            },
            {
              accessorKey: 'sales',
              header: 'Vendas PDV',
              cell: ({ row }) => (
                <Link
                  href={`/dashboard?${new URLSearchParams({ start, end, store: String(row.original.storeId), section: String(row.original.sectionId) })}`}
                >
                  {brl(row.original.sales)}
                  {row.original.complete ? '' : ' · parcial'}
                </Link>
              ),
              sortingFn: (a, b) => Number(a.original.sales) - Number(b.original.sales),
            },
            {
              accessorKey: 'participation',
              header: 'Participação',
              cell: ({ getValue }) => percent(getValue() as string | null),
            },
            {
              accessorKey: 'growth',
              header: 'Variação',
              cell: ({ getValue }) => percent(getValue() as string | null),
            },
          ]}
        />
      </section>
      {data.manualIndicators.length > 0 && (
        <section className="panel">
          <h2>Indicadores informados · competência {start.slice(0, 7)}</h2>
          <DataTable
            rows={data.manualIndicators}
            columns={[
              { accessorKey: 'name', header: 'Indicador' },
              { accessorKey: 'storeId', header: 'Loja' },
              { accessorKey: 'sectionId', header: 'Seção' },
              ...(['target', 'actual', 'difference'] as const).map((key, index) => ({
                accessorKey: key,
                header: ['Meta', 'Realizado manual', 'Diferença'][index],
                cell: ({ row }: { row: { original: Data['manualIndicators'][number] } }) =>
                  row.original.unit === 'currency'
                    ? brl(row.original[key])
                    : Number(row.original[key]).toLocaleString('pt-BR', {
                        maximumFractionDigits: 4,
                      }) +
                      (row.original.unit === 'percentage'
                        ? key === 'difference'
                          ? ' p.p.'
                          : ' %'
                        : ''),
              })),
              { accessorKey: 'evidence', header: 'Fonte da medição' },
            ]}
          />
          {data.manualIndicatorsTruncated && (
            <small>Primeiros 500 indicadores; consulte Metas para detalhar.</small>
          )}
        </section>
      )}
      <div className="executive-health">
        <section className="panel">
          <h2>Compromissos e compras</h2>
          <div className="health-line">
            <span>Despesas registradas · competência {start.slice(0, 7)}</span>
            <strong>
              {data.expenseAmount === null ? 'Sem lançamentos no recorte' : brl(data.expenseAmount)}
            </strong>
          </div>
          <div className="health-line">
            <span>Capacidade nas simulações salvas</span>
            <strong>
              {data.cashCapacity === null
                ? 'Sem projeção histórica no recorte'
                : brl(data.cashCapacity)}
            </strong>
          </div>
          <small>
            Consolidado somente para consulta. Cada loja mantém sua própria reserva e seus
            compromissos.
          </small>
          <div className="form-actions">
            <Button variant="outline" asChild>
              <Link href={`/compras?${params}`}>Simular compra</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link href={`/despesas?${params}`}>Conferir despesas</Link>
            </Button>
          </div>
          {data.cash
            .filter((c) => c.asOf)
            .map((c) => (
              <small className="source-note" key={'asof' + c.storeId}>
                Loja {c.storeId}: premissas salvas em {timestamp(String(c.asOf))}. Confira
                alterações posteriores nas obrigações.
              </small>
            ))}
          {data.cash
            .filter((c) => c.shortageDate)
            .map((c) => (
              <p className="error-message" key={c.storeId}>
                Loja {c.storeId}: reserva projetada abaixo do mínimo em {c.shortageDate}.
              </p>
            ))}
        </section>
        <section className="panel">
          <h2>Pontos de atenção</h2>
          <ul className="operational-alerts">
            {!data.complete && (
              <li>
                Faltam leituras do período.{' '}
                <Link href={'/integracao?' + params}>Atualizar dados</Link>
              </li>
            )}
            {data.stale && <li>A leitura disponível está desatualizada.</li>}
            {achievement !== null && Number(achievement) < 100 && (
              <li>
                Vendas do período abaixo da meta mensal integral; não há rateio automático da meta
                por dias.
              </li>
            )}
            {data.growth !== null && Number(data.growth) < 0 && (
              <li>Vendas menores que no período anterior comparável.</li>
            )}
            {data.cashCapacity === null && (
              <li>
                Consulte o lucro bruto e a reposição por produto.{' '}
                <Link href={'/compras?' + params}>Abrir calculadora de compras</Link>
              </li>
            )}
            <li>
              Margens, CMV contábil e ticket ainda dependem de componentes validados.{' '}
              <Link href="/margens">Consultar critérios e metas</Link>
            </li>
          </ul>
        </section>
      </div>
      <details className="panel">
        <summary>Definições e origem dos resultados</summary>
        <p>{data.definition}</p>
        <p>
          Fonte: {data.source}. Crescimento usa totais dos mesmos filtros e períodos de igual
          duração, sem ajuste por inflação ou composição das lojas. Não equivale automaticamente ao
          IVS APAS.
        </p>
      </details>
    </div>
  );
}
